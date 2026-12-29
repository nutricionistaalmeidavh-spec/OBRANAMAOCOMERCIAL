import { auth, api } from './cloudflare-client';
import { renderManagementDashboard, managementHtml } from './mobile-dashboard';
import { snapshotFreshness } from './summary-freshness';
import './styles.css';
import { createFieldSync, describeConflicts, partialSnapshot, syncScope } from './field-sync';
import { fieldAccess, type FieldRole } from './field-role-access';
import { initFieldVoice } from './field-voice-ui';
import { APP_VERSION, PROJECT_STATE_VERSION } from '../shared/version';
import { registerFieldLifecycle } from './field-lifecycle-client';
import { mountFieldProjectSwitch } from './field-project-switch';

type Role = 'admin' | 'foreman' | 'employee';
type Bootstrap = {
  projectCount?: number;
  needsClaim: boolean;
  authorized?: boolean;
  isOwner?: boolean;
  license?: { modules?:string[]; channels?:string[]; status?:string; expiresAt?:string } | null;
  role?: Role;
  membership?: { projectId:string; companyId:string; employeeId?:string; email?:string; modules?:string[]; channels?:string[]; permissions?:unknown };
  access?: { modules:string[]; channels:string[]; status:string; expiresAt?:string };
  project?: { id?:string; name?:string; customer?:string };
  company?: { id?:string; name?:string };
  projectInitialized?: boolean;
  user?: { userId:string; email?:string; name?:string };
};
type Member = { id:string; email:string; name?:string; role:Role; employeeId?:string; userId?:string; joinCode?:string; modules?:string[]; channels?:string[] };
type Task = { id:string; date:string; service:string; floor:number; startTime:string; note?:string; source:string };
type ProjectState = Record<string, unknown> & { employees?: Array<Record<string, unknown>> };
type ApiLike = typeof api;
type AuthLike = typeof auth;

declare global {
  interface Window {
    appClient: { auth: AuthLike; api: ApiLike };
    multiuserContext?: { role:Role; bootstrap:Bootstrap; projectState?:ProjectState; online:boolean; pendingSync?:number; lastSyncedAt?:string };
    multiuserSync?: (state:ProjectState)=>Promise<void>;
    multiuserAttendance?: (employeeId:string,status:string)=>Promise<{day:Record<string,unknown>;employee:Record<string,unknown>}>;
    multiuserInjectAdminSettings?: ()=>void;
    multiuserOpenUsers?: ()=>void;
    multiuserReloadProject?: ()=>Promise<ProjectState>;
    multiuserLoadDay?: (date:string)=>Promise<Record<string,unknown>|null>;
    multiuserRefreshReceipts?: ()=>Promise<Record<string,unknown>>;
    mobileRdoReceipts?: Record<string,any>;
    mobileRdoCatalog?: {schemaVersion:number;workId:number;version:string;employees?:Array<{id:string;name:string}>;locations?:Array<{id:number;nome:string;nivel:number}>;places?:Array<{id:number;nome:string;floor:number}>;counts?:Record<string,number>;materials:Array<any>;fronts:Array<any>;services:Array<any>}|null;
    mobileRdoUploadPhoto?: (data:{date:string;mimeType:string;data:string;clientId?:string})=>Promise<any>;
    mobileRdoViewPhoto?: (id:string)=>Promise<any>;
    mobileRdoDeletePhoto?: (date:string,id:string)=>Promise<any>;
    multiuserRefreshCatalog?: ()=>Promise<any>;
    mobileBridgeUpdate?: (payload:Record<string,unknown>)=>Promise<any>;
    mobileResolveConflict?: (conflictId:string,resolution:'accept_desktop'|'keep_mobile')=>Promise<any>;
    mobileReadOnlySummary?: any;
    mobileSyncConflicts?: any[];
    mobileManagementHtml?: (summary:any,access:any)=>string;
    mobileSummaryFreshness?: typeof snapshotFreshness;
    obraDesktopBridge?: (route:string,payload?:Record<string,unknown>)=>Promise<{ok:boolean;data?:any;error?:string}>;
    fieldLifecycle?: {register(handlers:{screen?:()=>void;sheet?:()=>void}):()=>void;refresh():void;refreshSheet():void;counts():{screen:number;sheet:number}};
  }
}

window.appClient={auth,api};
window.mobileSummaryFreshness=snapshotFreshness;
const desktopBridgeRoutes=new Set(['/api/desktop/start','/api/desktop/status','/api/desktop/session','/api/desktop/sync/pull','/api/desktop/sync/push','/api/desktop/mobile-summary/publish','/api/desktop/finance-reference/publish','/api/desktop/sync/conflicts','/api/desktop/sync/conflicts/resolve']);
window.obraDesktopBridge=async(route,payload={})=>{if(!desktopBridgeRoutes.has(route))return{ok:false,error:'Rota Desktop não autorizada.'};try{const result=await api.post(route,payload);return{ok:true,data:result.data}}catch(e){const x=e as {response?:{data?:{error?:string;message?:string}};message?:string};return{ok:false,error:x.response?.data?.error||x.response?.data?.message||x.message||'Não foi possível comunicar com o Obra na Mão Online.'}}};
let activeBootstrap:Bootstrap|undefined;
let roleLifecycleUnsubscribe:(()=>void)|null=null;
const root=()=>document.getElementById('content') as HTMLElement;
const nav=()=>document.querySelector('.nav') as HTMLElement;
const roleLabel=(r:Role)=>r==='admin'?'Admin':r==='foreman'?'Encarregado':'Funcionário';
const serviceLabel=(s:string)=>({corte:'Corte',fixacao:'Fixação',chumbamento:'Chumbamento',afaq:'AF/AQ',esgoto:'Esgoto aéreo',dreno:'Dreno'} as Record<string,string>)[s]||s;
const floorLabel=(n:number)=>n===0?'Térreo':n===-1?'Subsolo 1':n===-2?'Subsolo 2':`${n}º`;
const dateBR=(v:string)=>{const [y,m,d]=v.split('-');return `${d}/${m}/${y}`};
const localISODate=()=>{const d=new Date(),z=d.getTimezoneOffset();return new Date(d.getTime()-z*60000).toISOString().slice(0,10)};
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] as string));
const DB='obra-na-mao-comercial';
type AppMode='auto'|'obra'|'gestao';
const routeMode=():AppMode=>location.hash.startsWith('#gestao')?'gestao':location.hash.startsWith('#obra')?'obra':'auto';
function setProjectIdentity(b?:Bootstrap){const title=document.querySelector('.top h1') as HTMLElement|null;if(title)title.textContent=b?.project?.name||'Obra';document.title=b?.project?.name?`Obra360 · ${b.project.name} · Obra na Mão`:'Obra360 · Obra na Mão'}

