import {executePremiumOperation} from '../cloudflare/premium-operation-service.mjs';
import {executePremiumDocumentOperation,isPremiumDocumentOperation} from '../cloudflare/premium-document-service.mjs';
import {exerciseP2} from './premium-p2-fixture';
import {PremiumTenant, premiumTenantOperation, premiumReadOperation, premiumSyncOperation} from '../cloudflare/premium-tenant';
import {mutateWebAccess} from '../backend/license-service';
import {durableSqlitePort,initializeTenant} from '../../../packages/domain-core/sqlite-port.mjs';
import {initializeOperationalSchema} from '../cloudflare/premium-operational-schema.mjs';
import {durableRepositoryConnection} from '../cloudflare/premium-repository-connection.mjs';
import {LanRepositoryCore} from '../../lan-server/src/repository-core.mjs';
import {readPremiumData} from '../cloudflare/premium-read-service.mjs';
import {writePremiumBackup,restorePremiumBackupToEmpty,stagePremiumFile} from '../cloudflare/premium-backup.mjs';
export {PremiumTenant};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
export class QaTenant{
  constructor(private ctx:any,private env:any){}
  async fetch(request:Request){
    try{
      const body=await request.json() as any,port=durableSqlitePort(this.ctx.storage),companyId=body.companyId;
      initializeTenant(port,companyId);
      if(new URL(request.url).pathname==='/restore'){
        const result=await restorePremiumBackupToEmpty(port,this.env.FILES,companyId,body.backupId);
        return json({result,names:port.rows('SELECT razao_social FROM empresas ORDER BY id'),clients:port.rows('SELECT COUNT(*) AS total FROM clientes')[0].total,files:port.rows('SELECT COUNT(*) AS total FROM arquivos')[0].total});
      }
      initializeOperationalSchema(port);
      if(new URL(request.url).pathname==='/p2')return json(await exerciseP2(this.ctx.storage,this.env.FILES));
      if(new URL(request.url).pathname==='/browser'){
        const scope={role:'admin',principal:true,actorId:'browser-qa',permissions:Object.fromEntries(['core','operation','planning','finance','rh','documents'].map(key=>[key,['view','create','edit','delete','approve']]))};
        const operation=(input:any)=>isPremiumDocumentOperation(input)?executePremiumDocumentOperation(this.ctx.storage,this.env.FILES,companyId,input,scope,{allowWrites:true}):executePremiumOperation(this.ctx.storage,input,scope,{allowWrites:true});
        // As telas consultam em paralelo: ninguém lê a base antes de o cenário estar completo.
        await this.ctx.blockConcurrencyWhile(async()=>{
        if(!port.rows('SELECT COUNT(*) AS total FROM empresas')[0].total){
          const company=await operation({method:'POST',path:'/api/v1/empresas',body:{razao_social:'Construtora Horizonte QA'},requestId:'browser-company'});
          const work=await operation({method:'POST',path:'/api/v1/obras',body:{empresa_id:company.id,nome:'Residencial Primavera QA'},requestId:'browser-work'});
          await operation({method:'POST',path:'/api/v1/fornecedores',body:{empresa_id:company.id,nome:'Fornecedor QA'},requestId:'browser-supplier'});
          await operation({method:'POST',path:'/api/v1/frentes_obra',body:{obra_id:work.id,nome:'Hidráulica'},requestId:'browser-front'});
          await operation({method:'POST',path:'/api/v1/tarefas_obra',body:{obra_id:work.id,titulo:'Conferir tubulação QA',status:'aberta',prioridade:'normal'},requestId:'browser-task'});
          await operation({method:'POST',path:'/api/v1/contas',body:{empresa_id:company.id,obra_id:work.id,tipo:'pagar',descricao:'Material QA',competencia:new Date().toISOString().slice(0,7),vencimento:new Date().toISOString().slice(0,10),valor_centavos:10000,status:'pendente'},requestId:'browser-account'});
          const comp=new Date().toISOString().slice(0,7),create=(table:string,data:any)=>operation({method:'POST',path:'/api/v1/'+table,body:data,requestId:'browser-'+table});
          const current=await operation({method:'GET',path:'/api/v1/empresas/'+company.id});
          await operation({method:'PUT',path:'/api/v1/empresas/'+company.id,body:{data:{cnpj:'12345678000195'},expectedRevision:current.revision},requestId:'browser-company-cnpj'});
          const benefit=await create('beneficios',{empresa_id:company.id,nome:'Cesta básica QA',tipo:'fixo',ativo:1});
          const {cargo:role}=await operation({method:'POST',path:'/api/v1/rh/catalog/compensation-policy',body:{cargo:{empresa_id:company.id,nome:'Encanador QA',salario_base_centavos:250000,ativo:1},links:[{beneficio_id:benefit.id,valor_centavos:15000,quinzena:1,natureza:'credito',ativo:1}]},requestId:'browser-role'});
          const person=await create('funcionarios',{empresa_id:company.id,obra_atual_id:work.id,cargo_id:role.id,nome:'Maria Silva QA',cpf:'52998224725',status:'ativo',salario_centavos:250000,jornada_inicio:'07:00',intervalo_inicio:'11:00',intervalo_fim:'12:00',jornada_fim:'17:00'});
          port.run("INSERT INTO field_inbox(remote_project_id,work_id,kind,remote_key,payload_json,payload_hash) VALUES('qa',?,'attendance','qa-1',?,'qa')",work.id,JSON.stringify({date:comp+'-01',employeeId:'x',status:'absent',funcionarioId:person.id,name:'Maria Silva QA'}));
          await operation({method:'POST',path:'/api/v1/rh/payroll/generate',body:{competencia:comp},requestId:'browser-payroll'});
          await operation({method:'POST',path:'/api/v1/finance/bank-accounts',body:{empresaId:company.id,nome:'Conta operacional QA',bancoNome:'Banco fictício',saldoInicialCentavos:120000,saldoReferenciaData:comp+'-01'},requestId:'browser-bank'});
          await create('itens_orcamentarios',{obra_id:work.id,descricao:'Tubo PVC QA',unidade:'m',quantidade:10,valor_unitario_centavos:1000,tipo:'material'});
        }
        });
        return json(await operation(body.input));
      }
      const repo=new LanRepositoryCore(durableRepositoryConnection(this.ctx.storage));
      const initialCount=repo.list('empresas').length;
      const a=port.transaction(()=>repo.save('empresas',{razao_social:'Empresa '+companyId}));
      const b=port.transaction(()=>repo.save('empresas',{razao_social:'Outra '+companyId}));
      const client=port.transaction(()=>repo.save('clientes',{empresa_id:a.id,nome:'Cliente QA'}));
      let foreignRejected=false,rollback=false;
      try{port.transaction(()=>repo.save('obras',{empresa_id:b.id,cliente_id:client.id,nome:'Inválida'}))}catch{foreignRejected=true}
      try{port.transaction(()=>{repo.save('obras',{empresa_id:a.id,cliente_id:client.id,nome:'Rollback'});throw Error('rollback')})}catch{rollback=repo.list('obras').length===0}
      const work=port.transaction(()=>repo.save('obras',{empresa_id:a.id,cliente_id:client.id,nome:'Obra QA'}));
      const scope={role:'admin',principal:true,permissions:{core:['view'],planning:['view'],finance:['view']}};
      const read=(path:string,query:Record<string,string|number>={})=>readPremiumData(this.ctx.storage,{method:'GET',path,query},scope);
      const works=read('/api/v1/obras',{empresa_id:a.id,limit:20});
      const planning=read('/api/v1/planning/overview',{obra_id:work.id});
      const dashboard=read('/api/v1/finance/dashboard',{empresa_id:a.id,competencia:'2026-12'});
      const dre=read('/api/v1/finance/dre',{empresa_id:a.id,ano:'2026'});
      const readParity=works.length===1&&works[0].id===work.id&&planning.budget_centavos===0&&dashboard.contratos_ativos===1&&Array.isArray(dre);
      let readDenied=false;try{readPremiumData(this.ctx.storage,{method:'GET',path:'/api/v1/obras'},{...scope,principal:false})}catch{readDenied=true}
      // Representative synthetic operational history; never real customers.
      const volume=companyId==='company-a'?10000:20,attachments=companyId==='company-a'?32:2;
      port.transaction(()=>{for(let i=0;i<volume;i++)port.run('INSERT INTO clientes(empresa_id,nome,observacoes) VALUES (?,?,?)',a.id,'Cliente '+i,'Histórico sintético de cadastro '+i)});
      for(let i=0;i<attachments;i++){
        const bytes=new TextEncoder().encode('anexo sintético '+companyId+' '+i);
        const file=await stagePremiumFile(this.env.FILES,companyId,bytes);
        port.run('INSERT INTO arquivos(nome_original,nome_armazenado,caminho,tamanho,hash) VALUES (?,?,?,?,?)','anexo-'+i+'.txt','anexo-'+companyId+'-'+i,file.caminho,file.tamanho,file.hash);
      }
      const data=new TextEncoder().encode('arquivo sintético '+companyId);
      const file=await stagePremiumFile(this.env.FILES,companyId,data);
      port.run('INSERT INTO arquivos(nome_original,nome_armazenado,caminho,tamanho,hash) VALUES (?,?,?,?,?)','qa.txt','qa-'+companyId,file.caminho,file.tamanho,file.hash);
      const backup=await writePremiumBackup(port,this.env.FILES,companyId);
      const restored=this.env.QA_TENANTS.get(this.env.QA_TENANTS.idFromName('restore:'+companyId+':'+crypto.randomUUID()));
      const response=await restored.fetch(new Request('https://qa.internal/restore',{method:'POST',body:JSON.stringify({companyId,backupId:backup.id})}));
      const result=await response.json() as any;
      if(!response.ok)throw Error('Restore QA: '+JSON.stringify(result));
      return json({companyId,initialCount,foreignRejected,rollback,readParity,readDenied,volumeVerified:result.clients===volume+1&&result.files===attachments+1,isolated:repo.list('obras',{empresa_id:b.id}).length===0&&repo.get('obras',work.id).nome==='Obra QA',backupVerified:result.names?.length===2&&result.names[0]?.razao_social==='Empresa '+companyId});
    }catch(error){return json({error:String(error)},500)}
  }
}
async function licenseCheck(env:any){
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS kv_records(collection TEXT NOT NULL,id TEXT NOT NULL,record_json TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(collection,id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS license_audit(id TEXT PRIMARY KEY,license_id TEXT,action TEXT,source TEXT,actor_user_id TEXT,actor_email TEXT,order_id TEXT,previous_version INTEGER,next_version INTEGER,details_json TEXT,created_at TEXT)"),
    env.DB.prepare("CREATE TRIGGER IF NOT EXISTS deny_qa_audit BEFORE INSERT ON license_audit WHEN NEW.actor_email='deny@example.test' BEGIN SELECT RAISE(ABORT,'audit rejected'); END")
  ]);
  const stamp=new Date().toISOString(),actor={source:'manual' as const,userId:'general-panel',email:'qa@example.test'};
  const baseline={status:'active',channels:['desktop','mobile'],modules:['finance','rdo'],advancedServer:true,version:1,code:'qa',createdAt:stamp,updatedAt:stamp};
  for(const id of ['company-a','company-b']){
    const licenseId='license-'+id;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO kv_records VALUES('companies',?,?,?,?)").bind(id,JSON.stringify({licenseId}),stamp,stamp),
      env.DB.prepare("INSERT INTO kv_records VALUES('licenses',?,?,?,?)").bind(licenseId,JSON.stringify({...baseline,companyId:id}),stamp,stamp)
    ]);
    const result=await mutateWebAccess(licenseId,id,{enabled:true,expiresAt:null},actor,{DB:env.DB});
    if(!result.webAccess?.enabled||JSON.stringify(result.channels)!==JSON.stringify(baseline.channels)||result.advancedServer!==true)throw Error('Base Desktop alterada');
  }
  let auditRejected=false,actorRejected=false;
  try{await mutateWebAccess('license-company-a','company-a',{enabled:false,expiresAt:null},{...actor,email:'deny@example.test'},{DB:env.DB})}catch{auditRejected=true}
  try{await mutateWebAccess('license-company-a','company-a',{enabled:false,expiresAt:null},{...actor,userId:'client'},{DB:env.DB})}catch{actorRejected=true}
  const row=await env.DB.prepare("SELECT record_json FROM kv_records WHERE collection='licenses' AND id='license-company-a'").first();
  const audit=await env.DB.prepare("SELECT count(*) AS total FROM license_audit").first();
  if(!auditRejected||!actorRejected||JSON.parse(row.record_json).webAccess.enabled!==true||audit.total!==2)throw Error('Auditoria atômica não comprovada');
  // Empresa C: vínculo antigo (licença sem companyId), liberada pelo dono no painel.
  await env.DB.batch([env.DB.prepare("INSERT INTO kv_records VALUES('companies','company-c',?,?,?)").bind(JSON.stringify({licenseId:'license-company-c'}),stamp,stamp),env.DB.prepare("INSERT INTO kv_records VALUES('licenses','license-company-c',?,?,?)").bind(JSON.stringify(baseline),stamp,stamp)]);
  await mutateWebAccess('license-company-c','company-c',{enabled:true,expiresAt:null},{source:'manual',userId:'dono',email:'dono@example.test'},{DB:env.DB,OWNER_EMAIL:'dono@example.test'} as any);
  return json({licenseAtomic:true});
}
export default {async fetch(request:Request,env:any){
  const path=new URL(request.url).pathname;
  if(path==='/health')return json({ok:true});
  // Exclusively local QA config. Production Worker does not import this module.
  if(path==='/browser/status')return json({authorized:true,pilotEnabled:true,pilotReadAllowed:true,operationalReady:true,edition:'empreiteira',moduleStates:Object.fromEntries(['core','operation','planning','finance','rh','documents'].map(key=>[key,'central-active']))});
  if(path==='/browser/transport'&&request.method==='POST'){
    const input=await request.json();
    const stub=env.QA_TENANTS.get(env.QA_TENANTS.idFromName('browser-fixture'));
    return stub.fetch(new Request('https://qa.internal/browser',{method:'POST',body:JSON.stringify({companyId:'company-browser',input})}));
  }
  const target=new URL(request.url).searchParams.get('company')==='c'?'company-c':'company-b';
  if(path==='/start-web'){const ready=await premiumTenantOperation(env,'company-c','initialize');return ready.ok?premiumTenantOperation(env,'company-c','start-web',undefined,'construtora'):ready}
  if(path==='/open-editing')return premiumTenantOperation(env,target,'open-editing');
  if(path==='/tenant-info')return premiumTenantOperation(env,target,'info');
  if(path==='/sync-desktop'&&request.method==='POST'){
    const input=await request.json() as any;
    if(input.op==='hello'){const ready=await premiumTenantOperation(env,target,'initialize');if(!ready.ok)return ready}
    return premiumSyncOperation(env,target,input,'qa-device');
  }
  if(path==='/sync-web'&&request.method==='POST'){
    const actions=['view','create','edit','delete','approve'];
    return premiumReadOperation(env,target,await request.json(),{role:'admin',principal:true,workScope:{mode:'company'},actorId:'web:qa',permissions:Object.fromEntries(['core','operation','planning','finance','rh','documents'].map(key=>[key,actions]))});
  }
  if(path==='/license-check')try{return await licenseCheck(env)}catch(error){return json({error:String(error)},500)}
  if(path==='/revoke/company-a'){
    await mutateWebAccess('license-company-a','company-a',{enabled:false,expiresAt:null},{source:'manual',userId:'general-panel',email:'qa@example.test'},{DB:env.DB});
    return json({revoked:true});
  }
  if(path.startsWith('/transport/company-a')){
    const workScope=path.endsWith('/missing')?undefined:path.endsWith('/restricted')?{mode:'works',workIds:[1]}:{mode:'company'};
    const input={method:'GET',path:path.endsWith('/unknown')?'/api/v1/unknown':'/api/v1/empresas'};
    return premiumReadOperation(env,'company-a',input,{role:'admin',principal:true,workScope,permissions:{core:['view']}});
  }
  if(path==='/p2'){
    const stub=env.QA_TENANTS.get(env.QA_TENANTS.idFromName('p2-fixture'));
    return stub.fetch(new Request('https://qa.internal/p2',{method:'POST',body:JSON.stringify({companyId:'company-p2'})}));
  }
  const op=path.match(/^\/ops\/(backup|backups|restore|health|restore-check)\/(company-[ab])$/);
  if(op)return premiumTenantOperation(env,op[2],op[1] as 'backup'|'backups'|'restore'|'health'|'restore-check',new URL(request.url).searchParams.get('backupId')||undefined);
  const match=path.match(/^\/(initialize|exercise)\/(company-[ab])$/);
  if(!match)return json({error:'not_found'},404);
  const companyId=match[2],namespace=match[1]==='initialize'?env.PREMIUM_TENANTS:env.QA_TENANTS;
  const stub=namespace.get(namespace.idFromName('company:'+companyId));
  return stub.fetch(new Request('https://qa.internal/'+match[1],{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({companyId})}));
}};
