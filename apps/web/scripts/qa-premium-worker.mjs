// Servidor de produção completo (cloudflare/worker.ts) no workerd: login do computador e do navegador,
// rotas reais e Durable Object. Cobre o caminho que o Desktop do cliente percorre em "Levar os dados para a web".
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
import {createRequire} from 'node:module';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
const require=createRequire(new URL('../../desktop/package.json',import.meta.url));
const {DatabaseService}=require('./electron/services/database.cjs');
const {TenantSyncService}=require('./electron/services/tenant-sync-service.cjs');
const {SyncCoordinator}=require('./electron/services/sync-coordinator.cjs');
const {OnlineService}=require('./electron/services/online-service.cjs');
const hashKey=value=>{let h=2166136261;for(let i=0;i<value.length;i++){h^=value.charCodeAt(i);h=Math.imul(h,16777619)}return (h>>>0).toString(16)};
const safe=value=>value.replace(/[^a-zA-Z0-9_-]/g,'_');
const tokenOf=key=>('qa-'+key+'-').padEnd(64,'x');
const accessTable=email=>`access_${safe(email).slice(0,28)}_${hashKey(email)}`;
const server=createServer();await new Promise(done=>server.listen(0,'127.0.0.1',done));const port=server.address().port;await new Promise(done=>server.close(done));
const folder=await mkdtemp(join(tmpdir(),'obra-worker-')),state=join(folder,'state'),OWNER='dono@qa.test',CLIENT='cliente@qa.test';
await mkdir(join(folder,'assets'));await writeFile(join(folder,'assets','index.html'),'qa');
const wrangler=['node_modules/wrangler/bin/wrangler.js'],config=['--config','wrangler.ci.jsonc'],env={...process.env,CI:'1',WRANGLER_SEND_METRICS:'false'};
const run=args=>{const out=spawnSync(process.execPath,[...wrangler,...args],{env,encoding:'utf8'});assert.equal(out.status,0,(out.stdout+out.stderr).slice(-3000))};
const put=[];
const record=(collection,id,value)=>put.push(`INSERT INTO kv_records(collection,id,record_json,created_at,updated_at) VALUES('${collection}','${id}','${JSON.stringify(value).replaceAll("'","''")}','2026','2026');`);
function seed(key,email,company){
  const token=tokenOf(key),userId='user-'+key,member={companyId:'c-'+key,projectId:'p-'+key,email,role:'admin',userId,status:'active',modules:['finance','operation','rh','obra360','rdo'],channels:['desktop','mobile']};
  record('companies','c-'+key,{name:'Empresa '+key,principalEmail:email,createdBy:userId,...company});
  record('projects','p-'+key,{companyId:'c-'+key,name:'Obra '+key});
  record('platform_accesses','pa-'+key,{email,platformRole:email===OWNER?'superadmin':'customer',status:'active',companyIds:['c-'+key],projectIds:['p-'+key],systems:{obra360:{enabled:true}}});
  record('platform_access_email_'+hashKey(email),'ref-'+key,{accessId:'pa-'+key});
  record(accessTable(email),'m-'+key,member);
  record('devices','d-'+key,{deviceId:'inst-'+key,name:'PC',email,userId,companyId:'c-'+key,projectId:'p-'+key,licenseId:company.licenseId,status:'active'});
  record('device_token_'+hashKey(token),'t-'+key,{deviceId:'d-'+key});
  put.push(`INSERT INTO auth_sessions(id,user_id,email,name,expires_at,created_at) VALUES('session-${key}','${userId}','${email}','QA','2099-01-01T00:00:00.000Z','2026');`);
}
const web={enabled:true,expiresAt:null};
// Mesmo formato da empresa do dono: sem licença e sem e-mail principal.
seed('dono',OWNER,{name:'Obra na Mão',principalEmail:undefined,webAccess:web});
seed('cliente',CLIENT,{licenseId:'l-cliente'});
record('licenses','l-cliente',{email:CLIENT,code:'X',status:'active',companyId:'c-cliente',claimedBy:'user-cliente',plan:'manual',version:1,modules:['finance','operation','rh','obra360'],channels:['desktop','mobile'],webAccess:web});
seed('obras','obras@qa.test',{licenseId:'l-obras'});
record('licenses','l-obras',{email:'obras@qa.test',code:'Y',status:'active',companyId:'c-obras',claimedBy:'user-obras',plan:'manual',version:1,modules:['finance','operation','rh','obra360','rdo'],channels:['desktop','mobile'],maxProjects:5,maxUsers:10});
record('members_p-obras','m-obras',{companyId:'c-obras',projectId:'p-obras',email:'obras@qa.test',role:'admin',userId:'user-obras',status:'active',modules:['finance','operation','rh','obra360','rdo'],channels:['desktop','mobile']});
put.push(`INSERT INTO auth_sessions(id,user_id,email,name,expires_at,created_at) VALUES('session-encarregado','user-enc','encarregado@qa.test','QA','2099-01-01T00:00:00.000Z','2026');`);
await writeFile(join(folder,'seed.sql'),put.join('\n'));
run(['d1','migrations','apply','obra-na-mao-comercial','--local','--persist-to',state,...config]);
run(['d1','execute','obra-na-mao-comercial','--local','--persist-to',state,'--file',join(folder,'seed.sql'),'--yes',...config]);
const child=spawn(process.execPath,[...wrangler,'dev','--local','--ip','127.0.0.1','--port',String(port),'--persist-to',state,'--assets',join(folder,'assets'),'--var','WEB_PREMIUM_PILOT_ENABLED:true','--var','OWNER_EMAIL:'+OWNER,...config],{stdio:['ignore','pipe','pipe'],env});
let logs='';child.stdout.on('data',c=>{logs+=c});child.stderr.on('data',c=>{logs+=c});
const base='http://127.0.0.1:'+port,migrationsDir=fileURLToPath(new URL('../../desktop/database/migrations',import.meta.url));
async function exercise(key,accounts){
  const dataDir=join(folder,key),db=new DatabaseService({dataDir,migrationsDir});db.open();
  const online=new OnlineService({dataDir,baseUrl:base,qaLinked:false});online.storeToken(tokenOf(key));
  const service=new TenantSyncService({database:db,online,product:{getEdition:()=>({edition:'construtora'})},documentsDir:()=>join(dataDir,'docs'),backup:{createSafetySnapshot:async()=>({folder:join(dataDir,'backup')})}});
  const browser=async(path,body)=>{const res=await fetch(base+path,{method:body?'POST':'GET',headers:{cookie:'obn_session=session-'+key,origin:base,'x-obn-project':'p-'+key,'content-type':'application/json'},body:body&&JSON.stringify(body)}),data=await res.json();assert.equal(res.status,200,path+' '+JSON.stringify(data));assert.equal(res.headers.get('x-content-type-options'),'nosniff');return data};
  const transport=(method,path,body)=>browser('/api/v1/web-premium/transport',{method,path,body,...(method==='GET'?{}:{requestId:'qa-'+Math.random().toString(36).slice(2)})});
  try{
    const company=db.save('empresas',{razao_social:'Construtora '+key}),work=db.save('obras',{empresa_id:company.id,nome:'Obra '+key});
    db.db.transaction(()=>{for(let i=0;i<accounts;i++)db.db.prepare("INSERT INTO contas(tipo,empresa_id,obra_id,descricao,competencia,vencimento,valor_centavos) VALUES('pagar',?,?,?,'2026-12','2026-12-20',?)").run(company.id,work.id,'Conta '+i,1000+i)})();
    assert.equal((await browser('/api/v1/web-premium/status')).startFrom,'desktop');
    const session=await online.session();assert.equal(session.webPremium?.authorized,true,JSON.stringify(session.webPremium));
    const result=await service.start();
    assert.equal(result.mode,'mirror');assert.equal(result.verification.ok,true,JSON.stringify(result.verification.tables));assert.ok(result.verification.records>=accounts);
    assert.equal((await browser('/api/v1/web-premium/status')).operationalReady,true);
    assert.equal((await transport('GET','/api/v1/contas')).length>0,true);
    await service.setMode('bidirectional');
    await transport('POST','/api/v1/fornecedores',{empresa_id:company.id,nome:'Criado na web'});
    await service.run();
    assert.equal(db.db.prepare("SELECT COUNT(*) n FROM fornecedores WHERE nome='Criado na web'").get().n,1);
    console.log('PASS servidor completo:',key,'—',result.verification.records,'registros levados, conferidos e editados nos dois lados');
  }finally{await service.stop();db.close()}
}
/** Obras: aparecem todas sozinhas; quem vê cada uma depende do acesso da pessoa. */
async function exerciseWorks(){
  const dataDir=join(folder,'obras'),db=new DatabaseService({dataDir,migrationsDir});db.open();
  const online=new OnlineService({dataDir,baseUrl:base,qaLinked:false});online.storeToken(tokenOf('obras'));
  online.writeConfig({tenant:{baseUrl:base,companyId:'c-obras'}});
  const sync=new SyncCoordinator({database:db,online});
  const mine=async key=>{const res=await fetch(base+'/api/projects/mine',{headers:{cookie:'obn_session=session-'+key}});return (await res.json()).projects?.map(p=>p.name).sort()};
  try{
    const company=db.save('empresas',{razao_social:'Construtora'});
    for(const nome of ['Obra Norte','Obra Sul','Obra Leste'])db.save('obras',{empresa_id:company.id,nome});
    await sync.run();await sync.run();
    assert.equal(sync.state().configured,true,sync.state().pauseReason);
    assert.deepEqual((await sync.listProjects()).localWorks.map(w=>w.bound),[true,true,true],JSON.stringify(sync.state().projectIssues));
    assert.deepEqual(await mine('obras'),['Obra Leste','Obra Norte','Obra Sul']);
    const {projects}=await online.membersCompany(),south=projects.find(p=>p.name==='Obra Sul');
    await online.memberSave({email:'encarregado@qa.test',role:'foreman',modules:['obra360'],channels:['mobile'],projectId:south.id});
    await online.memberWorks({email:'encarregado@qa.test',projectIds:[south.id],fromProjectId:south.id});
    assert.deepEqual(await mine('encarregado'),['Obra Sul']);
    await online.memberWorks({email:'encarregado@qa.test',projectIds:projects.map(p=>p.id)});
    assert.equal((await mine('encarregado')).length,3);
    console.log('PASS obras: todas no celular sem vincular; encarregado vê só as liberadas');
  }finally{await sync.stop();db.close()}
}
try{
  let ready=false;for(let i=0;i<90;i++){if(child.exitCode!==null)break;try{ready=(await fetch(base+'/api/auth/config',{signal:AbortSignal.timeout(2000)})).ok}catch{}if(ready)break;await sleep(1000)}
  assert.equal(ready,true,'servidor local não iniciou');
  await exercise('dono',50);await exercise('cliente',12000);await exerciseWorks();
}catch(error){console.error(logs.slice(-6000));throw error}
finally{child.kill('SIGTERM');await Promise.race([new Promise(done=>child.once('exit',done)),sleep(5000)]);if(child.exitCode===null)child.kill('SIGKILL');await rm(folder,{recursive:true,force:true})}