function openDb():Promise<IDBDatabase>{return new Promise((ok,no)=>{const r=indexedDB.open(DB,2);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('kv'))r.result.createObjectStore('kv');if(!r.result.objectStoreNames.contains('rdo_photo_queue'))r.result.createObjectStore('rdo_photo_queue')};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}
async function readLocalState():Promise<ProjectState|null>{try{const db=await openDb(),tx=db.transaction('kv','readonly'),r=tx.objectStore('kv').get('state');return await new Promise((ok,no)=>{r.onsuccess=()=>ok((r.result as ProjectState)||null);r.onerror=()=>no(r.error)})}catch{return null}}
async function writeLocalState(value:ProjectState){try{const db=await openDb(),tx=db.transaction('kv','readwrite');tx.objectStore('kv').put(structuredClone(value),'state')}catch{localStorage.setItem(DB,JSON.stringify(value))}}

function seedState(b?:Bootstrap):ProjectState{
  const services=['corte','fixacao','chumbamento','afaq','esgoto','dreno'];
  const labels:Record<string,string>={corte:'Corte',fixacao:'Fixação',chumbamento:'Chumbamento',afaq:'AF/AQ',esgoto:'Esgoto aéreo',dreno:'Dreno'};
  const employees:Array<Record<string,unknown>>=[];

  const floors=[0,1].map(number=>({number,stages:services.map(service=>({service,label:labels[service],status:'not_started',targetDate:null,checklist:[]}))}));
  const firstDay=localISODate(),day={date:firstDay,presentCount:0,absentCount:0,attendance:{},assignments:[],events:[],note:'',plans:[],sessions:[]};
  return{version:PROJECT_STATE_VERSION,project:{name:b?.project?.name||'Nova obra',customer:b?.project?.customer||'',startFloor:0,targetFloor:1},settings:{defaultWorkStart:'07:30',marginalEfficiency:.7,averageWeeklyAbsences:2,unassignedCompensationDays:3,attendanceTimesheetMode:'disabled'},employees,floors,days:{[firstDay]:day},checklistTemplates:{},issues:[],history:[]};
}

