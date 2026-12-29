import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
// Mirrors the server: a partial snapshot carries only changed days, floors and parts.
const applyPartial=(current,incoming)=>{const next={...structuredClone(current)};for(const[key,value]of Object.entries(incoming))if(!['days','floors','_remote'].includes(key))next[key]=structuredClone(value);next.days={...(current.days||{}),...structuredClone(incoming.days||{})};if(Array.isArray(incoming.floors)){const byNumber=new Map((current.floors||[]).map(floor=>[Number(floor.number),floor]));for(const floor of incoming.floors)byNumber.set(Number(floor.number),structuredClone(floor));next.floors=[...byNumber.values()].sort((a,b)=>a.number-b.number)}return next};

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
// Local calendar day (the PWA uses the device's local date, not UTC).
const today=(()=>{const d=new Date(),z=d.getTimezoneOffset();return new Date(d.getTime()-z*60000).toISOString().slice(0,10)})();
const services=['corte','fixacao','chumbamento','afaq','esgoto','dreno'];
const labels={corte:'Corte',fixacao:'Fixação',chumbamento:'Chumbamento',afaq:'AF/AQ',esgoto:'Esgoto aéreo',dreno:'Dreno'};
const stage=(service,status='not_started')=>({service,label:labels[service],status,targetDate:null,checklist:[{id:`${service}-qa`,label:`Checklist ${labels[service]}`,required:true,checked:false}]});
const baseState=()=>({
  version:7,
  project:{name:'Obra QA Integrada',customer:'Cliente QA',startFloor:0,targetFloor:1},
  settings:{defaultWorkStart:'07:30',marginalEfficiency:.7,averageWeeklyAbsences:0,unassignedCompensationDays:0,attendanceTimesheetMode:'disabled'},
  employees:[
    {id:'emp-1',name:'Ana QA',phone:'16999990001',frontKey:'afaq:0',compensationDays:2},
    {id:'emp-2',name:'Bruno QA',phone:'16999990002',frontKey:'afaq:0',compensationDays:1},
  ],
  floors:[0,1].map(number=>({number,stages:services.map(service=>stage(service,service==='afaq'&&number===0?'in_progress':'not_started'))})),
  days:{[today]:{date:today,presentCount:0,absentCount:0,attendance:{},assignments:[{service:'afaq',label:'AF/AQ',floor:0,crew:2,status:'in_progress',note:'Fixture QA'}],events:[],note:'',plans:[],sessions:[],rdoStatus:'draft',rdoDraft:null}},
  checklistTemplates:Object.fromEntries(services.map(service=>[service,[{id:`${service}-qa`,label:`Checklist ${labels[service]}`,required:true}]])),
  issues:[],history:[],
  desktopBridge:{fronts:[],tasks:[{entity:'tarefas_obra',localId:101,sourceDeviceId:'desktop-qa',deleted:false,mobileRevision:0,payload:{titulo:'Instalar prumada QA',status:'aberta',responsavel:'Equipe A'}}],rdos:[],schedule:[]},
});
function freePort(){return new Promise((resolve,reject)=>{const server=net.createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const address=server.address();const port=typeof address==='object'&&address?address.port:null;server.close(error=>error?reject(error):resolve(port))})})}
async function waitFor(url){for(let attempt=0;attempt<80;attempt++){try{const response=await fetch(url);if(response.ok)return}catch{}await new Promise(resolve=>setTimeout(resolve,250))}throw new Error('Field transactional QA server did not become ready')}

