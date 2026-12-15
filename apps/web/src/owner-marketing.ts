import { validateConsolidatedSources } from './marketing-analytics-canonical';
/** Proprietary-free owner experience for all ArtiSys marketing pages. */
type Page = {
  slug:string; name:string; category:string; path:string; href:string; images:string[];
  version?:number; customized?:boolean; updatedAt?:string|null;
  canonical?:string; robots?:string; hasStructuredData?:boolean;
  original?:Record<string,string>; effective?:{title:string;description:string;ogTitle:string;ogDescription:string;image:string};
};
type Summary = {views:number;productClicks:number;checkoutClicks:number;contactClicks:number;galleryClicks:number;marketplaceClicks?:number};
type Day={date:string;views:number;clicks:number};
type Home={views:number;clicks:number;destinations:Array<{id:string;label:string;clicks:number}>};
type Report = { days:number;timezone:string;summary:Summary; catalog:Summary;
  products:Array<{slug:string;name:string}&Summary>;
  daily:Array<{date:string}&Summary>;home:Home;homeDaily:Day[];vitrine:Home;vitrineDaily:Day[];advocacia:Home;advocaciaDaily:Day[];
  whatsapp:{total:number;byButton:Array<{page:string;cta:string;clicks:number}>};
  whatsappDaily:Array<{date:string;clicks:number}>;
  diagnostic:{total:number;stages:Array<{step:string;count:number}>};
  diagnosticDaily:Array<{date:string;events:number}>;note?:string };
type LinksReport={days:number;timezone:string;views:number;clicks:number;interactionRate:number;
  links:Array<{id:string;label:string;clicks:number}>;daily:Day[];note?:string };
type Api = {
  get:<T=any>(path:string,query?:Record<string,unknown>)=>Promise<{data:T}>;
  put:<T=any>(path:string,body?:unknown)=>Promise<{data:T}>;
  delete:<T=any>(path:string,body?:unknown)=>Promise<{data:T}>;
};
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot',"'":'&#39;'}[c]||c));
const fmt=(n:number)=>Number(n||0).toLocaleString('pt-BR');

export function ownerMarketingSection() {
  return `<section class="owner-section owner-marketing" data-owner-marketing-panel>
    <div class="owner-section-head"><div>
      <span class="owner-eyebrow">ARTISYS · MARKETING</span>
      <h2>Marketing e SEO</h2>
      <p>Metadados das páginas comerciais e desempenho da vitrine /vitrine e do catálogo /sistemas/, em uma única área. Nenhuma alteração de layout.</p>
    </div><a class="owner-secondary" href="/vitrine" target="_blank" rel="noopener noreferrer">Abrir vitrine /vitrine</a></div>

    <div class="owner-marketing-heading">
      <div><h3>Audiência e resultados por origem</h3><p>Dados separados de artisys.dev, /links, /vitrine e /sistemas/, sem identificar visitantes.</p></div>
      <div class="owner-marketing-actions"><label>Período
        <select data-marketing-days aria-label="Período de analytics">
          <option value="7">7 dias</option><option value="30" selected>30 dias</option><option value="90">90 dias</option>
        </select></label>
        <button class="owner-secondary" data-marketing-refresh type="button">Atualizar</button></div>
    </div>
    <div data-owner-marketing-analytics aria-live="polite" role="region" aria-label="Indicadores de marketing">
      <div data-marketing-home role="region" aria-label="Página inicial artisys.dev"><p role="status">Carregando página inicial…</p></div>
      <div data-marketing-links role="region" aria-label="Central de links"><p role="status">Carregando /links…</p></div>
      <div data-marketing-vitrine role="region" aria-label="Vitrine ArtiSys"><p role="status">Carregando /vitrine…</p></div>
      <div data-marketing-advocacia role="region" aria-label="Landing Advocacia"><p role="status">Carregando /advocacia/…</p></div>
      <div data-marketing-whatsapp role="region" aria-label="Origem dos cliques no WhatsApp"><p role="status">Carregando cliques de WhatsApp…</p></div>
      <div data-marketing-funnel role="region" aria-label="Etapas do Diagnóstico Gratuito"><p role="status">Carregando funil do diagnóstico…</p></div>
      <div data-marketing-commerce role="region" aria-label="Catálogo /sistemas/ e landing pages"><p role="status">Carregando páginas comerciais…</p></div>
      <div data-marketing-integrity class="owner-marketing-note" role="status"></div>
    </div>
    <div class="owner-marketing-separator" aria-hidden="true"></div>
    <div class="owner-marketing-heading">
      <div><h3>Gerenciar SEO por sistema</h3><p>Edite títulos e descrições e publique imediatamente, mantendo as páginas intactas.</p></div>
    </div>
    <div class="owner-marketing-chooser"><label for="owner-marketing-product">Selecione a página
      <select id="owner-marketing-product" data-marketing-product aria-label="Selecionar landing page">
        <option value="">Carregando páginas…</option>
      </select></label>
      <div data-marketing-pages-status role="status"></div>
    </div>
    <div data-owner-marketing-editor>
      <p role="status">Carregando o editor de metadados…</p>
    </div>
  </section>`;
}

