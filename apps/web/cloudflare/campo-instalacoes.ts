/**
 * Instalações do sistema Campo (repo Rastreio-Frota) acompanhadas pela Central ArtiSys.
 * Cada cliente tem banco próprio, fora daqui. A instalação envia de hora em hora só números técnicos,
 * com chave própria e revogável. Nenhum dado de cliente final, ordem, foto ou posição é aceito nem guardado.
 */
const COLLECTION='artisys_campo_instalacoes_v1';
const SIGNAL_PATH='/api/public/campo/sinal';
const OWNER_PATH='/api/owner/campo';
/** Telas e dados do montador vêm do Worker interno artisys-campo-central (repo Rastreio-Frota), sem endereço público. */
const MONTADOR_PATH=`${OWNER_PATH}/montador`;
const KEY=/^campo_([0-9a-f]{32})_([0-9a-f]{48})$/;
const ID=/^[0-9a-f]{32}$/;
export const PLANOS=['Essencial','Profissional','Empresarial','Demonstração'] as const;
const ONLINE_MS=3*3600e3;

type Env={DB:D1Database;CAMPO_CENTRAL?:Fetcher};
type Access=()=>Promise<Response>;
type Sinal={versao:string;nicho:string;url:string;em:string;usuarios:number;aparelhos:number;posicoes24h:number;ordens30d:number;bancoBytes:number;arquivosBytes:number;backupEm:string|null;recebidoEm:string};
type Registro={nome:string;plano:string;contato:string;chaveHash:string;status:'active'|'revoked';ultimo?:Sinal};

const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer'}});
const hex=(bytes:Uint8Array)=>[...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');
const random=(size:number)=>hex(crypto.getRandomValues(new Uint8Array(size)));
const sha256=async(value:string)=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))));
function equal(a:string,b:string){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0}
const parse=(value:string):Registro|null=>{try{return JSON.parse(value) as Registro}catch{return null}};

async function readJson(request:Request,max:number):Promise<Record<string,unknown>|null>{
  if(!(request.headers.get('content-type')||'').startsWith('application/json'))return null;
  const text=await request.text();
  if(text.length>max)return null;
  try{const value=JSON.parse(text);return value&&typeof value==='object'&&!Array.isArray(value)?value:null}catch{return null}
}

/** Lista fechada: qualquer campo fora dela é ignorado e nunca chega ao banco. */
export function normalizarSinal(raw:Record<string,unknown>,now:Date):Sinal|null{
  const count=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>=0?Math.min(Math.floor(value),1e15):null;
  const date=(value:unknown)=>typeof value==='string'&&value.length<=40&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
  const versao=typeof raw.versao==='string'&&/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(raw.versao)?raw.versao:null;
  const nicho=typeof raw.nicho==='string'&&/^[a-z][a-z0-9_]{0,39}$/.test(raw.nicho)?raw.nicho:null;
  let url='';try{const parsed=new URL(String(raw.url||''));if(parsed.protocol==='https:'&&!parsed.username)url=parsed.origin}catch{}
  const em=date(raw.em),numbers=['usuarios','aparelhos','posicoes24h','ordens30d','bancoBytes','arquivosBytes'].map(key=>count(raw[key]));
  if(!versao||!nicho||!em||numbers.some(value=>value===null))return null;
  const [usuarios,aparelhos,posicoes24h,ordens30d,bancoBytes,arquivosBytes]=numbers as number[];
  return{versao,nicho,url,em,usuarios,aparelhos,posicoes24h,ordens30d,bancoBytes,arquivosBytes,backupEm:date(raw.backupEm),recebidoEm:now.toISOString()};
}

