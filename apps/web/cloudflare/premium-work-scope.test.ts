import {PremiumTenant} from './premium-tenant';
import {webPermissions} from '../backend/member-permissions';
import {TABLE_FIELDS} from '../../lan-server/src/repository-core.mjs';
import {workGroups} from '../backend/premium-work-access';
import {expect,it,vi} from 'vitest';
const {DatabaseSync}=(process as any).getBuiltinModule('node:sqlite');
import {nodeSqlitePort} from '../../../packages/domain-core/sqlite-port.mjs';
import {companyAccess,dispatchClass,operationClass,validScope} from './premium-work-scope.mjs';
import {reconcileWorks,recordSyncDevice,refreshVerifiedLinks} from './premium-work-links.mjs';
import {premiumOperationCatalog,premiumCrudCatalog} from './premium-operation-service.mjs';
import {premiumReadCatalog} from './premium-read-service.mjs';
import {sheetTables} from './premium-sheet-service.mjs';

const admin={role:'admin',companyAdmin:true,workScope:{mode:'company'}};
it('recusa escopo ausente, ambíguo e vazio e mantém o acesso restrito fechado',()=>{
  for(const workScope of [undefined,null,{},[],{mode:'company',workIds:[1]},...[[],[0],[-1],[1,1],['2'],[1.5]].map(workIds=>({mode:'works',workIds}))]){
    expect(validScope(workScope)).toBe(false);
    expect(companyAccess({...admin,workScope})).toBe(false);
  }
  expect(companyAccess(admin)).toBe(true);
  expect(companyAccess({...admin,companyAdmin:false,principal:true})).toBe(true);
  expect(companyAccess({...admin,workScope:{mode:'works',workIds:[71,88]}})).toBe(false);
  for(const role of ['employee','foreman','admin'])expect(companyAccess({...admin,role,companyAdmin:false})).toBe(false);
});
it('toda operação publicada exige classe antes de chegar ao serviço',()=>{
  const routes=[...premiumOperationCatalog(),...premiumReadCatalog().map((p:string)=>'GET '+p),
    ...[...premiumCrudCatalog(),...Object.keys(TABLE_FIELDS),...Object.values(sheetTables)].map(t=>'GET /api/v1/'+t),
    ...['POST procurement/receive-many','POST import/registries','POST import/universal/commit','POST import/universal/preview',
      'POST documents/upload','POST documents/admission-batch','GET documents/pending-files','POST documents/4/signed',
      'DELETE documents/1','GET files/4/content','POST files/4/recover','POST finance/accounts/4/payment',
      'GET finance/accounts/4/payments','POST finance/accounts/4/payments/reverse','PATCH finance/bank-accounts/4',
      'GET received-notes/2','PUT received-notes/2','POST received-notes/2/attach','GET received-notes/2/history'].map(r=>r.replace(' ',' /api/v1/'))];
  for(const route of routes){
    const [method,path]=route.split(' ');
    expect(['work','via-parent','employee','shared-read','company-only'],route).toContain(dispatchClass(admin,{method,path}));
    expect(dispatchClass({...admin,workScope:{mode:'works',workIds:[5]}},{method,path}),route).toBeNull();
  }
  expect(operationClass({method:'GET',path:'/api/v1/nova'})).toBeNull();
});
function fixture(){
  const db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE tenant_sync_meta(singleton,uid,seq,info);
    INSERT INTO tenant_sync_meta VALUES(1,'a',1,'{"client":"client-a"}');
    CREATE TABLE tenant_sync_origin(client,tbl,local_key,variant,key);
    INSERT INTO tenant_sync_origin VALUES('client-a','obras','71',0,'5'),('client-b','obras','71',0,'7'),('client-a','obras','72',0,'7');
    CREATE TABLE obras(id INTEGER PRIMARY KEY,nome,created_at,status,deleted_at);
    INSERT INTO obras VALUES(5,'Norte','a','ativa',NULL),(7,'Sul','b','ativa',NULL),(9,'Centro','c','ativa',NULL);`);
  const projects=['Norte','Sul','Centro'].map((name,i)=>({id:'p'+i,name,workSource:i===2?null:{sourceDeviceId:'device-a',localWorkId:71+i}}));
  const port=nodeSqlitePort(db);
  const read=(change?:any)=>reconcileWorks(port,projects,change);
  const ids=()=>read().projects.map((p:any)=>p.workId);
  return {db,port,projects,read,ids};
}
it('identifica pela origem e não por nome, preserva renomeação e preserva troca de dispositivo e invalida exclusão',()=>{
  const {db,port,ids}=fixture();
  expect(ids()).toEqual([null,null,null]);
  recordSyncDevice(port,'device-a','client-b');
  expect(ids()).toEqual([null,null,null]);
  recordSyncDevice(port,'device-a','client-a');
  expect(ids()).toEqual([5,7,null]);
  db.exec("UPDATE obras SET nome='Sul' WHERE id=5; UPDATE obras SET deleted_at=1 WHERE id=7");
  expect(ids()).toEqual([5,null,null]);
  recordSyncDevice(port,'device-b','client-a');
  db.exec("UPDATE obras SET deleted_at=NULL WHERE id=7");
  expect(ids()).toEqual([5,null,null]);
  db.exec("UPDATE tenant_sync_meta SET info=json_set(info,'$.restoredAt','agora')");
  expect(ids()).toEqual([null,null,null]);
  db.close();
});
it('confirma uma única vez por projeto e obra e invalida o vínculo após restauração',()=>{
  const {db,read,ids,port}=fixture();
  const {projects,epoch}=read();
  const change={action:'confirm',projectId:'p2',workId:9,epoch,created:'c',source:projects[2].source};
  read(change);
  expect(ids()).toEqual([null,null,9]);
  expect(()=>read({...change,projectId:'p1',source:projects[1].source})).toThrow();
  expect(()=>read({...change,workId:5,created:'a'})).toThrow();
  expect(()=>read({...change,projectId:'outra-empresa'})).toThrow();
  db.exec("UPDATE tenant_sync_meta SET info=json_set(info,'$.restoredAt','agora')");
  recordSyncDevice(port,'device-a','client-a');
  expect(ids()).toEqual([null,null,null]);
  expect(()=>read(change)).toThrow();
  db.close();
});
it('separa perfis por obra e descarta vínculos revogados, inativos e de outra empresa',()=>{
  const actor={userId:'u',companyId:'a',principal:false,companyAdmin:false};
  const grant={...actor,role:'foreman',projectId:'n',modules:['obra360'],effectivePermissions:{operation:['view']},status:'active'};
  const links=['n','s','c','outra'].map((projectId,i)=>({projectId,workId:i+10,active:i!==2}));
  const grants=[grant,{...grant,projectId:'s'},{...grant,projectId:'c'},{...grant,projectId:'outra',companyId:'b'}];
  expect(workGroups(actor,grants,links).map(g=>g.workScope.workIds)).toEqual([[10,11]]);
  grants[1].effectivePermissions={operation:['edit']};
  expect(workGroups(actor,grants,links).map(g=>g.workScope.workIds)).toEqual([[10],[11]]);
  grants[0].status='revoked';
  expect(workGroups(actor,grants,links).map(g=>g.workScope.workIds)).toEqual([[11]]);
  expect(workGroups(actor,grants,[])).toEqual([]);
});
it.each([true,false])('desfaz e troca vínculo sem retorno automático (origem comprovada %s)',async automatic=>{
  const {db,port,read,ids,projects}=fixture();
  if(automatic)recordSyncDevice(port,'device-a','client-a');
  const view=read(),change={action:'confirm',projectId:'p0',workId:5,source:view.projects[0].source,created:'a',epoch:view.epoch};
  if(!automatic)read(change);
  const unlink={...change,action:'unlink'};
  for(const key of ['source','created','epoch'])expect(()=>read({...unlink,[key]:'antigo'})).toThrow();
  expect(()=>read({...unlink,workId:9,created:'c'})).toThrow();
  read(unlink);
  expect(ids()[0]).toBeNull();
  const dbOnline={prepare:()=>({bind:()=>({all:async()=>({results:projects.map(p=>({id:p.id,record_json:JSON.stringify(p)}))})})})};
  await refreshVerifiedLinks(port,dbOnline,'a','device-a','client-a');
  expect(ids()[0]).toBeNull();
  read({...change,workId:9,created:'c'});
  expect(ids()[0]).toBe(9);
  db.close();
});
it('adia a conferência de vínculos se o D1 falhar e recupera na leitura',async()=>{
  const {db,port,ids}=fixture();
  const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
  try{
    db.exec("CREATE TABLE premium_tenant(singleton,company_id); INSERT INTO premium_tenant VALUES(1,'a')");
    const DB={prepare(query:string){
      if(query.includes("collection='projects'"))throw Error('D1');
      return {bind:()=>({first:async()=>({record_json:JSON.stringify({webAccess:{enabled:true,expiresAt:null}})})})};
    }};
    const tenant=new PremiumTenant({storage:{getAlarm:async()=>1}},{DB,FILES:{},WEB_PREMIUM_PILOT_ENABLED:'true'} as any);
    Object.assign(tenant,{schemaReady:true,port:()=>port});
    const response=await tenant.fetch(new Request('https://premium.internal/sync',{method:'POST',body:JSON.stringify({
      companyId:'a',deviceId:'device-a',input:{op:'verified',client:'client-a',seq:1}
    })}));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({seq:1,verifiedAt:expect.any(String)});
    expect(warn).toHaveBeenCalledWith(expect.any(String),{stage:'projects'});
    expect(ids()).toEqual([5,7,null]);
  }finally{warn.mockRestore();db.close()}
});
it('usa o e-mail conferido para convite pendente e só agrupa permissões efetivas',()=>{
  const actor={userId:'u',email:'qa@a.test',companyId:'a',principal:false,companyAdmin:false};
  const modules=['obra360'];
  const matrix=webPermissions({role:'admin',modules});
  const base={...actor,role:'admin',modules,effectivePermissions:matrix,projectId:'n'};
  const grants=[base,{...base,projectId:'s',userId:undefined,email:'QA@a.test'},{...base,projectId:'c',userId:'outro'}];
  const links=['n','s','c'].map((projectId,i)=>({projectId,workId:i+1,active:true}));
  const groups=workGroups(actor,grants,links);
  expect(groups[0].workScope.workIds).toEqual([1,2]);
  expect(groups[0].permissions.rh).toEqual([]);
  expect(groups[0].permissions.core).toContain('view');
  expect(workGroups(actor,grants,[...links,{...links[0],workId:0}])[0].workScope.workIds).toEqual([1,2]);
  expect(workGroups(actor,grants,[...links,{...links[2],workId:1}])[0].workScope.workIds).toEqual([2]);
  expect(workGroups(actor,[base,{...grants[1],email:'x@a.test'}],links)[0].workScope.workIds).toEqual([1]);
});
it('cadastros comuns são de leitura e as alterações ficam com a empresa',()=>{
  for(const name of ['clientes','fornecedores','categorias_financeiras','materiais_estoque','material_fornecedor_equivalencias','procurement/materials','procurement/material-aliases']){
    const path='/api/v1/'+name;
    expect(operationClass({path,method:'GET'})).toBe('shared-read');
    expect(operationClass({path,method:'POST'})).toBe('company-only');
    if(!name.includes('/'))for(const method of ['PUT','DELETE'])expect(operationClass({path:path+'/1',method})).toBe('company-only');
  }
});
it('responde 409 para mapa antigo e registra falha interna sem dados da empresa',async()=>{
  const {db,port}=fixture();
  const log=vi.spyOn(console,'error').mockImplementation(()=>{});
  try{
    db.exec(`CREATE TABLE premium_tenant(singleton,company_id); INSERT INTO premium_tenant VALUES(1,'a');
      UPDATE tenant_sync_meta SET info=json_set(info,'$.mode','bidirectional')`);
    let failed=false;
    const DB={prepare:()=>({bind:()=>({
      first:async()=>({record_json:JSON.stringify({webAccess:{enabled:true,expiresAt:null,workRead:true}})}),
      all:async()=>{if(failed)throw Error('dado privado');return {results:[]}}
    })})};
    const tenant=new PremiumTenant({storage:{}},{DB,WEB_PREMIUM_PILOT_ENABLED:'true'} as any);
    Object.assign(tenant,{schemaReady:true,port:()=>port});
    const send=()=>tenant.fetch(new Request('https://premium.internal/data',{method:'POST',body:JSON.stringify({
      companyId:'a',scope:{workScope:{mode:'works',workIds:[5]},map:{}},input:{method:'GET',path:'/api/v1/obras'}
    })}));
    expect((await send()).status).toBe(409);
    failed=true;
    const response=await send();
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('dado privado');
    expect(log.mock.calls).toEqual([['[premium] Falha interna na leitura por obra.']]);
  }finally{log.mockRestore();db.close()}
});