function chart(data:Report) {
  const rows=Array.isArray(data.daily)?data.daily:[];
  const peak=Math.max(1,...rows.map(day=>Number(day.views)||0),...rows.map(day=>Number(day.productClicks)||0));
  const bars=rows.map(day=>{
    const views=Math.max(0,Number(day.views)||0);
    const clicks=Math.max(0,Number(day.productClicks)||0);
    const height=n=>n===0?0:Math.max(3,Math.round(n/peak*110));
    const safeDate=/^\d{4}-\d{2}-\d{2}$/.test(day.date)?day.date:'';
    return `<div class="owner-marketing-day" title="${esc(safeDate)}: ${views} visualizações, ${clicks} cliques">
      <div class="owner-marketing-day-bars">
        <i class="owner-marketing-viewbar" style="height:${height(views)}px"></i>
        <i class="owner-marketing-clickbar" style="height:${height(clicks)}px"></i>
      </div>
      <small>${esc(safeDate.slice(8,10))}</small></div>`;
  }).join('');
  return `<div class="owner-marketing-chart-scroll"><div class="owner-marketing-chart" role="img" aria-label="Visualizações e cliques nos últimos ${data.days} dias">${bars}</div></div>`;
}
function analyticsView(data:Report) {
  const total=data.summary||{views:0,productClicks:0,checkoutClicks:0,contactClicks:0,galleryClicks:0};
  const values=[
    ['Aberturas comerciais',fmt(total.views),'Catálogo /sistemas/ e landing pages; não são visitantes únicos'],
    ['Cliques do catálogo',fmt(total.productClicks),'Acessos aos produtos via /sistemas/'],
    ['Intenções de compra',fmt(total.checkoutClicks),'Cliques no checkout do site; não representam vendas'],
    ['Mercado Livre',fmt(total.marketplaceClicks||0),'Cliques para o Mercado Livre; até 12/2026 entravam em Intenções'],
    ['Contatos',fmt(total.contactClicks),'Cliques de contato nas landing pages']
  ];
  const rank=(data.products||[]).slice().sort((a,b)=>b.productClicks-a.productClicks||b.checkoutClicks-a.checkoutClicks);
  return `<div class="owner-marketing-source-heading"><div><h4>Catálogo /sistemas/ e landing pages</h4><p>Origem: /api/owner/marketing-analytics · somente páginas comerciais. A nova vitrine /vitrine tem seção própria acima.</p></div><a href="/sistemas/" target="_blank" rel="noopener noreferrer">Abrir /sistemas/</a></div>
    <div class="owner-marketing-metrics">${values.map(([name,value,detail])=>`<div class="owner-marketing-metric"><span>${esc(name)}</span><strong>${esc(value)}</strong><small>${esc(detail)}</small></div>`).join('')}</div>
    <div class="owner-marketing-report"><h4>Movimento diário</h4>${chart(data)}
      <p class="owner-marketing-legend"><span><i class="owner-marketing-keyview"></i>Aberturas</span><span><i class="owner-marketing-keyclick"></i>Cliques no catálogo</span></p>
    </div>
    <div class="owner-marketing-report"><h4>Desempenho por sistema</h4>
      <div class="owner-marketing-tablewrap"><table><thead><tr><th>Sistema</th><th>Aberturas</th><th>Interesses</th><th>Intenções</th><th>Mercado Livre</th><th>Contatos</th></tr></thead>
        <tbody>${rank.map(p=>`<tr><th scope="row">${esc(p.name)}</th><td>${fmt(p.views)}</td><td>${fmt(p.productClicks)}</td><td>${fmt(p.checkoutClicks)}</td><td>${fmt(p.marketplaceClicks||0)}</td><td>${fmt(p.contactClicks)}</td></tr>`).join('')}</tbody>
      </table></div>
    </div>
    <p class="owner-marketing-note">As aberturas são carregamentos registrados, não visitantes únicos. Cliques não representam vendas ou leads confirmados. O total comercial não inclui a home, /links nem a vitrine /vitrine.</p>`;
}