export async function handleCampoSinal(request:Request,env:Env):Promise<Response|null>{
  if(new URL(request.url).pathname!==SIGNAL_PATH)return null;
  if(request.method!=='POST')return json({error:'Método não permitido.'},405);
  const match=KEY.exec((request.headers.get('authorization')||'').replace(/^Bearer /,''));
  if(!match)return json({error:'Chave inválida.'},401);
  const row=await env.DB.prepare('SELECT record_json FROM kv_records WHERE collection=? AND id=?').bind(COLLECTION,match[1]).first<{record_json:string}>();
  const record=row&&parse(row.record_json);
  if(!equal(await sha256(match[2]),record?.chaveHash||'0'.repeat(64))||record?.status!=='active')return json({error:'Chave inválida.'},401);
  const raw=await readJson(request,4000),sinal=raw&&normalizarSinal(raw,new Date());
  if(!sinal)return json({error:'Sinal inválido.'},400);
  // Atualiza só o último sinal: não passa por cima de uma edição ou revogação feita ao mesmo tempo.
  await env.DB.prepare("UPDATE kv_records SET record_json=json_set(record_json,'$.ultimo',json(?)),updated_at=? WHERE collection=? AND id=?").bind(JSON.stringify(sinal),sinal.recebidoEm,COLLECTION,match[1]).run();
  return json({ok:true});
}

const compareVersion=(a:string,b:string)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]-y[i];return 0};

export function avaliarInstalacao(record:Registro,latest:string|null,now:Date){
  const last=record.ultimo,alertas:string[]=[];
  const situacao=record.status!=='active'?'revogada':!last?'aguardando':now.getTime()-Date.parse(last.recebidoEm)<=ONLINE_MS?'no_ar':'sem_sinal';
  if(last&&record.status==='active'){
    if(latest&&compareVersion(last.versao,latest)<0)alertas.push(`Versão ${last.versao}; a mais nova é ${latest}`);
    // Limite do plano gratuito do Cloudflare D1: 500 MB por banco.
    if(last.bancoBytes>=400e6)alertas.push('Banco acima de 80% do limite gratuito');
    if(last.posicoes24h>=60000)alertas.push('Volume de posições perto do limite gratuito diário');
  }
  return{situacao,alertas};
}

const text=(value:unknown,max:number)=>typeof value==='string'&&value.trim().length<=max&&!/[<>\x00-\x08]/.test(value)?value.trim():null;
function dadosCadastro(raw:Record<string,unknown>){
  const nome=text(raw.nome,120),contato=text(raw.contato??'',180),plano=String(raw.plano||'');
  if(!nome||nome.length<2||contato===null||!(PLANOS as readonly string[]).includes(plano))return null;
  return{nome,contato,plano};
}

