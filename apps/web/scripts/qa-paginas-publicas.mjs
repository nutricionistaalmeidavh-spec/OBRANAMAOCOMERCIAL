/** Abre as páginas públicas já construídas (dist): largura, erros, telas carregadas e a /links com os cards do Worker artisys-links. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from 'playwright';

const root=fileURLToPath(new URL('../dist/',import.meta.url));
const artifacts=fileURLToPath(new URL('../qa-artifacts/paginas/',import.meta.url));
await mkdir(artifacts,{recursive:true});
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.webp':'image/webp','.avif':'image/avif','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const card=id=>`<section class="products"><a class="product-card" href="https://artisys.dev/${id}" data-link-id="${id}"><span class="card-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 4h16v16H4z"/></svg></span><span class="card-copy"><strong>50 sistemas gratuitos para sua empresa</strong><small>Curadoria open source com licença conferida.</small></span><span class="product-cta">Ver a Vitrine ArtiSys ↗</span></a></section>`;
// Mesma regra do Worker: depois do primeiro </section> que vem após o link do Mercado Livre.
function inserirCards(html){
  const i=html.indexOf('data-link-id="mercado-livre"');assert.ok(i>0,'sem link do Mercado Livre, o Worker não insere nada');
  const fim=html.indexOf('</section>',i)+10;assert.ok(fim>10);
  return html.slice(0,fim)+card('vitrine-artisys')+card('kit-artisys')+html.slice(fim);
}
const eventos=[];
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  if(url.pathname.startsWith('/api/')){
    let corpo='';for await(const parte of req)corpo+=parte;
    if(url.pathname==='/api/links/metrics')eventos.push(JSON.parse(corpo));
    res.writeHead(204).end();return;
  }
  const arquivo=path.resolve(root,'.'+decodeURIComponent(url.pathname)+(url.pathname.endsWith('/')?'index.html':''));
  if(!arquivo.startsWith(path.resolve(root)+path.sep)){res.writeHead(403).end();return}
  try{
    let dados=await readFile(arquivo);
    if(url.pathname==='/links/')dados=inserirCards(String(dados));
    res.writeHead(200,{'content-type':mime[path.extname(arquivo)]||'application/octet-stream'}).end(dados);
  }catch{res.writeHead(404).end()}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.QA_CHROME||undefined});
const paginas={links:'/links/',diagnostico:'/links/diagnostico/',sistemas:'/outros-sistemas/',obra:'/sistemas/obra-na-mao/',rastreio:'/sistemas/pdv-frota-rastreio/','guia-obras':'/obras/','obras-rdo':'/obras/como-preencher-rdo/','obras-modelo':'/obras/modelo-de-rdo/','obras-medicao':'/obras/medicao-de-obra/','obras-obrigatorio':'/obras/rdo-e-obrigatorio/','obras-hidraulica':'/obras/rdo-instalacao-hidraulica/','obras-orcamento':'/obras/orcamento-de-obra/','obras-cronograma':'/obras/cronograma-de-obra/','obras-compras':'/obras/compras-para-obra/','obras-caixa':'/obras/fluxo-de-caixa-da-obra/',pdv:'/sistemas/pdv-artisys/',nutriway:'/sistemas/nutriway/',clinica:'/sistemas/clinica/',financeiro:'/sistemas/artisys-finance/',saude:'/sistemas/saude/',agro:'/sistemas/agro/',oficina:'/oficina/',pospdv:'/sistemas/pospdv/',holerites:'/gest%C3%A3oholerites/','agente-vendas':'/sistemas/agente-vendas/'};
try{
  for(const [nome,url] of Object.entries(paginas))for(const width of [320,390,1440]){
    const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
    const erros=[];
    page.on('pageerror',e=>erros.push(e.message));
    page.on('response',r=>{if(r.url().startsWith(base)&&r.status()>=400)erros.push(r.status()+' '+r.url())});
    await page.goto(base+url,{waitUntil:'load'});
    // Os anúncios vêm do Mercado Livre depois do load; sem esperar, a foto deles entra após a rolagem e nunca é pedida.
    await page.waitForLoadState('networkidle',{timeout:15000}).catch(()=>{});
    const altura=await page.evaluate(()=>document.documentElement.scrollHeight);
    for(let y=0;y<altura;y+=600){await page.evaluate(v=>scrollTo(0,v),y);await page.waitForTimeout(40)}
    await page.evaluate(()=>scrollTo(0,0));
    const m=await page.evaluate(async()=>{
      await document.fonts.ready;
      const telas=[...document.images].filter(i=>i.offsetParent&&i.getBoundingClientRect().left<innerWidth);
      // Em máquina lenta a rolagem passa antes de o navegador pedir a foto sob demanda; aqui todas são pedidas de fato.
      for(const i of telas)i.loading='eager';
      await Promise.race([Promise.all(telas.map(i=>i.decode().catch(()=>{}))),new Promise(ok=>setTimeout(ok,15000))]);
      return {sobra:document.documentElement.scrollWidth-document.documentElement.clientWidth,
        vazias:telas.filter(i=>!i.naturalWidth).map(i=>i.src),
        // Altura presa no atributo da imagem deixa uma faixa vazia em volta da tela.
        folga:telas.filter(i=>i.naturalWidth>150&&getComputedStyle(i).objectFit==='contain'&&!i.closest('.screen-card')&&i.clientHeight>1.6*i.clientWidth*i.naturalHeight/i.naturalWidth).map(i=>i.src),
        fonte:getComputedStyle(document.querySelector('h1')).fontFamily};
    });
    assert.ok(m.sobra<=0,`${nome} ${width}px: ${m.sobra}px mais larga que a tela`);
    assert.deepEqual(m.vazias,[],nome+': tela sem carregar');
    assert.deepEqual(m.folga,[],`${nome} ${width}px: tela com faixa vazia`);
    assert.match(m.fonte,/Rethink Sans/,nome+': fonte da marca');
    assert.deepEqual(erros,[],nome+' '+width);
    if(nome==='links'){
      const ordem=await page.locator('[data-link-id]').evaluateAll(a=>a.map(x=>x.dataset.linkId));
      assert.deepEqual(ordem,['site-logo','ramo-obra','ramo-loja','ramo-consultorio','ramo-clinica','ramo-advocacia','ramo-outro','diagnostico','mercado-livre','vitrine-artisys','kit-artisys','sistemas','whatsapp-social','tiktok']);
      eventos.length=0;
      await page.locator('[data-link-id=ramo-loja]').click();
      await page.waitForURL('**/?ramo=loja');
      assert.ok(await page.locator('#painel-loja').isVisible(),'o ramo escolhido na /links abre na inicial');
      assert.ok(eventos.some(e=>e.type==='click'&&e.linkId==='ramo-loja'),'clique no ramo contado');
      await page.goBack();
    }
    if(width!==320)await page.screenshot({path:path.join(artifacts,`${nome}-${width}.png`),fullPage:true});
    await page.close();
    if(width===1440)console.log('PASS '+nome);
  }
  console.log('PASS páginas públicas:',Object.keys(paginas).join(', '));
}finally{await browser.close();server.close()}