function setHeader(role?:Role,online=true,syncState:'idle'|'syncing'|'pending'='idle'){const indicator=document.querySelector('.local') as HTMLElement|null;if(!indicator)return;if(!role){indicator.innerHTML='<i></i> Login';return}const status=syncState==='syncing'?'Salvando':(!online||syncState==='pending')?'Pendente':'Sincronizado';indicator.innerHTML=`<i></i>${roleLabel(role)} · ${status}`;indicator.classList.toggle('sync-pending',status==='Pendente');indicator.classList.toggle('sync-saving',status==='Salvando');indicator.setAttribute('role','button');indicator.tabIndex=0;indicator.onclick=()=>openAccount(role,online);indicator.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openAccount(role,online)}}}
function openOwnerPortal(){location.hash='#owner';location.reload()}function openAccount(role:Role,online:boolean){const dlg=document.getElementById('sheet') as HTMLDialogElement,owner=activeBootstrap?.isOwner===true;(dlg.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>Minha conta</h2><div class="meta">${roleLabel(role)} · ${online?'sincronizado':'modo local'} · v${APP_VERSION}</div></div><button class="close">×</button></div>${owner?'<button id="ownerPortalBtn" class="btn" style="width:100%;margin-top:14px">Central Artisys · Empresas clientes</button><div class="meta">Libere clientes, planos, módulos, links e computadores autorizados.</div>':''}<button id="signOutBtn" class="linkbtn" style="width:100%;margin-top:14px">Sair da conta</button></div>`, document.dispatchEvent(new CustomEvent('field:sheet-rendered')));dlg.showModal();dlg.querySelector('.close')?.addEventListener('click',()=>dlg.close());dlg.querySelector('#ownerPortalBtn')?.addEventListener('click',openOwnerPortal);dlg.querySelector('#signOutBtn')?.addEventListener('click',async()=>{await signOutCurrent();location.reload()})}
function messageCard(title:string,text:string){return `<div class="card"><strong>${esc(title)}</strong><p class="meta">${esc(text)}</p></div>`}
const PHONE_SESSION='obn-edu-session';
const phoneToken=()=>localStorage.getItem(PHONE_SESSION)||'';
const phoneMode=()=>!auth.isSignedIn()&&!!phoneToken();
async function fieldProject(since?:number){const extra=since?{since}:{};return phoneMode()?api.post('/api/phone/project',{token:phoneToken(),date:localISODate(),...extra}):api.get('/api/project',{date:localISODate(),...extra})}
async function fieldRdoReceipts(){return phoneMode()?api.post('/api/phone/field/rdo/receipts',{token:phoneToken()}):api.get('/api/field/rdo/receipts')}
async function fieldRdoCatalog(page=0,version?:string){const params={page:String(page),...(version?{version}:{})};return phoneMode()?api.post('/api/phone/field/rdo/catalog',{token:phoneToken(),...params}):api.get('/api/field/rdo/catalog',params)}
async function fieldRdoPhotoUpload(value:{date:string;mimeType:string;data:string;clientId?:string}){return phoneMode()?api.post('/api/phone/field/rdo/photos/upload',{token:phoneToken(),...value}):api.post('/api/field/rdo/photos/upload',value)}
async function fieldRdoPhotoView(id:string){return phoneMode()?api.post('/api/phone/field/rdo/photos/view',{token:phoneToken(),id}):api.get('/api/field/rdo/photos',{id})}
async function fieldRdoPhotoDelete(date:string,id:string){return phoneMode()?api.post('/api/phone/field/rdo/photos/delete',{token:phoneToken(),date,id}):api.post('/api/field/rdo/photos/delete',{date,id})}
async function fieldAttendance(employeeId:string,status:string){return phoneMode()?api.post('/api/phone/attendance',{token:phoneToken(),date:localISODate(),employeeId,status}):api.post('/api/attendance',{date:localISODate(),employeeId,status})}
async function fieldBridgeUpdate(payload:Record<string,unknown>){return phoneMode()?api.post('/api/phone/mobile/bridge/update',{token:phoneToken(),...payload}):api.post('/api/mobile/bridge/update',payload)}
async function signOutCurrent(){fieldSync?.dispose();fieldSync=undefined;roleLifecycleUnsubscribe?.();roleLifecycleUnsubscribe=null;window.clearTimeout(syncTimer);localStorage.removeItem(PHONE_SESSION);if(auth.isSignedIn())await auth.signOut()}

function renderLogin(){document.body.classList.remove('field-shell-active');nav().style.display='none';setHeader();(root().innerHTML=`<section class="auth-page"><div class="auth-card"><small>Obra na Mão · Campo</small><h2>Gestão da obra em equipe</h2><p>Entre para acessar a obra conforme seu perfil: Admin, Encarregado ou Funcionário.</p><button id="loginBtn" class="btn auth-btn">Entrar</button><p class="meta">Se esta for sua primeira conta, você poderá criar a empresa e a obra e migrar os dados que já estão neste aparelho.</p></div></section>`, document.dispatchEvent(new CustomEvent('field:rendered')));document.getElementById('loginBtn')?.addEventListener('click',signIn)}
async function signIn(){try{await auth.signIn({scope:'openid email profile offline_access'});await start()}catch(e){const code=(e as {code?:string}).code;const txt=code==='popup_blocked'?'Permita pop-ups para fazer login.':code==='popup_closed'?'Login cancelado.':'Não foi possível entrar.';showStandalone(txt)}}async function mountDesktopAuth(){nav().style.display='none';setHeader();const raw=location.hash.slice('#desktop-auth='.length),pair=raw.split('&')[0].split('.'),requestId=pair[0]||'',secret=pair.slice(1).join('.')||'';if(!requestId||!secret){(root().innerHTML=messageCard('Vínculo inválido','Abra novamente o login pelo Obra na Mão Desktop.'), document.dispatchEvent(new CustomEvent('field:rendered')));return}if(!auth.isSignedIn()){(root().innerHTML='<section class="auth-page"><div class="auth-card"><small>Obra na Mão Desktop</small><h2>Autorizar este computador</h2><p>Entre com a mesma conta Google autorizada na sua licença.</p><button id="desktopLoginBtn" class="btn auth-btn">Continuar com Google</button></div></section>', document.dispatchEvent(new CustomEvent('field:rendered')));document.getElementById('desktopLoginBtn')?.addEventListener('click',async()=>{try{await auth.signIn({scope:'openid email profile offline_access'});await mountDesktopAuth()}catch(e){showStandalone(apiError(e))}});return}try{const result=(await api.post('/api/desktop/approve',{requestId,secret})).data as {device?:{name?:string}};(root().innerHTML=`<section class="auth-page"><div class="auth-card"><small>Obra na Mão Desktop</small><h2>Computador autorizado</h2><p>${esc(result.device?.name||'Este computador')} foi vinculado à sua conta. Você já pode voltar ao aplicativo.</p><div class="card notice"><b>✓</b><div><strong>Autorização concluída</strong><div class="meta">Nenhuma senha Google é armazenada no Desktop.</div></div></div></div></section>`, document.dispatchEvent(new CustomEvent('field:rendered')))}catch(e){(root().innerHTML=`<section class="auth-page"><div class="auth-card"><h2>Não foi possível autorizar</h2><p>${esc(apiError(e))}</p><button id="desktopRetry" class="btn">Tentar novamente</button></div></section>`, document.dispatchEvent(new CustomEvent('field:rendered')));document.getElementById('desktopRetry')?.addEventListener('click',()=>void mountDesktopAuth())}}
function showStandalone(text:string){let el=document.getElementById('toast');if(!el){el=document.createElement('div');el.id='toast';el.className='toast';document.body.appendChild(el)}el.textContent=text;el.classList.add('show');setTimeout(()=>el?.classList.remove('show'),2600)}

async function fetchBootstrap():Promise<Bootstrap>{return phoneMode()?(await api.post('/api/phone/bootstrap',{token:phoneToken()})).data as Bootstrap:(await api.get('/api/bootstrap')).data as Bootstrap}
function renderClaim(b:Bootstrap){
  nav().style.display='none';setHeader();
  const canCreate=b.authorized===true;
  root().innerHTML=`<section class="auth-page"><div class="auth-card auth-card-wide"><small>Primeiro acesso</small><h2>Como você deseja começar?</h2><p>Escolha o caminho correspondente ao acesso que você recebeu. Convite de colaborador e ativação comercial são autorizações diferentes.</p>
    <div class="first-access-choice-grid">
      <div class="card first-access-choice">
        <strong>Ativar uma nova empresa</strong>
        <p class="meta">Use exclusivamente o código de ativação recebido na compra. Esse código pode ativar a licença e iniciar uma nova operação.</p>
        <div class="form"><label>Código recebido na compra<input id="licenseCode" maxlength="12" autocomplete="one-time-code" placeholder="Código de ativação"></label></div>
        <button id="activateCompanyBtn" class="btn auth-btn">Ativar código da compra</button>
        ${canCreate?`<div class="auth-divider"><span>licença autorizada</span></div><h3>Cadastrar minha operação</h3><p class="meta">Módulos liberados: ${esc((b.license?.modules||[]).filter(m=>m!=='universidade').join(' · ')||'licença completa')}.</p><div class="form"><label>Empresa<input id="companyName" placeholder="Sua empresa"></label><label>Obra<input id="projectName" placeholder="Primeira obra"></label><label>Cliente<input id="customerName" placeholder="Cliente da obra"></label></div><button id="claimBtn" class="linkbtn auth-btn">Criar empresa e obra</button>`:''}
      </div>
      <div class="card first-access-choice">
        <strong>Entrar em uma empresa existente</strong>
        <p class="meta">Use o Código de convite enviado pelo administrador. Este convite não ativa uma nova licença; ele adiciona sua conta à empresa existente com o perfil e os canais definidos pelo Admin.</p>
        <div class="form"><label>Código de convite<input id="memberCode" maxlength="8" autocomplete="one-time-code" placeholder="Código enviado pelo administrador"></label></div>
        <button id="joinExistingBtn" class="btn auth-btn">Ativar meu acesso</button>
      </div>
    </div>
  </div></section>`;
  document.dispatchEvent(new CustomEvent('field:rendered'));

  document.getElementById('activateCompanyBtn')?.addEventListener('click',async()=>{
    const code=(document.getElementById('licenseCode') as HTMLInputElement).value.trim().toUpperCase();
    if(!code)return showStandalone('Informe o código recebido na compra.');
    try{await api.post('/api/license/claim',{code});await start()}catch(e){showStandalone(apiError(e))}
  });

  document.getElementById('joinExistingBtn')?.addEventListener('click',async()=>{
    const code=(document.getElementById('memberCode') as HTMLInputElement).value.trim().toUpperCase();
    if(!code)return showStandalone('Informe o código de convite.');
    try{await api.post('/api/access/claim',{code});await start()}catch(e){showStandalone(apiError(e))}
  });

  document.getElementById('claimBtn')?.addEventListener('click',async()=>{
    const companyName=(document.getElementById('companyName') as HTMLInputElement).value.trim(),
      projectName=(document.getElementById('projectName') as HTMLInputElement).value.trim(),
      customer=(document.getElementById('customerName') as HTMLInputElement).value.trim();
    if(!companyName||!projectName)return showStandalone('Informe empresa e obra.');
    try{await api.post('/api/bootstrap/claim',{companyName,projectName,customer});await start()}catch(e){showStandalone(apiError(e))}
  });
}
function apiError(e:unknown){const x=e as {response?:{data?:{error?:string;message?:string}};message?:string};return x.response?.data?.error||x.response?.data?.message||x.message||'Não foi possível concluir a operação.'}

/** Data kept on this device that is worth bringing into a new shared obra (the local copy may belong to another obra). */
function localMigrationSummary(local:ProjectState|null){
  if(!local)return null;
  const employees=Array.isArray(local.employees)?local.employees.length:0;
  const days=Object.values((local.days||{}) as Record<string,Record<string,unknown>>).filter(day=>(Array.isArray(day?.sessions)&&day.sessions.length)||(Array.isArray(day?.plans)&&day.plans.length)||String(day?.note||'').trim()).length;
  if(!employees&&!days)return null;
  return {name:String((local.project as {name?:string}|undefined)?.name||'sem nome'),employees,days};
}
async function renderMigration(b:Bootstrap){nav().style.display='none';setHeader('admin',true);const local=await readLocalState(),summary=localMigrationSummary(local);
  const localCard=summary?messageCard('Dados neste aparelho',`Obra "${esc(summary.name)}": ${summary.employees} funcionário(s) e ${summary.days} dia(s) com registros. Só migre se forem desta obra; o arquivo local continua guardado como segurança.`):'';
  (root().innerHTML=`<section class="auth-page"><div class="auth-card"><small>${esc(b.project?.name||'Obra')}</small><h2>Ativar dados compartilhados</h2><p>Esta obra ainda não tem dados na web. Se ela é controlada pelo Desktop, conecte o Desktop a ela e ele publica os dados; aqui você também pode começar uma estrutura inicial.</p>${localCard}${summary?'<button id="migrateBtn" class="btn auth-btn">Migrar dados deste aparelho</button>':''}<button id="freshBtn" class="${summary?'linkbtn':'btn'} auth-btn">Iniciar com estrutura padrão</button></div></section>`, document.dispatchEvent(new CustomEvent('field:rendered')));
  document.getElementById('migrateBtn')?.addEventListener('click',()=>importLocal(local||seedState(b)));document.getElementById('freshBtn')?.addEventListener('click',()=>importLocal(seedState(b)))}

let importing=false;
async function importLocal(snapshot:ProjectState){
  if(importing)return;importing=true;
  const buttons=Array.from(document.querySelectorAll<HTMLButtonElement>('#migrateBtn,#freshBtn'));buttons.forEach(button=>{button.disabled=true});
  const fresh=document.getElementById('freshBtn');if(fresh)fresh.textContent='Ativando a obra…';
  try{
    // A local copy can carry the revision of another obra; an import always starts this obra fresh.
    const normalized={...snapshot,version:6} as Record<string,unknown>;delete normalized._remote;
    await api.post('/api/project/import',{state:normalized});await start();showStandalone('Obra ativada na web.');
  }catch(e){
    const status=(e as {response?:{status?:number}}).response?.status;
    // Another tap or device already activated it: just open the obra.
    if(status===409){await start();showStandalone('Esta obra já estava ativada; abrindo os dados atuais.');return}
    buttons.forEach(button=>{button.disabled=false});if(fresh)fresh.textContent='Iniciar com estrutura padrão';showStandalone(apiError(e));
  }finally{importing=false}
}

let syncTimer:number|undefined;
let fieldSync:ReturnType<typeof createFieldSync>|undefined;
window.addEventListener('online',()=>void fieldSync?.flush());
function configureSharedContext(role:Role,b:Bootstrap,state?:ProjectState){
  fieldSync?.dispose();window.clearTimeout(syncTimer);
  window.multiuserContext={role,bootstrap:b,projectState:state,online:navigator.onLine,pendingSync:0};
  const key=syncScope(b);
  fieldSync=(role==='admin'||role==='foreman')&&key?createFieldSync({key,storage:localStorage,baseline:state,
    // Unchanged revision: reuse the copy this device already has instead of downloading the whole obra.
    readRemote:async known=>{const revision=Number((known as {_remote?:{revision?:number}}|undefined)?._remote?.revision||0),data=(await fieldProject(revision||undefined)).data as {state?:ProjectState;unchanged?:boolean};return data.unchanged&&known?known:data.state},
    // Only the changed days, floors and parts travel; the server rebuilds and validates the full obra.
    send:(next,remote)=>{const state=partialSnapshot(remote,next);return phoneMode()?api.post('/api/phone/project/state',{token:phoneToken(),state,partial:true}):api.put('/api/project/state',{state,partial:true})},
    status:value=>{
      const ctx=window.multiuserContext;if(ctx){ctx.pendingSync=value==='idle'?0:1;ctx.online=navigator.onLine;if(value==='idle')ctx.lastSyncedAt=new Date().toISOString()}
      setHeader(role,navigator.onLine,value==='saving'?'syncing':value==='idle'?'idle':'pending');
      let status=document.getElementById('fieldSyncStatus');if(!status){status=document.createElement('div');status.id='fieldSyncStatus';status.className='field-sync-status';status.setAttribute('role','status');document.querySelector('.top')?.after(status)}
      status.dataset.state=value;
      if(value==='conflict'){
        const what=describeConflicts(fieldSync?.conflicts()||[]);
        status.textContent=`Outro aparelho alterou o mesmo registro${what.length?`: ${what.join(', ')}`:''}. Escolha qual versão vale; o resto já foi juntado.`;
        const actions=document.createElement('span');actions.className='field-sync-actions';
        const mine=document.createElement('button');mine.type='button';mine.textContent='Manter a deste aparelho';mine.onclick=()=>void fieldSync?.keepMine();
        const online=document.createElement('button');online.type='button';online.textContent='Usar a da obra online';
        online.onclick=async()=>{try{const next=await fieldSync?.useRemote();if(next){await writeLocalState(next as ProjectState);location.reload()}}catch(e){showStandalone(apiError(e))}};
        const download=document.createElement('button');download.type='button';download.className='field-sync-secondary';download.textContent='Baixar cópia do rascunho';download.onclick=()=>{const blob=new Blob([JSON.stringify(fieldSync?.read(),null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='rascunho-obra.json';a.click();URL.revokeObjectURL(url)};
        actions.append(mine,online,download);status.append(actions);return;
      }
      status.textContent=value==='pending'?`${navigator.onLine?'':'Sem internet · '}Salvo neste aparelho · aguardando conexão para enviar à obra online.`:value==='saving'?'Enviando alterações para a obra online…':'Salvo na obra online. A integração com o Desktop é confirmada separadamente.';
      if(value==='pending'){const retry=document.createElement('button');retry.type='button';retry.textContent='Tentar enviar';retry.onclick=()=>void fieldSync?.flush();status.append(retry)}
    }}):undefined;
  window.multiuserSync=async(next)=>{if(!['admin','foreman'].includes(role))throw new Error('Seu perfil não permite alterar o diário.');if(!fieldSync)throw new Error('Não foi possível identificar a empresa e a obra para salvar com segurança.');fieldSync.save(next);window.clearTimeout(syncTimer);syncTimer=window.setTimeout(()=>void fieldSync?.flush(),650)};
  window.multiuserLoadDay=async(date)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error('Data inválida.');const res=phoneMode()?await api.post('/api/phone/project/day',{token:phoneToken(),date}):await api.get('/api/project/day',{date});return ((res.data as {day?:Record<string,unknown>|null}).day||null)};window.multiuserAttendance=async(employeeId,status)=>{const res=await fieldAttendance(employeeId,status);return res.data as {day:Record<string,unknown>;employee:Record<string,unknown>}};window.multiuserReloadProject=async()=>{const res=await fieldProject(),next=(res.data as {state:ProjectState}).state;await writeLocalState(next);if(window.multiuserContext)window.multiuserContext.projectState=next;return next};window.mobileBridgeUpdate=async(payload)=>{const res=await fieldBridgeUpdate(payload as Record<string,unknown>);return res.data};window.multiuserRefreshReceipts=async()=>{const result=await fieldRdoReceipts();const receipts=(result.data as {receipts?:Record<string,unknown>}).receipts||{};window.mobileRdoReceipts=receipts;return receipts};
  window.mobileRdoUploadPhoto=async(payload)=>((await fieldRdoPhotoUpload(payload)).data as {photo:any}).photo;
  window.mobileRdoViewPhoto=async(id)=>((await fieldRdoPhotoView(id)).data as {photo:any}).photo;
  window.mobileRdoDeletePhoto=async(date,id)=>((await fieldRdoPhotoDelete(date,id)).data as {ok:boolean});
  window.multiuserRefreshCatalog=async()=>{
    const projectId=String(window.multiuserContext?.bootstrap?.membership?.projectId||window.multiuserContext?.bootstrap?.project?.id||'');
    if(!projectId)throw new Error('Obra não identificada para atualizar catálogo.')
    const cacheKey='obra-rdo-catalog:'+projectId;
    const result=await fieldRdoCatalog(0),catalog=(result.data as {catalog?:any}).catalog||null;
    if(catalog&&Number(catalog.pages)>1){const all=[...catalog.materials];for(let p=1;p<Number(catalog.pages);p++){const response=await fieldRdoCatalog(p,catalog.version),next=(response.data as {catalog?:any}).catalog;if(!next||next.version!==catalog.version||next.page!==p)throw new Error('Catálogo alterado durante a consulta. Atualize novamente.');all.push(...next.materials)}if(all.length!==catalog.total)throw new Error('Catálogo incompleto. Atualize novamente.');catalog.materials=all}
    // Offline cache is best-effort, never discard the current online catalog on quota failure.
    const current=String(window.multiuserContext?.bootstrap?.membership?.projectId||window.multiuserContext?.bootstrap?.project?.id||'');
    if(current!==projectId)return null;
    window.mobileRdoCatalog=catalog;
    try{if(catalog)localStorage.setItem(cacheKey,JSON.stringify(catalog));else localStorage.removeItem(cacheKey)}catch{}
    return catalog;
  };window.mobileResolveConflict=async(conflictId,resolution)=>{const res=await api.post('/api/mobile/sync/conflicts/resolve',{conflictId,resolution});try{window.mobileSyncConflicts=((await api.get('/api/mobile/sync/conflicts')).data as {conflicts:any[]}).conflicts||[]}catch{}return res.data};window.mobileManagementHtml=(summary,access)=>managementHtml(summary,access);window.multiuserInjectAdminSettings=injectAdminSettings;window.multiuserOpenUsers=openUsers}

let roleClickGuard:((e:Event)=>void)|undefined;
function activateRoleUI(role:Role,permissions?:unknown){
  const access=fieldAccess(role as FieldRole,permissions);
  const apply=()=>{
    if(role==='admin'){
      const h=Array.from(document.querySelectorAll('.section-head h2')).find(x=>x.textContent?.trim()==='Configurações');
      if(h)window.multiuserInjectAdminSettings?.();
      return;
    }
    document.querySelectorAll(access.hidden).forEach(el=>(el as HTMLElement).style.display='none');
    if(access.canEdit)return;
    document.querySelectorAll('.front-select').forEach(el=>{(el as HTMLSelectElement).disabled=true});
    const note=document.getElementById('dayNote') as HTMLTextAreaElement|null;if(note)note.disabled=true;
    const dlg=document.getElementById('sheet');if(dlg){dlg.querySelectorAll('input[type="checkbox"]').forEach(el=>{(el as HTMLInputElement).disabled=true});const complete=dlg.querySelector('#complete') as HTMLElement|null;if(complete)complete.style.display='none'}
  };
  apply();roleLifecycleUnsubscribe?.();roleLifecycleUnsubscribe=registerFieldLifecycle({screen:apply,sheet:apply});
  if(roleClickGuard)document.removeEventListener('click',roleClickGuard,true);
  roleClickGuard=e=>{if(!access.blocked)return;const t=e.target as Element|null;if(!t)return;const forbidden=t.closest(access.blocked);if(forbidden){e.preventDefault();e.stopImmediatePropagation();showStandalone('Acesso não permitido para este perfil.')}};
  document.addEventListener('click',roleClickGuard,true);
}

async function loadSharedApp(b:Bootstrap){
  document.body.classList.add('field-shell-active');
  const role=b.role as Role;
  // The canonical project is required before rendering. Secondary summaries,
  // RDO receipts and catalogues are not dependencies of the first usable screen.
  const response=await fieldProject();
  const remote=(response.data as {state:ProjectState}).state;
  configureSharedContext(role,b,remote);
  const pending=fieldSync?.read();
  const initialState=(pending?.state||remote) as ProjectState;
  if(window.multiuserContext)window.multiuserContext.projectState=initialState;
  // IndexedDB is a migration/offline convenience, not the live source for Field.
  void writeLocalState(initialState);
  if(pending)void fieldSync?.flush();
  window.mobileReadOnlySummary=null;
  window.mobileSyncConflicts=[];
  window.mobileRdoReceipts={};
  const projectId=String(b.membership?.projectId||b.project?.id||'');
  window.mobileRdoCatalog=null;
  try{if(projectId)window.mobileRdoCatalog=JSON.parse(localStorage.getItem('obra-rdo-catalog:'+projectId)||'null')}catch{}
  setHeader(role,true,pending?'pending':'idle');
  nav().style.display='grid';
  activateRoleUI(role,b.membership?.permissions);
  // Voz no campo: só para quem pode editar o dia (admin ou encarregado com edição).
  initFieldVoice({transcribe:async body=>(phoneMode()?await api.post('/api/phone/field/voice/transcribe',{token:phoneToken(),...body}):await api.post('/api/field/voice/transcribe',body)).data,notify:showStandalone},fieldAccess(role as FieldRole,b.membership?.permissions).canEdit);
  const fieldModule='/field.js?v=20261222-nomes-1';
  await import(/* @vite-ignore */ fieldModule);

  // Refresh only the active screen after each independent request completes.
  // A failed optional endpoint must not block Dias, RDO or navigation.
  const hydrate=(resource:'receipts'|'catalog'|'summary'|'conflicts',request:Promise<unknown>)=>{
    // field.js listens on window; a non-bubbling event on document never reached it.
    void request.then(()=>window.dispatchEvent(new CustomEvent('field:aux-data-ready',{detail:{resource}}))).catch(()=>{});
  };
  if(window.multiuserRefreshReceipts)hydrate('receipts',window.multiuserRefreshReceipts());
  if(projectId&&window.multiuserRefreshCatalog)hydrate('catalog',window.multiuserRefreshCatalog());
  if(role==='admin'){
    hydrate('summary',api.get('/api/mobile/summary').then(({data})=>{window.mobileReadOnlySummary=(data as {summary:any}).summary}));
    hydrate('conflicts',api.get('/api/mobile/sync/conflicts').then(({data})=>{window.mobileSyncConflicts=(data as {conflicts:any[]}).conflicts||[]}));
  }
}
async function loadManagementOnly(b:Bootstrap){
  document.body.classList.add('field-shell-active');
  nav().style.display='none';
  if(b.role!=='admin'){
    setHeader(b.role,true);
    root().innerHTML=messageCard('Sem operação mobile','Seu perfil não possui Obra360 e os painéis administrativos móveis são exclusivos do Admin.');
    document.dispatchEvent(new CustomEvent('field:rendered'));
    return;
  }
  setHeader('admin',true);
  // Show the complete authorized page geometry immediately. The remote summary
  // is allowed to resolve later without flashing an empty or legacy layout.
  renderManagementDashboard(root(),{},b.access||{},'Gestão',true);
  try{
    const data=(await api.get('/api/mobile/summary')).data as {summary:any};
    renderManagementDashboard(root(),{...(data.summary||{}),desktopSeenAt:(data as {desktopSeenAt?:string|null}).desktopSeenAt||null},b.access||{},'Gestão');
  }catch(e){
    renderManagementDashboard(root(),{},b.access||{},'Gestão');
    const details=root().querySelector('.management-details');
    if(details){
      details.innerHTML=`<div class="card management-load-error" role="alert"><strong>Não foi possível carregar os indicadores.</strong><p>${esc(apiError(e))}</p><button type="button" class="btn" id="retryManagementSummary">Tentar novamente</button></div>`;
      details.querySelector('#retryManagementSummary')?.addEventListener('click',()=>void loadManagementOnly(b));
    }
  }
}


function injectAdminSettings(){if(window.multiuserContext?.role!=='admin')return;const content=root();if(document.getElementById('multiuserAdminCard'))return;const section=document.createElement('section'),owner=activeBootstrap?.isOwner===true;section.id='multiuserAdminCard';section.className='card settings-card';section.innerHTML=`<div class="section-head"><div><strong>Usuários</strong><p>Administre quem acessa esta obra e o que cada perfil pode fazer.</p></div></div><button id="openUsersBtn" class="btn">Gerenciar usuários</button><div class="meta">Admin: tudo · Encarregado: operação e presença · Funcionário: somente suas tarefas.</div>${owner?'<div style="border-top:1px solid var(--line);margin-top:16px;padding-top:16px"><strong>Comercial FLUXODRE</strong><div class="meta">Área exclusiva do proprietário para vendas e licenças.</div><button id="openOwnerPortalBtn" class="linkbtn" style="width:100%;margin-top:10px">Central Artisys · Empresas clientes</button></div>':''}`;content.appendChild(section);section.querySelector('#openUsersBtn')?.addEventListener('click',openUsers);section.querySelector('#openOwnerPortalBtn')?.addEventListener('click',openOwnerPortal)}
async function openUsers(){if(window.multiuserContext?.role!=='admin')return showStandalone('Acesso não permitido para este perfil.');const dlg=document.getElementById('sheet') as HTMLDialogElement;(dlg.innerHTML='<div class="sheet"><div class="sheet-head"><div><h2>Usuários</h2><div class="meta">Carregando acessos...</div></div><button class="close">×</button></div></div>', document.dispatchEvent(new CustomEvent('field:sheet-rendered')));dlg.showModal();dlg.querySelector('.close')?.addEventListener('click',()=>dlg.close());try{const [{data},local]=await Promise.all([api.get('/api/members'),readLocalState()]);const members=(data as {members:Member[]}).members||[],employees=(local?.employees||[]) as Array<Record<string,unknown>>;(dlg.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>Usuários</h2><div class="meta">Acessos desta obra</div></div><button class="close">×</button></div><div class="members-list">${members.map(m=>`<div class="card member-row"><div><strong>${esc(m.email)}</strong><div class="meta">${roleLabel(m.role)}${m.employeeId?` · ${esc(String(employees.find(e=>e.id===m.employeeId)?.name||m.employeeId))}`:''} · ${m.userId?'Ativo':`Aguardando login · Código ${esc(m.joinCode||'—')}`}</div></div></div>`).join('')}</div><div class="form member-form"><label>Email<input id="memberEmail" type="email" placeholder="nome@empresa.com"></label><label>Papel<select id="memberRole"><option value="employee">Funcionário</option><option value="foreman">Encarregado</option><option value="admin">Admin</option></select></label><label id="employeeLinkLabel">Vincular ao funcionário<select id="memberEmployee"><option value="">Selecione</option>${employees.map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label></div><button id="saveMemberBtn" class="btn">Salvar acesso</button></div>`, document.dispatchEvent(new CustomEvent('field:sheet-rendered')));dlg.querySelector('.close')?.addEventListener('click',()=>dlg.close());const role=dlg.querySelector('#memberRole') as HTMLSelectElement,link=dlg.querySelector('#employeeLinkLabel') as HTMLElement;const toggle=()=>{link.style.display=role.value==='employee'?'block':'none'};role.addEventListener('change',toggle);toggle();dlg.querySelector('#saveMemberBtn')?.addEventListener('click',async()=>{const email=(dlg.querySelector('#memberEmail') as HTMLInputElement).value.trim(),r=role.value as Role,employeeId=(dlg.querySelector('#memberEmployee') as HTMLSelectElement).value||undefined;try{await api.post('/api/members',{email,role:r,employeeId});showStandalone('Acesso salvo.');await openUsers()}catch(e){showStandalone(apiError(e))}})}catch(e){showStandalone(apiError(e))}}