const viewports=[{name:'desktop',width:1440,height:1000},{name:'mobile',width:390,height:844}];
const port=await freePort();const base=`http://127.0.0.1:${port}`;const viteCli=path.join(root,'node_modules','vite','bin','vite.js');
const server=spawn(process.execPath,[viteCli,'preview','--host','127.0.0.1','--port',String(port)],{cwd:root,env:process.env,stdio:'inherit',shell:false});
const outDir=path.join(root,'qa-artifacts','field-transactional');await fs.mkdir(outDir,{recursive:true});
let browser;const allRequests=[];const screenshots=[];
try{
  await waitFor(`${base}/obra.html`);browser=await chromium.launch({headless:true});
  for(const viewport of viewports){
    let state=baseState();const members=[{id:'m-owner',email:'qa.owner@example.test',role:'admin',userId:'qa-owner',modules:['obra360','rdo'],channels:['desktop','mobile']}];
    const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height},serviceWorkers:'block'});const page=await context.newPage();const requests=[];
    await page.context().addCookies([{name:'obn_auth',value:'1',domain:'127.0.0.1',path:'/'}]);
    await page.route('**/api/**',async route=>{
      const request=route.request(),url=new URL(request.url()),pathname=url.pathname;let body={};try{body=request.postDataJSON()||{}}catch{}
      const record={viewport:viewport.name,method:request.method(),pathname,body,project:request.headers()['x-obn-project']||''};requests.push(record);allRequests.push(record);const json=(value,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
      if(pathname==='/api/auth/me')return json({user:{userId:'qa-owner',email:'qa.owner@example.test',name:'QA Owner'}});
      if(pathname==='/api/projects/mine'){const chosen=request.headers()['x-obn-project']==='project-b'?'project-b':'project-qa';return json({projects:[{id:'project-qa',name:'Obra QA Integrada',company:'Empresa QA',role:'admin',current:chosen==='project-qa'},{id:'project-b',name:'Obra QA Dois',company:'Empresa QA',role:'admin',current:chosen==='project-b'}]})}
      if(pathname==='/api/bootstrap')return json({needsClaim:false,projectCount:2,isOwner:true,role:'admin',platformRole:'superadmin',projectInitialized:true,user:{userId:'qa-owner',email:'qa.owner@example.test',name:'QA Owner'},company:{id:'company-qa',name:'Empresa QA'},project:{id:'project-qa',name:'Obra QA Integrada',customer:'Cliente QA'},membership:{companyId:'company-qa',projectId:'project-qa',email:'qa.owner@example.test',role:'admin'},access:{licenseId:'owner',modules:['finance','rh','contracts','rdo','obra360','dre','procurement','measurements','documents','universidade','ai'],channels:['desktop','mobile'],status:'active'}});
      if(pathname==='/api/project'&&request.method()==='GET')return json({state});
      if(pathname==='/api/project/state'&&request.method()==='PUT'){state=body.partial?applyPartial(state,body.state):structuredClone(body.state);return json({ok:true,state});}
      if(pathname==='/api/field/rdo/catalog')return json({catalog:{
        schemaVersion:1,workId:8,version:'qa-stock-1',updatedAt:'2026-11-15T13:00:00Z',
        materials:[{id:'mat_aaaaaaaaaaaaaaaaaaaaaaaa',descricao:'Tubo PVC 25 mm',unidade:'m',saldo:40}],
        // Desktop viewport: work with canonical subetapas; mobile viewport: work without any.
        fronts:[{id:1,nome:'Frente hidráulica'}],services:viewport.name==='desktop'?[{id:3,nome:'Água fria',frente_id:1}]:[]
      }});
      if(pathname==='/api/field/rdo/receipts'){
        const day=state.days[today],applied=day?.rdoStatus==='ready_for_desktop'&&day?.rdoClosedFingerprint;
        return json({receipts:applied&&body.confirm===true?{[today]:{status:'applied',fingerprint:day.rdoClosedFingerprint,localRdoId:35,materialRevision:1}}:{}})
      }
      if(pathname==='/api/field/rdo/photos/upload'&&request.method()==='POST')
        return json({photo:{id:body.clientId,date:body.date,contentType:'image/jpeg',sizeBytes:450,sha256:'a'.repeat(64),uploadedAt:'2026-11-15T13:00:00Z'}});
      if(pathname==='/api/mobile/summary')return json({summary:{generatedAt:new Date().toISOString(),scope:{period:'Histórico da obra · caixa'},modules:{rdo:{open:1},documents:{expiring30d:0},dre:{competenceRevenue:12000000,competenceExpense:8500000,competenceResult:3500000,revenue:10500000,expense:7200000,result:3300000}}}});
      if(pathname==='/api/mobile/sync/conflicts')return json({conflicts:[]});
      if(pathname==='/api/attendance'&&request.method()==='POST'){
        const day=state.days[today];day.attendance=day.attendance||{};day.attendance[body.employeeId]=body.status;day.presentCount=Object.values(day.attendance).filter(value=>value==='present').length;day.absentCount=Object.values(day.attendance).filter(value=>value==='absent').length;const employee=state.employees.find(item=>item.id===body.employeeId);if(employee)employee.attendance=body.status;return json({day,employee});
      }
      if(pathname==='/api/members'&&request.method()==='GET')return json({members,companyAccess:{modules:['finance','rh','contracts','rdo','obra360','dre','procurement','measurements','documents','universidade','ai'],channels:['desktop','mobile']}});
      if(pathname==='/api/members'&&request.method()==='POST'){const member={id:`member-${members.length+1}`,email:String(body.email),role:String(body.role),employeeId:body.employeeId,joinCode:'QAJOIN01',modules:[...(body.modules||[])],channels:[...(body.channels||[])]};members.push(member);return json({member});}
      if(pathname==='/api/mobile/bridge/update'&&request.method()==='POST'){
        const item=state.desktopBridge.tasks.find(task=>Number(task.localId)===Number(body.localId)&&task.sourceDeviceId===body.sourceDeviceId);if(!item)return json({error:'Item não encontrado.'},404);item.payload={...item.payload,...body.patch};item.mobileRevision=Number(item.mobileRevision||0)+1;return json({ok:true,item});
      }
      return json({error:`Unhandled field QA route ${request.method()} ${pathname}`},404);
    });
    const shot=async name=>{const file=`${viewport.name}-${name}.png`;screenshots.push(file);await page.screenshot({path:path.join(outDir,file),fullPage:true})};
    const waitForSnapshotSync=async(label,promise)=>{try{return await promise}catch(error){const syncText=await page.locator('#fieldSyncStatus').textContent().catch(()=>null);throw new Error(`${viewport.name}: ${label} did not autosync through PUT /api/project/state${syncText?` (${syncText.trim()})`:''}; ${error instanceof Error?error.message:String(error)}`)}};
    // Synchronization is only complete after the mocked server acknowledges and saves the snapshot.
    // waitForRequest fires before the request handler updates `state`, causing false negatives.
    const nextSnapshotSync=()=>page.waitForResponse(response=>response.request().method()==='PUT'&&new URL(response.url()).pathname==='/api/project/state'&&response.ok(),{timeout:7000});

    await page.goto(`${base}/obra.html#obra`,{waitUntil:'domcontentloaded'});await page.locator('#newPlan').waitFor({state:'visible'});
    if(!(await page.title()).includes('Obra QA Integrada'))throw new Error(`${viewport.name}: project identity was not loaded from remote bootstrap`);await page.getByText('Fixture QA').waitFor({state:'visible'});await shot('01-day-remote-state');
    // Obra360 stages come from the canonical subetapas; the unused hydraulic template is gone, history in use stays.
    await page.locator('nav [data-screen="obra360"]').click();await page.locator('.quick-action-copy strong').first().waitFor();
    const cortadas=await page.locator('.quick-action-copy strong').evaluateAll(titulos=>titulos.filter(t=>!t.textContent.trim().includes(' ')&&new Set([...(()=>{const r=document.createRange();r.selectNodeContents(t);return r.getClientRects()})()].map(b=>Math.round(b.top))).size>1).map(t=>t.textContent));
    if(cortadas.length)throw new Error(`${viewport.name}: palavra cortada no cartão: ${cortadas.join(', ')}`);
    await page.locator('.quick-action[data-screen="floors"]').first().click();
    await page.locator('[data-floor]').first().click();
    if(viewport.name==='desktop')await page.getByText('Água fria').first().waitFor({state:'visible'});
    else{await page.getByText('AF/AQ',{exact:true}).first().waitFor({state:'visible'});if(await page.getByText('Água fria').count())throw new Error('mobile: canonical stage of another work leaked')}
    if(await page.getByText('Chumbamento',{exact:true}).count())throw new Error(`${viewport.name}: legacy hydraulic stage still shown without any record`);
    if(!(await page.getByText('AF/AQ',{exact:true}).count()))throw new Error(`${viewport.name}: legacy stage with progress was dropped`);
    await shot('01b-canonical-stages');
    await page.locator('nav [data-screen="today"]').click();await page.locator('#newPlan').waitFor({state:'visible'});

    const nextActions=page.locator('.rdo-next-link');
    if(await nextActions.count()!==5)throw new Error(`${viewport.name}: expected all five pending RDO sections to be visible, found ${await nextActions.count()}`);
    await page.locator('#goRdoPending').click();
    await page.locator('#rdoChecklist').waitFor({state:'visible'});
    await page.locator('#newPlan').click();await page.locator('#pservice').selectOption('afaq');await page.locator('#pfloor').selectOption('0');await page.locator('#pcrew').fill('2');await page.locator('#planEmployees input[value="emp-1"]').check();await page.locator('#planEmployees input[value="emp-2"]').check();await page.locator('#pnote').fill('Planejamento QA');const planSync=nextSnapshotSync();await page.locator('#savePlan').click();await page.locator('.plan-card').filter({hasText:'AF/AQ'}).waitFor({state:'visible'});await waitForSnapshotSync('plan creation',planSync);await shot('02-plan-created');

    await page.locator('.plan-card').filter({hasText:'AF/AQ'}).locator('.plan-start').click();await page.locator('#createSession').waitFor({state:'visible'});const crewChecks=page.locator('#sessionCrew input');if(await crewChecks.count()>=2){await crewChecks.nth(0).check();await crewChecks.nth(1).check()}await page.locator('#sstart').fill('00:01');await page.locator('#createSession').click();await page.locator('.session-card').waitFor({state:'visible'});await shot('03-session-running');
    await page.locator('.session-card .session-pause').click();await page.locator('.session-card .session-resume').waitFor({state:'visible'});await page.locator('.session-card .session-resume').click();await page.locator('.session-card .session-finish').waitFor({state:'visible'});await page.locator('.session-card .session-finish').click();await page.locator('#sresult').selectOption('completed');await page.locator('#snote').fill('Execução concluída QA');const sessionSync=nextSnapshotSync();await page.locator('#finishSession').click();await page.locator('.session-card').filter({hasText:'Sessão concluída'}).waitFor({state:'visible'});await waitForSnapshotSync('session completion',sessionSync);await shot('04-session-finished');

    await page.locator('[data-screen="team"]').first().click();await page.locator('h2').filter({hasText:'Equipe'}).first().waitFor({state:'visible'});const attendanceSync=nextSnapshotSync();await page.locator('.att[data-id="emp-1"]').click();await page.locator('.att[data-id="emp-1"]').filter({hasText:'Presente'}).waitFor({state:'visible'});await waitForSnapshotSync('authoritative attendance reconciliation',attendanceSync);await shot('05-team-attendance');

    // Compensation is selected by the administrator and persisted in canonical audit history.
    await page.locator('#compensate').click();
    await page.locator('#compensationEmployee').selectOption('emp-1');
    await page.locator('#compensationDate').fill(today);
    const compensationSync=nextSnapshotSync();
    await page.locator('#confirmCompensation').click();
    await waitForSnapshotSync('individual compensation with audit event',compensationSync);
    if(state.employees.find(e=>e.id==='emp-1')?.compensationDays!==1||
       state.employees.find(e=>e.id==='emp-2')?.compensationDays!==1||
       !state.history.some(event=>event.kind==='compensation'&&event.employeeId==='emp-1'&&event.days===1)){
      throw new Error(`${viewport.name}: compensation changed the wrong employee or was not audited`);
    }
    await shot('05b-individual-compensation');

    await page.locator('[data-screen="today"]').first().click();
    await page.locator('#openRdoMaterials').click();await page.locator('#rdoMaterialSelect').selectOption('mat_aaaaaaaaaaaaaaaaaaaaaaaa');
    await page.locator('#rdoMaterialFront').selectOption('1');
    await page.locator('#rdoMaterialService').selectOption('afaq');
    await page.locator('#rdoMaterialQuantity').fill('2,5');
    await page.locator('#addRdoMaterial').click();await page.locator('.remove-material').waitFor({state:'visible'});
    await shot('06-material-canonical');
    await page.locator('#confirmRdoMaterials').click();
    await page.locator('#openRdoOccurrences').click();
    await page.locator('#confirmRdoOccurrences').waitFor({state:'visible'});
    await page.locator('#confirmRdoOccurrences').click();
    await page.locator('#openRdoPhotos').click();
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg==','base64');
    await page.locator('#rdoPhotoInput').setInputFiles({name:'obra-evidencia.png',mimeType:'image/png',buffer:png});
    await page.locator('.show-rdo-photo').waitFor({state:'visible'});
    await shot('07-rdo-photo-uploaded');
    await page.locator('#confirmRdoPhotos').click();
    await page.locator('#reviewRdo').click();await page.locator('#prepareRdo').waitFor({state:'visible'});
    await shot('08-rdo-five-step-review');const rdoSaved=nextSnapshotSync();await page.locator('#prepareRdo').click();await waitForSnapshotSync('RDO closure with photos and materials',rdoSaved);
    await page.getByText('Pendente de integração').first().waitFor({state:'visible'});
    // Autosync is debounced; the first successful PUT response might still belong
    // to the previous photo-review write. Verify the *canonical acknowledged state*.
    const rdoAckDeadline=Date.now()+8000;
    while(Date.now()<rdoAckDeadline){
      const current=state.days[today];
      if(current?.rdoStatus==='ready_for_desktop'&&current?.photos?.length===1)break;
      await page.waitForTimeout(100);
    }
    const result=state.days[today];
    if(result?.materials?.[0]?.material_id!=='mat_aaaaaaaaaaaaaaaaaaaaaaaa'||result.materials[0].frente_id!==1||result.materials[0].servico!=='afaq')
      throw new Error('Field material did not persist with canonical stock, front, and service');
    if(result?.rdoStatus!=='ready_for_desktop'||result?.photos?.length!==1)
      throw new Error('RDO was not prepared with recorded photo evidence: '+JSON.stringify({
        rdoStatus:result?.rdoStatus,photoCount:result?.photos?.length,
        attendanceCount:result?.presentCount,finishedSessions:result?.sessions?.filter(x=>x.state==='finished').length,
        materialsReviewed:result?.materialsReviewed,photosReviewed:result?.photosReviewed,
        occurrencesReviewed:result?.occurrencesReviewed,submissionId:result?.rdoSubmissionId
      }));
    await shot('09-rdo-pending-not-confirmed');

    await page.locator('[data-screen="issues"]').first().click();await page.locator('#newIssue').click();await page.locator('#itype').selectOption('blocked');await page.locator('#ititle').fill('Material pendente QA');await page.locator('#ireason').fill('Aguardando material de teste');const issueSync=nextSnapshotSync();await page.locator('#saveIssue').click();await page.getByText('Material pendente QA').waitFor({state:'visible'});await waitForSnapshotSync('issue creation',issueSync);await shot('07-issue-created');

    await page.locator('[data-screen="obra360"]').first().click();await page.locator('[data-screen="more"]').first().click();await page.locator('[data-screen="settings"]').first().click();await page.locator('#defaultStart').fill('08:00');const settingsSync=nextSnapshotSync();await page.locator('#saveDefaultStart').click();await waitForSnapshotSync('settings update',settingsSync);await page.locator('#governancePermissionsBtn').waitFor({state:'visible'});await page.locator('#governancePermissionsBtn').click();await page.locator('#addGovMember').click();await page.locator('#govMemberEmail').fill('encarregado.qa@example.test');await page.locator('#govMemberRole').selectOption('foreman');await page.locator('#saveGovMemberBtn').click();await page.getByText('encarregado.qa@example.test').waitFor({state:'visible'});await shot('08-user-created');await page.locator('#sheet .close').click();

    await page.locator('[data-screen="obra360"]').first().click();await page.getByText('Instalar prumada QA').waitFor({state:'visible'});await page.locator('.bridge-action').click();await page.getByText('concluida').waitFor({state:'visible'});await shot('09-desktop-bridge-updated');

    // Trocar de obra dentro do Obra360: a alteração ainda não enviada vai para a obra de origem, nunca para a nova.
    await page.locator('[data-screen="today"]').first().click();await page.locator('#dayNote').fill('Nota antes de trocar de obra');await page.locator('#saveDayNote').click();
    const beforeSwitch=requests.length;await page.locator('#fieldProjectSwitch select').selectOption('project-b');
    await page.waitForFunction(()=>document.querySelector('#fieldProjectSwitch select')?.value==='project-b'&&!document.querySelector('#fieldProjectSwitch select').disabled&&document.querySelector('#newPlan'));
    const afterSwitch=requests.slice(beforeSwitch),switchWrites=afterSwitch.filter(item=>item.method==='PUT');
    if(!switchWrites.length||switchWrites.some(item=>item.project==='project-b')||state.days[today].note!=='Nota antes de trocar de obra')throw new Error(`${viewport.name}: pending change was not delivered to its own obra before switching`);
    if(!afterSwitch.some(item=>item.pathname==='/api/project'&&item.project==='project-b'))throw new Error(`${viewport.name}: Obra360 did not open the chosen obra`);
    await shot('10-project-switched');

    await page.goto(`${base}/gestao.html#gestao/dre`,{waitUntil:'domcontentloaded'});await page.locator('#management-dre').waitFor({state:'visible'});await page.getByText('Despesas · Competência',{exact:true}).waitFor({state:'visible'});await page.getByText('Despesas · Caixa realizado',{exact:true}).waitFor({state:'visible'});await shot('10-management-dre-basis');

    const rdoRequests=requests.filter(item=>item.pathname==='/api/field/rdo/photos/upload');
    if(rdoRequests.length!==1||!rdoRequests[0].body.clientId)throw new Error('Photo upload was not proven via authorized backend route');
    const required=[['PUT','/api/project/state'],['POST','/api/attendance'],['POST','/api/members'],['POST','/api/mobile/bridge/update']];for(const [method,pathname] of required)if(!requests.some(item=>item.method===method&&item.pathname===pathname))throw new Error(`${viewport.name}: missing ${method} ${pathname}`);
    const snapshotWrites=requests.filter(item=>item.method==='PUT'&&item.pathname==='/api/project/state');if(snapshotWrites.length<5)throw new Error(`${viewport.name}: expected at least 5 snapshot autosync writes, received ${snapshotWrites.length}`);
    if(requests.some(item=>item.pathname.startsWith('/api/owner/licenses')||item.pathname.startsWith('/api/owner/companies')))throw new Error(`${viewport.name}: field QA must not mutate commercial licensing`);
    if(!state.employees.some(item=>item.name==='Ana QA'))throw new Error(`${viewport.name}: remote project fixture was lost`);
    if(state.desktopBridge.tasks[0]?.payload?.status!=='concluida')throw new Error(`${viewport.name}: Desktop-origin task update was not preserved after autosync checkpoints`);
    await context.close();
  }
  const report={schemaVersion:2,status:'passed',generatedAt:new Date().toISOString(),remoteStateRendered:true,licenseMutationsPerformed:0,viewports:viewports.map(v=>v.name),requests:allRequests,screenshots};await fs.writeFile(path.join(outDir,'report.json'),JSON.stringify(report,null,2)+'\n','utf8');console.log(`FIELD_TRANSACTIONAL_QA=${path.join(outDir,'report.json')}`);
}finally{if(browser)await browser.close().catch(()=>{});server.kill('SIGTERM');await new Promise(resolve=>setTimeout(resolve,300))}
