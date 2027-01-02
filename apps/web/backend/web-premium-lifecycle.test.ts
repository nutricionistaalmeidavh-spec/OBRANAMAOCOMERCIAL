import {beforeEach,describe,expect,it,vi} from 'vitest';
// Do painel de licenças até a abertura da web, com SQL real: cliente novo e cliente que já usa o sistema.
const h=vi.hoisted(()=>{
  const {DatabaseSync}=(process as any).getBuiltinModule('node:sqlite');
  const state:any={sql:null,tenants:new Map(),seq:0,request:null};
  const statement=(sql:string,args:any[]=[]):any=>({bind:(...next:any[])=>statement(sql,next),run:async()=>{const r=state.sql.prepare(sql).run(...args);return{success:true,meta:{changes:Number(r.changes)}}},first:async()=>state.sql.prepare(sql).get(...args)??null,all:async()=>({results:state.sql.prepare(sql).all(...args)})});
  const DB={prepare:(sql:string)=>statement(sql),batch:async(list:any[])=>{state.sql.exec('BEGIN');try{const out=[];for(const item of list)out.push(await item.run());state.sql.exec('COMMIT');return out}catch(e){state.sql.exec('ROLLBACK');throw e}}};
  // Só o modo de cada empresa: o banco dela é testado no workerd (qa:premium:runtime).
  const PREMIUM_TENANTS={idFromName:(name:string)=>name,get:(name:string)=>({fetch:async(request:Request)=>{const path=new URL(request.url).pathname,body:any=await request.json();if(path==='/work-map')return Response.json(state.map);if(path==='/data'&&state.conflicts>0){state.conflicts--;return Response.json({code:'work_map_changed'},{status:409})}if(path==='/data')state.scope=body.scope;if(path==='/open-editing')state.tenants.set(name,{...state.tenants.get(name),mode:'bidirectional',canOpenEditing:false});if(path==='/start-web')state.tenants.set(name,{mode:'bidirectional',edition:body.edition});return new Response(JSON.stringify(state.tenants.get(name)||{mode:'desktop'}))}})};
  const env:any={OWNER_EMAIL:'dono@artisys.test',OWNER_COMPANY:'Obra na Mão',OWNER_PROJECT:'Operação',OWNER_CUSTOMER:'Obra na Mão',WEB_PREMIUM_PILOT_ENABLED:'true',DB,PREMIUM_TENANTS};
  const row=(id:string,json:string)=>({...JSON.parse(json),id});
  const put=(c:string,id:string,record:any)=>{const clean={...record};delete clean.id;state.sql.prepare('INSERT INTO kv_records VALUES(?,?,?,?,?) ON CONFLICT(collection,id) DO UPDATE SET record_json=excluded.record_json').run(c,id,JSON.stringify(clean),'2026','2026')};
  const db={list:async(c:string)=>({items:state.sql.prepare('SELECT id,record_json j FROM kv_records WHERE collection=?').all(c).map((x:any)=>row(x.id,x.j))}),get:async(c:string,ids:string[])=>ids.flatMap(id=>{const x=state.sql.prepare('SELECT record_json j FROM kv_records WHERE collection=? AND id=?').get(c,id);return x?[row(id,x.j)]:[]}),add:async(c:string,list:any[])=>list.map(item=>{const id='id'+(++state.seq);put(c,id,item);return id}),update:async(c:string,list:any[])=>{for(const x of list)put(c,x.id,x.record);return list.map(x=>x.id)},delete:async(c:string,ids:string[])=>{for(const id of ids)state.sql.prepare('DELETE FROM kv_records WHERE collection=? AND id=?').run(c,id);return true}};
  return{state,env,db,put,open:()=>{state.sql=new DatabaseSync(':memory:');state.tenants.clear();state.seq=0;state.sql.exec("CREATE TABLE kv_records(collection TEXT NOT NULL,id TEXT NOT NULL,record_json TEXT NOT NULL,created_at TEXT,updated_at TEXT,PRIMARY KEY(collection,id));CREATE TABLE license_audit(id TEXT PRIMARY KEY,license_id TEXT,action TEXT,source TEXT,actor_user_id TEXT,actor_email TEXT,order_id TEXT,previous_version INTEGER,next_version INTEGER,details_json TEXT,created_at TEXT)")}};
});
vi.mock('../cloudflare/sdk',()=>({db:h.db,runtimeEnv:()=>h.env,runtimeRequest:()=>h.state.request,
  json:(value:unknown,status=200)=>new Response(JSON.stringify(value),{status}),error:(message:string,status=400)=>new Response(JSON.stringify({error:message}),{status}),
  requireAuth:()=>async()=>undefined,withScopes:()=>async()=>undefined,requireAdminEmailAllowlist:()=>async()=>undefined,router:(routes:unknown)=>({routes}),storage:{write:vi.fn()},ai:{extract:vi.fn(),ocr:vi.fn()},recentErrorDiagnostics:vi.fn(async()=>[])}));
