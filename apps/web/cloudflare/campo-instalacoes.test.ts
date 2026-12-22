import { beforeEach, describe, expect, it } from 'vitest';
import { avaliarInstalacao, handleCampoSinal, handleOwnerCampo, normalizarSinal } from './campo-instalacoes';

// O Vite desta versão não resolve node:sqlite por import.
const {DatabaseSync}=(process as any).getBuiltinModule('node:sqlite');
/** SQLite de verdade no lugar do D1: as consultas com json_set são executadas, não simuladas. */
function d1(){
  const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE kv_records(collection TEXT,id TEXT,record_json TEXT,created_at TEXT,updated_at TEXT,PRIMARY KEY(collection,id))');
  return{raw:db,DB:{prepare:(sql:string)=>{let args:any[]=[];const api={bind:(...a:any[])=>{args=a;return api},first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}})};return api}}};
}
const base='https://artisys.dev',as=(role:string)=>async()=>new Response(JSON.stringify({role}));
const sinal={versao:'0.5.0',nicho:'cftv',url:'https://campo.exemplo.dev',em:new Date().toISOString(),usuarios:4,aparelhos:3,posicoes24h:1500,ordens30d:40,bancoBytes:2e6,arquivosBytes:9e6,backupEm:new Date().toISOString()};
let env:ReturnType<typeof d1>;
const owner=(method:string,path='',body?:unknown,role='owner',origin=base)=>handleOwnerCampo(new Request(`${base}/api/owner/campo${path}`,{method,headers:{origin,'content-type':'application/json'},body:body?JSON.stringify(body):undefined}),env as never,as(role));
const enviar=(chave:string,body:unknown=sinal)=>handleCampoSinal(new Request(`${base}/api/public/campo/sinal`,{method:'POST',headers:{authorization:`Bearer ${chave}`,'content-type':'application/json'},body:JSON.stringify(body)}),env as never);
const criar=async()=>await (await owner('POST','',{nome:'Empresa QA',plano:'Profissional',contato:''}))!.json() as {id:string;chave:string};
const lista=async()=>await (await owner('GET'))!.json() as any;

