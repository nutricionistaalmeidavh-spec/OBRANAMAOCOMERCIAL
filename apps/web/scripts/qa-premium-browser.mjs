import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {createServer as netServer} from 'node:net';
import {mkdtemp,rm,readFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,extname,sep} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';
const listener=netServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));
const workerPort=listener.address().port;await new Promise(r=>listener.close(r));
const folder=await mkdtemp(join(tmpdir(),'premium-browser-'));
const worker=spawn(process.execPath,['node_modules/wrangler/bin/wrangler.js','dev','--local','--ip','127.0.0.1','--port',String(workerPort),'--persist-to',folder,'--config','wrangler.premium-qa.jsonc'],{stdio:['ignore','pipe','pipe'],env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
let logs='';worker.stdout.on('data',chunk=>logs+=chunk);worker.stderr.on('data',chunk=>logs+=chunk);
const upstream='http://127.0.0.1:'+workerPort,dist=resolve('dist');
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json'};
let selectedWork=null;
const server=createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/api/v1/web-premium/status'||path==='/api/v1/web-premium/transport'){
  if(req.headers['x-obn-project']!=='qa-project'){res.writeHead(403);res.end('{}');return}
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const suffix=path.endsWith('/status')?'status':'transport';
  const response=await fetch(upstream+'/browser/'+suffix,{method:req.method,...(req.method==='GET'?{}:{body:Buffer.concat(chunks),headers:{'content-type':'application/json'}})});
  res.writeHead(response.status,{'content-type':'application/json','cache-control':'no-store'});res.end(Buffer.from(await response.arrayBuffer()));return;
 }
 if(path==='/api/v1/web-premium/work-links'&&req.method==='POST'){
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const change=JSON.parse(Buffer.concat(chunks).toString());
  if(change.action==='confirm'&&change.projectId==='norte'&&!selectedWork)selectedWork=change.workId;
  if(change.action==='unlink'&&change.projectId==='norte'&&change.workId===selectedWork)selectedWork=null;
  res.writeHead(200,{'content-type':'application/json'});
  res.end(JSON.stringify({epoch:'qa',projects:[{id:'norte',name:'Norte',source:'qa',workId:selectedWork}],works:[{id:57,name:'Norte',created:'qa'},{id:83,name:'Sul',created:'qa2'}]}));return;
 }
 const portal={'GET /api/v1/web-premium/settings':{role:'admin',company:{name:'Construtora Horizonte QA'},project:{id:'qa-project',name:'Residencial Primavera QA'},employees:[{id:'e1',name:'Maria Silva QA'}],devices:[{id:'d1',name:'PC escritório QA',email:'admin@qa.local',status:'active'}]},'GET /api/v1/web-premium/health':{provisioned:true,backup:{lastSuccessAt:'2026-12-21T10:00:00.000Z'}},'POST /api/v1/web-premium/backup':{backup:{id:'qa'}},'GET /api/v1/web-premium/backups':{backups:[{id:'qa-copia-1',createdAt:'2026-12-20T10:00:00.000Z'}]},'POST /api/v1/web-premium/restore':{changed:3,removed:1,safetyBackupId:'qa-2'},'POST /api/v1/web-premium/open-editing':{mode:'bidirectional'},'GET /api/members':{projects:[{id:'qa-project',name:'Norte',primary:true},{id:'sul',name:'Sul'},{id:'centro',name:'Centro'}],members:[{id:'m1',email:'admin@qa.local',name:'Administradora QA',role:'admin',userId:'u1',status:'active',modules:['obra360','rh','finance'],channels:['mobile','desktop']}],companyAccess:{modules:['obra360','rh','finance'],channels:['mobile','desktop']},storageTopology:{mode:'local-single'}}}[req.method+' '+path];
 if(portal){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(portal));return}
 const file=resolve(dist,'.'+decodeURIComponent(path));
 if(!file.startsWith(dist+sep)){res.writeHead(404);res.end();return}
 const body=await readFile(file);res.writeHead(200,{'content-type':types[extname(file)]||'application/octet-stream'});res.end(body);
}catch(error){res.writeHead(500);res.end(String(error))}});
let browser;
try{
 let ready=false;for(let i=0;i<60;i++){if(worker.exitCode!==null)throw Error('workerd encerrou');try{ready=(await fetch(upstream+'/health',{signal:AbortSignal.timeout(1000)})).ok}catch{}if(ready)break;await sleep(1000)}assert.ok(ready);
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 await mkdir('qa-artifacts/premium-browser',{recursive:true});
 browser=await chromium.launch({headless:true,...(process.env.PREMIUM_QA_CHROMIUM?{executablePath:process.env.PREMIUM_QA_CHROMIUM}:{})});
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',async r=>{if(r.status()>=400&&r.url().includes('/transport'))errors.push(r.status()+' '+r.request().postData()+' '+await r.text().catch(()=>''))});
 await page.goto(base+'/premium.html?project=qa-project');
 await page.getByRole('button',{name:/Menu\s*Painel/}).or(page.locator('nav[aria-label="Módulos Web"] a.active',{hasText:'Painel'})).first().waitFor();
 await page.goto(base+'/premium.html?project=qa-project&tela=/tarefas');
 await page.getByRole('heading',{name:'Tarefas e pendências'}).waitFor();
 await page.getByLabel('Obra',{exact:true}).selectOption({label:'Residencial Primavera QA'});
 const teamWorkId=Number(await page.getByLabel('Obra',{exact:true}).inputValue());
 await page.getByText('Conferir tubulação QA',{exact:true}).waitFor();
 await page.screenshot({path:'qa-artifacts/premium-browser/tarefas.png',fullPage:true});
 await page.getByRole('link',{name:'Contas',exact:true}).click();
 await page.getByText('Material QA',{exact:true}).waitFor();
 assert.equal(await page.locator('input[type="month"]').count(),1,'o período aparece uma vez só');
 await page.screenshot({path:'qa-artifacts/premium-browser/financeiro.png',fullPage:true});
 // Baixa em lote e estorno: a conta termina em aberto, como começou.
 await page.getByLabel('Selecionar Material QA').check();await page.getByText('1 conta selecionada').waitFor();await page.getByRole('button',{name:'Dar baixa',exact:true}).click();
 const lote=page.getByRole('dialog',{name:'Dar baixa em 1 conta'});await lote.getByRole('button',{name:'No vencimento de cada uma'}).click();
 await page.screenshot({path:'qa-artifacts/premium-browser/baixa-em-lote.png'});await lote.getByRole('button',{name:'Confirmar baixas'}).click();await lote.waitFor({state:'detached'});
 await page.getByRole('row',{name:/Material QA/}).getByText('Pago',{exact:true}).waitFor();await page.getByRole('row',{name:/Material QA/}).getByTitle('Ver baixas').click();
 const feitas=page.getByRole('dialog',{name:'Baixas da conta'});await feitas.getByRole('list',{name:'Baixas',exact:true}).getByRole('checkbox').check();await feitas.getByLabel(/Motivo do estorno/).fill('Baixa de teste');
 await page.screenshot({path:'qa-artifacts/premium-browser/estornar-baixa.png'});await feitas.getByRole('button',{name:/^Estornar R/}).click();await feitas.getByText('Esta conta não tem baixas.').waitFor();await feitas.getByRole('list',{name:'Baixas estornadas'}).getByText('Baixa de teste').waitFor();
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'qa-artifacts/premium-browser/estornar-baixa-celular.png'});await page.setViewportSize({width:1440,height:900});
 await feitas.getByRole('button',{name:'Fechar'}).last().click();await page.getByRole('row',{name:/Material QA/}).getByText('Pendente').or(page.getByRole('row',{name:/Material QA/}).getByText('Vencido')).first().waitFor();
 await page.getByRole('link',{name:'DRE',exact:true}).click();await page.getByRole('heading',{name:'Demonstrativo de resultado'}).waitFor();assert.equal(await page.locator('input[type="month"]').count(),1);
 // Custos por etapa: classificar despesa, cadastrar nota ligada à conta, corrigir e ver o histórico.
 const field=(scope,name)=>scope.locator('label.field').filter({has:page.locator('span',{hasText:new RegExp('^'+name+'( \\*)?$')})}).locator('select,input').first();
 await page.getByRole('link',{name:'Compras',exact:true}).click();await page.getByRole('heading',{name:'Compras e materiais'}).waitFor();
 await field(page,'Obra').selectOption({label:'Residencial Primavera QA'});
 const costs=page.locator('.card').filter({has:page.getByRole('heading',{name:'Custos da obra por etapa'})});
 await costs.getByRole('button',{name:'Classificar 1 despesa sem etapa'}).click();
 await costs.getByLabel('Selecionar Material QA').check();await field(costs,'Etapa').selectOption({label:'Hidráulica'});
 await page.screenshot({path:'qa-artifacts/premium-browser/custos-classificar.png',fullPage:true});
 await costs.getByRole('button',{name:'Classificar 1 despesa',exact:true}).click();await costs.getByText('1 despesa classificada.').waitFor();
 await costs.getByRole('row',{name:/Hidráulica/}).waitFor();assert.equal(await costs.getByRole('button',{name:/sem etapa/}).count(),0);
 await page.getByRole('button',{name:'Cadastrar nota recebida'}).click();
 const noteForm=page.getByRole('dialog',{name:/nota recebida$/});
 // Fornecedor cadastrado sem sair da nota; repetido é recusado; o anexo escolhido entra ao salvar.
 await noteForm.getByRole('button',{name:'Novo fornecedor'}).click();const supplierForm=page.getByRole('dialog',{name:'Novo fornecedor'});
 await field(supplierForm,'Nome').fill('fornecedor qa');await supplierForm.getByRole('button',{name:'Cadastrar fornecedor'}).click();await supplierForm.getByText('Este fornecedor já está cadastrado como Fornecedor QA.').waitFor();
 await field(supplierForm,'Nome').fill('Hidráulica Nova QA');await page.screenshot({path:'qa-artifacts/premium-browser/nota-fornecedor.png'});await supplierForm.getByRole('button',{name:'Cadastrar fornecedor'}).click();await supplierForm.waitFor({state:'detached'});
 await page.waitForFunction(()=>[...document.querySelectorAll('.modal select')].some(node=>node.selectedOptions[0]?.textContent==='Hidráulica Nova QA'));
 await noteForm.locator('input[type="file"]').setInputFiles({name:'nota-qa.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 nota QA')});
 await field(noteForm,'Número da nota').fill('QA-55');
 await field(noteForm,'Descrição').fill('Tubo QA');await field(noteForm,'Preço unitário \\(R\\$\\)').fill('10,00');await field(noteForm,'Etapa').selectOption({label:'Hidráulica'});
 await page.screenshot({path:'qa-artifacts/premium-browser/nota-nova.png'});await noteForm.getByRole('button',{name:'Salvar nota recebida'}).click();await page.getByText(/^Documento anexado à nota recebida/).waitFor();await page.getByRole('button',{name:'Abrir documento'}).waitFor();await costs.getByText(/1 nota não está ligada a uma conta/).waitFor();
 await page.getByRole('button',{name:'Editar nota QA-55'}).click();await noteForm.getByRole('heading',{name:'Editar nota recebida'}).waitFor();assert.equal(await noteForm.locator('input[type="file"]').count(),0,'nota com documento não troca o anexo');
 await field(noteForm,'Preço unitário \\(R\\$\\)').fill('12,00');await field(noteForm,'Vincular conta existente').selectOption({index:1});
 await page.screenshot({path:'qa-artifacts/premium-browser/nota-editar.png'});
 await noteForm.getByRole('button',{name:'Salvar correção'}).click();await page.getByText('Nota QA-55 corrigida.').waitFor();
 await costs.getByText(/não está ligada a uma conta/).waitFor({state:'detached'});
 await page.screenshot({path:'qa-artifacts/premium-browser/custos.png',fullPage:true});
 await page.getByRole('button',{name:'Histórico da nota QA-55'}).click();await page.getByRole('heading',{name:/^Versão 1/}).waitFor();
 await page.screenshot({path:'qa-artifacts/premium-browser/nota-historico.png'});await page.keyboard.press('Escape');
 const closeModal=page.locator('.modal').last().getByRole('button',{name:/Fechar/});if(await closeModal.count())await closeModal.first().click();
 // Atalho em Obras e os mesmos custos no Obra 360.
 await page.getByRole('link',{name:'Obras',exact:true}).click();await page.locator('.works-shortcuts button',{hasText:'Custos por etapa'}).click();await costs.getByRole('row',{name:/Hidráulica/}).waitFor();
 await page.waitForFunction(()=>{const node=[...document.querySelectorAll('h2')].find(item=>item.textContent==='Custos da obra por etapa');const top=node?.getBoundingClientRect().top;return top>=0&&top<innerHeight});
 await page.getByRole('link',{name:'Obras',exact:true}).click();await page.getByRole('button',{name:'Abrir 360'}).click();await page.getByRole('heading',{name:'Resultado por etapa'}).waitFor();await costs.getByRole('row',{name:/Hidráulica/}).waitFor();
 const pending=page.locator('table').filter({hasText:'Pend.'}).getByRole('row',{name:/Hidráulica/}).locator('td').last();assert.match(await pending.textContent(),/^\d+$/);
 await page.screenshot({path:'qa-artifacts/premium-browser/obra-360.png',fullPage:true});
 await page.getByRole('link',{name:'Contas',exact:true}).click();await page.getByText(/· Hidráulica/).waitFor();
 await page.getByRole('row',{name:/Material QA/}).getByTitle('Editar').click();await page.waitForFunction(()=>[...document.querySelectorAll('.modal select')].some(node=>node.selectedOptions[0]?.textContent==='Hidráulica'));
 await page.screenshot({path:'qa-artifacts/premium-browser/conta-etapa.png'});await page.locator('.modal').last().getByRole('button',{name:'Cancelar'}).click();
 await page.getByRole('link',{name:'Documentos',exact:true}).click();
 await page.getByLabel('Empresa',{exact:true}).selectOption({label:'Construtora Horizonte QA'});
 await page.getByRole('button',{name:'Adicionar documento'}).first().click();
 await page.getByLabel('Título',{exact:true}).fill('Documento navegador QA');
 await page.getByLabel('Arquivo',{exact:true}).setInputFiles({name:'evidencia.txt',mimeType:'text/plain',buffer:Buffer.from('Evidência QA')});
 await page.getByRole('button',{name:'Enviar documento',exact:true}).click();
 await page.getByText('Documento adicionado.').waitFor();
 await page.getByRole('cell',{name:'Documento navegador QA'}).waitFor();
 const downloadPromise=page.waitForEvent('download');await page.getByRole('row').filter({hasText:'Documento navegador QA'}).getByRole('button',{name:'Baixar',exact:true}).click();const download=await downloadPromise;
 assert.equal(download.suggestedFilename(),'evidencia.txt');
 await page.screenshot({path:'qa-artifacts/premium-browser/documentos.png',fullPage:true});
 await page.getByRole('link',{name:'Importar cadastros',exact:true}).click();
 await page.getByRole('heading',{name:'Importação de cadastros'}).waitFor();
 await page.getByLabel('Planilha',{exact:true}).setInputFiles({name:'clientes.csv',mimeType:'text/csv',buffer:Buffer.from('nome;documento\nCliente navegador QA;001')});
 await page.getByText('clientes.csv',{exact:true}).or(page.getByRole('alert')).first().waitFor();
 assert.equal(await page.getByRole('alert').count(),0,await page.getByRole('alert').allTextContents().then(x=>x.join('; ')));
 await page.getByLabel('Empresa',{exact:true}).selectOption({label:'Construtora Horizonte QA'});
 await page.getByRole('button',{name:'Conferir prévia'}).click();
 await page.getByText('1 registro válido').waitFor();
 await page.getByRole('button',{name:'Confirmar importação de 1 registro'}).click();
 await page.getByText('1 registro importado.').waitFor();
 await page.screenshot({path:'qa-artifacts/premium-browser/importacao.png',fullPage:true});