function simplifiedChart(rows:Day[],days:number,label:string) {
  const peak=Math.max(1,...rows.flatMap(x=>[x.views,x.clicks]));
  const bar=(n:number)=>n===0?0:Math.max(3,Math.round(n/peak*110));
  return `<div class="owner-marketing-chart-scroll"><div class="owner-marketing-chart" role="img" aria-label="${esc(label)}: aberturas e cliques por dia, período de ${days} dias">
    ${rows.map(day=>`<div class="owner-marketing-day" title="${esc(day.date)}: ${fmt(day.views)} aberturas e ${fmt(day.clicks)} cliques">
      <div class="owner-marketing-day-bars">
        <i class="owner-marketing-viewbar" style="height:${bar(day.views)}px"></i>
        <i class="owner-marketing-clickbar" style="height:${bar(day.clicks)}px"></i>
      </div><small>${esc(day.date.slice(8,10))}</small></div>`).join('')}
    </div></div><p class="owner-marketing-legend"><span><i class="owner-marketing-keyview"></i>Aberturas</span><span><i class="owner-marketing-keyclick"></i>Cliques</span></p>`;
}
function sourceMetrics(values:Array<[string,string,string]>) {
  return `<div class="owner-marketing-metrics">${values.map(([name,value,detail])=>
    `<div class="owner-marketing-metric"><span>${esc(name)}</span><strong>${esc(value)}</strong><small>${esc(detail)}</small></div>`
  ).join('')}</div>`;
}
function homeView(data:Report) {
  const home=data.home;
  const top=home.destinations.slice().sort((a,b)=>b.clicks-a.clicks);
  return `<div class="owner-marketing-source-heading"><div><h4>Página inicial · artisys.dev</h4>
    <p>Fonte: eventos first-party da página inicial. Não corresponde ao tráfego de todo o domínio.</p></div>
    <a href="/" target="_blank" rel="noopener noreferrer">Abrir home</a></div>
    ${sourceMetrics([
      ['Aberturas da home',fmt(home.views),'Carregamentos registrados; não são visitantes únicos'],
      ['Cliques na home',fmt(home.clicks),'Cliques para seções e páginas da ArtiSys'],
      ['Cliques por abertura',home.views?fmt(Math.round(home.clicks/home.views*1000)/10)+'%':'—','Pode superar 100%; não é conversão de usuários'],
      ['Destino mais clicado',top[0]?.clicks?top[0].label:'—',top[0]?.clicks?fmt(top[0].clicks)+' cliques':'Sem cliques registrados']
    ])}
    <div class="owner-marketing-report"><h4>Movimento da página inicial</h4>
      ${simplifiedChart(data.homeDaily,data.days,'Página inicial')}</div>
    <div class="owner-marketing-report"><h4>Cliques por destino · home</h4>
      <div class="owner-marketing-tablewrap"><table><thead><tr><th>Destino</th><th>Cliques</th><th>Participação</th></tr></thead>
        <tbody>${top.map(x=>`<tr><th scope="row">${esc(x.label)}</th><td>${fmt(x.clicks)}</td><td>${home.clicks?fmt(Math.round(x.clicks/home.clicks*1000)/10)+'%':'—'}</td></tr>`).join('')}</tbody>
      </table></div></div>`;
}
function linksView(data:LinksReport) {
  const top=data.links.slice().sort((a,b)=>b.clicks-a.clicks);
  return `<div class="owner-marketing-source-heading"><div><h4>Central de links · /links/</h4>
    <p>Fonte canônica existente: /api/owner/links-analytics; sem replicação de dados.</p></div>
    <a href="/links/" target="_blank" rel="noopener noreferrer">Abrir /links</a></div>
    ${sourceMetrics([
      ['Aberturas de /links',fmt(data.views),'Carregamentos registrados; não são visitantes únicos'],
      ['Cliques em /links',fmt(data.clicks),'Todos os destinos rastreados em /links'],
      ['Cliques por abertura',data.views?fmt(data.interactionRate)+'%':'—','Pode superar 100%; não é taxa de conversão'],
      ['Destino mais clicado',top[0]?.clicks?top[0].label:'—',top[0]?.clicks?fmt(top[0].clicks)+' cliques':'Sem cliques registrados']
    ])}
    <div class="owner-marketing-report"><h4>Movimento diário de /links</h4>
      ${simplifiedChart(data.daily,data.days,'Central de links')}</div>
    <div class="owner-marketing-report"><h4>Cliques por destino · /links</h4>
      <div class="owner-marketing-tablewrap"><table><thead><tr><th>Destino</th><th>Cliques</th><th>Participação</th></tr></thead>
        <tbody>${top.map(x=>`<tr><th scope="row">${esc(x.label)}</th><td>${fmt(x.clicks)}</td><td>${data.clicks?fmt(Math.round(x.clicks/data.clicks*1000)/10)+'%':'—'}</td></tr>`).join('')}</tbody>
      </table></div></div>
    <p class="owner-marketing-note">Os dados de /links vêm da mesma tabela e API do painel “Visitas e cliques”. Não há duplicação de contadores.</p>`;
}