function renderWorker(b:Bootstrap,tasks:Task[],employee:{name?:string},project:{name?:string}){nav().style.display='none';configureSharedContext('employee',b);setHeader('employee',true);const today=localISODate(),todayTasks=tasks.filter(t=>t.date===today),next=tasks.filter(t=>t.date!==today);const cards=(arr:Task[])=>arr.length?arr.map(t=>`<div class="card task-card"><div class="row"><div><strong>${esc(serviceLabel(t.service))} · ${floorLabel(Number(t.floor))}</strong><div class="meta">${dateBR(t.date)} · ${esc(t.startTime||'07:30')}</div>${t.note?`<div class="meta">${esc(t.note)}</div>`:''}</div><span class="badge released">Atribuição</span></div></div>`).join(''):'<div class="empty card">Nenhuma atribuição.</div>';(root().innerHTML=`<div class="worker-head"><small>${esc(project.name||'Obra')}</small><h2>Olá, ${esc(employee.name||'')}</h2><p>Estas são somente as suas atribuições.</p></div><section class="section"><div class="section-head"><div><h2>Hoje</h2><p>${dateBR(today)} · início padrão 07:30</p></div></div>${cards(todayTasks)}</section><section class="section"><div class="section-head"><div><h2>Minha semana</h2><p>Próximos dias</p></div></div>${cards(next)}</section>`, document.dispatchEvent(new CustomEvent('field:rendered')))}
async function loadWorker(b:Bootstrap){try{const data=(await api.get('/api/my-tasks',{today:localISODate()})).data as {tasks:Task[];employee:{name?:string};project:{name?:string}};renderWorker(b,data.tasks||[],data.employee||{},data.project||{})}catch(e){(root().innerHTML=messageCard('Acesso do funcionário',apiError(e)), document.dispatchEvent(new CustomEvent('field:rendered')));setHeader('employee',true)}}

