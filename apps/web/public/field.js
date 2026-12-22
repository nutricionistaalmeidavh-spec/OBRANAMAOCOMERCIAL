import {materialLine,materialReviewSummary,rdoSourceFingerprint,reconcileRdoStatus} from '/field-rdo-utils.js';
import {pendingRdoActions,recordCompensation} from '/field-rdo-workflow.js';
const S={not_started:'Não iniciado',released:'Liberado',in_progress:'Em execução',inspection:'Verificação',completed:'Concluído',blocked:'Bloqueado'};
// Legacy hydraulic template, kept only for works without canonical subetapas or with history on it.
const LEGACY_SERVICES={corte:['Corte',2,3],fixacao:['Fixação',2,1/3],chumbamento:['Chumbamento',2,1],afaq:['AF/AQ',4,5],esgoto:['Esgoto aéreo',1,5],dreno:['Dreno',2,1]};
const SERVICES={...LEGACY_SERVICES};
const EMP=[];
const FLOOR_NUMBERS=[0,1];
const BASE_DATE=(()=>{const d=new Date(),z=d.getTimezoneOffset();return new Date(d.getTime()-z*60000).toISOString().slice(0,10)})();
const TARGETS=[];
const CHECK={corte:['Projeto atualizado','Etapa liberada','Marcação conferida','Cortes realizados','Alturas verificadas','Pendências corrigidas'],fixacao:['Projeto conferido','Material disponível','Suportes instalados','Alinhamento verificado','Interferências verificadas'],chumbamento:['Pontos conferidos','Proteções instaladas','Prumo conferido','Chumbamento executado','Correções finalizadas'],afaq:['Projeto/revisão correta','Material completo no pavimento','Pontos identificados','Tubulação AF instalada','Registros instalados','Suportes completos','Teste realizado','Pendências zeradas'],esgoto:['Projeto correto','Material disponível','Diâmetros conferidos','Declividade conferida','Conexões conferidas','Suportes instalados','Teste realizado'],dreno:['Etapa liberada','Projeto correto','Material disponível','Execução conferida']};
const $=s=>document.querySelector(s);const content=$('#content'),sheet=$('#sheet'),toast=$('#toast');let screen='today',selectedFloor=null,state,selectedDate=localISODate(),selectedChecklistService='fixacao';
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function localISODate(){const d=new Date(),z=d.getTimezoneOffset();return new Date(d.getTime()-z*60000).toISOString().slice(0,10)}
function dateBR(v){if(!v)return'';const[y,m,d]=v.split('-');return`${d}/${m}/${y}`}
function dateTitle(v){const d=new Date(`${v}T12:00:00`);return d.toLocaleDateString('pt-BR',{day:'2-digit',month:'short'}).replace('.','').toUpperCase()}
function dateLong(v){const d=new Date(`${v}T12:00:00`);return d.toLocaleDateString('pt-BR',{day:'numeric',month:'short',year:'numeric'}).replace('.', '')}
function shiftDate(v,delta){const d=new Date(`${v}T12:00:00`);d.setDate(d.getDate()+delta);return d.toISOString().slice(0,10)}
let FLOOR_NAMES=new Map();
/** Complements of a pavimento published by the Desktop (canonical ids, optional choice). */
function placesOf(n){const list=Array.isArray(window.mobileRdoCatalog?.places)?window.mobileRdoCatalog.places:[];return list.filter(p=>Number(p.floor)===Number(n)).slice(0,300)}
function floorOpenCount(n){const c=window.mobileRdoCatalog?.counts;const v=c&&typeof c==='object'?Number(c[String(n)]):0;return Number.isFinite(v)&&v>0?v:0}
function floorLabel(n){if(FLOOR_NAMES.has(Number(n)))return FLOOR_NAMES.get(Number(n));if(n===-2)return'Subsolo 2';if(n===-1)return'Subsolo 1';if(n===0)return'Térreo';return`${n}º`}
function target(service,floor){return TARGETS.find(t=>t[0]===service&&t[1]===floor)?.[3]||null}
function initial(service,f){if(f<0&&!FLOOR_NAMES.has(Number(f)))return'blocked';return'not_started'}
function defaultTemplates(){return Object.fromEntries(Object.entries(CHECK).map(([service,items])=>[service,items.map((label,i)=>({id:`${service}-tpl-${i}`,label,required:true}))]))}
function defaultChecklist(service,checked=false){return(defaultTemplates()[service]||[]).map(i=>({...i,checked}))}
function makeFloor(number){return{number,stages:Object.keys(SERVICES).map(service=>({service,label:SERVICES[service][0],status:initial(service,number),targetDate:target(service,number),checklist:defaultChecklist(service,number>=0&&number<=10)}))}}
function seededDay(){return{date:BASE_DATE,presentCount:0,absentCount:0,attendance:{},assignments:[],events:[],note:'',plans:[],sessions:[]}}
function fresh(){const day=seededDay();return{version:6,project:{name:'Nova obra',customer:'',startFloor:0,targetFloor:1},settings:{averageWeeklyAbsences:0,unassignedAbsencesToday:0,unassignedCompensationDays:0,marginalEfficiency:.7,defaultWorkStart:'07:30'},today:structuredClone(day),days:{[BASE_DATE]:structuredClone(day)},checklistTemplates:defaultTemplates(),employees:[],issues:[],history:[],floors:FLOOR_NUMBERS.map(makeFloor)}}
function migrate(v){if(!v)return fresh();if((v.version||1)<2){const seed=fresh();v.settings={...v.settings,unassignedAbsencesToday:1};v.today=seed.today;v.history=v.history||[];if(!v.history.some(h=>h.id==='afaq-10-20260818'))v.history.push({id:'afaq-10-20260818',service:'afaq',floor:10,date:BASE_DATE,time:'12:00',label:'AF/AQ 10º concluído às 12:00'});const af=v.floors?.find(f=>f.number===11)?.stages.find(s=>s.service==='afaq');if(af)af.status='in_progress';const esg=v.floors?.find(f=>f.number===12)?.stages.find(s=>s.service==='esgoto');if(esg)esg.status='in_progress';v.version=2}if((v.version||2)<3){const existing=new Map((v.floors||[]).map(f=>[f.number,f]));v.floors=FLOOR_NUMBERS.map(n=>existing.get(n)||makeFloor(n));v.project={...v.project,startFloor:-2,targetFloor:25};v.employees=(v.employees||[]).map(e=>({...e,frontKey:e.frontKey||''}));v.version=3}if((v.version||3)<4){const oldDay=v.today||seededDay();v.days=v.days||{[oldDay.date||BASE_DATE]:{...oldDay,note:oldDay.note||'',plans:oldDay.plans||[]}};Object.values(v.days).forEach(d=>{d.note=d.note||'';d.plans=d.plans||[];d.assignments=d.assignments||[];d.events=d.events||[]});v.checklistTemplates=v.checklistTemplates||defaultTemplates();v.version=4}if((v.version||4)<5){v.settings={...v.settings,defaultWorkStart:v.settings?.defaultWorkStart||'07:30'};Object.values(v.days||{}).forEach(d=>{d.sessions=d.sessions||[]});if(v.today)v.today.sessions=v.today.sessions||[];v.version=5}if((v.version||5)<6){Object.values(v.days||{}).forEach(d=>{d.rdoStatus=d.rdoStatus||'draft';d.rdoDraft=d.rdoDraft||null});if(v.today){v.today.rdoStatus=v.today.rdoStatus||'draft';v.today.rdoDraft=v.today.rdoDraft||null}v.version=6}return v}
const DB='fluxodre-campo-standalone';function openDb(){return new Promise((ok,no)=>{const r=indexedDB.open(DB,2);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('kv'))r.result.createObjectStore('kv');if(!r.result.objectStoreNames.contains('rdo_photo_queue'))r.result.createObjectStore('rdo_photo_queue')};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}async function load(){const canonical=window.multiuserContext?.projectState;if(canonical)return migrate(structuredClone(canonical));try{const db=await openDb();const tx=db.transaction('kv','readonly'),r=tx.objectStore('kv').get('state');const v=await new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});return migrate(v||fresh())}catch{try{return migrate(JSON.parse(localStorage.getItem(DB)))}catch{return fresh()}}}/** Derived on this device from data that already exists (continuidade, progresso publicado pelo escritório, etapas canônicas).
 * Kept in memory and sent with the person's next real edit: opening or browsing the obra never writes to it. */