function vitrineView(data:Report) {
  const vitrine=data.vitrine;
  if(!vitrine) return '<p role="alert">Métricas da vitrine /vitrine ainda não disponíveis nesta versão do backend.</p>';
  const top=vitrine.destinations.slice().sort((a,b)=>b.clicks-a.clicks);
  return `<div class="owner-marketing-source-heading"><div><h4>Vitrine ArtiSys · /vitrine</h4>
    <p>Fonte: eventos first-party da página /vitrine, separados de /links e do catálogo /sistemas/. Medição desde a instrumentação; aberturas anteriores não foram registradas.</p></div>
    <a href="/vitrine" target="_blank" rel="noopener noreferrer">Abrir /vitrine</a></div>
    ${sourceMetrics([
      ['Aberturas da vitrine',fmt(vitrine.views),'Carregamentos registrados; não são visitantes únicos'],
      ['Cliques na vitrine',fmt(vitrine.clicks),'WhatsApp, produto ArtiSys, GitHub e soluções por segmento'],
      ['Cliques por abertura',vitrine.views?fmt(Math.round(vitrine.clicks/vitrine.views*1000)/10)+'%':'—','Pode superar 100%; não é conversão de usuários'],
      ['Destino mais clicado',top[0]?.clicks?top[0].label:'—',top[0]?.clicks?fmt(top[0].clicks)+' cliques':'Sem cliques registrados']
    ])}
    <div class="owner-marketing-report"><h4>Movimento diário da vitrine</h4>
      ${simplifiedChart(data.vitrineDaily,data.days,'Vitrine ArtiSys')}</div>
    <div class="owner-marketing-report"><h4>Cliques por destino · /vitrine</h4>
      <div class="owner-marketing-tablewrap"><table><thead><tr><th>Destino</th><th>Cliques</th><th>Participação</th></tr></thead>
        <tbody>${top.map(x=>`<tr><th scope="row">${esc(x.label)}</th><td>${fmt(x.clicks)}</td><td>${vitrine.clicks?fmt(Math.round(x.clicks/vitrine.clicks*1000)/10)+'%':'—'}</td></tr>`).join('')}</tbody>
      </table></div></div>
    <p class="owner-marketing-note">Compare com a seção /links acima para o teste da bio: são fontes separadas, sem soma entre elas. Clique em produto ArtiSys é intenção, não venda confirmada.</p>`;
}
function advocaciaView(data:Report) {
  const advocacia=data.advocacia;
  if(!advocacia) return '<p role="alert">Métricas da landing /advocacia/ ainda não disponíveis nesta versão do backend.</p>';
  const top=advocacia.destinations.slice().sort((a,b)=>b.clicks-a.clicks);
  return `<div class="owner-marketing-source-heading"><div><h4>Advocacia ArtiSys · /advocacia/</h4>
    <p>Fonte: eventos first-party da landing de serviços para advogados, separados de /vitrine, /links e do catálogo /sistemas/. Medição desde a publicação; aberturas anteriores não foram registradas.</p></div>
    <a href="/advocacia/" target="_blank" rel="noopener noreferrer">Abrir /advocacia/</a></div>
    ${sourceMetrics([
      ['Aberturas da landing',fmt(advocacia.views),'Carregamentos registrados; não são visitantes únicos'],
      ['Cliques na landing',fmt(advocacia.clicks),'WhatsApp por serviço e prévia de site jurídico'],
      ['Cliques por abertura',advocacia.views?fmt(Math.round(advocacia.clicks/advocacia.views*1000)/10)+'%':'—','Pode superar 100%; não é conversão de usuários'],
      ['Serviço mais clicado',top[0]?.clicks?top[0].label:'—',top[0]?.clicks?fmt(top[0].clicks)+' cliques':'Sem cliques registrados']
    ])}
    <div class="owner-marketing-report"><h4>Movimento diário da landing de advocacia</h4>
      ${simplifiedChart(data.advocaciaDaily,data.days,'Advocacia ArtiSys')}</div>
    <div class="owner-marketing-report"><h4>Cliques por destino · /advocacia/</h4>
      <div class="owner-marketing-tablewrap"><table><thead><tr><th>Destino</th><th>Cliques</th><th>Participação</th></tr></thead>
        <tbody>${top.map(x=>`<tr><th scope="row">${esc(x.label)}</th><td>${fmt(x.clicks)}</td><td>${advocacia.clicks?fmt(Math.round(x.clicks/advocacia.clicks*1000)/10)+'%':'—'}</td></tr>`).join('')}</tbody>
      </table></div></div>
    <p class="owner-marketing-note">Clique em WhatsApp por serviço mostra qual oferta despertou interesse; não é conversa iniciada nem contrato. Os mesmos cliques aparecem na origem de WhatsApp abaixo, sem soma entre fontes.</p>`;
}