/** Envia o que falta antes de trocar. Sem conexão, o rascunho fica guardado por obra e segue quando a pessoa voltar a ela. */
async function leaveCurrentProject(){
  window.clearTimeout(syncTimer);
  if(fieldSync?.read()){
    await Promise.race([fieldSync.flush(),new Promise(resolve=>setTimeout(resolve,8000))]);
    if(fieldSync.read()&&!confirm('Há alterações desta obra que ainda não foram enviadas. Elas ficam guardadas neste aparelho e serão enviadas quando você abrir esta obra de novo. Trocar de obra agora?'))return false;
  }
  fieldSync?.dispose();return true;
}
async function start(mode:AppMode=routeMode()){const phone=!!phoneToken();
  // For a known signed-in session, overlap identity and Central gate. Keep Obra
  // bootstrap behind the gate: lactation-only accounts must not request Obra data.
  const centralRequest=auth.isSignedIn()?api.get<{role:string}>('/api/central/access').catch(()=>null):null;
  const user=await auth.getUser();if(!user&&!phone){renderLogin();return}try{
  let b:Bootstrap;
  if(user){
    const central=centralRequest?await centralRequest:await api.get<{role:string}>('/api/central/access').catch(()=>null);
    if(central?.data.role==='debora'){location.replace('./sistema.html#owner');return}
    b=await fetchBootstrap();
  }else{
    b=await fetchBootstrap();
  }
  const activation=location.hash.startsWith('#activate=')?location.hash.slice(10).trim().toUpperCase():'';if(b.needsClaim&&activation){try{await api.post('/api/license/claim',{code:activation});history.replaceState(null,'',location.pathname);b=await fetchBootstrap()}catch(e){showStandalone(apiError(e))}}activeBootstrap=b;setProjectIdentity(b);if(b.needsClaim){renderClaim(b);return}if(user&&mode!=='gestao'&&Number(b.projectCount||0)>1)void mountFieldProjectSwitch({beforeSwitch:leaveCurrentProject});if(!b.access?.channels?.includes('mobile')){nav().style.display='none';(root().innerHTML=messageCard('Mobile não contratado','Esta conta não possui acesso ao Obra na Mão Web/PWA.'), document.dispatchEvent(new CustomEvent('field:rendered')));return}if(mode==='gestao'){await loadManagementOnly(b);return}if(!b.access?.modules?.includes('obra360')){await loadManagementOnly(b);return}if(!b.projectInitialized){if(b.role==='admin')await renderMigration(b);else{nav().style.display='none';setHeader(b.role,true);(root().innerHTML=messageCard('Obra em preparação','O Admin ainda precisa migrar ou inicializar os dados desta obra.'), document.dispatchEvent(new CustomEvent('field:rendered')))}return}if(b.role==='employee'){await loadWorker(b);return}await loadSharedApp(b)}catch(e){nav().style.display='none';(root().innerHTML=`<section class="auth-page"><div class="auth-card"><h2>Não foi possível carregar a obra</h2><p>${esc(apiError(e))}</p><button id="retryBtn" class="btn">Tentar novamente</button><button id="logoutBtn" class="linkbtn">Sair</button></div></section>`, document.dispatchEvent(new CustomEvent('field:rendered')));document.getElementById('retryBtn')?.addEventListener('click',start);document.getElementById('logoutBtn')?.addEventListener('click',async()=>{await signOutCurrent();location.reload()})}}

if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(r=>r.update()).catch(()=>{}));
if(['#planos','#checkout','#assinatura','#plano-cobranca'].some(route=>location.hash.startsWith(route))){history.replaceState(null,'','#portal');void import('./portal').then(m=>m.mountMhPortal())}else if(location.hash.startsWith('#universidade')){location.replace('./sistema.html#portal')}else if(location.hash==='#finance'){location.hash='#portal';void import('./portal').then(m=>m.mountMhPortal())}else if(location.hash==='#owner'){void import('./owner').then(m=>m.mountOwnerPortal())}else if(location.hash==='#desktop-bridge'){nav().style.display='none';setHeader();(root().innerHTML=messageCard('Obra na Mão Desktop','Ponte de sincronização ativa.'), document.dispatchEvent(new CustomEvent('field:rendered')))}else if(location.hash.startsWith('#desktop-auth=')){void mountDesktopAuth()}else if(location.hash.startsWith('#activate=')){void start('obra')}else if(location.hash.startsWith('#gestao')){void start('gestao')}else if(location.hash.startsWith('#obra')){void start('obra')}else{void import('./portal').then(m=>m.mountMhPortal())}