import {handler} from './index';
function safe(value:string){return value.replace(/[^a-zA-Z0-9_-]/g,'_')}
function hashKey(value:string){let h=2166136261;for(let i=0;i<value.length;i++){h^=value.charCodeAt(i);h=Math.imul(h,16777619)}return(h>>>0).toString(16)}
function accessTable(email:string){const normalized=email.trim().toLowerCase();return`access_${safe(normalized).slice(0,28)}_${hashKey(normalized)}`}
const owner={userId:'dono',email:'dono@artisys.test'};
async function call(route:string,user:any,body:any={},project='',params:any={}){
  h.state.request=new Request('https://obra.test/x',{headers:{'x-obn-project':project,origin:'https://obra.test'}});
  const list=(handler as any).routes[route];expect(list,route).toBeTruthy();
  const response:Response=await list.at(-1)({user,body,query:{},params});
  return{status:response.status,data:await response.json() as any};
}
const status=(user:any,project:string)=>call('GET /api/v1/web-premium/status',user,{},project);
const grant=(id:string,value:any)=>call('PUT /api/owner/companies/:id/web-access',owner,value,'',{id});
const company={plan:'manual',lifetime:true,modules:['finance','rh','obra360'],maxUsers:5,maxProjects:3,maxDevices:2};
async function claim(user:any){const done=await call('POST /api/bootstrap/claim',user,{companyName:'Cliente',projectName:'Obra 1'});expect(done.status,JSON.stringify(done.data)).toBeLessThan(300);const boot=await call('GET /api/bootstrap',user);expect(boot.status,JSON.stringify(boot.data)).toBe(200);return boot.data.project.id as string}
describe('web liberada pelo painel de licenças',()=>{
  beforeEach(()=>h.open());
  async function team(){
    h.state.sql.exec('CREATE TABLE auth_sessions(email TEXT)');
    const principal={userId:'pa',email:'principal@a.test'},admin={userId:'aa',email:'admin@a.test'};
    const made=await call('POST /api/owner/companies',owner,{...company,name:'Empresa A',adminEmail:principal.email,channels:['desktop','mobile'],webAccess:{enabled:true,expiresAt:null}});
    const companyId=made.data.company.id,north=await claim(principal);
    const [grant]=(await h.db.list(accessTable(principal.email))).items;
    const platform=(await h.db.list('platform_accesses')).items.find((m:any)=>m.email===principal.email);
    const ids=[north,'sul','centro'];
    h.put('platform_accesses',platform.id,{...platform,projectIds:ids});
    for(const [index,id] of ids.entries()){
      h.put('projects',id,{companyId,name:['Norte','Sul','Centro'][index],workSource:{sourceDeviceId:'ficticio',localWorkId:71+index}});
      if(index){
        h.put(accessTable(principal.email),id,{...grant,projectId:id,projectMemberId:id});
        h.put('members_'+id,id,{...grant,projectId:id});
      }
    }
    h.put('projects','outra',{companyId:'b',name:'Norte'});
    const read=async(project:string)=>{
      const member=(await h.db.list('members_'+safe(project))).items.find((m:any)=>m.email===admin.email);
      const access=(await h.db.list(accessTable(admin.email))).items.find((m:any)=>m.projectId===project);
      return {member,access};
    };
    const mobile=async(project:string,role='foreman',modules=['obra360'],employeeId?:string)=>{
      const response=await call('POST /api/members',principal,{email:admin.email,role,modules,channels:['mobile'],employeeId},project);
      expect(response.status,JSON.stringify(response.data)).toBe(200);
      const {member,access}=await read(project);
      expect(member).toMatchObject({projectId:project,role,modules,status:'active'});
      expect(access).toMatchObject({projectMemberId:member.id,role,modules,status:'active'});
      expect(response.data.member).toMatchObject({id:member.id,projectId:project,joinCode:member.joinCode});
      expect(member.joinCode).toBeTruthy();
      return member;
    };
    return {north,principal,admin,ids,mobile,read};
  }
  it('leitura por obra usa os canais web no servidor e acompanha as revogações',async()=>{
    const {north,admin,mobile,read}=await team();
    await mobile(north);
    await mobile('sul');
    await call('GET /api/bootstrap',admin,{},north);
    const {access}=await read(north),south=(await read('sul')).access;
    const id=access.companyId;
    h.state.map={projects:[{id:north,workId:11},{id:'sul',workId:22},{id:'centro',workId:null},{id:'outra',workId:33}],works:[11,22,33].map(id=>({id,active:true}))};
    h.state.tenants.set('company:'+id,{mode:'bidirectional'});
    const request=(method='GET')=>call('POST /api/v1/web-premium/transport',admin,{method,path:'/api/v1/obras',workScope:{mode:'company'}},north);
    expect((await request()).status).toBe(403);
    expect((await grant(id,{enabled:true,expiresAt:null,workWrite:true})).status).toBe(400);
    expect((await grant(id,{enabled:true,expiresAt:null,workRead:true})).status).toBe(200);
    expect((await request()).status).toBe(200);
    h.state.conflicts=1;
    expect((await request()).status).toBe(200);
    h.state.conflicts=2;
    expect((await request()).status).toBe(409);
    expect(h.state.conflicts).toBe(0);
    expect(h.state.scope.workScope.workIds.sort()).toEqual([11,22]);
    expect(h.state.scope.groups[0].permissions.core).toContain('view');
    expect((await status(admin,north)).data).toMatchObject({writeEnabled:false,pilotReadAllowed:true});
    expect((await request('POST')).status).toBe(403);
    expect((await grant(id,{enabled:true,expiresAt:null,workRead:true,workWrite:true})).status).toBe(200);
    h.state.tenants.set('company:'+id,{mode:'mirror'});
    expect((await request('POST')).status).toBe(403);
    h.state.tenants.set('company:'+id,{mode:'bidirectional'});
    expect((await status(admin,north)).data).toMatchObject({writeEnabled:true,pilotReadAllowed:true});
    expect((await request('POST')).status).toBe(200); // A autorização da operação ocorre no banco da empresa.
    h.put(accessTable(admin.email),south.id,{...south,status:'revoked'});
    for(const role of ['admin','employee']){
      h.put(accessTable(admin.email),access.id,{...access,role});
      expect((await request()).status).toBe(200);
      expect(h.state.scope.workScope).toEqual({mode:'works',workIds:[11]});
    }
    h.state.map.projects[0].workId=null;
    expect((await request()).status).toBe(403);
    h.state.map.projects[0].workId=11;
    h.put(accessTable(admin.email),access.id,{...access,status:'revoked'});
    expect((await request()).status).toBe(403);
  });
  it('celular inclui o encarregado na Sul e devolve o convite dessa obra',async()=>{
    const {north,mobile,read}=await team();
    await mobile(north);
    const before=await read(north);
    const south=await mobile('sul','foreman',['obra360','finance']);
    expect(south.joinCode).not.toBe(before.member.joinCode);
    expect(await read(north)).toEqual(before);
  });
  it('celular edita só a obra aberta quando há dois vínculos ativos',async()=>{
    const {north,mobile,read,principal,admin}=await team();
    await call('POST /api/members',principal,{email:admin.email,role:'foreman',projectIds:[north,'sul'],modules:['obra360'],channels:['mobile']},north);
    const before=await read(north);
    expect(before.member.status).toBe('active');
    await mobile('sul','foreman',['obra360','finance']);
    expect(await read(north)).toEqual(before);
  });
  it('celular mantém o cadastro de funcionário próprio de cada obra',async()=>{
    const {north,mobile,read}=await team();
    for(const project of [north,'sul'])h.put('project_meta_'+safe(project),'meta',{state:{employees:[{id:'p-'+project}]}});
    await mobile(north,'employee',['obra360'],'p-'+north);
    const before=await read(north);
    expect((await mobile('sul','employee',['obra360'],'p-sul')).employeeId).toBe('p-sul');
    expect(await read(north)).toEqual(before);
  });
  it('celular aplica a mudança de Admin nas obras administradas',async()=>{
    const {ids,mobile,read}=await team();
    await mobile('sul','admin');
    for(const id of ids)expect((await read(id)).member.role).toBe('admin');
    await mobile('sul');
    for(const id of ids)expect((await read(id)).access.role).toBe('foreman');
  });
  it('mantém o perfil anterior se quem edita não administra uma das obras do Admin',async()=>{
    const {north,principal,admin,mobile,read}=await team();
    await mobile(north,'admin');
    const before=await read(north);
    await h.db.delete(accessTable(principal.email),['centro']);
    const saved=await call('POST /api/members',principal,{email:admin.email,role:'foreman',modules:['obra360'],channels:['mobile']},north);
    expect(saved.status).toBe(409);
    expect(await read(north)).toEqual(before);
    expect((await read('centro')).access.role).toBe('admin');
  });
  it('celular reativa a Sul sem editar a Norte',async()=>{
    const {north,mobile,read,principal,admin}=await team();
    const previous=await mobile('sul');
    const saved=await call('POST /api/members',principal,{email:admin.email,role:'foreman',projectIds:[north],modules:['obra360'],channels:['mobile']},north);
    expect(saved.status).toBe(200);
    expect((await read('sul')).access.status).toBe('revoked');
    const before=await read(north);
    expect((await mobile('sul','foreman',['obra360','finance'])).id).toBe(previous.id);
    expect(await read(north)).toEqual(before);
  });
  it('equipe web em Norte, Sul e Centro com alteração e revogação em lote',async()=>{
    const {principal,admin,north,ids}=await team();
    const save=(role:string,projectIds:string[])=>call('POST /api/members',principal,{email:admin.email,role,projectIds,modules:['obra360'],channels:['mobile']},north);
    const links=async()=> (await h.db.list(accessTable(admin.email))).items.filter((m:any)=>m.status==='active');
    expect((await save('admin',['outra'])).status).toBe(409);
    h.state.sql.exec("CREATE TRIGGER interromper BEFORE INSERT ON kv_records WHEN new.collection='members_centro' BEGIN SELECT RAISE(ABORT,'teste'); END");
    expect((await save('admin',[north])).status).toBe(409);
    expect(await links()).toEqual([]);
    h.state.sql.exec('DROP TRIGGER interromper');
    const saved=await save('admin',[north]);
    expect(saved.status,JSON.stringify(saved.data)).toBe(200);
    expect((await links()).map((m:any)=>m.projectId).sort()).toEqual(ids.slice().sort());
    expect((await save('foreman',[north,'sul'])).status).toBe(200);
    expect((await links()).map((m:any)=>m.role)).toEqual(['foreman','foreman']);
    expect((await call('PUT /api/members/:id/status',principal,{status:'revoked'},north,{id:saved.data.member.id})).status).toBe(200);
    expect(await links()).toEqual([]);
  });
  it('cliente novo: nasce com a web, ativa sem canal de celular e começa pela web',async()=>{
    const made=await call('POST /api/owner/companies',owner,{...company,name:'Nova',adminEmail:'nova@c.test',channels:['desktop'],webAccess:{enabled:true,expiresAt:null}});
    expect(made.status,JSON.stringify(made.data)).toBe(201);expect(made.data.company.license.webAccessEffective).toBe(true);
    const user={userId:'u1',email:'nova@c.test'},project=await claim(user);
    expect((await status(user,project)).data).toMatchObject({authorized:true,pilotReadAllowed:true,operationalReady:false,startFrom:'web'});
    expect((await call('GET /api/v1/web-premium/settings',user,{},project)).status).toBe(200);
    expect((await call('GET /api/members',user,{},project)).status).toBe(200);
    expect((await call('POST /api/v1/web-premium/start',user,{edition:'x'},project)).status).toBe(400);
    expect((await call('POST /api/v1/web-premium/start',user,{edition:'construtora'},project)).status).toBe(200);
    expect((await status(user,project)).data).toMatchObject({operationalReady:true,writeEnabled:true,edition:'construtora'});
  });
  it('cliente atual: nada muda até liberar; depois a web parte do Desktop dele',async()=>{
    // Formato antigo real: empresa sem principalEmail e licença sem companyId.
    h.put('companies','c-old',{name:'Antiga',createdBy:'u2',licenseId:'l-old'});h.put('projects','p-old',{companyId:'c-old',name:'Obra'});
    h.put('licenses','l-old',{email:'antiga@c.test',code:'X',status:'active',channels:['desktop','mobile'],modules:['finance','rh','obra360'],plan:'manual',version:3,claimedBy:'u2'});
    const user={userId:'u2',email:'antiga@c.test'};
    h.put(accessTable(user.email),'m1',{companyId:'c-old',projectId:'p-old',email:user.email,role:'admin',userId:'u2',status:'active',modules:['finance','rh','obra360'],channels:['desktop','mobile']});
    h.put('devices','d1',{companyId:'c-old',status:'active',name:'PC'});
    expect((await call('GET /api/bootstrap',user)).status).toBe(200);
    expect((await status(user,'p-old')).data).toMatchObject({authorized:false,operationalReady:false});
    expect((await call('POST /api/v1/web-premium/start',user,{edition:'construtora'},'p-old')).status).toBe(403);
    const before=(await h.db.get('licenses',['l-old']))[0];
    const on=await grant('c-old',{enabled:true,expiresAt:null});expect(on.status,JSON.stringify(on.data)).toBe(200);expect(on.data.company.license.webAccessEffective).toBe(true);
    const after=(await h.db.get('licenses',['l-old']))[0];
    for(const key of ['channels','modules','plan','status','email','claimedBy'])expect(after[key]).toEqual(before[key]);
    expect((await status(user,'p-old')).data).toMatchObject({authorized:true,pilotReadAllowed:true,startFrom:'desktop'});
    expect((await call('POST /api/v1/web-premium/start',user,{edition:'construtora'},'p-old')).status).toBe(409);
    // Editar a licença no painel não derruba a web; desligar bloqueia na hora.
    await call('PUT /api/owner/companies/:id',owner,{plan:'anual',modules:['finance'],channels:['desktop']},'',{id:'c-old'});
    expect((await status(user,'p-old')).data.authorized).toBe(true);
    await grant('c-old',{enabled:false});
    expect((await status(user,'p-old')).data.authorized).toBe(false);
    expect((await call('POST /api/v1/web-premium/transport',user,{},'p-old')).status).toBe(403);
    expect(h.state.sql.prepare("SELECT COUNT(*) n FROM license_audit WHERE action='web_access_updated'").get().n).toBe(2);
  });
  it('empresa do próprio dono: aparece à parte e a web liga e desliga sem licença',async()=>{
    h.put('companies','c-own',{name:'MH',licenseId:'owner',principalEmail:owner.email,createdBy:'dono'});h.put('companies','c-op',{name:'Obra na Mão',createdBy:'dono'});
    h.put('platform_access_email_'+hashKey(owner.email),'ref',{accessId:'pa'});
    h.put('projects','p-own',{companyId:'c-own',name:'Obra'});h.put('platform_accesses','pa',{email:owner.email,platformRole:'superadmin',status:'active',companyIds:['c-own','c-op'],projectIds:['p-own'],systems:{}});
    h.put(accessTable(owner.email),'m',{companyId:'c-own',projectId:'p-own',email:owner.email,role:'admin',userId:'dono',modules:['finance'],channels:['desktop','mobile']});
    const list=await call('GET /api/owner/companies',owner);
    expect(list.data.ownCompanies.map((item:any)=>[item.name,item.webAccessEffective])).toEqual([['MH',false],['Obra na Mão',false]]);
    expect(list.data.companies).toEqual([]);
    expect((await status(owner,'p-own')).data).toMatchObject({authorized:false});
    const on=await grant('c-own',{enabled:true,expiresAt:null});expect(on.status,JSON.stringify(on.data)).toBe(200);expect(on.data.company.webAccessEffective).toBe(true);
    expect((await call('GET /api/owner/companies/:id',owner,{},'',{id:'c-op'})).data.company.webAccessEffective).toBe(false);
    expect((await status(owner,'p-own')).data).toMatchObject({authorized:true,pilotReadAllowed:true});
    await grant('c-own',{enabled:false});expect((await status(owner,'p-own')).data.authorized).toBe(false);
    expect(h.state.sql.prepare("SELECT COUNT(*) n FROM license_audit WHERE license_id='owner'").get().n).toBe(2);
  });
  it('empresa em consulta: só o administrador principal abre a edição, e fica registrado',async()=>{
    const make=async(name:string,email:string)=>{const made=await call('POST /api/owner/companies',owner,{...company,name,adminEmail:email,channels:['desktop','mobile'],webAccess:{enabled:true,expiresAt:null}});const user={userId:'u-'+name,email},project=await claim(user);h.state.tenants.set('company:'+made.data.company.id,{mode:'mirror',canOpenEditing:true,edition:'construtora'});return{id:made.data.company.id,user,project}};
    const a=await make('A','a@c.test'),b=await make('B','b@c.test'),route='POST /api/v1/web-premium/open-editing';
    h.put(accessTable('g@c.test'),'mg',{companyId:a.id,projectId:a.project,email:'g@c.test',role:'admin',userId:'g',status:'active',modules:['finance'],channels:['desktop','mobile']});
    h.put('platform_accesses','pg',{email:'g@c.test',platformRole:'customer',status:'active',companyIds:[a.id],projectIds:[a.project],systems:{}});h.put('platform_access_email_'+hashKey('g@c.test'),'rg',{accessId:'pg'});
    expect((await status(a.user,a.project)).data).toMatchObject({writeEnabled:false,canOpenEditing:true});
    expect((await call(route,{userId:'g',email:'g@c.test'},{},a.project)).status).toBe(403);
    expect((await call(route,b.user,{},a.project)).status).toBe(403);
    expect((await status(a.user,a.project)).data.writeEnabled).toBe(false);
    expect((await call(route,a.user,{},a.project)).status).toBe(200);
    expect((await status(a.user,a.project)).data).toMatchObject({writeEnabled:true,canOpenEditing:false});
    expect((await status(b.user,b.project)).data).toMatchObject({writeEnabled:false,canOpenEditing:true});
    expect(h.state.sql.prepare("SELECT COUNT(*) n FROM kv_records WHERE collection LIKE 'audit%' AND json_extract(record_json,'$.action')='web_editing_opened'").get().n).toBeGreaterThan(0);
  });
  it('segundo Admin: abre a web pronta com as permissões dele; cópias, edição e envio continuam com o principal',async()=>{
    const made=await call('POST /api/owner/companies',owner,{...company,name:'S',modules:['finance','rh','obra360','documents'],adminEmail:'s@c.test',channels:['desktop','mobile'],webAccess:{enabled:true,expiresAt:null}}),id=made.data.company.id;
    const principal={userId:'us',email:'s@c.test'},project=await claim(principal),admin={userId:'u-adm',email:'adm@c.test'};
    const saved=await call('POST /api/members',principal,{email:admin.email,role:'admin',modules:['finance','obra360','documents'],channels:['mobile']},project);
    expect(saved.status,JSON.stringify(saved.data)).toBeLessThan(300);
    expect((await call('GET /api/bootstrap',admin,{},project)).status).toBe(200);
    const transport=(user:any)=>call('POST /api/v1/web-premium/transport',user,{method:'GET',path:'/api/v1/obras',workScope:{mode:'works',workIds:[999]}},project);
    const links=()=>call('POST /api/v1/web-premium/work-links',admin,{action:'list'},project);
    expect((await links()).status).toBe(200);
    for(const action of ['confirm','unlink']){
      const saved=await call('POST /api/v1/web-premium/work-links',admin,{action,projectId:project,workId:57,source:'qa',created:'a',epoch:'b'},project);
      expect(saved.status).toBe(200);
    }
    const audit=(await h.db.list('audit_'+safe(project))).items.filter((row:any)=>row.action.startsWith('work_link_'));
    expect(audit).toEqual(expect.arrayContaining([
      expect.objectContaining({action:'work_link_confirmed',actorUserId:admin.userId,projectId:project,details:{projectId:project,previousWorkId:null,newWorkId:57}}),
      expect.objectContaining({action:'work_link_removed',actorUserId:admin.userId,projectId:project,details:{projectId:project,previousWorkId:57,newWorkId:null}})
    ]));
    // Antes de os dados chegarem, só o principal vê o convite para começar.
    expect((await status(admin,project)).data).toMatchObject({pilotReadAllowed:false,principal:false});expect((await status(admin,project)).data.startFrom).toBeUndefined();
    h.state.tenants.set('company:'+id,{mode:'mirror',canOpenEditing:true,edition:'construtora'});
    expect((await status(admin,project)).data).toMatchObject({pilotReadAllowed:true,operationalReady:true,canOpenEditing:false,principal:false});
    expect((await status(principal,project)).data).toMatchObject({pilotReadAllowed:true,canOpenEditing:true,principal:true});
    expect((await transport(admin)).status).toBe(200);
    expect(h.state.scope).toMatchObject({role:'admin',principal:false,companyAdmin:true,actorId:'web:u-adm',actorName:'adm@c.test',workScope:{mode:'company'}});
    expect(h.state.scope.permissions.finance).toContain('approve');expect(h.state.scope.permissions.rh).toEqual([]);expect(h.state.scope.permissions.documents).toContain('view');
    for(const [route,body] of [['POST /api/v1/web-premium/open-editing',{}],['POST /api/v1/web-premium/start',{edition:'construtora'}],['POST /api/v1/web-premium/provision',{}],['GET /api/v1/web-premium/health',{}],['POST /api/v1/web-premium/backup',{}],['GET /api/v1/web-premium/backups',{}],['POST /api/v1/web-premium/restore',{backupId:'x'.repeat(24)}],['POST /api/v1/web-premium/restore-check',{backupId:'x'.repeat(24)}]] as const)expect((await call(route,admin,body,project)).status,route).toBe(403);
    // Uma obra em que ele não é Admin fecha a web: ela mostra a empresa inteira.
    h.put('projects','p-2',{companyId:id,name:'Obra 2'});
    expect((await transport(admin)).status).toBe(403);expect((await status(admin,project)).data.pilotReadAllowed).toBe(false);expect((await transport(principal)).status).toBe(200);
    h.put(accessTable(admin.email),'m-2',{companyId:id,projectId:'p-2',email:admin.email,role:'employee',status:'active'});expect((await transport(admin)).status).toBe(403);
    h.put(accessTable(admin.email),'m-2',{companyId:id,projectId:'p-2',email:admin.email,role:'admin',status:'active'});expect((await transport(admin)).status).toBe(200);
    // "Web / celular" desmarcado, acesso revogado e web desligada fecham na hora.
    const own=(await h.db.list(accessTable(admin.email))).items.find((m:any)=>m.projectId===project)!;
    h.put(accessTable(admin.email),own.id,{...own,channels:['desktop']});expect((await transport(admin)).status).toBe(403);
    h.put(accessTable(admin.email),own.id,{...own,role:'foreman'});expect((await transport(admin)).status).toBe(403);
    h.put(accessTable(admin.email),own.id,{...own,status:'revoked'});expect((await transport(admin)).status).toBe(403);expect((await links()).status).toBe(403);
    h.put(accessTable(admin.email),own.id,own);expect((await transport(admin)).status).toBe(200);
    await grant(id,{enabled:false});expect((await transport(admin)).status).toBe(403);
  });
  it('sem liberar, a empresa nova fica sem web; outra pessoa não consegue liberar',async()=>{
    const made=await call('POST /api/owner/companies',owner,{...company,name:'B',adminEmail:'b@c.test',channels:['desktop','mobile']});
    expect(made.data.company.license.webAccessEffective).toBe(false);
    await expect(call('PUT /api/owner/companies/:id/web-access',{userId:'x',email:'b@c.test'},{enabled:true,expiresAt:null},'',{id:made.data.company.id})).rejects.toThrow(/exclusiva/);
  });
});
