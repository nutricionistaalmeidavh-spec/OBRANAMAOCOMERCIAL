/** Abre a página inicial já construída (dist) e confere ramos, contagem, mensagem do WhatsApp e larguras. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from 'playwright';

const root=fileURLToPath(new URL('../dist/',import.meta.url));
const artifacts=fileURLToPath(new URL('../qa-artifacts/home/',import.meta.url));
await mkdir(artifacts,{recursive:true});
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const eventos=[];
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  if(url.pathname==='/api/marketing/metrics'){
    let corpo='';for await(const parte of req)corpo+=parte;
    eventos.push(JSON.parse(corpo));res.writeHead(204).end();return;
  }
  const arquivo=path.resolve(root,'.'+decodeURIComponent(url.pathname)+(url.pathname.endsWith('/')?'index.html':''));
  if(!arquivo.startsWith(path.resolve(root)+path.sep)){res.writeHead(403).end();return}
  try{const dados=await readFile(arquivo);res.writeHead(200,{'content-type':mime[path.extname(arquivo)]||'application/octet-stream'}).end(dados)}
  catch{res.writeHead(404).end()}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.QA_CHROME||undefined});
const ramos=['seguranca','agente','obra','loja','consultorio','clinica','restaurante','oficina','advocacia','outro'];
const grupoDe=r=>['consultorio','clinica'].includes(r)?'saude':['seguranca','agente','obra','loja'].includes(r)?'':'outros';
const abrir=async(page,r)=>{const g=grupoDe(r);if(g&&await page.locator('#escolha-'+g).isHidden())await page.locator('#aba-'+g).click();await page.locator('#aba-'+r).click()};
const mensagem=async locator=>new URL(await locator.getAttribute('href')).searchParams.get('text');
try{
  for(const width of [320,375,390,768,1024,1440]){
    const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
    const page=await context.newPage();
    const erros=[];
    page.on('pageerror',e=>erros.push(e.message));
    page.on('response',r=>{if(r.status()>=400)erros.push(r.status()+' '+r.url())});
    eventos.length=0;
    await page.goto(base+'/',{waitUntil:'networkidle'});
    for(const ramo of ramos){
      await abrir(page,ramo);
      assert.equal(await page.locator('[role=tabpanel]:visible').count(),1,'só um ramo visível');
      assert.ok(await page.locator('#painel-'+ramo).isVisible(),ramo+' não abriu');
      const tela=page.locator('#painel-'+ramo+' .ramo-tela img');
      if(await tela.count())await tela.evaluate(img=>img.decode());
      const sobra=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
      assert.ok(sobra<=0,`${width}px ${ramo}: página ${sobra}px mais larga que a tela`);
      assert.equal(await page.locator('#contato-form select').inputValue(),ramo,'formulário não acompanhou o ramo');
      if([390,1440].includes(width))await page.screenshot({path:path.join(artifacts,`${ramo}-${width}.png`)});
    }
    await page.locator('#aba-obra').click();
    const escolhas=eventos.filter(e=>e.destination?.startsWith('ramo-')).map(e=>e.destination);
    assert.deepEqual(escolhas,['seguranca','agente','obra','loja','saude','consultorio','clinica','outros','restaurante','oficina','advocacia','outro'].map(r=>'ramo-'+r),'cada ramo conta uma vez por abertura');
    assert.equal(eventos.filter(e=>e.type==='view').length,1);

    // Teclado
    await page.locator('#aba-obra').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'aba-loja');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'aba-saude');
    await page.locator('#aba-clinica').click();await page.locator('#aba-loja').click();await page.locator('#aba-saude').click();
    assert.ok(await page.locator('#painel-clinica').isVisible(),'Saúde lembra a última opção');
    await page.locator('#aba-loja').click();

    // Formulário: a mensagem leva as respostas e a origem, e o clique é contado.
    await page.locator('[name=problema]').fill('Estoque nunca bate & a OS some');
    await page.locator('[name=nome]').fill('Paula, da Climatiza Sul');
    const enviar=page.locator('#contato-enviar');
    await page.evaluate(()=>addEventListener('click',e=>e.preventDefault()));
    await enviar.click();
    const texto=await mensagem(enviar);
    for(const parte of ['Ramo: Loja com equipe na rua','Estoque nunca bate & a OS some','Paula, da Climatiza Sul','Origem ArtiSys: Página inicial | Botão: contato projeto'])
      assert.ok(texto.includes(parte),'faltou na mensagem: '+parte+'\n'+texto);
    assert.equal(texto.split('Origem ArtiSys:').length,2,'origem repetida');
    await page.locator('#painel-loja [data-wa-cta]').click();
    await page.waitForTimeout(100);
    assert.deepEqual(eventos.filter(e=>e.type==='whatsapp_click').map(e=>e.cta),['contato-projeto','ramo-loja']);

    await page.goto(base+'/?ramo=clinica',{waitUntil:'networkidle'});
    assert.ok(await page.locator('#painel-clinica').isVisible(),'link direto do ramo');
    assert.ok(await page.locator('#escolha-saude').isVisible(),'link direto abre a segunda escolha');
    assert.equal(await page.locator('#aba-saude').getAttribute('aria-selected'),'true');
    await page.goto(base+'/?ramo=inexistente',{waitUntil:'networkidle'});
    assert.ok(await page.locator('#painel-obra').isVisible(),'ramo desconhecido volta ao primeiro');
    await page.locator('#aba-saude').click();
    assert.ok(await page.locator('#painel-consultorio').isVisible(),'Saúde abre na primeira opção');
    await page.locator('#aba-obra').click();
    if([390,1440].includes(width)){
      await page.evaluate(async()=>{for(const i of document.images){i.loading='eager';await i.decode().catch(()=>{})}});
      await page.screenshot({path:path.join(artifacts,`pagina-${width}.png`),fullPage:true});
    }
    assert.deepEqual(erros,[],'erros em '+width);
    console.log('PASS home '+width+'px');
    await context.close();
  }
  // Rota antiga do sistema salva nos favoritos continua indo para o sistema.
  const page=await browser.newPage();
  await page.goto(base+'/#portal');
  await page.waitForURL('**/sistema.html#portal');
  console.log('PASS atalho antigo do sistema');
}finally{await browser.close();server.close()}