async function saveDerived(){stampStages();refreshRdoDrafts();if(window.multiuserContext&&window.multiuserSync){window.multiuserContext.projectState=structuredClone(state);return}return save()}
async function save(){stampStages();refreshRdoDrafts();if(window.multiuserContext&&window.multiuserSync){const updated=structuredClone(state);await window.multiuserSync(updated);window.multiuserContext.projectState=updated;return}try{const db=await openDb();const tx=db.transaction('kv','readwrite');tx.objectStore('kv').put(structuredClone(state),'state');await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onerror=()=>no(tx.error);tx.onabort=()=>no(tx.error)})}catch{localStorage.setItem(DB,JSON.stringify(state))}if(['admin','foreman'].includes(window.multiuserContext?.role)&&window.multiuserSync)await window.multiuserSync(structuredClone(state))}
function getDay(date,create=false){let d=state.days?.[date];if(!d&&create){state.days=state.days||{};d={date,presentCount:0,absentCount:0,attendance:{},assignments:[],events:[],note:'',plans:[],sessions:[],materials:[],materialsReviewed:false,photos:[],photosReviewed:false,occurrencesReviewed:false,rdoStatus:'draft',rdoDraft:null};state.days[date]=d}if(d){d.sessions=d.sessions||[];d.materials=d.materials||[];d.materialsReviewed=d.materialsReviewed===true;d.photos=d.photos||[];d.photosReviewed=d.photosReviewed===true;d.occurrencesReviewed=d.occurrencesReviewed===true;d.assignments=d.assignments||[];d.events=d.events||[];d.plans=d.plans||[];d.attendance=d.attendance||{};if(d.presentCount==null)d.presentCount=Object.values(d.attendance).filter(v=>v==='present').length;if(d.absentCount==null)d.absentCount=Object.values(d.attendance).filter(v=>v==='absent').length}return d||{date,presentCount:0,absentCount:0,attendance:{},assignments:[],events:[],note:'',plans:[],sessions:[],materials:[],materialsReviewed:false,photos:[],photosReviewed:false,occurrencesReviewed:false,rdoStatus:'draft',rdoDraft:null}}
function show(msg){toast.textContent=msg;toast.classList.add('show');clearTimeout(show.t);show.t=setTimeout(()=>toast.classList.remove('show'),2200)}
function metaTag(stage){if(stage.status==='completed')return['Concluído','completed'];if(stage.status==='blocked')return['Bloqueado','blocked'];if(stage.status==='in_progress')return['Em execução','progress'];if(stage.status==='released')return['Liberado','released'];if(stage.targetDate&&stage.targetDate<localISODate())return['Meta vencida','overdue'];return[S[stage.status],'']}
function progress(floor){const n=floor.stages.reduce((a,s)=>a+(s.status==='completed'?1:(s.status==='in_progress'||s.status==='inspection')?0.5:s.status==='released'?0.15:0),0);return floor.stages.length?Math.round(n/floor.stages.length*100):0}
function nav(){document.querySelectorAll('.nav button').forEach(b=>b.classList.toggle('active',b.dataset.screen===screen))}
function stageStatus(service,floor){return state.floors?.find(f=>f.number===floor)?.stages.find(s=>s.service===service)?.status||null}
function assignmentStatus(a){return a?.status||stageStatus(a.service,a.floor)||'not_started'}
function isActiveAssignment(a){const status=assignmentStatus(a);return status==='in_progress'||status==='released'}
function assignmentKey(a){return`${a.service}:${Number(a.floor)}`}function activeAssignmentsBefore(date){const open=new Map();Object.keys(state.days||{}).filter(k=>k<date).sort().forEach(k=>{const d=state.days[k]||{};(d.assignments||[]).forEach(a=>{const key=assignmentKey(a);if(isActiveAssignment(a))open.set(key,{...a});else open.delete(key)})});return[...open.values()]}function ensureDayContinuity(date){if(date!==localISODate())return getDay(date,true);const d=getDay(date,true),existing=new Set((d.assignments||[]).map(assignmentKey));let changed=false;for(const a of activeAssignmentsBefore(date)){const key=assignmentKey(a);if(existing.has(key))continue;d.assignments.push({...a,status:a.status==='released'?'released':'in_progress',note:a.note?`${a.note} · Continuidade automática`:'Continuidade automática'});existing.add(key);changed=true}if(changed)void saveDerived();return d}function attendanceStatus(e,day){return day.attendance?.[e.id]||'unmarked'}function upsertDayAssignment(date,service,floor,status,note='',crewOverride=null){const d=getDay(date,true),key=`${service}:${floor}`;let a=(d.assignments||[]).find(x=>assignmentKey(x)===key);const crew=crewOverride??linkedCount(service,floor);if(a){a.status=status;a.crew=crew;if(note)a.note=note}else{a={service,label:SERVICES[service]?.[0]||service,floor,crew,status,note};d.assignments.push(a)}return a}function advanceFront(service,floor,date){const currentFloor=state.floors.find(f=>f.number===floor),currentStage=currentFloor?.stages.find(s=>s.service===service),oldKey=`${service}:${floor}`,crew=state.employees.filter(e=>e.frontKey===oldKey);if(currentStage)currentStage.status='completed';upsertDayAssignment(date,service,floor,'completed','Etapa concluída',crew.length);const nextFloor=state.floors.filter(f=>f.number>floor).sort((a,b)=>a.number-b.number).find(f=>{const st=f.stages.find(s=>s.service===service);return st&&st.status!=='completed'});if(!nextFloor){crew.forEach(e=>e.frontKey='');return null}const nextStage=nextFloor.stages.find(s=>s.service===service);if(!nextStage||nextStage.status==='blocked'){crew.forEach(e=>e.frontKey='');return null}const nextStatus=crew.length?'in_progress':'released',nextKey=`${service}:${nextFloor.number}`;nextStage.status=nextStatus;crew.forEach(e=>e.frontKey=nextKey);upsertDayAssignment(date,service,nextFloor.number,nextStatus,`Continuação automática após ${floorLabel(floor)}`,crew.length);return{nextFloor:nextFloor.number,crewCount:crew.length,status:nextStatus}}function currentWorkDay(){const today=ensureDayContinuity(localISODate());return today.assignments.length?today:getDay(BASE_DATE,false)}
function frontOptions(){const map=new Map();(currentWorkDay().assignments||[]).filter(a=>isActiveAssignment(a,currentWorkDay().date)).forEach(a=>map.set(`${a.service}:${a.floor}`,{key:`${a.service}:${a.floor}`,service:a.service,floor:a.floor,label:a.label}));(state.floors||[]).forEach(f=>f.stages.filter(s=>s.status==='in_progress'||s.status==='released').forEach(s=>map.set(`${s.service}:${f.number}`,{key:`${s.service}:${f.number}`,service:s.service,floor:f.number,label:s.label})));return[...map.values()].sort((a,b)=>a.floor-b.floor||a.label.localeCompare(b.label))}
function linkedCount(service,floor){const key=`${service}:${floor}`;return state.employees.filter(e=>e.frontKey===key).length}
function nowTime(){return new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',hour12:false})}
function timeMinutes(v){if(!/^\d{2}:\d{2}$/.test(v||''))return null;const[h,m]=v.split(':').map(Number);return h*60+m}
function minuteTime(n){n=Math.max(0,Math.min(1439,Math.round(n)));return`${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`}
function safeActionTime(session){const last=session.segments?.[session.segments.length-1],base=last?.end||last?.start||state.settings.defaultWorkStart||'07:30',min=timeMinutes(base)||0,now=timeMinutes(nowTime())||0;return minuteTime(Math.max(now,min+(last?.end?1:0)))}
function rdoPeople(){const people=new Map(state.employees.map(e=>[e.id,e]));for(const person of window.mobileRdoCatalog?.employees||[])people.set(person.id,person);return [...people.values()]}
function employeeName(id){return rdoPeople().find(e=>e.id===id)?.name||id}
function linkedCrewIds(service,floor){const key=`${service}:${floor}`;return state.employees.filter(e=>e.frontKey===key).map(e=>e.id)}
function crewAt(session,time){const t=timeMinutes(time),events=[...(session.crewEvents||[])].sort((a,b)=>(timeMinutes(a.time)||0)-(timeMinutes(b.time)||0));let ids=events[0]?.employeeIds||[];for(const event of events){if((timeMinutes(event.time)||0)<=t)ids=event.employeeIds;else break}return ids}
function sessionMinutes(session){return(session.segments||[]).reduce((sum,seg)=>{const a=timeMinutes(seg.start),b=timeMinutes(seg.end);return sum+(a!==null&&b!==null&&b>=a?b-a:0)},0)}
function sessionManHours(session){let crewMinutes=0;for(const seg of session.segments||[]){const start=timeMinutes(seg.start),end=timeMinutes(seg.end);if(start===null||end===null||end<start)continue;const events=[...(session.crewEvents||[])].filter(e=>{const t=timeMinutes(e.time);return t!==null&&t>start&&t<end}).sort((a,b)=>timeMinutes(a.time)-timeMinutes(b.time));let cursor=start,ids=crewAt(session,seg.start);for(const event of events){const t=timeMinutes(event.time);crewMinutes+=(t-cursor)*ids.length;cursor=t;ids=event.employeeIds}crewMinutes+=(end-cursor)*ids.length}return crewMinutes/60}
function formatMinutes(n){const h=Math.floor(n/60),m=n%60;return`${h}h${String(m).padStart(2,'0')}`}
function sessionResultLabel(v){return{in_progress:'Continua em execução',inspection:'Verificação',completed:'Concluído',blocked:'Bloqueado',no_progress:'Sem avanço relevante'}[v]||'Sem resultado'}
function sessionStateLabel(v){return{running:'Em execução',paused:'Pausado',finished:'Sessão concluída'}[v]||v}
function sessionTone(v){return v==='finished'?'completed':v==='paused'?'released':'progress'}
function getSession(day,id){return(day.sessions||[]).find(s=>s.id===id)}
function allSessions(){return Object.values(state.days||{}).flatMap(d=>d.sessions||[])}
function productivityByService(){const groups={};for(const s of allSessions().filter(x=>x.state==='finished')){const g=groups[s.service]||(groups[s.service]={service:s.service,sessions:0,minutes:0,manHours:0,completed:0});g.sessions++;g.minutes+=sessionMinutes(s);g.manHours+=sessionManHours(s);if(s.result==='completed')g.completed++}return Object.values(groups)}function rdoOccurrencesFingerprint(day){return JSON.stringify({events:day.events||[],note:day.note||'',issues:(state.issues||[]).filter(i=>i.status==='open').map(i=>({id:i.id,title:i.title,status:i.status}))})}
function rdoPhotosFingerprint(day){return JSON.stringify(day.photos||[])}
function rdoDraftFor(day){
 const sessions=day.sessions||[],finished=sessions.filter(s=>s.state==='finished'),open=sessions.filter(s=>s.state!=='finished'),
 present=Number(day.presentCount||0),absent=Number(day.absentCount||0),attendanceMarked=present+absent,
 manHours=finished.reduce((sum,s)=>sum+sessionManHours(s),0),completed=finished.filter(s=>s.result==='completed').length,
 plans=day.plans||[],assignments=day.assignments||[],events=day.events||[],
 issues=(state.issues||[]).filter(i=>i.status==='open'),materials=materialReviewSummary(day),
 occurrencesReviewed=day.occurrencesReviewed===true&&day.occurrencesReviewedFingerprint===rdoOccurrencesFingerprint(day),
 photosReviewed=day.photosReviewed===true&&day.photosReviewedFingerprint===rdoPhotosFingerprint(day),
 checks=[attendanceMarked>0,finished.length>0&&open.length===0,materials.ready,occurrencesReviewed,photosReviewed],
 completeness=Math.round(checks.filter(Boolean).length/checks.length*100);
 return {
  date:day.date,presentCount:present,absentCount:absent,attendanceMarked,
  plansCount:plans.length,assignmentsCount:assignments.length,sessionsCount:sessions.length,
  finishedSessions:finished.length,openSessions:open.length,completedResults:completed,
  productiveMinutes:finished.reduce((sum,s)=>sum+sessionMinutes(s),0),manHours:Number(manHours.toFixed(2)),
  note:day.note||'',events:events.map(e=>({time:e.time,label:e.label})),
  openIssues:issues.map(i=>({id:i.id,title:i.title,type:i.type,floor:i.floor,service:i.service,external:!!i.external})),
  materialsCount:materials.count,materialsReviewed:materials.ready,
  photosCount:(day.photos||[]).length,photosReviewed,occurrencesReviewed,
  completeness,ready:checks.every(Boolean),generatedAt:new Date().toISOString()
 }
}
function refreshRdoDrafts(){Object.values(state.days||{}).forEach(day=>{Object.assign(day,reconcileRdoStatus(day));day.rdoDraft=rdoDraftFor(day);day.rdoStatus=day.rdoStatus||'draft'})}
function pendingForDay(day){
 const receipt=window.mobileRdoReceipts?.[day.date];
 const confirmed=day.rdoStatus==='ready_for_desktop'&&receipt?.status==='applied'&&receipt.fingerprint===day.rdoClosedFingerprint;
 return pendingRdoActions(rdoDraftFor(day),{status:day.rdoStatus,confirmed});
}
function rdoClosure(day){
 const d=rdoDraftFor(day),queued=day.rdoStatus==='ready_for_desktop',
 receipt=window.mobileRdoReceipts?.[day.date],
 confirmed=queued&&receipt?.status==='applied'&&receipt.fingerprint===day.rdoClosedFingerprint,
 rejected=queued&&!confirmed&&receipt?.status==='rejected'&&receipt.fingerprint===day.rdoClosedFingerprint,
 status=confirmed?'Confirmado pelo Desktop':rejected?'Recusado pelo Desktop':queued?'Pendente de integração':d.ready?'Pronto para enviar':'Em preenchimento',
 tone=confirmed?'completed':rejected?'blocked':queued||d.ready?'released':'progress',
 items=[
  {title:'Equipe e presença',detail:d.attendanceMarked+' colaborador(es) conferido(s)',done:d.attendanceMarked>0,button:'goRdoTeam',label:'Ver'},
  {title:'Produção executada',detail:d.finishedSessions+' apontamento(s) concluído(s) · '+d.openSessions+' aberto(s)',done:d.finishedSessions>0&&d.openSessions===0,button:'goRdoProduction',label:'Ver'},
  {title:'Materiais utilizados',detail:d.materialsCount+' item(ns) · '+(d.materialsReviewed?'conferidos':'aguardando conferência'),done:d.materialsReviewed,button:'openRdoMaterials',label:'Registrar'},
  {title:'Ocorrências',detail:d.events.length+' ocorrência(s) · '+d.openIssues.length+' pendência(s)',done:d.occurrencesReviewed,button:'openRdoOccurrences',label:d.occurrencesReviewed?'Revisado':'Conferir'},
  {title:'Fotos e observações',detail:d.photosCount+' foto(s) anexada(s)',done:d.photosReviewed,button:'openRdoPhotos',label:'Revisar'}
 ],
 completed=items.filter(item=>item.done).length;
 return `<section id="rdoChecklist" class="section rdo-section"><div class="section-head"><div><h2>Diário de Obra</h2>
 <p>Registre o que ocorreu, confira os materiais e finalize o dia.</p></div></div>
 <div class="card rdo-card rdo-checklist">
 <div class="row rdo-checklist-heading"><div><strong>Fechamento do dia</strong><div class="meta">${completed} de 5 seções revisadas</div></div>
 <span class="badge ${tone}">${status}</span></div>
 ${confirmed&&receipt?.materialPending?`<div class="meta rdo-rejection" role="status"><strong>Consumo de materiais:</strong> aguardando estoque no escritório. ${esc(String(receipt.materialPending))}</div>`:''}
 ${rejected?`<div class="meta rdo-rejection" role="alert"><strong>Motivo:</strong> ${esc(String(receipt.reason||'O Desktop não conseguiu integrar este diário.'))} Reabra o RDO, ajuste e envie novamente.</div>`:''}
 <div class="rdo-progress"><i style="width:${completed/5*100}%"></i></div>
 <div class="rdo-steps">${items.map((item,index)=>`<div class="rdo-step ${item.done?'is-done':'is-pending'}">
 <span class="rdo-step-icon" aria-hidden="true">${index+1}</span><div class="rdo-step-body"><strong>${esc(item.title)}</strong><div class="meta">${esc(item.detail)}</div></div>
 <span class="rdo-step-state" aria-label="${item.done?'Concluído':'Pendente'}">${item.done?'✓':'!'}</span>
 <button type="button" id="${item.button}" class="linkbtn">${item.label}</button></div>`).join('')}</div>
 <div class="rdo-checklist-actions">
 <button id="reviewRdo" class="btn small-btn">${queued?'Conferir envio':'Revisar e concluir RDO'}</button>
 ${queued?'<button type="button" id="reopenRdo" class="linkbtn">Reabrir para alterações</button>':''}
 </div>
 ${confirmed?'<div class="meta">Integração confirmada pelo servidor operacional · RDO nº '+esc(receipt.localRdoId)+'.</div>':
 queued?'<div class="meta">O fechamento está salvo na Web. A confirmação de estoque e RDO será enviada pelo Desktop.</div><button type="button" id="refreshRdoStatus" class="linkbtn small-btn">Verificar integração</button>':''}
 </div></section>`;
}
function openRdoMaterials(){
 const day=getDay(selectedDate,true),catalog=window.mobileRdoCatalog,materials=catalog?.materials||[],fronts=catalog?.fronts||[],services=catalog?.services||[];
 const entries=(day.materials||[]).map(row=>`<div class="card" style="margin-top:8px"><div class="row">
 <div><strong>${esc(row.descricao)}</strong><div class="meta">${esc(String(row.quantidade))} ${esc(row.unidade)} · ${row.frente_id?'Etapa '+esc(row.frente_id):'Geral da obra'} · ${esc(row.servico||'Serviço não informado')}</div></div>
 <button type="button" class="linkbtn remove-material" data-id="${esc(row.id)}">Remover</button></div></div>`).join('');
 const materialOptions=materials.slice(0,50).map(m=>`<option value="${esc(m.id)}">${esc(m.descricao)} · ${esc(m.unidade)} (saldo ${esc(m.saldo)})</option>`).join('');
 const frontOptions=fronts.map(f=>`<option value="${f.id}">${esc(f.nome)}</option>`).join('');
 const serviceOptions=[
  ...Object.entries(SERVICES).map(([key,value])=>`<option value="${esc(key)}">${esc(value[0])}</option>`),
  ...services.filter(s=>!SERVICES['etapa:'+s.id]).map(s=>`<option value="etapa:${s.id}">${esc(s.nome)}</option>`)
 ].join('');
 sheet.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>Materiais · ${dateBR(day.date)}</h2>
 <div class="meta">Consumo real por obra, etapa e subetapa, vinculado ao estoque canônico.</div></div><button type="button" class="close">×</button></div>
 <div class="card"><strong>Materiais deste dia</strong><div class="meta">${day.materialsReviewed?'Conferidos':'Conferência pendente'} · O saldo será atualizado somente após confirmação no Desktop.</div>${entries||'<p class="meta">Nenhum consumo registrado.</p>'}</div>
 <div class="card"><div class="row"><div><strong>Catálogo da obra</strong><div class="meta">${materials.length} material(is) do estoque operacional${catalog?.updatedAt?' · '+esc(new Date(catalog.updatedAt).toLocaleDateString('pt-BR')):''}</div></div>
 <button type="button" id="refreshRdoCatalog" class="linkbtn">Atualizar</button></div>
 ${!materials.length?'<p class="meta">Cadastre uma entrada de material no estoque do Desktop e sincronize. Não será criado um estoque paralelo no celular.</p>':''}</div>
 <div class="form">
 <label>Pesquisar material<input id="rdoMaterialSearch" placeholder="Descrição ou unidade"></label><div class="row"><button type="button" id="rdoMaterialPrev" class="linkbtn" disabled>Anterior</button><span id="rdoMaterialPage" class="meta"></span><button type="button" id="rdoMaterialNext" class="linkbtn">Próxima</button></div><label>Material do estoque<select id="rdoMaterialSelect" ${materials.length?'':'disabled'}><option value="">Selecione o material</option>${materialOptions}</select></label>
 <label>Etapa de execução<select id="rdoMaterialFront"><option value="">Geral da obra</option>${frontOptions}</select></label>
 <label>Subetapa / serviço executado<select id="rdoMaterialService"><option value="">Selecione o serviço</option>${serviceOptions}</select></label>
 <label>Quantidade consumida <input id="rdoMaterialQuantity" type="text" inputmode="decimal" placeholder="Ex.: 12,5"></label>
 </div>
 <button type="button" id="addRdoMaterial" class="btn" style="width:100%" ${materials.length?'':'disabled'}>Adicionar consumo</button>
 <button type="button" id="confirmRdoMaterials" class="linkbtn" style="width:100%;margin-top:12px">${day.materials?.length?'Conferir consumo do dia':'Confirmar que não houve consumo'}</button>
 <div id="rdoMaterialError" class="meta" role="alert"></div></div>`;
 document.dispatchEvent(new CustomEvent('field:sheet-rendered'));sheet.showModal();
 const errorBox=sheet.querySelector('#rdoMaterialError'),showError=e=>{errorBox.textContent=e?.message||'Não foi possível salvar. Os dados permanecem no aparelho.'};
 sheet.querySelector('.close').addEventListener('click',()=>sheet.close());
 let materialPage=0;const materialSearch=sheet.querySelector('#rdoMaterialSearch'),materialSelect=sheet.querySelector('#rdoMaterialSelect');
 const showMaterials=()=>{const q=materialSearch.value.trim().toLocaleLowerCase('pt-BR'),filtered=materials.filter(m=>!q||(m.descricao+' '+m.unidade).toLocaleLowerCase('pt-BR').includes(q));const pages=Math.max(1,Math.ceil(filtered.length/50));materialPage=Math.max(0,Math.min(materialPage,pages-1));materialSelect.innerHTML='<option value="">Selecione o material</option>'+filtered.slice(materialPage*50,(materialPage+1)*50).map(m=>`<option value="${esc(m.id)}">${esc(m.descricao)} · ${esc(m.unidade)} (saldo ${esc(m.saldo)})</option>`).join('');sheet.querySelector('#rdoMaterialPage').textContent=`${materialPage+1}/${pages} · ${filtered.length} materiais`;sheet.querySelector('#rdoMaterialPrev').disabled=materialPage===0;sheet.querySelector('#rdoMaterialNext').disabled=materialPage>=pages-1};
 materialSearch.addEventListener('input',()=>{materialPage=0;showMaterials()});sheet.querySelector('#rdoMaterialPrev').addEventListener('click',()=>{materialPage--;showMaterials()});sheet.querySelector('#rdoMaterialNext').addEventListener('click',()=>{materialPage++;showMaterials()});showMaterials();
 let busy=false;const submit=async(fn)=>{
  if(busy)return;busy=true;const buttons=[...sheet.querySelectorAll('button')];buttons.forEach(button=>button.disabled=true);
  try{await fn();sheet.close();renderDay();openRdoMaterials()}
  catch(e){showError(e);buttons.forEach(button=>button.disabled=false)}
  finally{busy=false}
 };
 sheet.querySelector('#refreshRdoCatalog').addEventListener('click',()=>submit(async()=>{
  if(!window.multiuserRefreshCatalog)throw new Error('Atualização do catálogo indisponível nesta versão.')
  await window.multiuserRefreshCatalog()
 }));
 sheet.querySelector('#addRdoMaterial').addEventListener('click',()=>submit(async()=>{
  const materialId=sheet.querySelector('#rdoMaterialSelect').value,chosen=materials.find(m=>m.id===materialId)
  if(!chosen)throw new Error('Selecione um material do catálogo do estoque.')
  const service=sheet.querySelector('#rdoMaterialService').value
  if(!service)throw new Error('Associe o consumo a um serviço executado.')
  const line=materialLine({
   id:crypto.randomUUID(),material_id:chosen.id,descricao:chosen.descricao,unidade:chosen.unidade,
   quantidade:sheet.querySelector('#rdoMaterialQuantity').value,
   frente_id:sheet.querySelector('#rdoMaterialFront').value||null,servico:service
  })
  day.materials=day.materials||[];day.materials.push(line);day.materialsReviewed=false;await save()
 }));
 sheet.querySelectorAll('.remove-material').forEach(button=>button.addEventListener('click',()=>submit(async()=>{
  day.materials=day.materials.filter(row=>row.id!==button.dataset.id);day.materialsReviewed=false;await save()
 })));
 sheet.querySelector('#confirmRdoMaterials').addEventListener('click',async()=>{
  if(busy)return;busy=true;const button=sheet.querySelector('#confirmRdoMaterials');button.disabled=true;
  try{
   if(day.materials.some(row=>!row.material_id||!row.servico))throw new Error('Revise os materiais antigos e vincule cada consumo ao catálogo e ao serviço.')
   day.materialsReviewed=true;await save();sheet.close();renderDay();
   show('Materiais conferidos. A baixa ocorrerá após integração confirmada.')
  }catch(e){day.materialsReviewed=false;showError(e);button.disabled=false}
  finally{busy=false}
 });
}
function rdoProjectId(){return String(window.multiuserContext?.bootstrap?.membership?.projectId||window.multiuserContext?.bootstrap?.project?.id||'')}
async function rdoPhotoQueue(date){
 try{
  const db=await openDb(),tx=db.transaction('rdo_photo_queue','readonly'),req=tx.objectStore('rdo_photo_queue').getAll();
  const rows=await new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error)});
  db.close();return rows.filter(row=>row.projectId===rdoProjectId()&&(!date||row.date===date))
 }catch{return []}
}
async function photoQueuePut(row){
 const db=await openDb(),tx=db.transaction('rdo_photo_queue','readwrite');
 tx.objectStore('rdo_photo_queue').put(row,row.key);
 await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)});
 db.close()
}
async function photoQueueDelete(key){
 const db=await openDb(),tx=db.transaction('rdo_photo_queue','readwrite');
 tx.objectStore('rdo_photo_queue').delete(key);
 await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)});
 db.close()
}
async function photoBlob(file){
 if(!file||!String(file.type).startsWith('image/'))throw new Error('Selecione uma fotografia válida.')
 let image,src=null
 try{image=await createImageBitmap(file)}
 catch{
  src=URL.createObjectURL(file);
  const picture=new Image();picture.src=src;
  await picture.decode();image=picture
 }
 try{
  const originalWidth=image.width||image.naturalWidth,originalHeight=image.height||image.naturalHeight;
  if(!originalWidth||!originalHeight)throw new Error('Não foi possível ler a imagem selecionada.')
  let maxEdge=1400,quality=.76,blob=null;
  for(let attempt=0;attempt<6;attempt++){
   const scale=Math.min(1,maxEdge/Math.max(originalWidth,originalHeight))
   const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(originalWidth*scale));canvas.height=Math.max(1,Math.round(originalHeight*scale))
   canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height)
   blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality))
   if(blob&&blob.size<=480000)return blob
   maxEdge=Math.round(maxEdge*.8);quality=Math.max(.42,quality*.85)
  }
  throw new Error('Não foi possível comprimir a foto para menos de 500 KB.')
 }finally{image?.close?.();if(src)URL.revokeObjectURL(src)}
}
async function photoBase64(blob){
 return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]||'');r.onerror=()=>reject(r.error);r.readAsDataURL(blob)})
}
async function flushRdoPhotos(date){
 const queued=await rdoPhotoQueue(date);let uploaded=0;
 if(!navigator.onLine||!window.mobileRdoUploadPhoto)return {uploaded,pending:queued.length};
 for(const row of queued){
  const day=state.days?.[row.date];if(!day)continue;
  const image=await window.mobileRdoUploadPhoto({
   date:row.date,mimeType:row.blob.type,data:await photoBase64(row.blob),clientId:row.id
  });
  day.photos=day.photos||[];
  if(!day.photos.some(item=>item.id===image.id))day.photos.push(image)
  day.photosReviewed=false;day.photosReviewedFingerprint=null;
  await save();
  await photoQueueDelete(row.key);uploaded++
 }
 return {uploaded,pending:(await rdoPhotoQueue(date)).length}
}
async function openRdoPhotos(){
 const day=getDay(selectedDate,true);day.photos=day.photos||[];
 let uploadError='';
 try{await flushRdoPhotos(day.date)}catch(e){uploadError=e?.message||'Envio das fotos pendente.'}
 const queued=await rdoPhotoQueue(day.date),closed=day.rdoStatus==='ready_for_desktop';
 const photos=day.photos.map(photo=>`<div class="card" style="margin-top:8px"><div class="row">
 <div><strong>Foto do RDO</strong><div class="meta">${esc(photo.uploadedAt?new Date(photo.uploadedAt).toLocaleString('pt-BR'):'Arquivo enviado')} · ${Math.round(Number(photo.sizeBytes||0)/1024)} KB</div></div>
 <button type="button" class="linkbtn show-rdo-photo" data-id="${esc(photo.id)}">Visualizar</button>
 ${closed?'':`<button type="button" class="linkbtn delete-rdo-photo" data-id="${esc(photo.id)}">Excluir</button>`}</div></div>`).join('');
 const pending=queued.map(photo=>`<div class="card notice"><b>!</b><div><strong>Foto aguardando envio</strong><div class="meta">${esc(photo.createdAt)} · armazenada neste aparelho</div></div>
 <button type="button" class="linkbtn delete-queued-photo" data-key="${esc(photo.key)}">Excluir</button></div>`).join('');
 sheet.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>Fotos · ${dateBR(day.date)}</h2>
 <div class="meta">Evidências fotográficas do Diário de Obra</div></div><button type="button" class="close">×</button></div>
 <div class="card"><strong>${day.photos.length} evidência(s) anexada(s)</strong>
 <div class="meta">Fotos opcionais. Quando configurada, a armazenagem R2 usa uma infraestrutura separada do servidor próprio. O RDO funciona sem ela.</div>
 ${photos||'<p class="meta">Nenhuma foto registrada.</p>'}</div>
 ${pending}
 <div class="form">
 <label>Fotografar ou escolher imagem<input id="rdoPhotoInput" type="file" accept="image/*" capture="environment" ${closed?'disabled':''}></label>
 </div>
 <button type="button" id="sendQueuedRdoPhotos" class="linkbtn" style="width:100%">Enviar fotos pendentes (${queued.length})</button>
 <button type="button" id="confirmRdoPhotos" class="btn" style="width:100%" ${queued.length||closed?'disabled':''}>${day.photos.length?'Conferir evidências':'Confirmar dia sem fotos'}</button>
 ${closed?'<p class="meta">Para alterar fotos de um RDO enviado, reabra-o primeiro.</p>':''}
 <div id="rdoPhotoError" role="alert" class="meta">${esc(uploadError)}</div><div id="rdoPhotoPreview"></div></div>`;
 document.dispatchEvent(new CustomEvent('field:sheet-rendered'));sheet.showModal();
 const errorBox=sheet.querySelector('#rdoPhotoError'),showError=e=>{errorBox.textContent=e?.message||'Não foi possível concluir a operação.'};
 sheet.querySelector('.close').addEventListener('click',()=>sheet.close());
 const refresh=()=>{sheet.close();renderDay();void openRdoPhotos()};
 sheet.querySelector('#rdoPhotoInput').addEventListener('change',async event=>{
  const file=event.target.files?.[0];if(!file)return;
  event.target.disabled=true;
  try{
   const projectId=rdoProjectId();if(!projectId)throw new Error('Obra não identificada. Entre novamente.')
   const blob=await photoBlob(file),id=crypto.randomUUID(),key=projectId+':'+day.date+':'+id;
   await photoQueuePut({projectId,date:day.date,id,key,blob,createdAt:new Date().toISOString()});
   day.photosReviewed=false;day.photosReviewedFingerprint=null;
   await save();
   try{await flushRdoPhotos(day.date)}catch(e){showError(e)}
   refresh()
  }catch(e){showError(e);event.target.disabled=false}
 });
 sheet.querySelector('#sendQueuedRdoPhotos').addEventListener('click',async event=>{
  event.target.disabled=true;try{await flushRdoPhotos(day.date);refresh()}catch(e){showError(e);event.target.disabled=false}
 });
 sheet.querySelectorAll('.delete-queued-photo').forEach(button=>button.addEventListener('click',async()=>{
  try{await photoQueueDelete(button.dataset.key);refresh()}catch(e){showError(e)}
 }));
 sheet.querySelectorAll('.show-rdo-photo').forEach(button=>button.addEventListener('click',async()=>{
  try{
   if(!window.mobileRdoViewPhoto)throw new Error('Visualização de foto indisponível neste acesso.')
   const photo=await window.mobileRdoViewPhoto(button.dataset.id);
   const container=sheet.querySelector('#rdoPhotoPreview');container.textContent='';
   const img=document.createElement('img');img.alt='Evidência do Diário de Obra';img.style.cssText='width:100%;height:auto;border-radius:12px;margin-top:12px';
   img.src='data:'+photo.contentType+';base64,'+photo.data;container.append(img)
  }catch(e){showError(e)}
 }));
 sheet.querySelectorAll('.delete-rdo-photo').forEach(button=>button.addEventListener('click',async()=>{
  button.disabled=true;
  try{
   if(!window.mobileRdoDeletePhoto)throw new Error('Exclusão indisponível.')
   await window.mobileRdoDeletePhoto(day.date,button.dataset.id);
   day.photos=day.photos.filter(p=>p.id!==button.dataset.id);day.photosReviewed=false;day.photosReviewedFingerprint=null;
   await save();refresh()
  }catch(e){showError(e);button.disabled=false}
 }));
 sheet.querySelector('#confirmRdoPhotos').addEventListener('click',async event=>{
  event.target.disabled=true;
  try{
   if((await rdoPhotoQueue(day.date)).length)throw new Error('Ainda existem fotos aguardando envio. Reenvie ou remova antes de conferir.')
   day.photosReviewed=true;day.photosReviewedFingerprint=rdoPhotosFingerprint(day);
   await save();sheet.close();renderDay();show('Fotos e observações conferidas para o RDO.')
  }catch(e){showError(e);event.target.disabled=false}
 });
}
window.addEventListener('online',()=>{if(state?.days?.[selectedDate])void flushRdoPhotos(selectedDate).then(result=>{if(result.uploaded)renderDay()}).catch(()=>{})});
function openRdoOccurrences(){
 const day=getDay(selectedDate,true),issues=(state.issues||[]).filter(i=>i.status==='open');
 const events=(day.events||[]).map(e=>`<li><strong>${esc(e.time||'—')}</strong> ${esc(e.label||'Registro de obra')}</li>`).join('');
 const pending=issues.map(i=>`<li>${esc(i.title||'Pendência da obra')}</li>`).join('');
 sheet.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>Conferir ocorrências · ${dateBR(day.date)}</h2><div class="meta">Revise os registros desta data antes de confirmar o RDO.</div></div><button class="close" type="button" aria-label="Fechar">×</button></div>
 <div class="card"><strong>Registros do dia</strong>${events?`<ul class="rdo-occurrences-list">${events}</ul>`:'<p class="meta">Nenhuma ocorrência registrada nesta data.</p>'}</div>
 <div class="card"><strong>Pendências abertas na obra</strong>${pending?`<ul class="rdo-occurrences-list">${pending}</ul>`:'<p class="meta">Nenhuma pendência aberta.</p>'}</div>
 <div class="card"><strong>Observação do dia</strong><p class="meta">${day.note?esc(day.note):'Nenhuma observação adicionada.'}</p></div>
 <button id="confirmRdoOccurrences" class="btn" type="button">Confirmar conferência das ocorrências</button>
 <p class="meta" id="rdoOccurrenceError" role="alert"></p></div>`;
 document.dispatchEvent(new CustomEvent('field:sheet-rendered'));sheet.showModal();
 sheet.querySelector('.close')?.addEventListener('click',()=>sheet.close());
 sheet.querySelector('#confirmRdoOccurrences')?.addEventListener('click',async()=>{
  const button=sheet.querySelector('#confirmRdoOccurrences');
  if(button.disabled)return;
  button.disabled=true;
  const previous={reviewed:day.occurrencesReviewed,fingerprint:day.occurrencesReviewedFingerprint};
  day.occurrencesReviewed=true;day.occurrencesReviewedFingerprint=rdoOccurrencesFingerprint(day);
  try{await save();sheet.close();renderDay();show('Ocorrências conferidas para o fechamento.')}
  catch(e){day.occurrencesReviewed=previous.reviewed;day.occurrencesReviewedFingerprint=previous.fingerprint;sheet.querySelector('#rdoOccurrenceError').textContent=e?.message||'Falha ao salvar a conferência.';button.disabled=false}
 });
}
function openRdoReview(){
 const day=getDay(selectedDate,true),d=rdoDraftFor(day),missing=pendingRdoActions(d).map(item=>item.label);
 sheet.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>Revisão · ${dateBR(day.date)}</h2><div class="meta">Confira as informações antes de enviar para integração.</div></div><button class="close" type="button">×</button></div>
 <div class="metrics"><div class="metric"><span>Equipe</span><strong>${d.presentCount} / ${d.absentCount}</strong><div class="meta">presentes / faltas</div></div>
 <div class="metric"><span>Homem-hora</span><strong>${d.manHours.toFixed(2)}</strong></div></div>
 <div class="card"><strong>Produção</strong><div class="meta">${d.finishedSessions} sessão(ões) concluída(s)</div></div>
 <div class="card"><strong>Materiais</strong><div class="meta">${d.materialsCount} item(ns) · ${d.materialsReviewed?'Conferidos':'Conferência pendente'}</div>
 <button type="button" id="goRdoMaterials" class="linkbtn">Revisar materiais</button></div>
 <div class="card"><strong>Fotos e evidências</strong><div class="meta">${d.photosCount} foto(s) · ${d.photosReviewed?'Conferidas':'Revisão pendente'}</div>
 <button type="button" id="goRdoPhotos" class="linkbtn">Revisar evidências</button></div>
 <div class="card"><strong>Ocorrências e pendências</strong><div class="meta">${d.events.length} ocorrência(s) · ${d.openIssues.length} pendência(s)</div>${day.note?`<p>${esc(day.note)}</p>`:''}</div>
 ${missing.length?`<div class="card notice"><b>!</b><div><strong>Itens a conferir</strong><div class="meta">${missing.map(esc).join(' · ')}</div></div></div>`:'<div class="card notice"><b>✓</b><div><strong>Dados essenciais conferidos</strong><div class="meta">O RDO pode ser preparado para integração. Isso não confirma recebimento pelo Desktop nem baixa de estoque.</div></div></div>'}
 <button id="prepareRdo" class="btn" style="width:100%">${d.ready?'Preparar RDO para integração':'Salvar rascunho do RDO'}</button>
 <div id="rdoSubmitError" class="meta" role="alert"></div></div>`;
 document.dispatchEvent(new CustomEvent('field:sheet-rendered'));sheet.showModal();
 sheet.querySelector('.close').addEventListener('click',()=>sheet.close());
 sheet.querySelector('#goRdoMaterials').addEventListener('click',()=>{sheet.close();openRdoMaterials()});
 sheet.querySelector('#goRdoPhotos').addEventListener('click',()=>{sheet.close();void openRdoPhotos()});
 sheet.querySelector('#prepareRdo').addEventListener('click',async()=>{
  const button=sheet.querySelector('#prepareRdo');if(button.disabled)return;button.disabled=true;
  const oldStatus=day.rdoStatus,oldFingerprint=day.rdoClosedFingerprint;
  if(day.rdoDraft.ready&&!day.rdoSubmissionId)day.rdoSubmissionId=crypto.randomUUID();
  day.rdoDraft=rdoDraftFor(day);day.rdoStatus=day.rdoDraft.ready?'ready_for_desktop':'draft';
  day.rdoClosedFingerprint=day.rdoDraft.ready?rdoSourceFingerprint(day):null;
  try{await save();sheet.close();renderDay();show(day.rdoStatus==='ready_for_desktop'?'RDO preparado. Envio e integração ainda pendentes de confirmação.':'Rascunho salvo neste aparelho.')}
  catch(e){day.rdoStatus=oldStatus;day.rdoClosedFingerprint=oldFingerprint;sheet.querySelector('#rdoSubmitError').textContent=e?.message||'Falha ao salvar RDO.';button.disabled=false}
 });
}
function sessionEmployeeMinutes(session){const totals={};for(const seg of session.segments||[]){const start=timeMinutes(seg.start),end=timeMinutes(seg.end);if(start===null||end===null||end<start)continue;const events=[...(session.crewEvents||[])].filter(e=>{const t=timeMinutes(e.time);return t!==null&&t>start&&t<end}).sort((a,b)=>timeMinutes(a.time)-timeMinutes(b.time));let cursor=start,ids=crewAt(session,seg.start);const add=(until)=>{for(const id of ids)totals[id]=(totals[id]||0)+(until-cursor);cursor=until};for(const event of events){const t=timeMinutes(event.time);add(t);ids=event.employeeIds}add(end)}return totals}function employeeStats(id,daysBack=30){const cutoff=shiftDate(localISODate(),-(daysBack-1));let minutes=0,sessions=0,completed=0;for(const s of allSessions().filter(x=>x.state==='finished'&&x.date>=cutoff)){const byEmployee=sessionEmployeeMinutes(s),worked=Number(byEmployee[id]||0);if(!worked)continue;minutes+=worked;sessions++;if(s.result==='completed')completed++}return{hours:minutes/60,sessions,completed}}function plannedActualByService(daysBack=7){const cutoff=shiftDate(localISODate(),-(daysBack-1)),rows={};for(const [date,day] of Object.entries(state.days||{})){if(date<cutoff||date>localISODate())continue;for(const p of day.plans||[]){const r=rows[p.service]||(rows[p.service]={service:p.service,planned:0,executed:0,finished:0,completed:0,manHours:0});r.planned++;if((day.sessions||[]).some(s=>s.state==='finished'&&s.service===p.service&&Number(s.floor)===Number(p.floor)))r.executed++}for(const s of day.sessions||[]){if(s.state!=='finished')continue;const r=rows[s.service]||(rows[s.service]={service:s.service,planned:0,executed:0,finished:0,completed:0,manHours:0});r.finished++;r.manHours+=sessionManHours(s);if(s.result==='completed')r.completed++}}return Object.values(rows)}function completionDate(service,floor){return(state.history||[]).filter(h=>h.service===service&&Number(h.floor)===Number(floor)&&h.date).map(h=>h.date).sort().at(-1)||null}function scheduleHealth(service){let onTime=0,late=0,overdue=0,due=0;for(const f of state.floors||[]){const st=f.stages?.find(s=>s.service===service);if(!st?.targetDate||f.number<0)continue;due++;if(st.status==='completed'){const done=completionDate(service,f.number);if(done&&done<=st.targetDate)onTime++;else if(done)late++}else if(st.targetDate<localISODate())overdue++}return{onTime,late,overdue,due}}function serviceForecast(group){if(!group?.completed||!group.manHours)return null;const open=(state.floors||[]).filter(f=>f.number>=0).filter(f=>{const s=f.stages?.find(x=>x.service===group.service);return s&&s.status!=='completed'&&s.status!=='blocked'}).length,activeCrew=Math.max(1,state.employees.filter(e=>String(e.frontKey||'').startsWith(`${group.service}:`)).length),mhPerCompletion=group.manHours/group.completed;return{open,activeCrew,mhPerCompletion,days:open*mhPerCompletion/(activeCrew*8)}}function employeeChecks(selected=[]){const set=new Set(selected);return`<div class="crew-grid">${rdoPeople().map(e=>`<label class="crew-choice"><input type="checkbox" value="${e.id}" ${set.has(e.id)?'checked':''}><span>${esc(e.name)}</span></label>`).join('')}</div>`}
function sessionCard(s){const minutes=sessionMinutes(s),crew=(s.crewEvents?.[0]?.employeeIds||[]).map(employeeName),changes=(s.crewEvents||[]).slice(1),range=(s.segments||[]).map(x=>`${x.start}–${x.end||'...'}`).join(' · ');return`<div class="card session-card" data-session="${s.id}"><div class="row"><div><div class="title">${esc(SERVICES[s.service]?.[0]||s.service)} · ${floorLabel(Number(s.floor))}</div><div class="meta">${range||'Sem horário'} · ${minutes?`${formatMinutes(minutes)} produtivas`:'em curso'}</div><div class="meta">Equipe inicial: ${crew.map(esc).join(', ')||'não informada'}${s.corrected?' · Horários corrigidos':''}</div>${changes.map(e=>`<div class="meta">Equipe atualizada ${esc(e.time)} · ${e.employeeIds.map(employeeName).map(esc).join(', ')||'sem equipe'}</div>`).join('')}${s.result?`<div class="meta">Resultado físico: ${sessionResultLabel(s.result)}${s.note?` · ${esc(s.note)}`:''}</div>`:''}</div><span class="badge ${sessionTone(s.state)}">${sessionStateLabel(s.state)}</span></div><div class="session-actions">${s.state==='running'?'<button class="linkbtn session-pause">Pausar</button>':''}${s.state==='paused'?'<button class="linkbtn session-resume">Retomar</button>':''}${s.state!=='finished'?'<button class="btn session-finish">Concluir</button><button class="linkbtn session-crew">Atualizar equipe</button>':''}<button class="linkbtn session-edit">Editar horários</button><button class="linkbtn session-details">Detalhes</button></div></div>`}
function bindSessionCards(){document.querySelectorAll('.session-card').forEach(card=>{const id=card.dataset.session;card.querySelector('.session-pause')?.addEventListener('click',()=>pauseSession(id));card.querySelector('.session-resume')?.addEventListener('click',()=>resumeSession(id));card.querySelector('.session-finish')?.addEventListener('click',()=>openFinishSession(id));card.querySelector('.session-crew')?.addEventListener('click',()=>openCrewUpdate(id));card.querySelector('.session-edit')?.addEventListener('click',()=>openEditTimes(id));card.querySelector('.session-details')?.addEventListener('click',()=>openSessionDetails(id))})}
function openNewSession(prefill={}){const service=prefill.service||'afaq',floor=Number(prefill.floor??11),linked=linkedCrewIds(service,floor),preset=linked.length?linked:(prefill.employeeIds||[]),start=prefill.start||state.settings.defaultWorkStart||'07:30';(sheet.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>Novo apontamento</h2><div class="meta">Registre o executado sem alterar automaticamente o avanço físico.</div></div><button class="close">×</button></div><div class="form"><label>Serviço<select id="sservice">${Object.keys(SERVICES).length?'':'<option value="">Cadastre etapas e subetapas no Desktop</option>'}${Object.entries(SERVICES).map(([k,v])=>`<option value="${k}" ${k===service?'selected':''}>${v[0]}</option>`).join('')}</select></label><label>Pavimento<select id="sfloor">${state.floors.filter(f=>f.number>=0).map(f=>`<option value="${f.number}" ${f.number===floor?'selected':''}>${floorLabel(f.number)}</option>`).join('')}</select></label><label>Início<div class="time-inline"><input id="sstart" type="time" value="${start}"><button type="button" id="startNow" class="linkbtn">Agora</button></div></label><div><div class="form-label">Funcionários</div><div id="sessionCrew">${employeeChecks(preset)}</div></div></div><button class="btn" id="createSession">Criar apontamento</button></div>`, document.dispatchEvent(new CustomEvent('field:sheet-rendered')));sheet.showModal();sheet.querySelector('.close').addEventListener('click',()=>sheet.close());$('#startNow').addEventListener('click',()=>{$('#sstart').value=nowTime()});const syncCrew=()=>{const ids=linkedCrewIds($('#sservice').value,Number($('#sfloor').value));$('#sessionCrew').innerHTML=employeeChecks(ids)};$('#sservice').addEventListener('change',syncCrew);$('#sfloor').addEventListener('change',syncCrew);$('#createSession').addEventListener('click',async()=>{const ids=[...sheet.querySelectorAll('#sessionCrew input:checked')].map(i=>i.value),startValue=$('#sstart').value;if(!ids.length)return show('Selecione ao menos 1 funcionário.');if(timeMinutes(startValue)===null)return show('Informe um horário de início válido.');if(!$('#sservice').value){show('Cadastre as etapas e subetapas da obra no Desktop antes de registrar.');return}const d=getDay(selectedDate,true),session={id:crypto.randomUUID(),date:selectedDate,service:$('#sservice').value,floor:Number($('#sfloor').value),state:'running',segments:[{start:startValue,end:null}],crewEvents:[{time:startValue,employeeIds:ids}],result:null,note:'',corrected:false,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};d.sessions.push(session);await save();sheet.close();renderDay();show('Apontamento iniciado.')})}
async function pauseSession(id){const d=getDay(selectedDate,true),s=getSession(d,id),open=[...(s?.segments||[])].reverse().find(x=>!x.end);if(!s||s.state!=='running'||!open)return;open.end=safeActionTime(s);s.state='paused';s.updatedAt=new Date().toISOString();await save();renderDay();show('Apontamento pausado.')}
async function resumeSession(id){const d=getDay(selectedDate,true),s=getSession(d,id);if(!s||s.state!=='paused')return;const start=safeActionTime(s);s.segments.push({start,end:null});s.state='running';s.updatedAt=new Date().toISOString();await save();renderDay();show('Apontamento retomado.')}
function openFinishSession(id){const d=getDay(selectedDate,true),s=getSession(d,id);if(!s)return;const open=[...(s.segments||[])].reverse().find(x=>!x.end),endDefault=open?safeActionTime(s):(s.segments.at(-1)?.end||safeActionTime(s));(sheet.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>Concluir apontamento</h2><div class="meta">Tempo trabalhado e avanço físico são registrados separadamente.</div></div><button class="close">×</button></div><div class="form"><label>Fim<input id="send" type="time" value="${endDefault}"></label><label>Resultado físico<select id="sresult"><option value="in_progress">Continua em execução</option><option value="inspection">Verificação</option><option value="completed">Concluído</option><option value="blocked">Bloqueado</option><option value="no_progress">Sem avanço relevante</option></select></label><label>Observação<textarea id="snote" placeholder="Ex.: faltou material para finalizar"></textarea></label></div><button class="btn" id="finishSession">Salvar conclusão</button></div>`, document.dispatchEvent(new CustomEvent('field:sheet-rendered')));sheet.showModal();sheet.querySelector('.close').addEventListener('click',()=>sheet.close());$('#finishSession').addEventListener('click',async()=>{const end=$('#send').value;if(open){const a=timeMinutes(open.start),b=timeMinutes(end);if(a===null||b===null||b<a)return show('Horário de fim inválido.');open.end=end}const result=$('#sresult').value;s.state='finished';s.result=result;s.note=$('#snote').value.trim();s.updatedAt=new Date().toISOString();const stage=state.floors.find(f=>f.number===s.floor)?.stages.find(x=>x.service===s.service);let moved=null;if(result==='completed')moved=advanceFront(s.service,s.floor,s.date);else if(stage&&result!=='no_progress'){stage.status=result;upsertDayAssignment(s.date,s.service,s.floor,result,s.note,crewAt(s,end).length)}const movement=moved?` · ${floorLabel(moved.nextFloor)} aberto automaticamente`:'';d.events.push({id:`session-${s.id}`,time:end,label:`${serviceName(s.service)} ${floorLabel(s.floor)}: ${sessionResultLabel(result)}${movement}`});state.history.push({id:`session-${s.id}`,service:s.service,floor:s.floor,date:s.date,time:end,label:`${serviceName(s.service)} ${floorLabel(s.floor)}: ${sessionResultLabel(result)}${movement}`});await save();sheet.close();renderDay();show(moved?`Apontamento concluído. ${floorLabel(moved.nextFloor)} aberto automaticamente.`:'Apontamento concluído.')})}
function openCrewUpdate(id){const d=getDay(selectedDate,true),s=getSession(d,id);if(!s)return;const time=safeActionTime(s),current=crewAt(s,time);(sheet.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>Atualizar equipe</h2><div class="meta">A equipe anterior permanece no histórico.</div></div><button class="close">×</button></div><div class="form"><label>Horário<input id="crewTime" type="time" value="${time}"></label><div><div class="form-label">Funcionários a partir deste horário</div><div id="crewUpdateList">${employeeChecks(current)}</div></div></div><button class="btn" id="saveCrewUpdate">Salvar equipe</button></div>`, document.dispatchEvent(new CustomEvent('field:sheet-rendered')));sheet.showModal();sheet.querySelector('.close').addEventListener('click',()=>sheet.close());$('#saveCrewUpdate').addEventListener('click',async()=>{const ids=[...sheet.querySelectorAll('#crewUpdateList input:checked')].map(i=>i.value),t=$('#crewTime').value;if(!ids.length)return show('Selecione ao menos 1 funcionário.');if(timeMinutes(t)===null)return show('Informe um horário válido.');s.crewEvents.push({time:t,employeeIds:ids});s.crewEvents.sort((a,b)=>timeMinutes(a.time)-timeMinutes(b.time));s.updatedAt=new Date().toISOString();await save();sheet.close();renderDay();show('Equipe da sessão atualizada.')})}
function openEditTimes(id){const d=getDay(selectedDate,true),s=getSession(d,id);if(!s)return;(sheet.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>Editar horários</h2><div class="meta">A alteração ficará marcada como correção manual.</div></div><button class="close">×</button></div><div id="segmentEditor">${(s.segments||[]).map((seg,i)=>`<div class="segment-row" data-index="${i}"><label>Início<input class="seg-start" type="time" value="${seg.start}"></label><label>Fim<input class="seg-end" type="time" value="${seg.end||''}"></label></div>`).join('')}</div><button class="linkbtn" id="addSegment">+ Adicionar período</button><button class="btn" id="saveTimes">Salvar horários</button></div>`, document.dispatchEvent(new CustomEvent('field:sheet-rendered')));sheet.showModal();sheet.querySelector('.close').addEventListener('click',()=>sheet.close());$('#addSegment').addEventListener('click',()=>{$('#segmentEditor').insertAdjacentHTML('beforeend','<div class="segment-row"><label>Início<input class="seg-start" type="time"></label><label>Fim<input class="seg-end" type="time"></label></div>')});$('#saveTimes').addEventListener('click',async()=>{const segments=[...sheet.querySelectorAll('.segment-row')].map(r=>({start:r.querySelector('.seg-start').value,end:r.querySelector('.seg-end').value||null}));let prevEnd=null;for(const seg of segments){const a=timeMinutes(seg.start),b=seg.end?timeMinutes(seg.end):null;if(a===null||b===null||b<a||(prevEnd!==null&&a<prevEnd))return show('Revise a ordem dos horários.');prevEnd=b}s.segments=segments;s.corrected=true;if(s.state==='running'&&!segments.some(x=>!x.end))s.state='paused';s.updatedAt=new Date().toISOString();await save();sheet.close();renderDay();show('Horários corrigidos.')})}
function openSessionDetails(id){const d=getDay(selectedDate,false),s=getSession(d,id);if(!s)return;const minutes=sessionMinutes(s),man=sessionManHours(s),events=(s.crewEvents||[]).map((e,i)=>`<div class="timeline-item"><strong>${i?'Equipe atualizada':'Equipe inicial'} · ${esc(e.time)}</strong><div class="meta">${e.employeeIds.map(employeeName).map(esc).join(', ')}</div></div>`).join('');(sheet.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>${serviceName(s.service)} · ${floorLabel(s.floor)}</h2><div class="meta">${dateBR(s.date)}</div></div><button class="close">×</button></div><div class="metrics"><div class="metric"><span>Tempo produtivo</span><strong>${formatMinutes(minutes)}</strong></div><div class="metric"><span>Homem-hora</span><strong>${man.toFixed(2)}</strong></div></div><div class="session-timeline">${events}</div>${s.corrected?'<div class="card notice"><b>i</b><div><strong>Horários corrigidos</strong><div class="meta">Existe ajuste manual neste apontamento.</div></div></div>':''}${s.result?`<div class="card"><strong>Resultado físico</strong><div class="meta">${sessionResultLabel(s.result)}</div></div>`:''}</div>`, document.dispatchEvent(new CustomEvent('field:sheet-rendered')));sheet.showModal();sheet.querySelector('.close').addEventListener('click',()=>sheet.close())}
function renderDateNav(){return`<div class="date-nav premium-date-nav"><button id="prevDay" aria-label="Dia anterior">‹</button><label class="date-picker-shell"><span>${dateLong(selectedDate)}</span><input id="dayPicker" type="date" value="${selectedDate}" aria-label="Selecionar data"></label><button id="nextDay" aria-label="Próximo dia">›</button><button id="todayBtn" class="today-btn">Hoje</button></div>`}
async function selectDay(date){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return show('Data de diário inválida.');
 const stored=state.days?.[date],known=(state._remote?.dayKeys||[]).includes(date);
 if(!stored&&window.multiuserLoadDay){
  try{
   const saved=await window.multiuserLoadDay(date);
   if(saved){state.days=state.days||{};state.days[date]=saved}
   else if(known)return show('O diário existe no histórico, mas não pôde ser recuperado. Tente novamente.');
  }catch(e){return show(e?.message||'Não foi possível consultar o histórico.')}
 }else if(!stored&&known)return show('Consulte o histórico online antes de editar este dia.');
 selectedDate=date;renderDay();
}
function bindDateNav(){
 $('#prevDay').addEventListener('click',()=>void selectDay(shiftDate(selectedDate,-1)));
 $('#nextDay').addEventListener('click',()=>void selectDay(shiftDate(selectedDate,1)));
 $('#dayPicker').addEventListener('change',e=>{if(e.target.value)void selectDay(e.target.value)});
 $('#todayBtn').addEventListener('click',()=>void selectDay(localISODate()))
}
function renderDay(){const day=ensureDayContinuity(selectedDate),assignments=day.assignments||[],sessions=day.sessions||[],active=assignments.filter(a=>isActiveAssignment(a)),isSeed=day.date===BASE_DATE,kind=selectedDate===localISODate()?'Hoje':selectedDate<localISODate()?'Histórico':'Planejamento',pending=pendingForDay(day),rdoEligible=selectedDate<=localISODate();(content.innerHTML=`<section class="hero field-hero day-hero"><a class="hero-back" href="./sistema.html#portal" aria-label="Voltar ao painel geral">←</a><div class="day-hero-copy"><small>${kind} · ${esc(state.project?.name||'Obra')}</small><div class="date">${dateTitle(selectedDate)}</div></div><div class="stats"><div class="stat stat-present"><strong>${day.presentCount??'—'}</strong><span>presentes</span></div><div class="stat stat-absent"><strong>${day.absentCount??'—'}</strong><span>faltas</span></div><div class="stat stat-front"><strong>${sessions.filter(s=>s.state==='running'||s.state==='paused').length||active.length}</strong><span>etapas ativas</span></div></div></section>${renderDateNav()}<div class="quick-actions premium-quick-actions"><button type="button" class="quick-action" data-field-action="newSession"><strong>Iniciar apontamento</strong><span>Registrar produção e horário</span></button><button type="button" class="quick-action" data-field-action="reviewRdo"><strong>Revisar e fechar RDO</strong><span>Conferir fechamento do dia</span></button><button type="button" class="quick-action" data-screen="team"><span class="quick-action-glyph qa-team">◎</span><span class="quick-action-copy"><strong>Equipe</strong><span>Vincular funcionários às etapas</span></span></button><button type="button" class="quick-action" data-screen="issues"><span class="quick-action-glyph qa-issues">✓</span><span class="quick-action-copy"><strong>Pendências</strong><span>Qualidade e bloqueios</span></span></button><button type="button" class="quick-action" data-screen="more"><span class="quick-action-glyph qa-plan">↗</span><span class="quick-action-copy"><strong>Planejamento</strong><span>Produtividade e previsão</span></span></button><button type="button" class="quick-action" data-screen="settings"><span class="quick-action-glyph qa-settings">⚙</span><span class="quick-action-copy"><strong>Configurações</strong><span>Checklists e horários</span></span></button></div>${rdoEligible?`<div class="day-next-block"><button type="button" class="day-next" id="goRdoPending" aria-controls="rdoChecklist"><span class="day-next-icon">⌁</span><span><strong>Próximas ações · RDO</strong><small>${pending.length?`${pending.length} item(ns) aguardando ação em ${dateBR(selectedDate)}.`:day.rdoStatus==='ready_for_desktop'?'Integração confirmada pelo Desktop.':'Revisões concluídas. Confira o fechamento do RDO.'}</small></span><b>Ver RDO</b></button>${pending.length?`<ul class="rdo-next-items" aria-label="Itens pendentes do RDO">${pending.map(item=>`<li><button type="button" class="rdo-next-link" data-rdo-action="${esc(item.button)}"><strong>${esc(item.label)}</strong><small>${esc(item.detail)}</small></button></li>`).join('')}</ul>`:''}</div>`:''}<section class="section"><div class="section-head"><div><h2>Nota do dia</h2><p>Use para registrar ocorrências, decisões ou lembretes desta data.</p></div></div><div class="card"><textarea id="dayNote" class="day-note" placeholder="Escreva uma nota para ${dateBR(selectedDate)}">${esc(day.note||'')}</textarea><button id="saveDayNote" class="btn small-btn">Salvar nota</button></div></section><section class="section"><div class="section-head"><div><h2>Planejamento do dia</h2><p>O que deveria acontecer em ${dateBR(selectedDate)}.</p></div><button id="newPlan" class="linkbtn">+ Planejar</button></div>${(day.plans||[]).map(planCard).join('')||'<div class="empty card">Nenhum planejamento cadastrado para esta data.</div>'}</section><section id="productionSessions" class="section session-section" tabindex="-1"><div class="section-head"><div><h2>Apontamentos de produção</h2><p>Executado: tempo, equipe e resultado físico ficam separados.</p></div><button id="newSession" class="btn">+ Novo apontamento</button></div>${sessions.map(sessionCard).join('')||'<div class="empty card">Nenhum apontamento real nesta data.</div>'}</section>${assignments.length?`<section class="section"><div class="section-head"><div><h2>Produção registrada anteriormente</h2><p>${isSeed?'Registro legado preservado; o status real do pavimento prevalece.':'Histórico anterior desta data.'}</p></div></div>${assignments.map(a=>workCard(a,day.date)).join('')}</section>`:''}${(day.events||[]).length?`<section class="section"><div class="section-head"><div><h2>Movimentações</h2><p>Eventos registrados nesta data.</p></div></div>${day.events.map(e=>`<div class="card"><strong>${esc(e.time)}</strong><div class="meta">${esc(e.label)}</div></div>`).join('')}</section>`:''}${selectedDate<=localISODate()?rdoClosure(day):''}`, document.dispatchEvent(new CustomEvent('field:rendered')));bindDateNav();bindStages();bindSessionCards();$('#reviewRdo')?.addEventListener('click',openRdoReview);$('#openRdoMaterials')?.addEventListener('click',openRdoMaterials);
$('#openRdoPhotos')?.addEventListener('click',()=>void openRdoPhotos());
$('#openRdoOccurrences')?.addEventListener('click',openRdoOccurrences);
$('#goRdoPending')?.addEventListener('click',()=>document.querySelector('#rdoChecklist')?.scrollIntoView({block:'start',behavior:'smooth'}));
document.querySelectorAll('[data-rdo-action]').forEach(b=>b.addEventListener('click',()=>{const target=document.getElementById(b.dataset.rdoAction);if(target)target.click();else document.getElementById('rdoChecklist')?.scrollIntoView({block:'start'});}));
$('#goRdoTeam')?.addEventListener('click',()=>{screen='team';render()});
$('#goRdoProduction')?.addEventListener('click',()=>{const target=document.querySelector('#productionSessions');target?.scrollIntoView({behavior:'smooth',block:'start'});target?.focus({preventScroll:true});});
$('#reopenRdo')?.addEventListener('click',async()=>{
 const day=getDay(selectedDate,true);const previous={rdoStatus:day.rdoStatus,rdoClosedFingerprint:day.rdoClosedFingerprint,rdoSubmissionId:day.rdoSubmissionId};
 day.rdoStatus='draft';day.rdoClosedFingerprint=null;day.rdoSubmissionId=crypto.randomUUID();
 try{await save();renderDay();show('RDO reaberto. Será criada uma nova revisão ao fechar novamente.')}
 catch(e){Object.assign(day,previous);show(e?.message||'Falha ao reabrir o RDO.')}
});$('#refreshRdoStatus')?.addEventListener('click',async()=>{try{await window.multiuserRefreshReceipts?.();renderDay()}catch(e){show(e?.message||'Não foi possível atualizar a situação.')}});$('#saveDayNote').addEventListener('click',async()=>{const d=getDay(selectedDate,true);d.note=$('#dayNote').value.trim();await save();show('Nota do dia salva.')});$('#newPlan').addEventListener('click',openPlan);$('#newSession').addEventListener('click',()=>openNewSession());document.querySelectorAll('.plan-delete').forEach(b=>b.addEventListener('click',async()=>{const d=getDay(selectedDate,true);d.plans=d.plans.filter(p=>p.id!==b.dataset.id);await save();renderDay();show('Planejamento removido.')}));document.querySelectorAll('.plan-start').forEach(b=>b.addEventListener('click',()=>{const d=getDay(selectedDate,false),p=(d.plans||[]).find(x=>x.id===b.dataset.id);if(p)openNewSession({service:p.service,floor:p.floor})}))}
function planCard(p){return`<div class="card plan-card"><div><strong>${esc(SERVICES[p.service]?.[0]||p.service)} · ${floorLabel(Number(p.floor))}</strong><div class="meta">${p.crew} ${Number(p.crew)===1?'pessoa':'pessoas'}${p.note?` · ${esc(p.note)}`:''}</div></div><div class="plan-actions"><button class="linkbtn plan-start" data-id="${p.id}">Iniciar</button><button class="plan-delete" data-id="${p.id}" aria-label="Remover planejamento">×</button></div></div>`}
function openPlan(){(sheet.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>Planejar ${dateBR(selectedDate)}</h2><div class="meta">Defina a etapa prevista para este dia.</div></div><button class="close">×</button></div><div class="form"><label>Serviço<select id="pservice">${Object.keys(SERVICES).length?'':'<option value="">Cadastre etapas e subetapas no Desktop</option>'}${Object.entries(SERVICES).map(([k,v])=>`<option value="${k}">${v[0]}</option>`).join('')}</select></label><label>Pavimento<select id="pfloor">${state.floors.map(f=>`<option value="${f.number}">${floorLabel(f.number)}</option>`).join('')}</select></label><label>Pessoas<input id="pcrew" type="number" min="1" max="30" value="1"></label><label>Início<input id="pstart" type="time" value="${state.settings.defaultWorkStart||'07:30'}"></label><div><div class="form-label">Funcionários atribuídos</div><div id="planEmployees">${employeeChecks()}</div></div><label>Observação<textarea id="pnote" placeholder="Ex.: continuar distribuição"></textarea></label></div><button class="btn" id="savePlan">Salvar planejamento</button></div>`, document.dispatchEvent(new CustomEvent('field:sheet-rendered')));sheet.showModal();sheet.querySelector('.close').addEventListener('click',()=>sheet.close());$('#savePlan').addEventListener('click',async()=>{const crew=Math.max(1,Number($('#pcrew').value)||1),d=getDay(selectedDate,true);if(!$('#pservice').value){show('Cadastre as etapas e subetapas da obra no Desktop antes de registrar.');return}d.plans.push({id:crypto.randomUUID(),service:$('#pservice').value,floor:Number($('#pfloor').value),crew,startTime:$('#pstart').value||state.settings.defaultWorkStart||'07:30',employeeIds:[...sheet.querySelectorAll('#planEmployees input:checked')].map(i=>i.value),note:$('#pnote').value.trim()});await save();sheet.close();renderDay();show('Planejamento salvo.')})}
function workCard(s,date=BASE_DATE){const linked=state.floors.some(f=>f.number===s.floor),status=assignmentStatus(s,date),count=linkedCount(s.service,s.floor);let tag='Trabalhado',tone='progress';if(status==='completed'){tag='Concluído';tone='completed'}else if(status==='in_progress'){tag='Em execução';tone='progress'}else if(status==='released'){tag='Liberado';tone='released'}const body=`<div class="row"><div><div class="title">${esc(s.label)} · ${floorLabel(s.floor)}</div><div class="meta">${s.crew} ${s.crew===1?'pessoa':'pessoas'} · ${esc(s.note||'')}</div><div class="meta">${count} funcionário(s) vinculados nominalmente</div></div><span class="badge ${tone}">${tag}</span></div>`;return linked?`<button class="card work stage-open" data-floor="${s.floor}" data-service="${s.service}">${body}</button>`:`<div class="card work">${body}</div>`}
function renderFloors(){(content.innerHTML=`<div class="section-head"><div><h2>Pavimentos</h2><p>${FLOOR_NAMES.size?'Pavimentos cadastrados no escritório (Desktop).':`Mapa da obra: ${floorLabel(Number(state.project?.startFloor??0))} ao ${floorLabel(Number(state.project?.targetFloor??1))}.`}</p></div></div><div class="grid">${state.floors.length?state.floors.map(f=>{const locked=f.number<0&&!FLOOR_NAMES.has(f.number);return`<div class="card floor" data-floor="${f.number}"><div class="row"><strong>${esc(floorLabel(f.number))}${floorOpenCount(f.number)?` <span class="badge overdue" title="Pendências e ocorrências em aberto no escritório">${floorOpenCount(f.number)} em aberto</span>`:''}</strong><span>${locked?'Não liberado':`${progress(f)}%`}${f.legacy?' · fora do cadastro':''}</span></div><div class="bar"><span style="width:${locked?0:progress(f)}%"></span></div></div>`}).join(''):'<div class="card"><strong>Nenhum pavimento cadastrado</strong><p>Cadastre os pavimentos da obra no Desktop, em Etapas › Pavimentos. Eles aparecem aqui na próxima sincronização.</p></div>'}</div>`, document.dispatchEvent(new CustomEvent('field:rendered')));document.querySelectorAll('.floor').forEach(el=>el.addEventListener('click',()=>{selectedFloor=Number(el.dataset.floor);renderFloor()}))}
function renderFloor(){const f=state.floors.find(x=>x.number===selectedFloor);(content.innerHTML=`<button class="back" id="back">← Pavimentos</button><div class="section-head"><div><h2>${floorLabel(f.number)}</h2><p>${f.number<0?'Pavimento não liberado.':'Etapas, situação e metas da obra.'}</p></div></div><div class="stage-list">${f.stages.length?'':`<div class="empty-state card"><strong>Nenhuma etapa para acompanhar</strong><p class="meta">Cadastre as etapas e subetapas desta obra no Desktop. Elas aparecem aqui automaticamente na próxima sincronização.</p></div>`}${f.stages.map(s=>{const[tag,tone]=metaTag(s);return`<button class="stage stage-open" data-floor="${f.number}" data-service="${s.service}"><div><strong>${s.label}</strong><div class="meta">${f.number<0&&!FLOOR_NAMES.has(f.number)?'Pavimento não liberado':s.targetDate?`Meta ${dateBR(s.targetDate)}`:'Sem meta cadastrada'}${stagePending(f.number,s)?' · aguardando escritório':''}</div></div><span class="badge ${tone}">${tag}</span></button>`}).join('')}</div>`, document.dispatchEvent(new CustomEvent('field:rendered')));$('#back').addEventListener('click',()=>{selectedFloor=null;renderFloors()});bindStages()}
function bindStages(){document.querySelectorAll('.stage-open').forEach(b=>b.addEventListener('click',()=>openStage(Number(b.dataset.floor),b.dataset.service)))}
function openStage(floor,service){const f=state.floors.find(x=>x.number===floor),st=f.stages.find(x=>x.service===service),[tag,tone]=metaTag(st);if(floor<0){(sheet.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>${st.label} · ${floorLabel(floor)}</h2><div class="meta">Pavimento não liberado</div></div><button class="close">×</button></div><p><span class="badge ${tone}">${tag}</span></p><div class="card notice"><b>↯</b><div><strong>Etapa indisponível</strong><div class="meta">Este pavimento ainda não foi liberado para execução.</div></div></div></div>`, document.dispatchEvent(new CustomEvent('field:sheet-rendered')));sheet.showModal();sheet.querySelector('.close').addEventListener('click',()=>sheet.close());return}(sheet.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>${st.label} · ${floorLabel(floor)}</h2><div class="meta">${st.targetDate?`Meta da obra: ${dateBR(st.targetDate)}`:'Sem meta cadastrada'}</div></div><button class="close">×</button></div><p><span class="badge ${tone}">${tag}</span></p><div>${st.checklist.map(i=>`<label class="check"><input type="checkbox" data-id="${i.id}" ${i.checked?'checked':''}><span>${esc(i.label)}${i.required?' *':''}</span></label>`).join('')}</div><div style="margin-top:16px"><button class="btn" id="complete">Concluir etapa</button></div></div>`, document.dispatchEvent(new CustomEvent('field:sheet-rendered')));sheet.showModal();sheet.querySelector('.close').addEventListener('click',()=>sheet.close());sheet.querySelectorAll('input[type=checkbox]').forEach(i=>i.addEventListener('change',async()=>{st.checklist.find(x=>x.id===i.dataset.id).checked=i.checked;await save()}));$('#complete').addEventListener('click',async()=>{const missing=st.checklist.filter(i=>i.required&&!i.checked);if(missing.length)return show(`Faltam ${missing.length} item(ns) do checklist.`);if(st.status==='completed')return show('Esta etapa já está concluída.');const moved=advanceFront(service,floor,selectedDate),time=nowTime(),d=getDay(selectedDate,true),label=moved?`${st.label} ${floorLabel(floor)} concluído · ${floorLabel(moved.nextFloor)} aberto automaticamente`:`${st.label} ${floorLabel(floor)} concluído`;d.events.push({id:crypto.randomUUID(),time,label});state.history.push({id:crypto.randomUUID(),service,floor,date:selectedDate,time,label});await save();sheet.close();render();show(moved?(moved.crewCount?`${st.label} do ${floorLabel(floor)} concluído. ${floorLabel(moved.nextFloor)} aberto com ${moved.crewCount} funcionário(s).`:`${st.label} do ${floorLabel(floor)} concluído. ${floorLabel(moved.nextFloor)} liberado automaticamente.`):`${st.label} do ${floorLabel(floor)} concluído.`)})}
function openCompensationDialog(){
 if(window.multiuserContext?.role!=='admin'){show('Apenas o administrador pode registrar compensações.');return}
 const available=state.employees.filter(e=>Number(e.compensationDays)>0);
 if(!available.length){show('Nenhum saldo nominal para compensar.');return}
 const today=localISODate();
 sheet.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>Registrar compensação</h2><p class="meta">Selecione o funcionário e confirme um dia efetivamente compensado. Nenhum saldo será reduzido automaticamente.</p></div><button type="button" class="close" aria-label="Fechar">×</button></div>
 <div class="form"><label>Funcionário<select id="compensationEmployee"><option value="">Selecione quem realizou a compensação</option>${available.map(e=>`<option value="${esc(e.id)}">${esc(e.name)} · ${Number(e.compensationDays)} dia(s) pendente(s)</option>`).join('')}</select></label>
 <label>Data da compensação<input type="date" id="compensationDate" value="${today}" max="${today}"></label></div>
 <div class="card"><strong>Registro individual</strong><p class="meta">A ação desconta 1 dia do saldo do funcionário selecionado e registra uma ocorrência auditável na obra. Não altera saldos de outras pessoas.</p></div>
 <button type="button" class="btn" id="confirmCompensation" style="width:100%">Confirmar compensação de 1 dia</button>
 <p id="compensationError" class="meta" role="alert"></p></div>`;
 document.dispatchEvent(new CustomEvent('field:sheet-rendered'));sheet.showModal();
 sheet.querySelector('.close')?.addEventListener('click',()=>sheet.close());
 sheet.querySelector('#confirmCompensation')?.addEventListener('click',async()=>{
  const button=sheet.querySelector('#confirmCompensation');
  if(button.disabled)return;
  const id=sheet.querySelector('#compensationEmployee').value;
  const date=sheet.querySelector('#compensationDate').value;
  const employee=state.employees.find(e=>e.id===id);
  const error=sheet.querySelector('#compensationError');
  if(window.multiuserContext?.role!=='admin'){error.textContent='Acesso restrito ao administrador.';return}
  if(!date||date>localISODate()){error.textContent='Informe uma data válida que não esteja no futuro.';return}
  let transaction;
  try{transaction=recordCompensation(employee,{date,id:crypto.randomUUID(),time:nowTime()})}
  catch(e){error.textContent=e?.message||'Não foi possível validar a compensação.';return}
  button.disabled=true;
  const previousBalance=employee.compensationDays,previousHistory=state.history||[];
  employee.compensationDays=transaction.employee.compensationDays;
  state.history=[...previousHistory,transaction.event];
  try{await save();sheet.close();renderTeam();show('Compensação individual registrada e sincronizada.')}
  catch(e){employee.compensationDays=previousBalance;state.history=previousHistory;error.textContent=e?.message||'Falha ao registrar compensação.';button.disabled=false}
 });
}
function renderTeam(){const date=localISODate(),day=ensureDayContinuity(date),saturday=state.employees.filter(e=>e.compensationDays>0),options=frontOptions();(content.innerHTML=`<div class="section-head"><div><h2>Equipe</h2><p>${teamPeople().length} cadastrado(s) · referência ${dateBR(day.date)}: ${day.presentCount??0} presentes e ${day.absentCount??0} falta(s).</p></div></div><div class="card"><strong>Vinculação por etapa</strong><div class="meta">Selecione a etapa de cada funcionário. A alteração fica salva e sincronizada com a obra.</div></div>${teamPeople().length?'':`<div class="card empty-state"><strong>Nenhum funcionário nesta obra</strong><p class="meta">Aloque os funcionários a esta obra no Desktop (Pessoas & RH). Eles aparecem aqui na próxima sincronização.</p></div>`}${teamPeople().map((e,i)=>{const att=attendanceStatus(e,day);return`<div class="card employee"><div class="avatar">${i+1}</div><div class="employee-main"><strong>${esc(e.name)}</strong><small>${e.canonical?'Cadastro do Desktop':e.compensationDays+' dia(s) a compensar'}${(()=>{const st=employeeStats(e.id);return st.sessions?` · ${st.hours.toFixed(1)} HH/30d · ${st.sessions} sessão(ões)`:''})()}</small><label class="front-label">Etapa<select class="front-select" data-id="${e.id}" ${e.canonical?'disabled title="Vínculo por etapa disponível para a equipe do celular"':''}><option value="">Sem etapa</option>${options.map(o=>`<option value="${esc(o.key)}" ${e.frontKey===o.key?'selected':''}>${esc(o.label)} · ${floorLabel(o.floor)}</option>`).join('')}</select></label></div><button class="att ${att}" data-id="${e.id}">${att==='absent'?'Faltou':att==='present'?'Presente':'Não registrado'}</button></div>`}).join('')}<section class="section"><div class="section-head"><div><h2>Compensações pendentes</h2><p>Registre individualmente os dias compensados após conferência da escala.</p></div></div><div class="card"><strong>${saturday.length} funcionário(s) com saldo nominal</strong><div class="meta">${saturday.map(e=>e.name).join(' · ')||'Nenhum nome associado ainda.'}</div><div class="meta">Além disso, ${state.settings.unassignedCompensationDays} dia(s) estão sem funcionário definido.</div>${window.multiuserContext?.role==='admin'&&saturday.length?'<button id="compensate" class="linkbtn" style="margin-top:12px">Registrar compensação</button>':''}</div></section>`, document.dispatchEvent(new CustomEvent('field:rendered')));document.querySelectorAll('.front-select').forEach(sel=>sel.addEventListener('change',async()=>{const e=state.employees.find(x=>x.id===sel.dataset.id);if(!e)return;const before=e.frontKey;e.frontKey=sel.value;if(sel.value){const[service,floorText]=splitFrontKey(sel.value),floor=Number(floorText),stage=state.floors.find(f=>f.number===floor)?.stages.find(s=>s.service===service);if(stage&&stage.status==='not_started')stage.status='released';upsertDayAssignment(date,service,floor,stage?.status||'released','Equipe vinculada à etapa',linkedCount(service,floor))}if(before&&before!==sel.value){const[oldService,oldFloorText]=splitFrontKey(before),oldFloor=Number(oldFloorText),oldAssignment=getDay(date,true).assignments.find(a=>assignmentKey(a)===`${oldService}:${oldFloor}`);if(oldAssignment&&linkedCount(oldService,oldFloor)===0)oldAssignment.crew=0}await save();show(e.frontKey?'Etapa vinculada.':'Funcionário sem etapa.')}));document.querySelectorAll('.att').forEach(b=>b.addEventListener('click',async()=>{const d=getDay(date,true),e=teamPeople().find(x=>x.id===b.dataset.id),was=attendanceStatus(e,d),next=was==='unmarked'?'present':was==='present'?'absent':'present';if(window.multiuserAttendance){try{const result=await window.multiuserAttendance(e.id,next);Object.assign(e,result.employee);Object.assign(d,result.day);d.attendance=d.attendance||{};await save();renderTeam()}catch{show('Não foi possível sincronizar a presença.')}}else{d.attendance=d.attendance||{};d.attendance[e.id]=next;d.presentCount=Object.values(d.attendance).filter(v=>v==='present').length;d.absentCount=Object.values(d.attendance).filter(v=>v==='absent').length;e.attendance=next;if(next==='absent'&&was!=='absent')e.compensationDays+=1;if(was==='absent'&&next!=='absent')e.compensationDays=Math.max(0,e.compensationDays-1);await save();renderTeam()}}));$('#compensate')?.addEventListener('click',openCompensationDialog)}
function renderIssues(){const open=state.issues.filter(i=>i.status==='open');(content.innerHTML=`<div class="section-head"><div><h2>Pendências</h2><p>Qualidade e bloqueios.</p></div><button class="linkbtn" id="newIssue">+ Nova</button></div>${open.map(i=>`<div class="card"><div class="row"><strong>${esc(i.title)}</strong><span class="badge ${i.type==='blocked'?'blocked':'progress'}">${i.type==='blocked'?'Bloqueio':'Pendência'}</span></div><div class="meta">${floorLabel(i.floor)} · ${serviceName(i.service)}${i.external?' · responsabilidade externa':''}</div><p>${esc(i.reason||'')}</p></div>`).join('')||'<div class="empty">Nenhuma pendência aberta.</div>'}`, document.dispatchEvent(new CustomEvent('field:rendered')));$('#newIssue').addEventListener('click',openIssue)}
function openIssue(){(sheet.innerHTML=`<div class="sheet"><div class="sheet-head"><div><h2>Nova pendência</h2><div class="meta">Registre o problema no contexto da obra.</div></div><button class="close">×</button></div><div class="form"><label>Tipo<select id="itype"><option value="quality">Pendência de qualidade</option><option value="blocked">Bloqueio</option></select></label><label>Pavimento<select id="ifloor">${state.floors.map(f=>`<option value="${f.number}">${floorLabel(f.number)}</option>`).join('')}</select></label><label>Local (opcional)<select id="iplace"></select></label><label>Serviço<select id="iservice">${Object.keys(SERVICES).length?'':'<option value="">Cadastre etapas e subetapas no Desktop</option>'}${Object.entries(SERVICES).map(([k,v])=>`<option value="${k}">${v[0]}</option>`).join('')}</select></label><label>Título<input id="ititle" placeholder="Ex.: ponto fora de posição"></label><label>Descrição<textarea id="ireason"></textarea></label></div><button class="btn" id="saveIssue">Salvar pendência</button></div>`, document.dispatchEvent(new CustomEvent('field:sheet-rendered')));sheet.showModal();sheet.querySelector('.close').addEventListener('click',()=>sheet.close());const fillPlaces=()=>{const n=Number($('#ifloor').value),list=placesOf(n);$('#iplace').innerHTML=`<option value="">${list.length?'Todo o pavimento':'Sem complementos cadastrados'}</option>`+list.map(p=>`<option value="${p.id}">${esc(p.nome)}</option>`).join('');$('#iplace').disabled=!list.length};$('#ifloor').addEventListener('change',fillPlaces);fillPlaces();$('#saveIssue').addEventListener('click',async()=>{const title=$('#ititle').value.trim();if(!title)return show('Informe um título.');if(!$('#iservice').value){show('Cadastre as etapas e subetapas da obra no Desktop antes de registrar.');return}state.issues.push({id:crypto.randomUUID(),type:$('#itype').value,title,floor:Number($('#ifloor').value),...($('#iplace').value?{placeId:Number($('#iplace').value)}:{}),service:$('#iservice').value,reason:$('#ireason').value.trim(),external:false,status:'open'});await save();sheet.close();renderIssues();show('Pendência registrada.')})}
function renderSettings(){const tpl=state.checklistTemplates[selectedChecklistService]||[];(content.innerHTML=`<button class="back" data-screen="today">← Dias</button><div class="section-head"><div><h2>Configurações</h2><p>Administre parâmetros operacionais e modelos das etapas.</p></div></div><section class="card settings-card"><div class="section-head"><div><strong>Jornada</strong><p>O horário é apenas uma sugestão para novos apontamentos e pode ser corrigido depois.</p></div></div><label class="config-label">Horário padrão de início<input id="defaultStart" type="time" value="${esc(state.settings.defaultWorkStart||'07:30')}"></label><button id="saveDefaultStart" class="btn small-btn">Salvar horário</button></section><section class="card settings-card"><div class="section-head"><div><strong>Checklists por etapa</strong><p>Alterações são aplicadas apenas às etapas ainda não concluídas. Etapas concluídas preservam o histórico.</p></div></div><label class="config-label">Etapa<select id="checkService">${Object.keys(SERVICES).length?'':'<option value="">Cadastre etapas e subetapas no Desktop</option>'}${Object.entries(SERVICES).map(([k,v])=>`<option value="${k}" ${k===selectedChecklistService?'selected':''}>${v[0]}</option>`).join('')}</select></label><div id="checkAdmin" class="check-admin">${tpl.map(adminRow).join('')}</div><div class="settings-actions"><button id="addCheckItem" class="linkbtn">+ Adicionar item</button><button id="saveCheckModel" class="btn">Salvar modelo</button></div></section>`, document.dispatchEvent(new CustomEvent('field:rendered')));$('#saveDefaultStart').addEventListener('click',async()=>{const v=$('#defaultStart').value;if(timeMinutes(v)===null)return show('Informe um horário válido.');state.settings.defaultWorkStart=v;await save();show('Horário padrão salvo.')});$('#checkService').addEventListener('change',e=>{selectedChecklistService=e.target.value;renderSettings()});$('#addCheckItem').addEventListener('click',()=>{$('#checkAdmin').insertAdjacentHTML('beforeend',adminRow({id:`tmp-${crypto.randomUUID()}`,label:'',required:true}));bindAdminRows();const inputs=document.querySelectorAll('.check-label-input');inputs[inputs.length-1]?.focus()});$('#saveCheckModel').addEventListener('click',saveChecklistModel);bindAdminRows()}
function adminRow(i){return`<div class="check-admin-row" data-id="${esc(i.id)}"><input class="check-label-input" value="${esc(i.label)}" placeholder="Item do checklist"><label class="required-toggle"><input class="check-required" type="checkbox" ${i.required?'checked':''}>Obrigatório</label><button class="remove-check" type="button" aria-label="Remover item">×</button></div>`}
function bindAdminRows(){document.querySelectorAll('.remove-check').forEach(b=>{b.onclick=()=>b.closest('.check-admin-row').remove()})}
async function saveChecklistModel(){const rows=[...document.querySelectorAll('.check-admin-row')],items=rows.map((r,i)=>({id:r.dataset.id.startsWith('tmp-')?`${selectedChecklistService}-${crypto.randomUUID()}`:r.dataset.id||`${selectedChecklistService}-${i}`,label:r.querySelector('.check-label-input').value.trim(),required:r.querySelector('.check-required').checked})).filter(i=>i.label);state.checklistTemplates[selectedChecklistService]=items;state.floors.forEach(f=>{const st=f.stages.find(s=>s.service===selectedChecklistService);if(!st||st.status==='completed')return;const old=st.checklist||[];st.checklist=items.map(item=>{const prev=old.find(x=>x.id===item.id)||old.find(x=>x.label===item.label);return{...item,checked:prev?.checked||false}})});await save();renderSettings();show('Modelo salvo e aplicado às etapas abertas.')}
function days(baseCrew,baseDays,actual,eff=.7){const effective=actual<=baseCrew?actual:baseCrew+(actual-baseCrew)*eff;return baseDays*baseCrew/effective}
function renderMore(){const productivity=productivityByService(),compare=plannedActualByService(),today=getDay(localISODate(),false),todayPlanned=(today.plans||[]).length,todayFinished=(today.sessions||[]).filter(s=>s.state==='finished').length,weekPlanned=compare.reduce((n,r)=>n+r.planned,0),weekExecuted=compare.reduce((n,r)=>n+r.executed,0),weekPct=weekPlanned?Math.round(weekExecuted/weekPlanned*100):0;(content.innerHTML=`<div class="section-head"><div><h2>Planejamento</h2><p>Previsto × realizado, produtividade e tendência a partir dos apontamentos reais.</p></div></div><div class="metrics planning-top"><div class="metric"><span>Planejado hoje</span><strong>${todayPlanned}</strong></div><div class="metric"><span>Executado hoje</span><strong>${todayFinished}</strong></div><div class="metric"><span>Aderência 7 dias</span><strong>${weekPlanned?`${weekPct}%`:'—'}</strong></div><div class="metric"><span>Faltas médias/semana</span><strong>${Number(state.settings.averageWeeklyAbsences||0)}</strong></div></div><section class="section"><div class="section-head"><div><h2>Previsto × realizado · 7 dias</h2><p>Um planejamento conta como realizado quando existe sessão concluída da mesma etapa e pavimento.</p></div></div>${compare.length?compare.map(r=>{const pct=r.planned?Math.round(r.executed/r.planned*100):null,tone=pct===null?'':pct>=90?'completed':pct>=70?'released':'overdue';return`<div class="card comparison-card"><div class="row"><div><strong>${esc(SERVICES[r.service]?.[0]||r.service)}</strong><div class="meta">${r.planned} planejado(s) · ${r.executed} executado(s) · ${r.completed} conclusão(ões)</div></div><span class="badge ${tone}">${pct===null?'Sem meta':`${pct}%`}</span></div><div class="comparison-bar"><i style="width:${Math.min(100,pct||0)}%"></i></div><div class="meta">${r.manHours.toFixed(1)} HH no período</div></div>`}).join(''):'<div class="empty card">Cadastre planejamentos e finalize sessões para formar a comparação.</div>'}</section><section class="section"><div class="section-head"><div><h2>Produtividade real</h2><p>Histórico acumulado das sessões encerradas.</p></div></div>${productivity.length?productivity.map(g=>{const health=scheduleHealth(g.service),forecast=serviceForecast(g);return`<div class="card productivity-card"><div class="row"><strong>${SERVICES[g.service]?.[0]||g.service}</strong><span class="badge completed">${g.sessions} sessão(ões)</span></div><div class="metrics compact-metrics"><div class="metric"><span>Horas produtivas</span><strong>${(g.minutes/60).toFixed(1)}h</strong></div><div class="metric"><span>Homem-hora</span><strong>${g.manHours.toFixed(1)}</strong></div></div><div class="meta">Conclusões físicas: ${g.completed}${g.completed?` · ${g.manHours/g.completed>=0?(g.manHours/g.completed).toFixed(1):'—'} HH/conclusão`:''}</div><div class="productivity-signals"><span>${health.overdue} meta(s) vencida(s)</span><span>${health.onTime} no prazo</span><span>${health.late} concluída(s) após meta</span></div>${forecast?`<div class="forecast"><b>Projeção operacional</b><span>${forecast.open} etapa(s) abertas · equipe atual ${forecast.activeCrew} · ~${forecast.days.toFixed(1)} dia(s) úteis no ritmo histórico</span></div>`:''}</div>`}).join(''):'<div class="empty card">Ainda não há sessões concluídas suficientes para produtividade real.</div>'}</section><section class="section card"><strong>Simulador de equipe · AF/AQ</strong><div class="meta">Base teórica atual: 4 pessoas · 5 dias/pavimento. O simulador não altera o planejamento salvo.</div><input class="range" id="crew" type="range" min="4" max="8" value="6"><div class="metrics" style="margin-top:12px"><div class="metric"><span>Equipe</span><strong id="crewVal">6</strong></div><div class="metric"><span>Ciclo estimado</span><strong id="cycle"></strong></div></div></section><button type="button" class="quick-action single-action" data-screen="settings"><strong>Configurações</strong><span>Horário padrão e checklists das etapas</span></button><section class="section card"><strong>Instalar no iPhone</strong><p class="meta">Abra no Safari → Compartilhar → Adicionar à Tela de Início. O app abre em modo standalone e guarda os dados deste aparelho.</p></section>`, document.dispatchEvent(new CustomEvent('field:rendered')));const r=$('#crew'),update=()=>{$('#crewVal').textContent=r.value;$('#cycle').textContent=`${days(4,5,Number(r.value)).toFixed(2)} d`};r?.addEventListener('input',update);if(r)update()}
function bridgeLabel(entity){return({frentes_obra:'Etapa',tarefas_obra:'Tarefa',rdos:'RDO',cronograma_etapas:'Cronograma'})[entity]||entity}
function bridgeTitle(item){const p=item?.payload||{};if(item.entity==='frentes_obra')return p.nome||`Etapa #${item.localId}`;if(item.entity==='tarefas_obra')return p.titulo||`Tarefa #${item.localId}`;if(item.entity==='rdos')return `RDO ${p.data||`#${item.localId}`}`;if(item.entity==='cronograma_etapas')return p.nome||`Programação #${item.localId}`;return`#${item.localId}`}
function bridgeMeta(item){const p=item?.payload||{};if(item.entity==='tarefas_obra')return`${p.status||'aberta'}${p.prazo?` · prazo ${dateBR(p.prazo)}`:''}`;if(item.entity==='frentes_obra')return String(p.status||'ativa');if(item.entity==='rdos')return String(p.status||'rascunho');if(item.entity==='cronograma_etapas')return`${p.status||'pendente'} · ${Number(p.percentual_realizado||0)}%`;return''}
function bridgeAction(item){const p=item?.payload||{};if(item.entity==='tarefas_obra')return p.status==='concluida'?['Reabrir',{status:'aberta',concluido_em:null}]:['Concluir',{status:'concluida',concluido_em:new Date().toISOString()}];if(item.entity==='frentes_obra')return p.status==='concluida'?['Reabrir',{status:'ativa'}]:['Concluir',{status:'concluida'}];if(item.entity==='rdos')return null;if(item.entity==='cronograma_etapas'){const n=Math.min(100,Number(p.percentual_realizado||0)+10);return[`Avançar para ${n}%`,{percentual_realizado:n,status:n>=100?'concluido':p.status||'em_andamento'}]}return null}
function conflictFieldLabel(key){return({status:'Status',titulo:'Título',nome:'Nome',responsavel:'Responsável',prazo:'Prazo',prioridade:'Prioridade',descricao:'Descrição',observacoes:'Observações',percentual_realizado:'Progresso',clima:'Clima',atividades:'Atividades'}[key]||key)}
function conflictValue(value){if(value===null||value===undefined||value==='')return'—';if(Array.isArray(value))return value.map(conflictValue).join(', ');if(typeof value==='object')return JSON.stringify(value);return String(value)}
function conflictCurrentItem(conflict,items){return items.find(item=>item.entity===conflict.entity&&Number(item.localId)===Number(conflict.localId)&&String(item.sourceDeviceId||'')===String(conflict.sourceDeviceId||''))}
function conflictDiff(conflict,items){const current=conflictCurrentItem(conflict,items),obra=current?.payload||{},computer=conflict?.change?.payload||{},keys=Array.from(new Set([...Object.keys(obra),...Object.keys(computer)])).filter(key=>!['deleted','updatedAt','lastAppliedChangeId','appliedChangeIds'].includes(key)),changed=keys.filter(key=>JSON.stringify(obra[key]??null)!==JSON.stringify(computer[key]??null)).slice(0,6);if(!changed.length)return'<div class="meta">As duas versões foram alteradas em momentos diferentes. Escolha qual deve prevalecer.</div>';return`<div class="conflict-diff"><div class="conflict-diff-head"><span>Campo</span><span>Obra360</span><span>Computador</span></div>${changed.map(key=>`<div class="conflict-diff-row"><strong>${esc(conflictFieldLabel(key))}</strong><span>${esc(conflictValue(obra[key]))}</span><span>${esc(conflictValue(computer[key]))}</span></div>`).join('')}</div>`}
async function editBridge(item,patch){if(!window.mobileBridgeUpdate)return show('Seu perfil não pode alterar este item.');try{await window.mobileBridgeUpdate({entity:item.entity,localId:item.localId,sourceDeviceId:item.sourceDeviceId,patch});state=await window.multiuserReloadProject();renderObra360();show('Alteração salva na obra. O Desktop receberá automaticamente quando estiver conectado.')}catch(e){show(e?.message||'Não foi possível atualizar.')}}
function bridgeDomainSection(title,description,entity,items){const rows=items.filter(item=>item.entity===entity);return`<section class="section"><div class="section-head"><div><h2>${title}</h2><p>${description}</p></div></div>${rows.map(item=>{const action=bridgeAction(item);return`<div class="card bridge-card"><div class="row"><div><span class="badge released">${bridgeLabel(item.entity)}</span><strong class="bridge-title">${esc(bridgeTitle(item))}</strong><div class="meta">${esc(bridgeMeta(item))} · Origem: computador</div></div>${action?`<button class="linkbtn bridge-action" data-key="${esc(`${item.entity}:${item.localId}:${item.sourceDeviceId}`)}">${esc(action[0])}</button>`:''}</div></div>`}).join('')||'<div class="empty card">Nenhum registro nesta área.</div>'}</section>`}
function renderObra360(){const bridge=state.desktopBridge||{},items=['fronts','tasks','rdos','schedule'].flatMap(k=>Array.isArray(bridge[k])?bridge[k]:[]).filter(x=>!x.deleted),conflicts=window.mobileSyncConflicts||[],today=getDay(localISODate(),false),active=(today.assignments||[]).filter(isActiveAssignment);(content.innerHTML=`<section class="hero"><small>Operação da obra</small><div class="date">Obra</div><div class="stats"><div class="stat"><strong>${active.length}</strong><span>etapas hoje</span></div><div class="stat"><strong>${items.length}</strong><span>registros integrados</span></div><div class="stat"><strong>${conflicts.length}</strong><span>conflitos</span></div></div></section><div class="quick-actions"><button class="quick-action" data-screen="floors"><strong>Pavimentos</strong><span>Etapas e checklists</span></button><button class="quick-action" data-screen="issues"><strong>Pendências</strong><span>Qualidade e bloqueios</span></button><button class="quick-action" data-screen="more"><strong>Planejamento</strong><span>Produtividade e previsão</span></button><button class="quick-action" data-screen="settings"><strong>Configurações</strong><span>Checklists e horários</span></button></div>${bridgeDomainSection('Tarefas','Tarefas da obra disponíveis em qualquer dispositivo.','tarefas_obra',items)}${bridgeDomainSection('Etapas','Etapas de serviço compartilhadas da obra.','frentes_obra',items)}${bridgeDomainSection('RDOs','Registros diários integrados da obra. Para alterar, use o Diário de Obra do dia.','rdos',items)}${bridgeDomainSection('Planejamento','Etapas e avanço físico compartilhados.','cronograma_etapas',items)}${conflicts.length?`<section class="section"><div class="section-head"><div><h2>Alterações para revisar</h2><p>O mesmo registro foi alterado no computador e no Obra360. Nada será substituído sem sua escolha.</p></div></div>${conflicts.map(c=>{const item=items.find(x=>x.entity===c.entity&&Number(x.localId)===Number(c.localId));return`<div class="card conflict-card"><strong>${esc(item?bridgeTitle(item):bridgeLabel(c.entity))}</strong><div class="meta">Compare a versão usada no Obra360 com a alteração feita no computador.</div>${window.mobileResolveConflict?`<div class="conflict-actions"><button class="linkbtn mobile-conflict" data-id="${c.id}" data-resolution="keep_mobile">Manter versão do Obra360</button><button class="btn mobile-conflict" data-id="${c.id}" data-resolution="accept_desktop">Usar versão do computador</button></div>`:''}</div>`}).join('')}</section>`:''}`, document.dispatchEvent(new CustomEvent('field:rendered')));document.querySelectorAll('.bridge-action').forEach(b=>b.addEventListener('click',()=>{const item=items.find(x=>`${x.entity}:${x.localId}:${x.sourceDeviceId}`===b.dataset.key),action=item&&bridgeAction(item);if(item&&action)void editBridge(item,action[1])}));document.querySelectorAll('.mobile-conflict').forEach(b=>b.addEventListener('click',async()=>{try{await window.mobileResolveConflict(b.dataset.id,b.dataset.resolution);state=await window.multiuserReloadProject();renderObra360();show('Versão escolhida. A obra será sincronizada automaticamente.')}catch(e){show(e?.message||'Não foi possível resolver.')}}))}
function renderManagement(){const summary=window.mobileReadOnlySummary||{},html=window.mobileManagementHtml?window.mobileManagementHtml(summary,window.multiuserContext?.bootstrap?.access):'<div class="empty card premium-empty">Resumo indisponível.</div>',freshness=window.mobileSummaryFreshness?.(summary.generatedAt),published=freshness?.label||'Sem data de publicação do Desktop';(content.innerHTML=`<section class="hero field-hero management-hero"><a class="hero-back" href="./sistema.html#portal" aria-label="Voltar ao painel geral">←</a><div class="management-hero-copy"><span class="hero-main-icon" aria-hidden="true"><i></i><i></i><i></i></span><div><div class="management-title">Gestão</div><p>Visão administrativa da operação</p></div></div></section><section class="section management-section"><div class="section-head"><div><h2>Indicadores e KPI's</h2><p>${esc(published)}</p></div></div><div class="management-grid">${html}</div></section>`, document.dispatchEvent(new CustomEvent('field:rendered')))}
/**
 * Obra360 stages come from the work's canonical Etapas/Subetapas published by the Desktop.
 * Legacy template keys stay only while some record (stage progress, day, issue, history)
 * still references them, so nothing already recorded loses its label.
 */
// Front keys are `${service}:${floor}`; canonical services contain ':' themselves (etapa:ID).
function splitFrontKey(key){const v=String(key||''),i=v.lastIndexOf(':');return i<0?[v,'']:[v.slice(0,i),v.slice(i+1)]}
/** Team = people of the work: the Desktop's canonical employees plus any legacy phone-only list. */
function teamPeople(){const own=state.employees||[],ids=new Set(own.map(e=>e.id));return [...own,...(window.mobileRdoCatalog?.employees||[]).filter(p=>p?.id&&!ids.has(p.id)).map(p=>({id:p.id,name:p.name,canonical:true,frontKey:'',compensationDays:0}))]}
function serviceName(key){return SERVICES[key]?.[0]||(String(key||'').startsWith('etapa:')?'Subetapa removida':String(key||'Serviço'))}
let canonicalStagesVersion='';
function legacyInUse(key){
 const days=Object.values(state.days||{}).concat(state.today?[state.today]:[]);
 if(days.some(d=>['sessions','plans','assignments'].some(k=>(d?.[k]||[]).some(x=>x?.service===key))))return true;
 if((state.issues||[]).some(i=>i?.service===key)||(state.history||[]).some(h=>h?.service===key))return true;
 return (state.floors||[]).some(f=>(f.stages||[]).some(st=>st.service===key&&st.status!=='not_started'&&st.status!=='blocked'));
}
let canonicalFloorsVersion='',officeProgressVersion='';
const OFFICE_PROGRESS=new Map();
function stageFingerprint(st){return String(st.status||'')+'|'+(st.checklist||[]).map(c=>[c.id,c.checked?1:0,c.required?1:0,c.label].join(':')).join(',')}
/** Stamps every stage change (status or checklist) so the Desktop can apply the newest one. */
function stampStages(){
 for(const f of state?.floors||[])for(const st of f.stages||[]){
  const fp=stageFingerprint(st);
  if(st.fp===undefined){st.fp=fp;continue}
  if(st.fp!==fp){st.fp=fp;st.updatedAt=new Date().toISOString()}
 }
}
/** The Desktop is the owner: its published progress replaces older phone state. */
function applyOfficeProgress(){
 const catalog=window.mobileRdoCatalog,list=Array.isArray(catalog?.progress)?catalog.progress:[];
 if(!state)return false;
 const version=String(catalog?.version||'none')+':'+list.length;
 if(version===officeProgressVersion)return false;
 officeProgressVersion=version;
 OFFICE_PROGRESS.clear();
 let changed=false;
 for(const p of list){
  const n=Number(p?.nivel);if(!FLOOR_NAMES.has(n)||!SERVICES[p.service])continue;
  OFFICE_PROGRESS.set(n+'|'+p.service,String(p.updatedAt||''));
  const st=state.floors.find(f=>f.number===n)?.stages?.find(x=>x.service===p.service);
  if(!st)continue;
  if(st.updatedAt&&String(st.updatedAt)>=String(p.updatedAt))continue;
  st.status=p.status;st.checklist=Array.isArray(p.checklist)?p.checklist.map(c=>({...c})):[];
  st.updatedAt=p.updatedAt;st.fp=stageFingerprint(st);changed=true;
 }
 const office=Array.isArray(catalog?.history)?catalog.history:[];
 if(office.length){state.history=state.history||[];const known=new Set(state.history.map(h=>h?.id));for(const h of office)if(h?.id&&!known.has(h.id)){state.history.push({...h});changed=true}}
 if(changed&&typeof saveDerived==='function')try{saveDerived()}catch{}
 return changed;
}
function stagePending(n,st){if(!FLOOR_NAMES.size||!st?.updatedAt)return false;const office=OFFICE_PROGRESS.get(n+'|'+st.service);return!office||String(st.updatedAt)>office}
function floorInUse(n){
 const days=Object.values(state.days||{}).concat(state.today?[state.today]:[]);
 if(days.some(d=>['sessions','plans','assignments'].some(k=>(d?.[k]||[]).some(x=>Number(x?.floor)===n))))return true;
 if((state.issues||[]).some(i=>Number(i?.floor)===n)||(state.history||[]).some(h=>Number(h?.floor)===n))return true;
 const f=(state.floors||[]).find(x=>x.number===n);
 return !!f&&(f.stages||[]).some(st=>(st.status!=='not_started'&&st.status!=='blocked')||(st.checklist||[]).length);
}
/** Pavimentos come from the Desktop (locais da obra). Floors with recorded work but
 *  absent from the office list are kept and flagged, never silently dropped. */
function ensureCanonicalFloors(){
 const locations=Array.isArray(window.mobileRdoCatalog?.locations)?window.mobileRdoCatalog.locations:[];
 if(!state)return false;
 const version=String(window.mobileRdoCatalog?.version||'none')+':'+locations.length;
 if(version===canonicalFloorsVersion)return false;
 canonicalFloorsVersion=version;
 FLOOR_NAMES=new Map(locations.filter(l=>Number.isSafeInteger(Number(l?.nivel))).map(l=>[Number(l.nivel),String(l.nome||floorLabel(Number(l.nivel)))]));
 if(!FLOOR_NAMES.size)return false;
 state.floors=state.floors||[];
 let changed=false;
 for(const n of FLOOR_NAMES.keys()){
  let f=state.floors.find(x=>x.number===n);
  if(!f){f={number:n,stages:[]};state.floors.push(f);changed=true}
  if(f.legacy){delete f.legacy;changed=true}
 }
 state.floors=state.floors.filter(f=>{if(FLOOR_NAMES.has(f.number))return true;if(floorInUse(f.number)){if(!f.legacy){f.legacy=true;changed=true}return true}changed=true;return false});
 state.floors.sort((a,b)=>a.number-b.number);
 canonicalStagesVersion='';
 if(changed&&typeof saveDerived==='function')try{saveDerived()}catch{}
 return changed;
}
function ensureCanonicalStages(){
 const catalog=window.mobileRdoCatalog,services=Array.isArray(catalog?.services)?catalog.services:[];
 if(!state)return;
 // The commercial product has no built-in stages: without canonical subetapas the
 // floors show an empty state, and the legacy template survives only where recorded.
 const version=String(catalog?.version||'none')+':'+services.length;
 if(version===canonicalStagesVersion)return;
 canonicalStagesVersion=version;
 const fronts=new Map((catalog?.fronts||[]).map(f=>[Number(f.id),String(f.nome||'')]));
 for(const key of Object.keys(LEGACY_SERVICES))if(!legacyInUse(key))delete SERVICES[key];
 for(const sv of services){const label=String(sv.nome||'Subetapa');SERVICES['etapa:'+sv.id]=[label,2,1,fronts.get(Number(sv.frente_id))||'']}
 let changed=false;
 for(const floor of state.floors||[]){
  const stages=(floor.stages||[]).filter(st=>SERVICES[st.service]);
  for(const key of Object.keys(SERVICES))if(!stages.some(st=>st.service===key)){stages.push({service:key,label:SERVICES[key][0],status:initial(key,floor.number),targetDate:null,checklist:[]});changed=true}
  if(stages.length!==(floor.stages||[]).length)changed=true;
  stages.forEach(st=>{if(SERVICES[st.service]&&st.label!==SERVICES[st.service][0]){st.label=SERVICES[st.service][0];changed=true}});
  floor.stages=stages;
 }
 if(changed&&typeof saveDerived==='function')try{saveDerived()}catch{}
}
function render(){ensureCanonicalFloors();ensureCanonicalStages();applyOfficeProgress();content.classList.add('field-screen-staging');nav();if(screen==='today')renderDay();if(screen==='obra360')renderObra360();if(screen==='floors')selectedFloor!==null?renderFloor():renderFloors();if(screen==='team')renderTeam();if(screen==='issues')renderIssues();if(screen==='more')renderMore();if(screen==='settings')renderSettings();if(screen==='management')renderManagement()}
document.addEventListener('click',e=>{const action=e.target.closest('[data-field-action]');if(action){document.getElementById(action.dataset.fieldAction)?.click();return}const b=e.target.closest('[data-screen]');if(!b)return;screen=b.dataset.screen;selectedFloor=null;render()});if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(r=>r.update()).catch(()=>{}));let optionalRefreshScheduled=false;
window.addEventListener('field:aux-data-ready',event=>{
  const resource=event.detail?.resource;
  if(!((resource==='receipts'&&screen==='today')||(resource==='summary'&&screen==='management')||(resource==='conflicts'&&screen==='obra360')))return;
  if(optionalRefreshScheduled)return;
  optionalRefreshScheduled=true;
  requestAnimationFrame(()=>{
    optionalRefreshScheduled=false;
    // Never discard an edit in progress when an optional request finishes.
    const focused=document.activeElement;
    if(focused&&content.contains(focused)&&/^(INPUT|TEXTAREA|SELECT)$/.test(focused.tagName))return;
    if(screen==='today')renderDay();
    else if(screen==='management')renderManagement();
    else if(screen==='obra360')renderObra360();
  });
});
// Voz no campo: o app principal grava e transcreve; aqui só entra o que o encarregado revisou e aceitou.
window.fieldVoiceBridge={
  date:()=>selectedDate,
  canEdit:()=>{const d=getDay(selectedDate,true);return !d.rdoStatus||d.rdoStatus==='draft'},
  async applyDay({note='',occurrences=[]}={}){
    const d=getDay(selectedDate,true);
    if(d.rdoStatus&&d.rdoStatus!=='draft')throw new Error('O RDO deste dia já foi fechado. Reabra o RDO para incluir o que foi ditado.');
    const text=String(note||'').trim();if(text)d.note=[String(d.note||'').trim(),text].filter(Boolean).join('\n');
    const time=nowTime();
    for(const item of occurrences){const label=String(item?.text||'').trim();if(label)d.events.push({id:`voice-${crypto.randomUUID()}`,time,label,source:'voz'})}
    await save();if(screen==='today')renderDay();
    return {note:!!text,occurrences:occurrences.filter(item=>String(item?.text||'').trim()).length};
  },
  openIssueDraft({title='',description=''}={}){openIssue();const t=document.getElementById('ititle'),r=document.getElementById('ireason');if(t)t.value=String(title).slice(0,80);if(r)r.value=String(description)}
};
state=await load();render();