function whatsappView(data:Report) {
  const w=data.whatsapp;
  if(!w) return '<p role="alert">Métricas de WhatsApp ainda não disponíveis nesta versão do backend.</p>';
  const visible=w.byButton.filter(x=>x.cta!=='outro-botao'||x.clicks>0).sort((a,b)=>b.clicks-a.clicks||a.page.localeCompare(b.page,'pt-BR'));
  return `<div class="owner-marketing-source-heading"><div><h4>Origem dos contatos via WhatsApp</h4>
    <p>Evento por página e botão, sem armazenar mensagens, telefones ou visitantes.</p></div></div>
    ${sourceMetrics([['Cliques em WhatsApp',fmt(w.total),'Cliques no botão, não conversas iniciadas nem contratos']])}
    <div class="owner-marketing-report"><h4>Quais botões foram usados</h4><div class="owner-marketing-tablewrap">
    <table><thead><tr><th>Página</th><th>Botão</th><th>Cliques</th></tr></thead>
    <tbody>${visible.map(x=>`<tr><th scope="row">${esc(x.page)}</th><td>${esc(x.cta.replaceAll('-',' '))}</td><td>${fmt(x.clicks)}</td></tr>`).join('')}</tbody>
    </table></div></div>
    <p class="owner-marketing-note">Um clique no WhatsApp de /links ou da vitrine /vitrine também permanece na métrica própria dessa página. Não somar as fontes. Mensagem enviada, proposta e pagamento devem ser confirmados no CRM.</p>`;
}
function diagnosticFunnelView(data:Report) {
  const stages=data.diagnostic?.stages||[];
  if(!stages.length)return '<p role="alert">Métricas do diagnóstico ainda não disponíveis nesta versão do backend.</p>';
  const labels:Record<string,string>={
    page_open:'Aberturas do diagnóstico',quick_open:'Escolheu avaliação rápida',
    quick_started:'Começou a preencher',quick_submitted:'Avaliações rápidas enviadas',
    quick_error:'Erros na avaliação rápida'
  };
  const selected=stages.filter(x=>x.step!=='quick_error');
  return `<div class="owner-marketing-source-heading"><div><h4>Avaliação Gratuita · funil de entrada</h4>
    <p>Abertura, escolha, preenchimento e envio. Fonte: eventos anônimos, não pessoas únicas.</p></div>
    <a href="/links/diagnostico/" target="_blank" rel="noopener noreferrer">Abrir diagnóstico</a></div>
    ${sourceMetrics([
      ['Aberturas do diagnóstico',fmt(stages.find(x=>x.step==='page_open')?.count||0),'Eventos desde a instrumentação'],
      ['Formulários rápidos enviados',fmt(stages.find(x=>x.step==='quick_submitted')?.count||0),'Confirmados após resposta HTTP de sucesso'],
      ['Erros de envio',fmt(stages.find(x=>x.step==='quick_error')?.count||0),'Tentativas inválidas ou respostas de falha']
    ])}
    <div class="owner-marketing-report"><h4>Avanço por etapa</h4><div class="owner-marketing-tablewrap">
    <table><thead><tr><th>Etapa</th><th>Eventos</th></tr></thead>
    <tbody>${selected.map(x=>`<tr><th scope="row">${esc(labels[x.step]||x.step)}</th><td>${fmt(x.count)}</td></tr>`).join('')}</tbody>
    </table></div></div>
    <p class="owner-marketing-note">As etapas são contadas no navegador; um envio só é contabilizado após confirmação do servidor. Registro definitivo de lead: Central ArtiSys → Leads ArtiSys.</p>`;
}
function editorView(page:Page) {
  const data=page.effective||{title:'',description:'',ogTitle:'',ogDescription:'',image:''};
  const imageChoices=page.images || [];
  const selected=imageChoices.includes(data.image)?data.image:'';
  return `<form data-marketing-seo-form class="owner-marketing-form" novalidate>
    <div class="owner-marketing-status"><div>
      <span class="owner-marketing-state ${page.customized?'is-customized':''}" data-seo-state>${page.customized?'Publicado pelo painel':'Metadados padrão'}</span>
      <p>${esc(page.name)} · <a href="${esc(page.href)}" target="_blank" rel="noopener noreferrer">Abrir landing</a></p>
    </div><small>${page.updatedAt?'Última edição: '+esc(new Date(page.updatedAt).toLocaleString('pt-BR')):'Configuração de origem preservada'}</small></div>
    <div class="owner-marketing-fields">
      <label>Título SEO <span data-title-count></span>
        <input data-seo-title required name="title" minlength="10" maxlength="90" value="${esc(data.title)}" autocomplete="off">
      </label>
      <label>Meta description <span data-description-count></span>
        <textarea data-seo-description required name="description" minlength="45" maxlength="220" rows="3">${esc(data.description)}</textarea>
      </label>
      <label>Título para compartilhamento
        <input name="ogTitle" maxlength="100" value="${esc(data.ogTitle)}">
      </label>
      <label>Descrição para compartilhamento
        <textarea name="ogDescription" maxlength="240" rows="2">${esc(data.ogDescription)}</textarea>
      </label>
      <label>Imagem social (screenshots reais)
        <select name="image">
          <option value="">Sem imagem adicional</option>
          ${imageChoices.map(src=>`<option value="${esc(src)}" ${selected===src?'selected':''}>${esc(src.split('/').at(-1)||src)}</option>`).join('')}
        </select>
      </label>
    </div>
    <div class="owner-marketing-preview">
      <h4>Prévia nos resultados de pesquisa</h4>
      <span data-seo-preview-url>${esc(page.canonical||page.href)}</span>
      <strong data-seo-preview-title>${esc(data.title)}</strong>
      <p data-seo-preview-description>${esc(data.description)}</p>
      <div class="owner-marketing-preview-image" data-seo-preview-image ${selected?'':'hidden'}>
        <img src="${esc(selected)}" alt="Prévia da imagem compartilhada" loading="lazy">
      </div>
    </div>
    <div class="owner-marketing-locked">
      <p><strong>Preservados:</strong> URL canônica, indexação, JSON-LD, layout, links de compra e conteúdo da página.</p>
      <p>Canonical: <code>${esc(page.canonical||page.href)}</code></p>
    </div>
    <div class="owner-marketing-form-actions">
      <button type="submit" class="owner-primary" data-seo-save>Publicar metadados</button>
      <button type="button" class="owner-secondary" data-seo-reset ${page.customized?'':'disabled'}>Restaurar originais</button>
      <p data-seo-message role="status" aria-live="polite"></p>
    </div>
  </form>`;
}