// P5.1: planilha, folha, ponto, recibos e lote.
 const shot=name=>page.screenshot({path:'qa-artifacts/premium-browser/'+name+'.png',fullPage:true});
 const saveDownload=async(button)=>{const wait=page.waitForEvent('download');await button.click();const file=await wait;return {name:file.suggestedFilename(),bytes:await readFile(await file.path())}};
 await page.getByRole('link',{name:'Orçamento',exact:true}).click();
 await page.locator('.toolbar select').first().selectOption({label:'Residencial Primavera QA'});
 await page.getByRole('button',{name:'Editar em planilha'}).click();
 const cell=page.locator('input[value="10"]').first();await cell.fill('12,5');
 await page.getByRole('button',{name:/^Salvar 1 linha/}).click();
 await page.getByText('R$ 125,00').first().waitFor();await shot('planilha');
 await page.getByRole('link',{name:'Medições',exact:true}).click();await page.getByRole('heading',{name:/Medi/}).first().waitFor();
 await page.getByRole('link',{name:'Folha',exact:true}).click();
 const sheet=await saveDownload(page.getByRole('button',{name:'Excel',exact:true}));assert.match(sheet.name,/visao-geral-folha-.*xlsx$/);assert.equal(sheet.bytes.subarray(0,2).toString(),'PK');
 const payrollPdf=await saveDownload(page.getByRole('button',{name:'PDF',exact:true}));assert.equal(payrollPdf.bytes.subarray(0,5).toString(),'%PDF-');await shot('folha');
 // Folha: quinzena a pagar, desmarcar uma pessoa e sair sem registrar nada.
 await page.getByRole('heading',{name:/^Folha de /}).waitFor();await page.getByRole('button',{name:/^Revisar e pagar 1 pessoa/}).first().click();
 const payReview=page.getByRole('dialog',{name:/^Pagar 1ª quinzena/});await payReview.getByLabel('Data do pagamento').waitFor();await payReview.getByRole('checkbox').first().uncheck();
 assert.ok(await payReview.getByRole('button',{name:'Registrar pagamentos'}).isDisabled(),'sem pessoa marcada não registra');await payReview.getByRole('button',{name:'Cancelar'}).click();
 // Mês sem folha: abrir mostra a prévia e o pedido para gerar; nada é gravado até alguém apertar.
 const payrollMonth=page.locator('input[type=month]').first(),openMonth=await payrollMonth.inputValue(),nextMonth=(([year,month])=>month===12?(year+1)+'-01':year+'-'+String(month+1).padStart(2,'0'))(openMonth.split('-').map(Number));
 await payrollMonth.fill(nextMonth);await page.getByText('Esta folha ainda não está em contas a pagar').waitFor();await page.getByRole('button',{name:'Gerar folha',exact:true}).waitFor();await shot('folha-previa');
 await payrollMonth.fill(openMonth);await page.getByText('Esta folha ainda não está em contas a pagar').waitFor({state:'detached'});
 await page.getByRole('link',{name:'Ponto',exact:true}).click();
 await page.getByText('Registrado no celular — conferir').waitFor();await page.getByRole('button',{name:/^Lançar|^Conferir|^Aplicar/}).first().click();await page.getByText('Registrado no celular — conferir').waitFor({state:'detached'});
 await page.getByRole('button',{name:'Matriz mensal da equipe'}).click();
 await page.getByRole('heading',{name:'Matriz mensal de ponto e equipe'}).waitFor();
 const row=page.getByRole('row').filter({hasText:'Maria Silva QA'}).first();await row.waitFor();
 await row.locator('select').first().selectOption('trabalho');
 for(const [index,value] of ['07:02','11:00','12:00','17:03'].entries())await row.locator('input').nth(index).fill(value);
 await page.getByRole('button',{name:/^Salvar 1 linha/}).click();await page.locator('input[value="07:02"]').first().waitFor();await shot('matriz');
 await page.getByRole('button',{name:'Ocultar matriz da equipe'}).click();
 await page.getByRole('button',{name:/^Gerar de todos os ativos/}).click();
 await page.getByRole('heading',{name:/Créditos de benefícios pendentes/}).waitFor();await shot('recibos-conferencia');
 await page.getByLabel('Forma de pagamento').selectOption('PIX');
 const batch=await saveDownload(page.getByRole('button',{name:'Dar baixa e gerar'}));assert.match(batch.name,/^documentos-Maria.*pdf$/);assert.equal(batch.bytes.subarray(0,5).toString(),'%PDF-');
 await page.getByText(/^2 documento\(s\) de 1 funcionário/).waitFor();await shot('recibos');
 // A baixa não se repete: na segunda geração não há crédito pendente.
 await page.getByLabel('Funcionário',{exact:true}).selectOption({label:'Maria Silva QA · Encanador QA'});
 await page.getByRole('heading',{name:'Maria Silva QA'}).waitFor();
 const fill=page.getByRole('button',{name:'Completar pela jornada prevista'});
 // O dia 1 já foi lançado na matriz. No começo do mês pode só ter passado fim de semana, que não recebe jornada.
 const today=new Date(),workdayElapsed=Array.from({length:today.getDate()-1},(_,i)=>new Date(today.getFullYear(),today.getMonth(),i+2).getDay()).some(day=>day!==0&&day!==6);
 if(await fill.isEnabled()){await fill.click();assert.equal(await page.locator('input[value="Jornada prevista"]').count()>0,workdayElapsed);await page.getByRole('button',{name:'Salvar ficha'}).click();await page.getByText('Ficha de ponto salva.').waitFor()}
 await shot('ponto');
 await saveDownload(page.getByRole('button',{name:'Gerar deste funcionário'}));
 await page.getByRole('link',{name:'Documentos',exact:true}).click();
 await page.getByLabel('Empresa',{exact:true}).selectOption({label:'Construtora Horizonte QA'});
 await page.getByRole('cell',{name:/^Recibos de benefícios - /}).first().waitFor();await shot('documentos-rh');
 for(const [index,link] of (await page.locator('nav[aria-label="Módulos Web"] a').all()).entries()){await link.click();await page.waitForTimeout(250);await page.waitForFunction(()=>!/Carregando|Calculando|Preparando|Consultando|Buscando/.test(document.querySelector('.premium-content')?.innerText||''));await page.waitForTimeout(400);
  const text=await page.locator('.premium-content').innerText();assert.ok(text.trim().length>20,'tela vazia: '+index);assert.ok(!/is not a function|Cannot read|undefined is not|Algo saiu do esperado|Não foi possível carregar|HTTP \d{3}/.test(text),'falha na tela '+index+': '+text.slice(0,300));await page.screenshot({path:'qa-artifacts/premium-browser/tela-'+String(index).padStart(2,'0')+'.png'})}
 await page.getByRole('link',{name:'Configurações',exact:true}).click();await page.getByText('Administradora QA').waitFor();
 await page.getByRole('button',{name:'Conferir obras'}).click();
 const selector=page.getByLabel('Obra do sistema para Norte');
 assert.equal(await selector.inputValue(),'');
 await selector.selectOption('57');
 page.once('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'Confirmar vínculo'}).click();
 await page.getByText('Vinculada a Norte (nº 57)').waitFor();
 page.once('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'Desfazer vínculo'}).click();
 await page.getByText('Não vinculada',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Atualizar obras'}).click();
 await page.getByRole('button',{name:'Atualizar obras'}).waitFor();
 await selector.selectOption('83');
 page.once('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'Confirmar vínculo'}).click();
 await page.getByText('Vinculada a Sul (nº 83)').waitFor();
 await page.getByRole('button',{name:'Adicionar colaborador'}).click();
 await page.getByText('Obras que pode ver',{exact:true}).waitFor();
 const profile=page.locator('select').filter({has:page.locator('option[value="foreman"]')});
 await profile.selectOption('foreman');
 assert.equal(await page.locator('[data-team-work]').count(),3);
 await profile.selectOption('admin');
 await page.getByText('Admin vê todas as obras',{exact:false}).waitFor();
 await page.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.getByRole('button',{name:'Criar cópia agora'}).click();await page.getByText('Cópia de segurança criada.').waitFor();
 await page.getByLabel('Cópia de segurança',{exact:true}).selectOption('qa-copia-1');assert.equal(await page.getByRole('button',{name:'Restaurar dados'}).isDisabled(),true);await page.getByLabel('Digite RESTAURAR para confirmar').fill('RESTAURAR');await shot('restaurar');await page.getByRole('button',{name:'Restaurar dados'}).click();await page.getByText(/Dados restaurados: 3/).waitFor();
 await page.getByRole('button',{name:'Adicionar colaborador'}).click();await page.getByRole('option',{name:'Maria Silva QA'}).waitFor({state:'attached'});await page.keyboard.press('Escape');const cancel=page.getByRole('button',{name:'Cancelar'});if(await cancel.count())await cancel.first().click();await shot('configuracoes');
 // Empresa em consulta: o aviso aponta para Configurações e a liberação some com ele, sem recarregar.
 const team=await browser.newPage();
 let works=[{id:1,name:'Norte'},{id:2,name:'Sul'}];
 await team.route('**/api/v1/web-premium/status',async route=>{
   const response=await route.fetch(),permissions={operation:['view'],core:['view']};
   await route.fulfill({response,json:{...await response.json(),restricted:true,permissions,scopeKey:JSON.stringify(works),works:works.map(w=>({...w,permissions}))}});
 });
 await team.goto(base+'/premium.html?project=qa-project&tela=/tarefas');
 const teamSelector=team.getByLabel('Obra da equipe');
 await teamSelector.waitFor();
 assert.equal(await teamSelector.locator('option').count(),3);
 assert.equal(await team.locator('nav[aria-label="Módulos Web"]').getByText('Configurações').count(),0);
 await teamSelector.selectOption('1');
 await team.waitForURL(/obra=1/);
 await teamSelector.waitFor();
 works=works.slice(1);
 await team.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await teamSelector.locator('option[value="1"]').waitFor({state:'detached'});
 await teamSelector.waitFor();
 assert.equal(await teamSelector.inputValue(),'2');
 await team.close();
 // Perfis fictícios no renderer. A autorização do servidor é testada no runtime.
 for(const [index,profile] of ['encarregado','funcionario','admin-finance','admin-rh','misto','consulta'].entries()){
   const view=await browser.newPage({viewport:{width:index%2?390:1280,height:844}});
   view.setDefaultTimeout(8000);
   view.on('dialog',dialog=>dialog.accept());
   const operation=['view','create',...(index===1?[]:['edit']),...(index>=2?['delete']:[])];
   const permissions={core:['view'],planning:['view'],operation,...([2,4].includes(index)?{finance:['view']}:{}),...(index===3?{rh:['view']}:{})};
   const id=teamWorkId;
   const choices=[{id,name:'Norte',permissions}];
   if(index===4)choices.push({id:id+1,name:'Sul',permissions:{core:['view'],operation:['view']}});
   const status=await view.request.get(base+'/api/v1/web-premium/status',{headers:{'x-obn-project':'qa-project'}});
   const capabilities=await status.json();
   await view.route('**/api/v1/web-premium/status',async route=>{
     await route.fulfill({json:{...capabilities,writeEnabled:index!==5,restricted:true,permissions,scopeKey:profile,works:choices}});
   });
   const go=path=>view.goto(base+'/premium.html?project=qa-project&obra='+id+'&tela='+path);
   await go('/tarefas');
   await view.getByText('Conferir tubulação QA',{exact:true}).waitFor();
   const create=view.getByRole('button',{name:'Nova pendência'}).first();
   if(index===5){
     await view.getByText(/A equipe tem acesso somente/).waitFor();
     assert.equal(await create.count(),0);
   }else{
     const title='Tarefa QA '+profile;
     await create.click();
     const save=async text=>{
       await view.getByLabel(/^Título/).fill(text);
       await view.getByRole('button',{name:'Salvar',exact:true}).click();
       await view.getByText(text,{exact:true}).waitFor();
     };
     await save(title);
     const row=view.locator('tr').filter({hasText:title});
     if(operation.includes('edit')){
       await row.getByTitle('Editar').click();
       await save(title+' atualizada');
     }else assert.equal(await row.getByTitle('Editar').count(),0);
     if(operation.includes('delete')){
       await row.getByTitle('Excluir').click();
       await row.waitFor({state:'detached'});
     }else assert.equal(await row.getByTitle('Excluir').count(),0);
     await go('/rdo');
     await view.getByRole('button',{name:'Novo RDO'}).first().click();
     await view.getByLabel(/^Atividades executadas/).fill(title);
     await view.locator('input[type=date]').last().fill('2026-04-1'+index);
     await view.getByRole('button',{name:'Salvar RDO'}).click();
     await view.getByText(title,{exact:true}).first().waitFor();
   }
   await go('/obras');
   if(!permissions.finance)await view.getByText('Sem acesso',{exact:true}).first().waitFor();
   for(const link of await view.locator('#premium-modules-nav a').all()){
     const toggle=view.locator('.premium-menu-toggle');
     if(await toggle.isVisible())await toggle.click();
     await link.click();
     await view.waitForLoadState('networkidle');
     const text=await view.locator('.premium-content').innerText();
     assert.doesNotMatch(text,/Acesso (negado|não autorizado)|Algo saiu do esperado|Não foi possível carregar|sem permissão/i,profile+' '+await link.innerText());
   }
   await view.unrouteAll({behavior:'wait'});
   await view.close();
   console.log('PASS perfil',profile);
 }
 const closed=await browser.newPage({viewport:{width:390,height:844}});let released=false;
 await closed.route('**/api/v1/web-premium/status',async route=>{const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),writeEnabled:released,canOpenEditing:!released}})});
 await closed.route('**/api/v1/web-premium/open-editing',async route=>{released=true;await route.continue()});
 await closed.goto(base+'/premium.html?project=qa-project&tela=/configuracoes');await closed.getByText(/A web está liberada só para consulta/).waitFor();
 await closed.screenshot({path:'qa-artifacts/premium-browser/consulta.png'});await closed.getByRole('button',{name:'Liberar edição na web'}).click();
 await closed.getByText(/faz uma cópia de segurança e permite/).waitFor();await closed.screenshot({path:'qa-artifacts/premium-browser/liberar-edicao.png'});assert.equal(released,false);
 await closed.getByRole('button',{name:'Confirmar'}).click();await closed.getByText('Edição liberada. Você já pode alterar os dados por aqui.').waitFor();
 assert.equal(await closed.getByText(/A web está liberada só para consulta/).count(),0);assert.equal(await closed.getByRole('button',{name:'Liberar edição na web'}).count(),0);
 await closed.screenshot({path:'qa-artifacts/premium-browser/edicao-liberada.png'});await closed.close();
 // Celular pequeno e Chromebook com zoom: nada passa da largura e os formulários cabem na tela.
 for(const [device,width,height] of [['celular',360,740],['chromebook',1093,500]]){
  await page.setViewportSize({width,height});
  // Cada aparelho tem sua fonte: confere com letras bem mais largas que as nossas.
  const wide=await page.addStyleTag({content:'*{letter-spacing:1.3px!important}'});
  for(const link of await page.locator('nav[aria-label="Módulos Web"] a').all()){
   const toggle=page.locator('.premium-menu-toggle'),name=(await link.textContent()).trim();if(await toggle.isVisible())await toggle.click();await link.click();await page.waitForTimeout(300);
   await page.waitForFunction(()=>!/Carregando|Calculando|Preparando|Consultando|Buscando/.test(document.querySelector('.premium-content')?.innerText||''));
   const over=await page.evaluate(()=>{const width=document.documentElement.clientWidth,scrolls=node=>{for(let p=node.parentElement;p&&p!==document.body;p=p.parentElement)if(['auto','scroll'].includes(getComputedStyle(p).overflowX))return true;return false};
    return [...(document.documentElement.scrollWidth>width+1?['página']:[]),...[...document.querySelectorAll('.premium-content *')].filter(node=>{const box=node.getBoundingClientRect();return box.width>0&&box.height>0&&(box.right>width+2||box.left<-2)&&!scrolls(node)}).slice(0,3).map(node=>node.tagName+'.'+node.className)]});
   assert.deepEqual(over,[],device+' · '+name+': conteúdo fora da tela');
   const add=page.locator('.premium-content button').filter({hasText:/^\s*(Nov[ao]|Adicionar|Cadastrar)/}).first();
   if(await add.count()&&await add.isEnabled()){await add.click();await page.waitForTimeout(250);const modal=page.locator('.modal').last();if(await modal.count()){const fit=await modal.evaluate(node=>{const box=node.getBoundingClientRect();return node.scrollWidth<=node.clientWidth+1&&box.top>=0&&box.bottom<=innerHeight+1});assert.ok(fit,device+' · '+name+': formulário não cabe na tela');await modal.locator('.modal-header button').first().click()}}
  }
  await wide.evaluate(node=>node.remove());
 }
 await page.setViewportSize({width:390,height:844});await page.locator('.premium-menu-toggle').click();assert.ok(await page.getByRole('link',{name:'Painel',exact:true}).isVisible());await page.screenshot({path:'qa-artifacts/premium-browser/celular-menu.png'});await page.getByRole('link',{name:'Ponto',exact:true}).click();await page.getByRole('button',{name:/^Gerar de todos/}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth)<=391,'a página não pode rolar para os lados no celular');await shot('celular');
 assert.deepEqual(errors,[]);
 const denied=await browser.newPage();await denied.goto(base+'/premium.html?project=nao-autorizado');await denied.getByRole('alert').waitFor();assert.equal(await denied.locator('nav[aria-label="Módulos Web"]').count(),0);
 console.log('PASS premium browser: renderer Desktop, tarefas, financeiro, upload/download R2, importação atômica, planilha, exportação da folha, matriz do ponto, recibos em lote, acesso negado');
}catch(e){if(browser){for(const context of browser.contexts())for(const page of context.pages()){console.error('BROWSER',await page.locator('body').innerText().catch(()=>''));await page.screenshot({path:'qa-artifacts/premium-browser/failure.png',fullPage:true}).catch(()=>{})}}console.error(logs.slice(-15000));throw e}
finally{await browser?.close();server.close();worker.kill('SIGTERM');await Promise.race([new Promise(r=>worker.once('exit',r)),sleep(5000)]);if(worker.exitCode===null)worker.kill('SIGKILL');await rm(folder,{recursive:true,force:true})}
