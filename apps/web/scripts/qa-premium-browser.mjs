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
const server=createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/api/v1/web-premium/status'||path==='/api/v1/web-premium/transport'){
  if(req.headers['x-obn-project']!=='qa-project'){res.writeHead(403);res.end('{}');return}
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const suffix=path.endsWith('/status')?'status':'transport';
  const response=await fetch(upstream+'/browser/'+suffix,{method:req.method,...(req.method==='GET'?{}:{body:Buffer.concat(chunks),headers:{'content-type':'application/json'}})});
  res.writeHead(response.status,{'content-type':'application/json','cache-control':'no-store'});res.end(Buffer.from(await response.arrayBuffer()));return;
 }
 const file=resolve(dist,'.'+decodeURIComponent(path));
 if(!file.startsWith(dist+sep)){res.writeHead(404);res.end();return}
 const body=await readFile(file);res.writeHead(200,{'content-type':types[extname(file)]||'application/octet-stream'});res.end(body);
}catch(error){res.writeHead(500);res.end(String(error))}});
let browser;
try{
 let ready=false;for(let i=0;i<60;i++){if(worker.exitCode!==null)throw Error('workerd encerrou');try{ready=(await fetch(upstream+'/health',{signal:AbortSignal.timeout(1000)})).ok}catch{}if(ready)break;await sleep(1000)}assert.ok(ready);
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 await mkdir('qa-artifacts/premium-browser',{recursive:true});
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/premium.html?project=qa-project');
 await page.getByRole('heading',{name:'Tarefas e pendencias'}).waitFor();
 await page.getByLabel('Obra',{exact:true}).selectOption({label:'Residencial Primavera QA'});
 await page.getByText('Conferir tubulação QA',{exact:true}).waitFor();
 await page.screenshot({path:'qa-artifacts/premium-browser/tarefas.png',fullPage:true});
 await page.getByRole('link',{name:'Contas',exact:true}).click();
 await page.getByText('Material QA',{exact:true}).waitFor();
 await page.screenshot({path:'qa-artifacts/premium-browser/financeiro.png',fullPage:true});
 await page.getByRole('link',{name:'Documentos',exact:true}).click();
 await page.getByLabel('Empresa',{exact:true}).selectOption({label:'Construtora Horizonte QA'});
 await page.getByLabel('Título',{exact:true}).fill('Documento navegador QA');
 await page.getByLabel('Arquivo',{exact:true}).setInputFiles({name:'evidencia.txt',mimeType:'text/plain',buffer:Buffer.from('Evidência QA')});
 await page.getByRole('button',{name:'Enviar documento',exact:true}).click();
 await page.getByText('Documento vinculado com sucesso.').waitFor();
 await page.getByRole('cell',{name:'Documento navegador QA'}).waitFor();
 const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Baixar',exact:true}).click();const download=await downloadPromise;
 assert.equal(download.suggestedFilename(),'evidencia.txt');
 await page.screenshot({path:'qa-artifacts/premium-browser/documentos.png',fullPage:true});
 await page.getByRole('link',{name:'Importar cadastros',exact:true}).click();
 await page.getByRole('heading',{name:'Importação de cadastros'}).waitFor();
 await page.getByLabel('Planilha',{exact:true}).setInputFiles({name:'clientes.csv',mimeType:'text/csv',buffer:Buffer.from('nome;documento\nCliente navegador QA;001')});
 await page.getByText('1 aba(s) carregada(s).',{exact:true}).or(page.getByRole('alert')).first().waitFor();
 assert.equal(await page.getByRole('alert').count(),0,await page.getByRole('alert').allTextContents().then(x=>x.join('; ')));
 await page.getByLabel('Empresa',{exact:true}).selectOption({label:'Construtora Horizonte QA'});
 await page.getByText('Empresa selecionada: Construtora Horizonte QA',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Conferir prévia'}).click();
 await page.getByText('1 registros válidos').waitFor();
 await page.getByRole('button',{name:'Confirmar importação de 1 registros'}).click();
 await page.getByText('1 registros importados.').waitFor();
 await page.screenshot({path:'qa-artifacts/premium-browser/importacao.png',fullPage:true});
 assert.deepEqual(errors,[]);
 const denied=await browser.newPage();await denied.goto(base+'/premium.html?project=nao-autorizado');await denied.getByRole('alert').waitFor();assert.equal(await denied.locator('nav[aria-label="Módulos Web"]').count(),0);
 console.log('PASS premium browser: renderer Desktop, tarefas, financeiro, upload/download R2, importação atômica, acesso negado');
}catch(e){if(browser){for(const context of browser.contexts())for(const page of context.pages()){console.error('BROWSER',await page.locator('body').innerText().catch(()=>''));await page.screenshot({path:'qa-artifacts/premium-browser/failure.png',fullPage:true}).catch(()=>{})}}console.error(logs.slice(-15000));throw e}
finally{await browser?.close();server.close();worker.kill('SIGTERM');await Promise.race([new Promise(r=>worker.once('exit',r)),sleep(5000)]);if(worker.exitCode===null)worker.kill('SIGKILL');await rm(folder,{recursive:true,force:true})}
