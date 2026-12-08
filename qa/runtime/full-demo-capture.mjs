import { _electron as electron } from 'playwright';
import { createFrameRecorder } from './src/video.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const out = path.join(root, 'demo-output');
await fs.mkdir(out, {recursive:true});
assert.ok(process.env.OBRA_NA_MAO_DATA_DIR && process.env.ARTISYS_QA === '1', 'Isolated demo only');
const app = await electron.launch({
  executablePath:path.join(root,'apps/desktop/node_modules/electron/dist/electron'),
  args:[path.join(root,'apps/desktop')],
  cwd:root, env:process.env, timeout:60000
});
const page = await app.firstWindow();
await page.setViewportSize({width:1600,height:900}).catch(()=>{});
const coverage = [];
const errors = [];
page.on('pageerror', e=>errors.push(e.message));
const wait = ms => page.waitForTimeout(ms);
const button = name => page.getByRole('button',{name,exact:true}).first();
const recorder = createFrameRecorder(page,{dir:path.join(out,'.frames'),fps:12});
let recording = false;
let workId = '';
const scopedRoutes = new Set(['/frentes','/planejamento','/rdo','/tarefas','/orcamento','/medicoes','/estoque','/compras','/contratos','/documentos']);
const routes = [
  ['Painel','/'],['Obras','/obras'],['Clientes e empresas','/cadastros'],['Etapas e subetapas','/frentes','Nova etapa'],['Planejamento','/planejamento','Nova programação'],['Diário de obra','/rdo','Novo RDO'],['Tarefas','/tarefas','Nova pendencia'],['Orçamento','/orcamento','Novo item'],['Medições','/medicoes','Nova medicao'],['Suprimentos','/compras-contratos'],['Estoque','/estoque'],['Compras','/compras','Nova solicitação'],['Contratos','/contratos','Novo contrato'],['DRE','/dre'],['Contas','/financeiro'],['Contas bancárias','/financeiro/bancos'],['Fluxo de caixa','/financeiro/fluxo-caixa'],['RH','/rh'],['Funcionários','/rh/funcionarios'],['Admissões','/rh/admissoes'],['Remuneração','/rh/remuneracao'],['Folha e pagamentos','/rh/folha'],['Ponto','/rh/ponto'],['Modelos','/rh/modelos','Novo modelo'],['Documentos','/documentos'],['Importação','/importacao'],['Assistente','/assistente-ia'],['Configurações','/configuracoes'],['Sistema','/configuracoes/sistema']
];
async function navigate(route) {
  const link=page.locator('a[href="#'+route+'"]:visible').first();
  if(await link.count()) await link.click({timeout:5000});
  else await page.evaluate(r=>{window.location.hash='#'+r},route);
  await page.waitForFunction(r=>location.hash.split('?')[0]==='#'+r,route);
  if(workId && scopedRoutes.has(route)) {
    await page.evaluate(({route,workId})=>{window.location.hash='#'+route+'?obra='+encodeURIComponent(workId)}, {route,workId});
    await page.waitForFunction(id=>new URLSearchParams(location.hash.split('?')[1]||'').get('obra')===id,workId);
  }
  await wait(1400);
}
async function showScroll() {
  const main=page.locator('main').first();
  const rect=await main.boundingBox();
  if(!rect)return;
  await page.mouse.move(rect.x+rect.width*.75,rect.y+rect.height*.7);
  await page.mouse.wheel(0,480);
  await wait(1800);
  await page.mouse.wheel(0,-700);
  await wait(800);
}
async function showAction(name) {
  const b=button(name);
  if(!(await b.isVisible()) || !(await b.isEnabled()))return 'indisponível';
  await b.click({timeout:5000});
  await wait(1800);
  const dialog=page.getByRole('dialog').last();
  if(await dialog.isVisible()){
    const rect=await dialog.boundingBox();
    if(rect){await page.mouse.move(rect.x+rect.width*.65,rect.y+rect.height*.65);await page.mouse.wheel(0,400);await wait(1500);}
    await page.keyboard.press('Escape');
    await wait(650);
    assert.ok(!(await dialog.isVisible()),'Dialog did not close');
    return 'formulário exibido e fechado';
  }
  await page.keyboard.press('Escape');
  return 'ação exibida';
}
try{
  await page.locator('.artisys-desktop-shell').waitFor({timeout:60000});
  await navigate('/configuracoes');
  await navigate('/configuracoes/sistema');
  await page.getByText('Ferramentas de suporte',{exact:true}).first().click();
  await button('Carregar demo').click();
  await page.getByText('Dados fictícios carregados.',{exact:false}).first().waitFor({timeout:30000});
  await navigate('/obras');
  await button('Abrir 360').waitFor({timeout:15000});
  const workSelect=page.locator('main select').filter({has:page.locator('option',{hasText:'Residencial Bosque das Flores'})}).first();
  await workSelect.waitFor({timeout:15000});
  await workSelect.selectOption({label:'Residencial Bosque das Flores'});
  workId=await workSelect.inputValue();
  assert.ok(workId,'Obra de demonstração não selecionada');
  await navigate('/');
  await recorder.start(); recording=true;
  for(const [label,route,action] of routes){
    const result={label,route,action:action||null};
    try{
      await navigate(route);
      await wait(2200);
      if(scopedRoutes.has(route)) {
        const selector=page.locator('main select').filter({has:page.locator('option',{hasText:'Residencial Bosque das Flores'})}).first();
        if(await selector.isVisible() && await selector.isEnabled() && await selector.inputValue()!==workId) {await selector.selectOption(workId);await wait(1400);}
      }
      await showScroll();
      if(route==='/obras'){
        const selector=page.locator('main select').filter({has:page.locator('option',{hasText:'Residencial Bosque das Flores'})}).first();
        await selector.selectOption(workId);
        await wait(1000);
        await button('Abrir 360').click();
        await wait(1800);
        assert.match(page.url(),/#\/obras\/[^/?]+/);
        await showScroll();
        await wait(1600);
        coverage.push({label:'Obra 360',route:page.url().split('#')[1],status:'exibido'});
        await navigate('/obras');
      }
      if(route==='/estoque'){
        const b=button('Catálogo de materiais');
        if(await b.isEnabled()){await b.click();await wait(2200);await showScroll();}
      }
      if(action)result.interaction=await showAction(action);
      result.status='exibido';
      result.rows=await page.locator('main tbody tr').count();
      if(['/rdo','/orcamento','/medicoes','/rh/funcionarios'].includes(route)) assert.ok(result.rows>=3,'Tela com poucos registros: '+result.rows);
      console.log(JSON.stringify(result));
    }catch(e){result.status='falhou';result.error=e.message;await page.keyboard.press('Escape').catch(()=>{});}
    coverage.push(result);
  }
  await navigate('/');
  await wait(3000);
}finally{
  if(recording){
    const video=await recorder.stop(path.join(out,'Obra-na-Mao-1x.mp4'));
    if(!video)errors.push('Gravador não produziu MP4');
  }
  await fs.writeFile(path.join(out,'cobertura.json'),JSON.stringify({coverage,errors},null,2));
  await app.close();
}
assert.equal(coverage.filter(x=>x.status==='falhou').length,0,'Há módulos com falha: consulte cobertura.json');
assert.ok(coverage.some(x=>x.label==='Obra 360'),'Obra 360 não exibida');
assert.equal(coverage.length,routes.length+1);