describe('Campo e Rastreio na Central ArtiSys',()=>{
  beforeEach(()=>{env=d1()});
  it('ignora outras rotas e só libera para o proprietário na mesma origem',async()=>{
    expect(await handleOwnerCampo(new Request(`${base}/api/owner/campos`),env as never,as('owner'))).toBeNull();
    expect((await owner('GET','',undefined,'debora'))!.status).toBe(403);
    expect((await owner('POST','',{nome:'X Y',plano:'Essencial'},'owner','https://mal.example'))!.status).toBe(403);
    expect((await owner('POST','',{nome:'X Y',plano:'Outro'}))!.status).toBe(400);
  });
  it('cadastra, guarda só o resumo da chave e passa a no ar com o sinal',async()=>{
    const {chave,id}=await criar();expect(chave).toMatch(/^campo_[0-9a-f]{32}_[0-9a-f]{48}$/);
    expect(String((env.raw.prepare('SELECT record_json j FROM kv_records').get() as any).j)).not.toContain(chave.split('_')[2]);
    expect((await lista()).instalacoes[0].situacao).toBe('aguardando');
    expect((await enviar(chave))!.status).toBe(200);
    const data=await lista();expect(data.instalacoes[0]).toMatchObject({id,nome:'Empresa QA',situacao:'no_ar',alertas:[],ultimo:{versao:'0.5.0',usuarios:4}});
    expect(data.resumo).toEqual({total:1,noAr:1,semSinal:0,comAlerta:0});expect(JSON.stringify(data)).not.toContain('chaveHash');
  });
  it('recusa chave errada, trocada ou desligada',async()=>{
    const {chave,id}=await criar();
    expect((await enviar(chave.slice(0,-1)+(chave.endsWith('0')?'1':'0')))!.status).toBe(401);expect((await enviar('campo_x'))!.status).toBe(401);
    const nova=(await (await owner('POST',`/${id}/chave`,{}))!.json() as any).chave;expect((await enviar(chave))!.status).toBe(401);expect((await enviar(nova))!.status).toBe(200);
    await owner('PUT',`/${id}`,{nome:'Empresa QA',plano:'Essencial',contato:'',status:'revoked'});expect((await enviar(nova))!.status).toBe(401);
    const item=(await lista()).instalacoes[0];expect(item).toMatchObject({situacao:'revogada',plano:'Essencial'});expect(item.ultimo).not.toBeNull();
    expect((await owner('PUT',`/${'0'.repeat(32)}`,{nome:'Nada',plano:'Essencial',contato:'',status:'active'}))!.status).toBe(404);
  });
  it('descarta qualquer campo fora da lista e valores inválidos',()=>{
    const limpo=normalizarSinal({...sinal,clientes:['Maria'],ordens:[1],url:'javascript:alert(1)'},new Date())!;
    expect(Object.keys(limpo)).not.toContain('clientes');expect(Object.keys(limpo)).not.toContain('ordens');expect(limpo.url).toBe('');
    for(const ruim of [{...sinal,versao:'<b>'},{...sinal,usuarios:-1},{...sinal,usuarios:'4'},{...sinal,em:'ontem'}])expect(normalizarSinal(ruim,new Date())).toBeNull();
  });
  it('avisa sobre versão, limite e falta de sinal',()=>{
    const now=new Date(),velho=new Date(now.getTime()-72*3600e3).toISOString(),r=(x:object)=>({nome:'',plano:'',contato:'',chaveHash:'',status:'active' as const,ultimo:{...sinal,recebidoEm:now.toISOString(),...x}});
    expect(avaliarInstalacao(r({versao:'0.4.10',backupEm:null,bancoBytes:450e6}),'0.5.0',now).alertas).toHaveLength(2);
    expect(avaliarInstalacao(r({versao:'0.10.0'}),'0.10.0',now).alertas).toEqual([]);
    expect(avaliarInstalacao(r({recebidoEm:velho}),'0.5.0',now).situacao).toBe('sem_sinal');
  });
  it('montador: só o proprietário chega ao serviço interno, e a sessão não vai junto',async()=>{
    const recebidos:Request[]=[],central={fetch:async(r:Request)=>{recebidos.push(r);return new Response('ok')}},caminho=`${base}/api/owner/campo/montador`;
    const abrir=(url:string,init:RequestInit={},role='owner',ligado=true)=>handleOwnerCampo(new Request(url,{...init,headers:{cookie:'obn_session=segredo',authorization:'Bearer x',...init.headers}}),{...env,...(ligado?{CAMPO_CENTRAL:central}:{})} as never,as(role));
    expect((await abrir(`${caminho}/dados/clientes`,{},'debora'))!.status).toBe(403);
    const pagina=(await abrir(caminho,{headers:{accept:'text/html'}},'debora'))!;expect([pagina.status,pagina.headers.get('location')]).toEqual([302,'/#owner']);
    expect((await abrir(`${caminho}/dados/clientes`,{method:'POST',headers:{origin:'https://mal.example'},body:'{}'}))!.status).toBe(403);
    expect((await abrir(caminho,{},'owner',false))!.status).toBe(503);expect(recebidos).toHaveLength(0);
    expect((await abrir(`${caminho}/dados/clientes`,{method:'POST',headers:{origin:base,'content-type':'application/json'},body:'{"nome":"A"}'}))!.status).toBe(200);
    expect(recebidos[0].url).toBe(`${caminho}/dados/clientes`);expect(await recebidos[0].json()).toEqual({nome:'A'});
    expect(recebidos[0].headers.get('cookie')).toBeNull();expect(recebidos[0].headers.get('authorization')).toBeNull();
    expect(await handleOwnerCampo(new Request(`${base}/api/owner/campos/montador`),env as never,as('owner'))).toBeNull();
  });
});