export async function handleOwnerCampo(request:Request,env:Env,authorize:Access):Promise<Response|null>{
  const url=new URL(request.url);
  if(url.pathname!==OWNER_PATH&&!url.pathname.startsWith(`${OWNER_PATH}/`))return null;
  const montador=url.pathname===MONTADOR_PATH||url.pathname.startsWith(`${MONTADOR_PATH}/`);
  // Quem abre a página do montador sem sessão volta para a entrada da Central, em vez de ver um erro cru.
  const denied=()=>montador&&request.method==='GET'&&(request.headers.get('accept')||'').includes('text/html')?new Response(null,{status:302,headers:{location:'/#owner','cache-control':'no-store'}}):json({error:'Acesso restrito ao proprietário da Central ArtiSys.'},403);
  try{const access=await authorize();if(!access.ok||(await access.json() as {role?:string}).role!=='owner')return denied()}catch{return denied()}
  if(request.method!=='GET'){
    const origin=request.headers.get('origin');
    if((origin&&origin!==url.origin)||request.headers.get('sec-fetch-site')==='cross-site')return json({error:'Origem não autorizada.'},403);
  }
  if(montador){
    if(!env.CAMPO_CENTRAL)return json({error:'O montador ainda não está ligado a este ambiente.'},503);
    // A sessão da Central não sai daqui: segue só o pedido, já autorizado.
    const type=request.headers.get('content-type'),hasBody=!['GET','HEAD'].includes(request.method);
    return env.CAMPO_CENTRAL.fetch(new Request(request.url,{method:request.method,headers:type?{'content-type':type}:{},body:hasBody?await request.arrayBuffer():undefined,redirect:'manual'}));
  }
  if(url.pathname===OWNER_PATH&&request.method==='GET'){
    const result=await env.DB.prepare('SELECT id,record_json,created_at FROM kv_records WHERE collection=? ORDER BY created_at DESC LIMIT 1000').bind(COLLECTION).all<{id:string;record_json:string;created_at:string}>();
    const now=new Date(),items=(result.results||[]).flatMap(row=>{const record=parse(row.record_json);return record?[{id:row.id,criadaEm:row.created_at,record}]:[]});
    const latest=items.filter(x=>x.record.status==='active').map(x=>x.record.ultimo?.versao).filter((v):v is string=>!!v).sort(compareVersion).at(-1)||null;
    const instalacoes=items.map(({id,criadaEm,record})=>({id,criadaEm,nome:record.nome,plano:record.plano,contato:record.contato,ultimo:record.ultimo||null,...avaliarInstalacao(record,latest,now)}));
    const total=(s:string)=>instalacoes.filter(x=>x.situacao===s).length;
    return json({instalacoes,versaoMaisNova:latest,resumo:{total:instalacoes.length-total('revogada'),noAr:total('no_ar'),semSinal:total('sem_sinal'),comAlerta:instalacoes.filter(x=>x.alertas.length).length}});
  }
  const novaChave=async(id:string)=>{const secret=random(24);return{chave:`campo_${id}_${secret}`,chaveHash:await sha256(secret)}};
  if(url.pathname===OWNER_PATH&&request.method==='POST'){
    const raw=await readJson(request,2400),dados=raw&&dadosCadastro(raw);
    if(!dados)return json({error:'Informe o nome e o plano da instalação.'},400);
    const id=random(16),{chave,chaveHash}=await novaChave(id),stamp=new Date().toISOString();
    await env.DB.prepare('INSERT INTO kv_records(collection,id,record_json,created_at,updated_at) VALUES(?,?,?,?,?)').bind(COLLECTION,id,JSON.stringify({...dados,chaveHash,status:'active'} satisfies Registro),stamp,stamp).run();
    return json({ok:true,id,chave},201);
  }
  const match=/^\/api\/owner\/campo\/([^/]+)(\/chave)?$/.exec(url.pathname);
  if(!match||!ID.test(match[1]))return json({error:'Instalação não encontrada.'},404);
  const stamp=new Date().toISOString();
  if(match[2]&&request.method==='POST'){
    const {chave,chaveHash}=await novaChave(match[1]);
    const result=await env.DB.prepare("UPDATE kv_records SET record_json=json_set(record_json,'$.chaveHash',?,'$.status','active'),updated_at=? WHERE collection=? AND id=?").bind(chaveHash,stamp,COLLECTION,match[1]).run();
    return result.meta.changes?json({ok:true,chave}):json({error:'Instalação não encontrada.'},404);
  }
  if(!match[2]&&request.method==='PUT'){
    const raw=await readJson(request,2400),dados=raw&&dadosCadastro(raw);
    if(!dados||!['active','revoked'].includes(String(raw!.status)))return json({error:'Dados inválidos.'},400);
    const result=await env.DB.prepare("UPDATE kv_records SET record_json=json_set(record_json,'$.nome',?,'$.plano',?,'$.contato',?,'$.status',?),updated_at=? WHERE collection=? AND id=?").bind(dados.nome,dados.plano,dados.contato,String(raw!.status),stamp,COLLECTION,match[1]).run();
    return result.meta.changes?json({ok:true}):json({error:'Instalação não encontrada.'},404);
  }
  return json({error:'Método não permitido.'},405);
}