export async function bindOwnerMarketing(api:Api) {
  const panel=document.querySelector<HTMLElement>('[data-owner-marketing-panel]');
  const picker=panel?.querySelector<HTMLSelectElement>('[data-marketing-product]');
  const host=panel?.querySelector<HTMLElement>('[data-owner-marketing-editor]');
  const info=panel?.querySelector<HTMLElement>('[data-marketing-pages-status]');
  const metrics=panel?.querySelector<HTMLElement>('[data-owner-marketing-analytics]');
  const days=panel?.querySelector<HTMLSelectElement>('[data-marketing-days]');
  const refresh=panel?.querySelector<HTMLButtonElement>('[data-marketing-refresh]');
  if(!panel||!picker||!host||!metrics||!days) return;
  let chosen:Page|null=null;
  let requestId=0;
  const current=()=>panel.isConnected;

  let metricsVersion=0;
  async function loadMetrics() {
    const version=++metricsVersion;
    const button=refresh;
    if(button)button.disabled=true;
    const home=panel!.querySelector<HTMLElement>('[data-marketing-home]')!;
    const links=panel!.querySelector<HTMLElement>('[data-marketing-links]')!;
    const vitrine=panel!.querySelector<HTMLElement>('[data-marketing-vitrine]')!;
    const advocacia=panel!.querySelector<HTMLElement>('[data-marketing-advocacia]')!;
    const commerce=panel!.querySelector<HTMLElement>('[data-marketing-commerce]')!;
    const whats=panel!.querySelector<HTMLElement>('[data-marketing-whatsapp]')!;
    const funnel=panel!.querySelector<HTMLElement>('[data-marketing-funnel]')!;
    const integrity=panel!.querySelector<HTMLElement>('[data-marketing-integrity]')!;
    home.innerHTML='<p role="status">Consultando página inicial…</p>';
    links.innerHTML='<p role="status">Consultando /links…</p>';
    vitrine.innerHTML='<p role="status">Consultando /vitrine…</p>';
    advocacia.innerHTML='<p role="status">Consultando /advocacia/…</p>';
    commerce.innerHTML='<p role="status">Consultando páginas comerciais…</p>';
    whats.innerHTML='<p role="status">Consultando os botões de WhatsApp…</p>';
    funnel.innerHTML='<p role="status">Consultando o funil de diagnóstico…</p>';
    integrity.textContent='';
    const period=Number(days!.value);
    const [marketingResult,linksResult]=await Promise.allSettled([
      api.get<Report>('/api/owner/marketing-analytics',{days:period}),
      api.get<LinksReport>('/api/owner/links-analytics',{days:period})
    ]);
    if(!current()||version!==metricsVersion)return;
    const marketing=marketingResult.status==='fulfilled'?marketingResult.value.data:null;
    const linkData=linksResult.status==='fulfilled'?linksResult.value.data:null;
    if(marketing&&linkData) {
      const check=validateConsolidatedSources(marketing,linkData);
      if(!check.valid) {
        const message='Inconsistência de canonicidade: '+check.issues.join('; ')+'. Indicadores ocultos até corrigir a origem.';
        for(const section of [home,links,vitrine,advocacia,commerce,whats,funnel])section.innerHTML='<p role="alert">'+esc(message)+'</p>';
        integrity.textContent='As fontes não foram somadas nem substituídas por zeros.';
        if(button)button.disabled=false;
        return;
      }
      integrity.textContent='Dados auditados: datas, totais, ranking e séries conferem nas duas fontes. Fuso: Brasília. Sem união indevida de sessões.';
    } else {
      integrity.textContent='Uma fonte de métricas está indisponível; as outras permanecem separadas. Não foi feita soma parcial.';
    }
    if(marketing){
      home.innerHTML=homeView(marketing);
      vitrine.innerHTML=vitrineView(marketing);
      advocacia.innerHTML=advocaciaView(marketing);
      commerce.innerHTML=analyticsView(marketing);
      whats.innerHTML=whatsappView(marketing);
      funnel.innerHTML=diagnosticFunnelView(marketing);
    } else {
      home.innerHTML='<p role="alert">Não foi possível carregar métricas da página inicial. Não substituímos dados ausentes por zero.</p>';
      vitrine.innerHTML='<p role="alert">Não foi possível carregar métricas da vitrine /vitrine. Não substituímos dados ausentes por zero.</p>';
      advocacia.innerHTML='<p role="alert">Não foi possível carregar métricas da landing /advocacia/. Não substituímos dados ausentes por zero.</p>';
      commerce.innerHTML='<p role="alert">Não foi possível carregar métricas das landing pages. Tente atualizar.</p>';
      whats.innerHTML='<p role="alert">Os eventos de WhatsApp estão indisponíveis. Não exibimos zero estimado.</p>';
      funnel.innerHTML='<p role="alert">O funil do diagnóstico está indisponível. Não exibimos zero estimado.</p>';
    }
    if(linkData)links.innerHTML=linksView(linkData);
    else links.innerHTML='<p role="alert">Não foi possível carregar /links. Os dados do outro painel não foram copiados ou estimados.</p>';
    if(button)button.disabled=false;
  }
  function preview(form:HTMLFormElement) {
    const values=new FormData(form);
    const title=String(values.get('title')||'');
    const description=String(values.get('description')||'');
    form.querySelector<HTMLElement>('[data-seo-preview-title]')!.textContent=title;
    form.querySelector<HTMLElement>('[data-seo-preview-description]')!.textContent=description;
    form.querySelector<HTMLElement>('[data-title-count]')!.textContent=title.length+' / 90';
    form.querySelector<HTMLElement>('[data-description-count]')!.textContent=description.length+' / 220';
    const image=String(values.get('image')||'');
    const node=form.querySelector<HTMLElement>('[data-seo-preview-image]')!;
    node.hidden=!image;
    const picture=node.querySelector<HTMLImageElement>('img');
    if(picture&&chosen?.images.includes(image))picture.src=image;
  }
  function bindEditor() {
    const form=host!.querySelector<HTMLFormElement>('[data-marketing-seo-form]');
    if(!form||!chosen)return;
    preview(form);
    form.addEventListener('input',()=>preview(form));
    form.addEventListener('change',()=>preview(form));
    form.addEventListener('submit',async(event)=>{
      event.preventDefault();
      if(!chosen||!form.checkValidity()){form.reportValidity();return;}
      const submit=form.querySelector<HTMLButtonElement>('[data-seo-save]')!;
      const status=form.querySelector<HTMLElement>('[data-seo-message]')!;
      submit.disabled=true;status.textContent='Publicando os metadados…';
      const entries=new FormData(form);
      const payload={
        expectedVersion:chosen.version||0,
        title:String(entries.get('title')||'').trim(),
        description:String(entries.get('description')||'').trim(),
        ogTitle:String(entries.get('ogTitle')||'').trim(),
        ogDescription:String(entries.get('ogDescription')||'').trim(),
        image:String(entries.get('image')||'')
      };
      try {
        const {data}=await api.put<{page:Page}>('/api/owner/marketing-seo?slug='+encodeURIComponent(chosen.slug),payload);
        if(!current())return;
        chosen=data.page;
        host!.innerHTML=editorView(chosen);
        bindEditor();
        const statusNode=host!.querySelector<HTMLElement>('[data-seo-message]');
        if(statusNode) statusNode.textContent='Metadados publicados. A página visual permanece intacta.';
      } catch(error) { status.textContent=(error as Error).message||'Não foi possível salvar.'; }
      finally { if(submit.isConnected)submit.disabled=false; }
    });
    form.querySelector<HTMLButtonElement>('[data-seo-reset]')?.addEventListener('click',async()=>{
      if(!chosen?.customized)return;
      if(!window.confirm('Restaurar os metadados originais de '+chosen.name+'?'))return;
      const reset=form.querySelector<HTMLButtonElement>('[data-seo-reset]')!;
      reset.disabled=true;
      try {
        const {data}=await api.delete<{page:Page}>('/api/owner/marketing-seo?slug='+encodeURIComponent(chosen.slug)+'&version='+chosen.version);
        if(!current())return;
        chosen=data.page;host!.innerHTML=editorView(chosen);bindEditor();
        const message=host!.querySelector<HTMLElement>('[data-seo-message]');
        if(message)message.textContent='Metadados de origem restaurados.';
      } catch(error) {
        const status=form.querySelector<HTMLElement>('[data-seo-message]');
        if(status)status.textContent=(error as Error).message||'Não foi possível restaurar.';
        reset.disabled=false;
      }
    });
  }
  async function loadPage(slug:string) {
    const serial=++requestId;
    host!.innerHTML='<p role="status">Carregando dados de SEO…</p>';
    try {
      const {data}=await api.get<{page:Page}>('/api/owner/marketing-seo',{slug});
      if(!current()||serial!==requestId)return;
      chosen=data.page;
      host!.innerHTML=editorView(chosen);
      bindEditor();
    } catch {
      if(current()&&serial===requestId) host!.innerHTML='<p role="alert">Não foi possível consultar esta landing page.</p>';
    }
  }
  picker.addEventListener('change',()=>{if(picker.value)void loadPage(picker.value);});
  days.addEventListener('change',()=>void loadMetrics());
  refresh?.addEventListener('click',()=>void loadMetrics());
  void loadMetrics();
  try {
    const {data}=await api.get<{pages:Page[]}>('/api/owner/marketing-seo');
    if(!current())return;
    const pages=data.pages||[];
    picker.innerHTML=pages.map(p=>`<option value="${esc(p.slug)}">${esc(p.name)}${p.customized?' · Editado':''}</option>`).join('');
    if(info)info.textContent=pages.length+' páginas disponíveis';
    if(pages.length)void loadPage(pages[0].slug);
  } catch {
    if(current())host.innerHTML='<p role="alert">Não foi possível listar os sistemas. Confira sua sessão.</p>';
  }
}
