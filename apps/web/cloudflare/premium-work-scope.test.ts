import {TABLE_FIELDS} from '../../lan-server/src/repository-core.mjs';
import {workGroups} from '../backend/premium-work-access';
import {expect,it} from 'vitest';
const {DatabaseSync}=(process as any).getBuiltinModule('node:sqlite');
import {nodeSqlitePort} from '../../../packages/domain-core/sqlite-port.mjs';
import {companyAccess,dispatchClass,operationClass,validScope} from './premium-work-scope.mjs';
import {reconcileWorks,recordSyncDevice} from './premium-work-links.mjs';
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
it('identifica pela origem e não por nome, preserva renomeação e invalida exclusão e troca de dispositivo',()=>{
  const {db,port,ids}=fixture();
  expect(ids()).toEqual([null,null,null]);
  recordSyncDevice(port,'device-a','client-b');
  expect(ids()).toEqual([null,null,null]);
  recordSyncDevice(port,'device-a','client-a');
  expect(ids()).toEqual([5,7,null]);
  db.exec("UPDATE obras SET nome='Sul' WHERE id=5; UPDATE obras SET deleted_at=1 WHERE id=7");
  expect(ids()).toEqual([5,null,null]);
  recordSyncDevice(port,'device-b','client-a');
  expect(ids()).toEqual([null,null,null]);
  db.close();
});
it('confirma uma única vez por projeto e obra e invalida o vínculo após restauração',()=>{
  const {db,read,ids,port}=fixture();
  const {projects,epoch}=read();
  const change={projectId:'p2',workId:9,epoch,created:'c',source:projects[2].source};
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
  const grant={...actor,role:'foreman',projectId:'n',modules:['obra360'],permissions:{operation:['view']},status:'active'};
  const links=['n','s','c','outra'].map((projectId,i)=>({projectId,workId:i+10,active:i!==2}));
  const grants=[grant,{...grant,projectId:'s'},{...grant,projectId:'c'},{...grant,projectId:'outra',companyId:'b'}];
  expect(workGroups(actor,grants,links).map(g=>g.workScope.workIds)).toEqual([[10,11]]);
  grants[1].permissions={operation:['edit']};
  expect(workGroups(actor,grants,links).map(g=>g.workScope.workIds)).toEqual([[10],[11]]);
  grants[0].status='revoked';
  expect(workGroups(actor,grants,links).map(g=>g.workScope.workIds)).toEqual([[11]]);
  expect(workGroups(actor,grants,[])).toEqual([]);
});
