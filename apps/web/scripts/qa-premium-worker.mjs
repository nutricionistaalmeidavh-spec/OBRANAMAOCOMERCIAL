// Servidor de produção completo (cloudflare/worker.ts) no workerd: login do computador e do navegador,
// rotas reais e Durable Object. Cobre o caminho que o Desktop do cliente percorre em "Levar os dados para a web".
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
import {pbkdf2Sync,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdtemp,rm,mkdir,writeFile,copyFile} from 'node:fs/promises';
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
await mkdir(join(folder,'assets'));await writeFile(join(folder,'assets','index.html'),'qa');await copyFile('public/_headers',join(folder,'assets','_headers'));
const wrangler=['node_modules/wrangler/bin/wrangler.js'],config=['--config','wrangler.ci.jsonc'],env={...process.env,CI:'1',WRANGLER_SEND_METRICS:'false'};
const run=args=>{const out=spawnSync(process.execPath,[...wrangler,...args],{env,encoding:'utf8'});assert.equal(out.status,0,(out.stdout+out.stderr).slice(-3000))};
const put=[],qaSalt=randomBytes(16);
const record=(collection,id,value)=>put.push(`INSERT INTO kv_records(collection,id,record_json,created_at,updated_at) VALUES('${collection}','${id}','${JSON.stringify(value).replaceAll("'","''")}','2026','2026');`);
function seed(key,email,company){
  const token=tokenOf(key),userId='user-'+key,member={companyId:'c-'+key,projectId:'p-'+key,email,role:'admin',userId,status:'active',modules:['finance','operation','rh','obra360','rdo'],channels:['desktop','mobile']};
  record('companies','c-'+key,{name:'Empresa '+key,principalEmail:email,createdBy:userId,...company});
  record('projects','p-'+key,{companyId:'c-'+key,name:'Obra '+key,...(key==='dono'?{workSource:{sourceDeviceId:'d-'+key,localWorkId:1}}:{})});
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
record('licenses','l-cliente',{email:CLIENT,code:'X',status:'active',companyId:'c-cliente',claimedBy:'user-cliente',plan:'manual',version:1,modules:['finance','operation','rh','obra360'],channels:['desktop','mobile'],webAccess:{...web,workRead:true,workWrite:true}});
seed('obras','obras@qa.test',{licenseId:'l-obras'});
record('licenses','l-obras',{email:'obras@qa.test',code:'Y',status:'active',companyId:'c-obras',claimedBy:'user-obras',plan:'manual',version:1,modules:['finance','operation','rh','obra360','rdo'],channels:['desktop','mobile'],maxProjects:5,maxUsers:10});
record('members_p-obras','m-obras',{companyId:'c-obras',projectId:'p-obras',email:'obras@qa.test',role:'admin',userId:'user-obras',status:'active',modules:['finance','operation','rh','obra360','rdo'],channels:['desktop','mobile']});
put.push(`INSERT INTO auth_sessions(id,user_id,email,name,expires_at,created_at) VALUES('session-encarregado','user-enc','encarregado@qa.test','QA','2099-01-01T00:00:00.000Z','2026');`);
// Identidade: duas empresas independentes, e dois e-mails diferentes que caem na mesma posição do índice.
const LONG='administrador.financeiro@qa-construtora.test',SAME_INDEX='administrador.financeiro_qa-tbjwpraa@invasor.test';
assert.equal(accessTable(LONG),accessTable(SAME_INDEX));
for(const [key,email] of [['norte','norte@qa.test'],['sul','sul@qa.test'],['longa',LONG]]){
  seed(key,email,{licenseId:'l-'+key});
  record('licenses','l-'+key,{email,code:'CODE'+key.toUpperCase(),status:'active',companyId:'c-'+key,claimedBy:'user-'+key,plan:'manual',version:1,modules:['finance','rh','obra360','rdo'],channels:['desktop','mobile'],maxProjects:5,maxUsers:10});
}
put.push(`INSERT INTO auth_sessions(id,user_id,email,name,expires_at,created_at) VALUES('session-outro','google-outro','${SAME_INDEX}','QA','2099-01-01T00:00:00.000Z','2026');`);
// Senha criada antes do alcance por empresa: a tabela ainda não tem a coluna nova.
put.push('CREATE TABLE password_credentials(email TEXT PRIMARY KEY,algorithm TEXT NOT NULL,salt TEXT NOT NULL,password_hash TEXT NOT NULL,iterations INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);');
seed('antiga','antiga@qa.test',{licenseId:'l-antiga'});
record('licenses','l-antiga',{email:'antiga@qa.test',code:'CODEANTIGA',status:'active',companyId:'c-antiga',claimedBy:'pwd:antiga',plan:'manual',version:1,modules:['obra360','rdo'],channels:['desktop','mobile']});
put.push(`INSERT INTO password_credentials VALUES('antiga@qa.test','PBKDF2-SHA256','${qaSalt.toString('base64url')}','${pbkdf2Sync('senha-antiga-9',qaSalt,100000,32,'sha256').toString('base64url')}',100000,'2026','2026');`);
record('licenses','l-novo',{email:'novo@qa.test',code:'CODENOVO1234',status:'active',plan:'manual',version:1,modules:['obra360','rdo'],channels:['mobile']});
record('license_email_'+safe('novo@qa.test')+'_'+hashKey('novo@qa.test'),'ref-novo',{licenseId:'l-novo'});
record('licenses','l-fixa',{email:'fixa@qa.test',code:'RESERVED',status:'active',plan:'manual',version:1,modules:['obra360'],channels:['mobile']});
record('license_email_'+safe('fixa@qa.test')+'_'+hashKey('fixa@qa.test'),'ref-fixa',{licenseId:'l-fixa'});
// Outro administrador da mesma empresa: entra no portal, mas não é o principal.
record(accessTable('gerente@qa.test'),'m-gerente',{companyId:'c-cliente',projectId:'p-cliente',email:'gerente@qa.test',role:'admin',userId:'user-gerente',status:'active',modules:['finance','operation','rh','obra360'],channels:['desktop','mobile']});
record('platform_accesses','pa-gerente',{email:'gerente@qa.test',platformRole:'customer',status:'active',companyIds:['c-cliente'],projectIds:['p-cliente'],systems:{obra360:{enabled:true}}});
record('platform_access_email_'+hashKey('gerente@qa.test'),'ref-gerente',{accessId:'pa-gerente'});
put.push(`INSERT INTO auth_sessions(id,user_id,email,name,expires_at,created_at) VALUES('session-gerente','user-gerente','gerente@qa.test','QA','2099-01-01T00:00:00.000Z','2026');`);
record(accessTable('leitura@qa.test'),'m-leitura',{companyId:'c-cliente',projectId:'p-cliente',email:'leitura@qa.test',role:'foreman',userId:'user-leitura',status:'active',modules:['finance','operation','rh','obra360'],channels:['mobile']});
record('platform_accesses','pa-leitura',{email:'leitura@qa.test',platformRole:'customer',status:'active',companyIds:['c-cliente'],projectIds:['p-cliente'],systems:{obra360:{enabled:true}}});
record('platform_access_email_'+hashKey('leitura@qa.test'),'ref-leitura',{accessId:'pa-leitura'});
put.push(`INSERT INTO auth_sessions(id,user_id,email,name,expires_at,created_at) VALUES('session-leitura','user-leitura','leitura@qa.test','QA','2099-01-01T00:00:00.000Z','2026');`);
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
    const company=db.save('empresas',{razao_social:'Construtora '+key}),work=db.save('obras',{empresa_id:company.id,nome:'Obra '+key,status:'ativa'});
    db.db.transaction(()=>{for(let i=0;i<accounts;i++)db.db.prepare("INSERT INTO contas(tipo,empresa_id,obra_id,descricao,competencia,vencimento,valor_centavos) VALUES('pagar',?,?,?,'2026-12','2026-12-20',?)").run(company.id,work.id,'Conta '+i,1000+i)})();
    assert.equal((await browser('/api/v1/web-premium/status')).startFrom,'desktop');
    const session=await online.session();assert.equal(session.webPremium?.authorized,true,JSON.stringify(session.webPremium));
    const result=await service.start();
    assert.equal(result.mode,'bidirectional');assert.equal(result.verification.ok,true,JSON.stringify(result.verification.tables));assert.ok(result.verification.records>=accounts);
    assert.equal((await browser('/api/v1/web-premium/status')).operationalReady,true);
    const read=async(method,path,body)=>fetch(base+'/api/v1/web-premium/transport',{method:'POST',headers:{cookie:'obn_session=session-leitura',origin:base,'x-obn-project':'p-cliente','content-type':'application/json'},body:JSON.stringify({method,path:'/api/v1/'+path,body,requestId:'qa-'+Math.random().toString(36).slice(2)})});
    const links=body=>browser('/api/v1/web-premium/work-links',body);
    const {projects,works,epoch}=await links({action:'list'});
    assert.equal(projects.length,1);
    assert.equal(works.length,1);
    assert.equal(projects[0].workId,key==='dono'?works[0].id:null);
    if(key==='cliente'){
      await links({action:'confirm',projectId:projects[0].id,source:projects[0].source,workId:works[0].id,created:works[0].created,epoch});
      assert.equal((await links({action:'list'})).projects[0].workId,works[0].id);

      const other=await transport('POST','/api/v1/obras',{empresa_id:company.id,nome:'Centro',status:'ativa'});
      assert.ok(other.id);
      assert.equal((await read('GET','obras/'+other.id)).status,404);
      const invalid=await read('POST','tarefas_obra',{obra_id:work.id,titulo:' '});
      assert.equal(invalid.status,400);
      assert.deepEqual(await invalid.json(),{code:'rejected',error:'Informe o título da tarefa.'});
      const saved=await read('POST','tarefas_obra',{obra_id:work.id,titulo:'Registro de teste'});
      assert.equal(saved.status,200,await saved.clone().text());
      assert.equal((await read('POST','tarefas_obra',{obra_id:other.id,titulo:'Teste'})).status,403);
      const res=await read('GET','obras');
      assert.equal(res.status,200,await res.clone().text());
      assert.deepEqual((await res.json()).map(w=>w.id),[work.id]);
      assert.equal((await read('POST','obras')).status,403);
      assert.deepEqual((await (await read('GET','empresas')).json()).map(e=>e.id),[company.id]);
    }
    const choice={projectId:projects[0].id,source:projects[0].source,workId:works[0].id,created:works[0].created,epoch};
    await links({...choice,action:'unlink'});
    assert.equal((await links({action:'list'})).projects[0].workId,null);
    assert.equal((await transport('GET','/api/v1/contas')).length>0,true);
    await transport('POST','/api/v1/fornecedores',{empresa_id:company.id,nome:'Criado na web'});
    await service.run();
    if(key==='cliente')assert.equal(db.db.prepare("SELECT COUNT(*) n FROM tarefas_obra WHERE titulo='Registro de teste'").get().n,1);
    assert.equal(db.db.prepare("SELECT COUNT(*) n FROM fornecedores WHERE nome='Criado na web'").get().n,1);
    assert.equal((await links({action:'list'})).projects[0].workId,null);
    await links({...choice,action:'confirm'});
    assert.equal((await links({action:'list'})).projects[0].workId,works[0].id);
    // Empresa parada em consulta: só o administrador principal dela libera, pelo navegador.
    await service.setMode('mirror');
    const status=()=>browser('/api/v1/web-premium/status'),open=async(session,project='p-'+key,origin=base)=>(await fetch(base+'/api/v1/web-premium/open-editing',{method:'POST',headers:{...(session?{cookie:'obn_session=session-'+session}:{}),origin,'x-obn-project':project,'content-type':'application/json'},body:'{}'})).status;
    let now=await status();assert.deepEqual([now.writeEnabled,now.canOpenEditing],[false,true]);
    assert.equal(await open(null),401);assert.equal(await open(key,'p-'+key,'https://outro.test'),403);
    for(const other of ['gerente','encarregado','norte',key==='dono'?'cliente':'dono'])assert.equal(await open(other),403,other);
    now=await status();assert.equal(now.writeEnabled,false,'recusas não mudam nada');
    if(key==='cliente'){
      assert.equal(await open(key),200);now=await status();assert.deepEqual([now.writeEnabled,now.canOpenEditing],[true,false]);
      await transport('POST','/api/v1/fornecedores',{empresa_id:company.id,nome:'Depois de liberar pela web'});
      assert.equal((await service.run()).mode,'bidirectional');
      assert.equal(db.db.prepare("SELECT COUNT(*) n FROM fornecedores WHERE nome='Depois de liberar pela web'").get().n,1);
      const task=(await (await read('GET','tarefas_obra')).json()).find(item=>item.titulo==='Registro de teste');
      db.db.prepare("UPDATE tarefas_obra SET titulo='Edição local' WHERE titulo='Registro de teste'").run();
      const edited=await read('PUT','tarefas_obra/'+task.id,{expectedRevision:task.revision,data:{titulo:'Edição pela equipe'}});
      assert.equal(edited.status,200,await edited.clone().text());
      const stale=await read('PUT','tarefas_obra/'+task.id,{expectedRevision:task.revision,data:{titulo:'Outra edição'}});
      assert.equal(stale.status,409);
      assert.equal((await stale.json()).code,'revision_conflict');
      await service.run();
      assert.ok(service.state().conflicts.some(item=>item.table==='tarefas_obra'&&item.kind==='edit'));
      const owner=await fetch(base+'/api/v1/web-premium/status',{headers:{cookie:'obn_session=session-dono','x-obn-project':'p-dono'}}).then(res=>res.json());
      assert.deepEqual([owner.mode,owner.writeEnabled],['mirror',false],'a outra empresa continua em consulta');
    }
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
/** Cada pessoa só abre as empresas em que o acesso é dela, por Google, senha de convite ou código de licença. */
async function exerciseIdentity(){
  let visitor=0;
  const call=async(path,session,body,{project,method,address}={})=>{
    const res=await fetch(base+path,{method:method||(body?'POST':'GET'),headers:{origin:base,'content-type':'application/json','cf-connecting-ip':address||'10.1.0.'+(++visitor),...(session?{cookie:'obn_session='+session}:{}),...(project?{'x-obn-project':project}:{})},body:body&&JSON.stringify(body)});
    return{status:res.status,session:/obn_session=([^;]+)/.exec(res.headers.get('set-cookie')||'')?.[1],body:await res.json().catch(()=>({}))};
  };
  const companies=async session=>((await call('/api/projects/mine',session)).body.projects||[]).map(p=>p.company).sort();
  const invite=async(key,email)=>(await call('/api/members','session-'+key,{email,role:'foreman',modules:['obra360'],channels:['mobile']},{project:'p-'+key})).body.member;
  const first=(email,code,password)=>call('/api/auth/password/first-access',null,{email,code,password});
  const enter=async(email,password)=>(await call('/api/auth/password/login',null,{email,password})).session;

  const legacy=await enter('antiga@qa.test','senha-antiga-9');assert.equal((await call('/api/bootstrap',legacy)).body.role,'admin');
  assert.deepEqual(await companies(legacy),['Empresa antiga']);

  // Convidar alguém que já administra outra empresa não abre a empresa dessa pessoa.
  const member=await invite('norte','sul@qa.test'),guest=await first('sul@qa.test',member.joinCode,'senha-convite-1');
  assert.equal(guest.status,200);assert.deepEqual(await companies(guest.session),['Empresa norte']);
  const boot=await call('/api/bootstrap',guest.session,null,{project:'p-sul'});
  assert.equal(boot.body.company.name,'Empresa norte');assert.equal(boot.body.platformAccess.companyIds.includes('c-sul'),false);
  assert.equal((await call('/api/platform/me',guest.session)).body.access.companyIds.includes('c-sul'),false);
  assert.equal((await call('/api/members/'+member.id+'/status','session-norte',{status:'revoked'},{project:'p-norte',method:'PUT'})).status,200);
  assert.deepEqual(await companies(guest.session),[]);assert.equal((await call('/api/bootstrap',guest.session)).body.needsClaim,true);
  assert.equal((await call('/api/members',guest.session)).status,403);assert.deepEqual(await companies('session-sul'),['Empresa sul']);
  assert.equal((await call('/api/bootstrap','session-sul')).body.role,'admin');

  // E-mail diferente na mesma posição do índice não alcança a conta de ninguém.
  assert.deepEqual(await companies('session-outro'),[]);assert.equal((await call('/api/bootstrap','session-outro')).body.needsClaim,true);
  assert.equal((await call('/api/platform/me','session-outro')).status,403);assert.deepEqual(await companies('session-longa'),['Empresa longa']);

  // Uso normal: a segunda empresa entra com o código dela e a senha que a pessoa já tem.
  const north=await invite('norte','equipe@qa.test');const joined=await first('equipe@qa.test',north.joinCode,'senha-equipe-1');assert.equal(joined.status,200);assert.equal((await call('/api/bootstrap',joined.session)).body.role,'foreman');
  let team=await enter('equipe@qa.test','senha-equipe-1');assert.equal((await call('/api/bootstrap',team)).body.role,'foreman');
  const south=await invite('sul','equipe@qa.test');assert.deepEqual(await companies(team),['Empresa norte']);
  assert.equal((await first('equipe@qa.test',south.joinCode,'outra-senha-9')).status,409);
  assert.equal((await first('equipe@qa.test',south.joinCode,'senha-equipe-1')).status,200);
  team=await enter('equipe@qa.test','senha-equipe-1');assert.deepEqual(await companies(team),['Empresa norte','Empresa sul']);

  // Dez erros travam a conta mesmo trocando de endereço, sem afetar outras contas nem o aparelho de onde a pessoa já entrou.
  const from=(address,password,email='equipe@qa.test')=>call('/api/auth/password/login',null,{email,password},{address});
  assert.ok((await from('10.9.0.1','senha-equipe-1')).session);
  for(let i=0;i<10;i++)assert.equal((await from('10.8.0.'+(i+1),'errada-'+i)).status,401);
  const locked=await from('10.8.1.1','senha-equipe-1');assert.equal(locked.status,429);assert.match(locked.body.error,/15 minutos/);
  assert.equal((await from('10.8.1.2','senha-errada','ninguem@qa.test')).body.error,'E-mail ou senha inválidos.');
  const known=await from('10.9.0.1','senha-equipe-1');assert.equal(known.status,200);

  // Trocar a senha desconecta os outros aparelhos; perder a última obra desconecta a pessoa.
  assert.equal((await call('/api/auth/password/change',known.session,{currentPassword:'senha-equipe-1',newPassword:'senha-equipe-2'},{address:'10.9.0.1'})).status,200);
  assert.equal((await call('/api/auth/me',known.session)).status,200);assert.equal((await call('/api/auth/me',team)).status,401);
  const leave=(key,id)=>call('/api/members/'+id+'/status','session-'+key,{status:'revoked'},{project:'p-'+key,method:'PUT'});
  assert.equal((await leave('norte',north.id)).status,200);assert.equal((await call('/api/auth/me',known.session)).status,200);assert.deepEqual(await companies(known.session),['Empresa sul']);
  assert.equal((await leave('sul',south.id)).status,200);assert.equal((await call('/api/auth/me',known.session)).status,401);

  // Quem recebe o código da licença no próprio e-mail assume a conta, mesmo que um convite tenha chegado antes.
  const early=await invite('norte','novo@qa.test'),old=await first('novo@qa.test',early.joinCode,'senha-antiga-1');assert.equal(old.status,200);
  const owner=await first('novo@qa.test','CODENOVO1234','senha-dona-1');assert.equal(owner.status,200);
  assert.equal((await call('/api/auth/me',old.session)).status,401);assert.equal(await enter('novo@qa.test','senha-antiga-1'),undefined);
  assert.ok(await enter('novo@qa.test','senha-dona-1'));

  // Marcador interno não ativa licença; contas da Central não usam senha de convite.
  assert.equal((await first('fixa@qa.test','RESERVED','senha-qualquer-1')).status,401);
  const central=await invite('norte',OWNER);assert.equal((await first(OWNER,central.joinCode,'senha-qualquer-1')).status,403);
  const page=await fetch(base+'/index.html',{redirect:'manual'}).then(res=>res.status===307?fetch(base+'/'):res);
  assert.match(page.headers.get('content-security-policy')||'',/frame-ancestors 'self'/);assert.equal(page.headers.get('x-frame-options'),'SAMEORIGIN');
  console.log('PASS identidade: cada acesso abre só as próprias empresas');
}
try{
  let ready=false;for(let i=0;i<90;i++){if(child.exitCode!==null)break;try{ready=(await fetch(base+'/api/auth/config',{signal:AbortSignal.timeout(2000)})).ok}catch{}if(ready)break;await sleep(1000)}
  assert.equal(ready,true,'servidor local não iniciou');
  await exercise('dono',50);await exercise('cliente',12000);await exerciseWorks();await exerciseIdentity();
}catch(error){console.error(logs.slice(-6000));throw error}
finally{child.kill('SIGTERM');await Promise.race([new Promise(done=>child.once('exit',done)),sleep(5000)]);if(child.exitCode===null)child.kill('SIGKILL');await rm(folder,{recursive:true,force:true})}
