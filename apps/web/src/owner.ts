import { auth, api } from './cloudflare-client';
import { bindDeboraObservability, deboraObservabilitySection, refreshDeboraObservability } from './owner-debora-observability';
import { bindDeboraPartners, deboraPartnersSection } from './owner-debora-partners';
import { bindOwnerLeads, ownerLeadsSection } from './owner-leads';
import { bindOwnerLinksAnalytics, ownerLinksAnalyticsSection } from './owner-links-analytics';
import { bindOwnerMarketing, ownerMarketingSection } from './owner-marketing';
import { bindOwnerCampo, ownerCampoSection } from './owner-campo';
import './owner.css';
import './owner-debora-observability.css';
import './owner-leads.css';
import './owner-links-analytics.css';
import './owner-marketing.css';
import './owner-campo.css';

type Device={id:string;name:string;status?:string;email?:string;lastSeenAt?:string};
type Company = {id:string;name:string;adminEmail:string;status:string;reserved?:boolean;own?:boolean;webAccess?:{workWrite?:boolean;workRead?:boolean;enabled:boolean;expiresAt:string|null};webAccessEffective?:boolean;modules:string[];channels:string[];passwordCreatedAt?:string;usersCount:number;projectsCount:number;devicesCount:number;license?:{id:string;plan?:string;expiresAt?:string;code?:string;maxUsers?:number;maxProjects?:number;maxDevices?:number;advancedServer?:boolean;webAccess?:{workWrite?:boolean;workRead?:boolean;enabled:boolean;expiresAt:string|null};webAccessEffective?:boolean};users?:Array<{email:string;name?:string;role?:string}>;projects?:Array<{name:string}>;devices?:Device[]};
type DeboraLicenseResponse={state?:string;activation?:string;grant?:{email?:string;status?:string;expires_at?:string;plan_code?:string}|null};
type DeboraOverview={clients:number;pro:number;freemium:number;expiring:number;revoked:number};
type DeboraClient={email:string;planCode:string;status:'active'|'freemium'|'revoked'|'expired';expiresAt:string|null;source:string;expiring:boolean};
type LicenseEvent={id:string;product:'obra-na-mao'|'debora-lactacao';licenseId?:string;email?:string;action:string;source?:string;actor?:string;createdAt:string;details?:Record<string,unknown>};
type OwnerView='overview'|'obra'|'debora'|'clients'|'licenses'|'leads'|'links'|'marketing'|'campo';

const modules=['finance','rh','contracts','rdo','obra360','dre','procurement','measurements','documents','ai'];
const labels:Record<string,string>={finance:'Financeiro',rh:'RH',contracts:'Contratos',rdo:'RDO',obra360:'Obra360',dre:'DRE',procurement:'Compras',measurements:'Medições',documents:'Documentos',ai:'IA',desktop:'Desktop',mobile:'Web / mobile'};
// Cada item do menu responde a uma pergunta; telas do mesmo assunto viram abas dentro dele.
const menuGroups:Array<{label:string;tabs:Array<[OwnerView,string]>}>=[
  {label:'Início',tabs:[['overview','Resumo'],['licenses','Histórico']]},
  {label:'Obra na Mão',tabs:[['clients','Clientes'],['obra','Nova empresa']]},
  {label:'Débora Lactação',tabs:[['debora','Débora Lactação']]},
  {label:'Campo e Rastreio',tabs:[['campo','Campo e Rastreio']]},
  {label:'Marketing e SEO',tabs:[['marketing','Resultados'],['leads','Leads'],['links','Página de links']]},
];
const groupOf=(view:OwnerView)=>menuGroups.find(group=>group.tabs.some(([id])=>id===view))!;
const productLabels={'obra-na-mao':'Obra na Mão','debora-lactacao':'Débora Lactação'} as const;
const deboraTaskLabels={
  'debora-summary':'Resumo',
  'debora-users':'Consultoras',
  'debora-license':'Licenças',
  'debora-sales':'Vendas',
  'debora-usage':'Uso do sistema',
  'debora-partners':'Parceiros',
} as const;
const emptyDeboraOverview=():DeboraOverview=>({clients:0,pro:0,freemium:0,expiring:0,revoked:0});
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot',"'":'&#39;'}[c]!));
const root=()=>document.getElementById('content')!;
const notifyOwnerRendered=()=>document.dispatchEvent(new CustomEvent('owner:rendered'));
const message=(e:unknown)=>(e as {message?:string}).message||'Não foi possível concluir.';
const state=(c:Company)=>c.status==='expired'?'Vencida':c.status==='suspended'||c.status==='revoked'?'Suspensa':c.status==='active'?'Ativa':'Aguardando ativação';
const companyStatus=(c:Company)=>c.status==='expired'?'expired':c.status==='suspended'||c.status==='revoked'?'revoked':c.status==='active'?'active':'pending';
const statusLabel=(status:string)=>({active:'Ativa',pending:'Pendente',freemium:'Freemium',expiring:'Expira em breve',expired:'Vencida',revoked:'Revogada'} as Record<string,string>)[status]||status;
const formatDate=(value?:string|null)=>value?new Date(value).toLocaleDateString('pt-BR'):'Sem vencimento';
const monthsFromToday=(months:number)=>{const d=new Date(),day=d.getDate();d.setDate(1);d.setMonth(d.getMonth()+months);d.setDate(Math.min(day,new Date(d.getFullYear(),d.getMonth()+1,0).getDate()));return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
const dateInput=(value?:string|null)=>value?String(value).slice(0,10):'';
function choices(name:string,items:string[],selected:string[]){return items.filter(k=>k!=='universidade').map(k=>`<label class="check"><input type="checkbox" name="${name}" value="${k}" ${selected.includes(k)?'checked':''}>${labels[k]||k}</label>`).join('')}
function selected(form:HTMLFormElement,name:string){return [...form.querySelectorAll<HTMLInputElement>(`input[name="${name}"]:checked`)].map(x=>x.value)}
function brlToCents(value:unknown){
  const text=String(value??'').trim();if(!text)return null;
  const normalized=(text.includes(',')?text.replace(/\./g,'').replace(',','.'):text).replace(/[^0-9.-]/g,'');
  const amount=Number(normalized);if(!Number.isFinite(amount)||amount<0)throw new Error('Informe um valor válido.');
  return Math.round(amount*100);
}

let ownerView:OwnerView='overview';
let ownerDetail=false;
let centralRole:'owner'|'debora'='owner';
let ownerCompanies:Company[]=[];
let ownCompanies:Company[]=[];
let deboraOverview:DeboraOverview=emptyDeboraOverview();
let deboraClients:DeboraClient[]=[];
let licenseHistory:LicenseEvent[]=[];
let createMessage='';

function header(){
  const limited=centralRole==='debora',product=ownerView==='debora';
  return `<header class="owner-hero ${product?'owner-hero-product':''}"><div>
    <small>${product?(limited?'ADMINISTRAÇÃO DÉBORA LACTAÇÃO':'CENTRAL ARTISYS'):(limited?'ADMINISTRAÇÃO DÉBORA LACTAÇÃO':'SUPERADMIN ARTISYS')}</small>
    <h1>${product?'Débora Lactação':'Central Artisys'}</h1>
    <p>${product?'Consultoras, licenças, vendas e uso do sistema.':limited?'Gestão comercial e licenciamento de Débora Lactação.':'Clientes, licenças e divulgação.'}</p>
  </div><div class="owner-hero-actions">${limited||product?'':'<a class="owner-secondary" href="./sistema.html#portal">Minha operação</a>'}<button id="centralLogout" class="owner-secondary" type="button">Sair</button></div></header>`;
}
function navigation(active:OwnerView){
  const product=active==='debora';
  const items=product
    ?Object.entries(deboraTaskLabels).map(([id,label],index)=>`<button type="button" class="owner-nav-item ${index===0?'is-active':''}" data-owner-jump="${id}" ${index===0?'aria-current="location"':''}>${label}</button>`).join('')
      :menuGroups.map(group=>{const current=group===groupOf(active);return `<button type="button" data-owner-view="${group.tabs[0][0]}" class="owner-nav-item ${current?'is-active':''}" ${current?'aria-current="page"':''}>${group.label}</button>`}).join('');
  const tabs=product||ownerDetail?[]:groupOf(active).tabs;
  const subnav=tabs.length>1?`<nav class="owner-tabs" aria-label="${groupOf(active).label}">${tabs.map(([view,label])=>`<button type="button" data-owner-tab="${view}" class="owner-tab ${view===active?'is-active':''}" ${view===active?'aria-current="page"':''}>${label}</button>`).join('')}</nav>`:'';
  const back=product&&centralRole==='owner'?'<button type="button" class="owner-back-link" data-owner-back>← Voltar à Central</button>':'';
  return `<div class="owner-navigation ${product?'is-product':''}">
    ${back}
    <button type="button" class="owner-nav-toggle" data-owner-nav-toggle aria-controls="owner-nav-options" aria-expanded="false">
      <span class="owner-nav-caption">${product?'Seção atual':'Ir para'}</span>
      <strong data-owner-nav-current>${product?'Resumo':groupOf(active).label}</strong>
      <span class="owner-nav-chevron" aria-hidden="true">⌄</span>
    </button>
    <nav id="owner-nav-options" class="owner-nav" aria-label="${product?'Seções da Débora Lactação':'Áreas da Central ArtiSys'}">${items}</nav>${subnav}
  </div>`;
}
function shell(content:string){return `<div class="owner-shell" data-owner-shell ${ownerView==='debora'?'data-owner-task="debora-summary"':''}>${header()}${navigation(ownerView)}<div class="owner-view" data-owner-current="${ownerView}">${content}</div></div>`}
function logout(){document.getElementById('centralLogout')?.addEventListener('click',async()=>{await auth.signOut();location.href='./index.html'})}
function bindNavigation(){
  const toggle=document.querySelector<HTMLButtonElement>('[data-owner-nav-toggle]');
  const menu=document.getElementById('owner-nav-options');
  const closeMenu=()=>{
    toggle?.setAttribute('aria-expanded','false');
    menu?.classList.remove('is-open');
  };
  toggle?.addEventListener('click',()=>{
    const opened=toggle.getAttribute('aria-expanded')!=='true';
    toggle.setAttribute('aria-expanded',String(opened));
    menu?.classList.toggle('is-open',opened);
  });
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&toggle?.getAttribute('aria-expanded')==='true'){closeMenu();toggle.focus();event.preventDefault()}};
  toggle?.addEventListener('keydown',escape);
  menu?.addEventListener('keydown',escape);
  document.querySelector<HTMLButtonElement>('[data-owner-back]')?.addEventListener('click',()=>{
    if(centralRole!=='owner'||ownerView!=='debora')return;
    ownerView='overview';
    renderCurrentView();
    document.querySelector<HTMLButtonElement>('[data-owner-nav-toggle]')?.focus();
  });
  document.querySelectorAll<HTMLButtonElement>('[data-owner-view],[data-owner-tab]').forEach(button=>button.addEventListener('click',()=>{
    const next=(button.dataset.ownerView||button.dataset.ownerTab) as OwnerView;
    // Com um cliente aberto, o próprio item "Clientes" volta para a lista.
    if(centralRole==='owner'&&next&&(next!==ownerView||ownerDetail)){ownerView=next;renderCurrentView()}
    else closeMenu();
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-owner-jump]').forEach(button=>button.addEventListener('click',()=>{
    if(ownerView!=='debora')return;
    const task=button.dataset.ownerJump||'';
    const target=document.getElementById(task);
    if(!target)return;
    const shell=document.querySelector<HTMLElement>('[data-owner-shell]');
    if(shell)shell.dataset.ownerTask=task;
    menu?.querySelectorAll('[data-owner-jump]').forEach(node=>{node.removeAttribute('aria-current');node.classList.remove('is-active')});
    button.setAttribute('aria-current','location');
    button.classList.add('is-active');
    const label=document.querySelector<HTMLElement>('[data-owner-nav-current]');
    if(label)label.textContent=button.textContent?.trim()||'Resumo';
    closeMenu();
    target.scrollIntoView?.({behavior:'smooth',block:'start'});
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-owner-open]').forEach(button=>button.addEventListener('click',()=>{
    if(centralRole!=='owner')return;
    ownerView=button.dataset.ownerOpen as OwnerView;renderCurrentView();
  }));
}

function showOwnerLogin(){
  root().innerHTML=`<section class="auth-page"><div class="auth-card"><small>ACESSO À CENTRAL ARTISYS</small><h1>Central Artisys</h1><p>Entre com a conta Google autorizada para sua área administrativa.</p><button id="centralGoogleLogin" class="btn" type="button">Entrar com Google</button><p id="centralLoginResult" role="status"></p></div></section>`;
  const button=document.getElementById('centralGoogleLogin') as HTMLButtonElement,result=document.getElementById('centralLoginResult')!;
  button.onclick=async()=>{button.disabled=true;result.textContent='Abrindo Google…';try{await auth.signIn({scope:'openid email profile offline_access'})}catch(error){result.textContent=message(error);button.disabled=false}};
}

function metric(label:string,value:number,detail:string,key:string){return `<article class="owner-metric" data-metric="${key}"><span>${esc(label)}</span><strong>${value}</strong><small>${esc(detail)}</small></article>`}
function overviewView(companies:Company[]){
  const active=companies.filter(c=>companyStatus(c)==='active').length;
  const pending=companies.filter(c=>companyStatus(c)==='pending').length;
  const licenses=companies.filter(c=>Boolean(c.license)).length+deboraClients.filter(c=>c.planCode!=='freemium').length;
  return `<section class="owner-section owner-overview"><div class="owner-section-head"><div><span class="owner-eyebrow">VISÃO GERAL</span><h2>Operação da Central</h2><p>Resumo rápido. Abra Obra na Mão ou Débora Lactação para cuidar dos clientes de cada produto.</p></div></div><div class="owner-metrics">${metric('Empresas clientes',companies.length,'Obra na Mão','companies')}${metric('Licenças',licenses,'Todos os produtos','licenses')}${metric('Ativas',active+deboraOverview.pro,'Operações com acesso','active')}${metric('Pendentes',pending,'Aguardando ativação','pending')}</div></section><section class="owner-section"><div class="owner-section-head"><div><span class="owner-eyebrow">PRODUTOS</span><h2>Gerenciar por produto</h2></div></div><div class="owner-product-grid"><article class="owner-product-card"><div class="owner-product-icon">OM</div><div><span class="owner-product-label">B2B / OBRAS</span><h3>Obra na Mão</h3><p>${companies.length} empresa(s) cliente(s) · ${active} ativa(s).</p></div><button type="button" class="owner-primary" data-owner-open="clients">Ver clientes</button></article><article class="owner-product-card"><div class="owner-product-icon owner-product-icon-debora">DL</div><div><span class="owner-product-label">SAÚDE / SaaS</span><h3>Débora Lactação</h3><p>${deboraOverview.clients} cliente(s) comercial(is) · ${deboraOverview.pro} Pro ativo(s).</p></div><button type="button" class="owner-primary" data-owner-open="debora">Gerenciar</button></article><article class="owner-product-card"><div class="owner-product-icon">CR</div><div><span class="owner-product-label">EQUIPES NA RUA</span><h3>Campo e Rastreio</h3><p>Instalações, versão, uso e alertas.</p></div><button type="button" class="owner-primary" data-owner-open="campo">Gerenciar</button></article></div></section>`;
}
function companyForm(){return `<section class="owner-section owner-form-section"><div class="owner-section-head"><div><span class="owner-eyebrow">OBRA NA MÃO</span><h2>Nova empresa cliente</h2><p>A liberação principal fica vinculada ao e-mail do admin. O código gerado permanece como contingência de ativação, sem substituir o acesso por e-mail.</p></div></div><form id="companyForm" data-testid="owner-company-form" class="owner-form-card"><div class="owner-form-grid"><label>Empresa<input name="name" required maxlength="120" placeholder="Nome da empresa"></label><label>E-mail do admin principal<input name="adminEmail" type="email" required placeholder="admin@empresa.com"></label><label>Plano<input name="plan" value="manual" required></label><label>Período da licença<select name="period"><option value="">Escolha o período</option><option value="1">1 mês</option><option value="3">3 meses</option><option value="6">6 meses</option><option value="12">1 ano</option><option value="lifetime">Vitalícia, sem vencimento</option><option value="custom">Outra data</option></select></label><label>Válida até<input name="expiresAt" type="date"></label><label>Máx. usuários<input name="maxUsers" type="number" min="1" max="999" value="10" required></label><label>Máx. obras<input name="maxProjects" type="number" min="1" max="999" value="5" required></label><label>Máx. computadores<input name="maxDevices" type="number" min="1" max="999" value="2" required></label></div><details class="owner-form-disclosure" data-owner-company-options><summary>Personalizar módulos, canais e servidor</summary><div class="owner-form-disclosure-body"><p>Por padrão, todos os módulos e o canal Desktop estão marcados. Web e celular são contratados à parte.</p><div class="owner-form-block"><h3>Módulos contratados</h3><div class="owner-choice-grid">${choices('modules',modules,modules)}</div></div><div class="owner-form-block"><h3>Canais</h3><div class="owner-choice-grid compact">${choices('channels',['desktop','mobile'],['desktop'])}</div></div><div class="owner-form-block"><h3>Adicional comercial</h3><label class="check"><input name="advancedServer" type="checkbox"> Servidor próprio avançado (ativação separada)</label><p>Desativado por padrão. O uso individual e o computador principal na rede local continuam incluídos.</p></div></div></details><div class="owner-form-block"><h3>Obra na Mão Web</h3><label class="check"><input name="webEnabled" type="checkbox"> Liberar a versão web para esta empresa</label><p>Desligada por padrão. Ao ligar, o canal Web / mobile também é marcado. Vale até o fim da licença. Pode ser ligada ou desligada depois, sem mudar o Desktop.</p></div><div class="owner-form-actions"><button class="owner-primary" type="submit">Criar empresa e liberar por e-mail</button><p id="createResult" role="status">${esc(createMessage)}</p></div></form></section>`}

function deboraMetric(label:string,value:number,key:keyof DeboraOverview,detail:string,headline?:string){return `<article class="owner-metric" data-debora-metric="${key}" ${headline?`data-debora-headline="${headline}"`:``}><span>${esc(label)}</span><strong>${value}</strong><small>${esc(detail)}</small></article>`}
function deboraLicenseCard(){
  return `<section class="owner-section" id="debora-license">
    <div class="owner-section-head"><div><span class="owner-eyebrow">DÉBORA LACTAÇÃO · LICENÇAS</span><h2>Gerenciar acesso Pro</h2>
    <p>Consulte ou revogue uma licença sem registrar venda. Para conceder ou renovar, informe os dados comerciais antes da liberação.</p></div>
    <a class="owner-secondary" href="https://deboralactacao.com/admin/seo/" target="_blank" rel="noopener">Abrir painel SEO</a></div>
    <form id="deboraLicenseForm" class="owner-form-card owner-debora-card">
      <div class="owner-form-grid owner-license-identity"><label>E-mail da consultora<input name="email" type="email" required autocomplete="off" placeholder="consultora@exemplo.com"></label></div>
      <div class="owner-form-actions owner-license-lookup">
        <button class="owner-secondary" type="button" id="deboraLicenseStatus">Consultar licença</button>
        <button class="owner-danger" type="button" id="deboraLicenseRevoke">Revogar acesso</button>
      </div>
      <details class="owner-form-disclosure" data-debora-grant-details>
        <summary>Registrar venda e liberar / renovar Pro</summary>
        <div class="owner-form-disclosure-body">
          <p>Esta operação registra a origem e o pagamento informado. Para pagamentos não recebidos, escolha o status correto. A liberação Pro é uma ação administrativa explícita.</p>
          <div class="owner-form-grid">
            <label>Origem<select name="acquisitionChannel" required><option value="mercado_livre">Mercado Livre</option><option value="direct_sale">Venda direta</option><option value="shopee">Shopee</option><option value="gumroad">Gumroad</option><option value="courtesy">Cortesia</option><option value="partnership">Parceria</option><option value="other">Outro</option></select></label>
            <label>Pagamento<select name="paymentStatus" required><option value="paid">Pago</option><option value="pending">Pendente</option><option value="unpaid">Não pago</option><option value="not_applicable">Não se aplica</option></select></label>
            <label>Valor recebido<input name="amount" inputmode="decimal" placeholder="80,00"></label>
            <label>Referência do pedido<input name="externalOrderRef" maxlength="160" placeholder="MLB..., pedido, comprovante..."></label>
          </div>
          <div class="owner-form-actions"><button class="owner-primary" type="submit">Liberar / renovar 6 meses</button></div>
        </div>
      </details>
      <p id="deboraLicenseResult" role="status" aria-live="polite"></p>
    </form>
    <details class="owner-form-disclosure" data-debora-license-list ${deboraClients.length?'':'hidden'}><summary>Ver todas as licenças (${deboraClients.length})</summary><div class="owner-client-list">${deboraClients.map(deboraClientCard).join('')}</div></details>
  </section>`;
}
function deboraView(){
  return `<section class="owner-product-banner debora"><div><span class="owner-eyebrow">PRODUTO</span><h2>Débora Lactação</h2><p>Gestão comercial e do acesso Pro, sem dados clínicos e sem operações do Obra na Mão.</p></div><div class="owner-banner-actions"><a class="owner-secondary" href="https://deboralactacao.com/admin/seo/" target="_blank" rel="noopener">SEO</a></div></section>
  <section class="owner-section owner-debora-dashboard" id="debora-summary">
    <div class="owner-section-head"><div><span class="owner-eyebrow">RESUMO</span><h2>Indicadores essenciais</h2><p>Licenças e clientes comerciais vêm do D1. Vendas e atividade são atualizadas pela observabilidade da Débora.</p></div></div>
    <div class="owner-metrics owner-debora-headlines">
      ${deboraMetric('Pro ativas',deboraOverview.pro,'pro','Acesso comercial ativo','pro')}
      ${deboraMetric('Clientes comerciais',deboraOverview.clients,'clients','Registros do licenciamento','clients')}
      <article class="owner-metric" data-debora-headline="sales"><span>Vendas pagas</span><strong aria-live="polite">—</strong><small>Asaas + registros manuais</small></article>
      <article class="owner-metric" data-debora-headline="active-today"><span>Ativas hoje</span><strong aria-live="polite">—</strong><small>Observabilidade de uso</small></article>
    </div>
    <details class="owner-debora-secondary" data-debora-license-details>
      <summary>Ver mais detalhes das licenças</summary>
      <div class="owner-metrics owner-debora-secondary-metrics">
        ${deboraMetric('Freemium',deboraOverview.freemium,'freemium','Plano gratuito')}
        ${deboraMetric('Expirando',deboraOverview.expiring,'expiring','Próximos 30 dias')}
        ${deboraMetric('Revogadas',deboraOverview.revoked,'revoked','Sem Pro ativo')}
      </div>
    </details>
  </section>${deboraLicenseCard()}${deboraObservabilitySection()}${deboraPartnersSection()}`;
}

function clientFilters(){return `<div class="owner-filterbar"><label class="owner-search">Buscar<input id="ownerClientSearch" type="search" placeholder="Nome ou e-mail"></label><label>Status<select id="ownerClientStatus"><option value="all">Todos</option><option value="active">Ativos</option><option value="pending">Pendentes</option><option value="expired">Vencidos</option><option value="revoked">Revogados</option></select></label></div>`}
function ownCompanyCard(c:Company){return `<article class="owner-client-card" data-own-company><div class="owner-client-main"><span class="owner-product-pill">Minha empresa</span><h3>${esc(c.name)}</h3><p>${esc(c.adminEmail)}</p></div><div class="owner-client-meta"><span>${esc(webAccessLabel(c))}</span><span>${c.projectsCount} obra(s)</span><span>${c.devicesCount} computador(es)</span></div><button class="owner-secondary" type="button" data-company="${esc(c.id)}">Ver empresa</button></article>`}
function obraClientCard(c:Company){const status=companyStatus(c);return `<article class="owner-client-card" data-owner-client data-product="obra-na-mao" data-status="${status}" data-search="${esc(`${c.name} ${c.adminEmail}`.toLowerCase())}"><div class="owner-client-main"><span class="owner-product-pill">Obra na Mão</span><span class="owner-status status-${status}">${statusLabel(status)}</span><h3>${esc(c.name)}</h3><p>${esc(c.adminEmail)}</p></div><div class="owner-client-meta"><span>${esc(c.license?.plan||'Manual')}</span><span>${c.license?.expiresAt?`Validade ${esc(formatDate(c.license.expiresAt))}`:'Sem vencimento'}</span>${c.license?.webAccessEffective?'<span>Web liberada</span>':''}<span>${c.usersCount} usuário(s)</span><span>${c.projectsCount} obra(s)</span></div><button class="owner-secondary" type="button" data-company="${esc(c.id)}">Ver empresa</button></article>`}
function deboraClientCard(c:DeboraClient){const statuses=[c.status,c.expiring?'expiring':''].filter(Boolean).join(' ');return `<article class="owner-client-card" data-owner-client data-product="debora-lactacao" data-status="${statuses}" data-search="${esc(c.email.toLowerCase())}"><div class="owner-client-main"><span class="owner-product-pill debora">Débora Lactação</span><span class="owner-status status-${c.expiring?'expiring':c.status}">${c.expiring?'Expira em breve':statusLabel(c.status)}</span><h3>${esc(c.email)}</h3><p>${esc(c.planCode)}</p></div><div class="owner-client-meta"><span>${esc(c.source)}</span><span>${c.expiresAt?`Validade ${esc(formatDate(c.expiresAt))}`:'Sem Pro ativo'}</span></div><button class="owner-secondary" type="button" data-debora-email="${esc(c.email)}">Gerenciar licença</button></article>`}
function clientsView(companies:Company[]){
  const active=companies.filter(c=>companyStatus(c)==='active').length,attention=companies.filter(c=>['expired','revoked'].includes(companyStatus(c))).length;
  const mine=ownCompanies.length?`<section class="owner-section"><div class="owner-section-head"><div><span class="owner-eyebrow">OBRA NA MÃO</span><h2>Minhas empresas</h2><p>Sua própria operação. Não conta como cliente.</p></div></div><div class="owner-client-list">${ownCompanies.map(ownCompanyCard).join('')}</div></section>`:'';
  return `${mine}<section class="owner-section"><div class="owner-section-head"><div><span class="owner-eyebrow">OBRA NA MÃO</span><h2>Clientes</h2><p>Abra um cliente para mudar validade, módulos, acesso web e computadores.</p></div></div><div class="owner-metrics owner-license-metrics">${metric('Clientes',companies.length,'Obra na Mão','license-total')}${metric('Ativos',active,'Acesso em operação','license-active')}${metric('Atenção',attention,'Vencidos ou suspensos','license-attention')}</div>${clientFilters()}<div class="owner-client-list">${companies.map(obraClientCard).join('')||'<div class="owner-empty">Nenhum cliente cadastrado.</div>'}</div><div id="ownerClientEmpty" class="owner-empty" hidden>Nenhum cliente corresponde aos filtros.</div></section>`;
}

const eventActionLabel=(action:string)=>({created:'Licença criada',updated:'Licença atualizada',company_updated:'Licença atualizada',web_access_updated:'Acesso web alterado',billing_created:'Criada por cobrança',billing_renewed:'Renovada por cobrança',billing_revoked:'Revogada por cobrança',grant:'Pro liberado',renew:'Pro renovado',revoke:'Pro revogado',sync:'Sincronização comercial'} as Record<string,string>)[action]||action;
function historyRows(){return licenseHistory.slice(0,50).map(event=>`<article class="owner-history-row"><div><span class="owner-product-pill ${event.product==='debora-lactacao'?'debora':''}">${productLabels[event.product]}</span><strong>${esc(eventActionLabel(event.action))}</strong><small>${esc(event.email||'Sem e-mail')}</small></div><div><span>${esc(event.actor||event.source||'Sistema')}</span><small>${esc(new Date(event.createdAt).toLocaleString('pt-BR'))}</small></div></article>`).join('')||'<div class="owner-empty">Nenhuma alteração registrada.</div>'}
function historyView(){return `<section class="owner-section"><div class="owner-section-head"><div><span class="owner-eyebrow">AUDITORIA</span><h2>Histórico de alterações</h2><p>Últimos eventos de licenciamento dos dois produtos.</p></div></div><div class="owner-history-list">${historyRows()}</div></section>`}

function describeDeboraLicense(data:DeboraLicenseResponse){
  if(!data.grant)return data.state==='none'?'Nenhuma licença manual encontrada para este e-mail.':'Operação concluída.';
  const expires=data.grant.expires_at?new Date(data.grant.expires_at).toLocaleDateString('pt-BR'):'—';
  const status=data.state||data.grant.status||data.activation||'atualizada';
  const activation=data.activation&&data.activation!==status?` · ativação: ${data.activation}`:'';
  return `Licença ${status}${activation} · validade: ${expires}.`;
}
function updateDeboraMetrics(){
  (Object.keys(deboraOverview) as Array<keyof DeboraOverview>).forEach(key=>{const node=document.querySelector(`[data-debora-metric="${key}"] strong`);if(node)node.textContent=String(deboraOverview[key])});
}
function bindDeboraLicense(){
  const form=document.getElementById('deboraLicenseForm') as HTMLFormElement|null,result=document.getElementById('deboraLicenseResult');
  if(!form||!result)return;
  const email=()=>String(new FormData(form).get('email')||'').trim();
  const run=async(action:'grant'|'status'|'revoke',button:HTMLButtonElement)=>{
    const identity=form.querySelector<HTMLInputElement>('input[name="email"]');
    if(!identity?.checkValidity()){result.textContent='Informe um e-mail válido da consultora.';identity?.focus();return}
    if(action==='revoke'&&!window.confirm(`Revogar o acesso Pro de ${email()}?`))return;
    button.disabled=true;result.textContent=action==='grant'?'Liberando acesso...':action==='revoke'?'Revogando licença...':'Consultando licença...';
    try{
      const values=new FormData(form);
      const payload:Record<string,unknown>={action,email:email()};
      if(action==='grant')payload.sale={
        acquisitionChannel:String(values.get('acquisitionChannel')||''),
        paymentStatus:String(values.get('paymentStatus')||''),
        amountCents:brlToCents(values.get('amount')),
        externalOrderRef:String(values.get('externalOrderRef')||'').trim()||null,
      };
      const {data}=await api.post<DeboraLicenseResponse>('/api/owner/debora-license',payload);
      result.textContent=describeDeboraLicense(data);
      if(action!=='status'){
        try{await refreshDeboraOverview();if(centralRole==='owner')await refreshLicenseHistory();updateDeboraMetrics()}catch{}
        void refreshDeboraObservability().catch(()=>{});
      }
    }catch(error){result.textContent=message(error)}finally{button.disabled=false}
  };
  form.onsubmit=e=>{e.preventDefault();if(!form.querySelector<HTMLDetailsElement>('[data-debora-grant-details]')?.open){result.textContent='Abra a seção Registrar venda e liberar Pro antes de confirmar a liberação.';return}void run('grant',form.querySelector<HTMLButtonElement>('button[type="submit"]')!)};
  const status=document.getElementById('deboraLicenseStatus') as HTMLButtonElement|null,revoke=document.getElementById('deboraLicenseRevoke') as HTMLButtonElement|null;
  if(status)status.onclick=()=>void run('status',status);
  if(revoke)revoke.onclick=()=>void run('revoke',revoke);
}

function bindCompanyCreation(){
  const form=document.getElementById('companyForm') as HTMLFormElement|null;if(!form)return;
  const period=form.elements.namedItem('period') as HTMLSelectElement,until=form.elements.namedItem('expiresAt') as HTMLInputElement;
  period.onchange=()=>{const months=Number(period.value);until.disabled=period.value==='lifetime';until.value=months>0?monthsFromToday(months):'';if(period.value==='custom')until.focus()};
  until.onchange=()=>{period.value=until.value?'custom':''};
  const web=form.elements.namedItem('webEnabled') as HTMLInputElement,mobile=form.querySelector<HTMLInputElement>('input[name="channels"][value="mobile"]')!;
  web.onchange=()=>{mobile.checked=web.checked};
  form.onsubmit=async e=>{e.preventDefault();const lifetime=period.value==='lifetime';if(!lifetime&&!until.value){const result=document.getElementById('createResult');if(result)result.textContent='Escolha o período da licença antes de liberar.';period.focus();return}const button=form.querySelector<HTMLButtonElement>('button[type="submit"]')!,values=new FormData(form);button.disabled=true;try{const {data}=await api.post('/api/owner/companies',{lifetime,name:values.get('name'),adminEmail:values.get('adminEmail'),plan:values.get('plan'),expiresAt:values.get('expiresAt')||undefined,maxUsers:Number(values.get('maxUsers')),maxProjects:Number(values.get('maxProjects')),maxDevices:Number(values.get('maxDevices')),advancedServer:values.get('advancedServer')==='on',...(values.get('webEnabled')==='on'?{webAccess:{enabled:true,expiresAt:null}}:{}),modules:selected(form,'modules'),channels:selected(form,'channels')});createMessage=`Empresa criada e acesso liberado para ${values.get('adminEmail')}. O primeiro acesso é reconhecido por esse e-mail. Código de contingência: ${data.license.code}.`;createMessage+=data.delivery?.status==='sent'?' E-mail de boas-vindas enviado.':data.delivery?.status==='not_requested'?' Nenhum e-mail solicitado.':' Envio do e-mail pendente; confira o status na empresa.';const result=document.getElementById('createResult');if(result)result.textContent=createMessage;await Promise.all([refreshCompanies(),refreshLicenseHistory().catch(()=>{})])}catch(error){const result=document.getElementById('createResult');if(result)result.textContent=message(error)}finally{button.disabled=false}};
}
function bindCompanyButtons(){document.querySelectorAll<HTMLButtonElement>('[data-company]').forEach(button=>button.onclick=()=>void detail(button.dataset.company!).catch(error=>alert(message(error))))}
function bindDeboraClientButtons(){document.querySelectorAll<HTMLButtonElement>('[data-debora-email]').forEach(button=>button.onclick=()=>{const input=document.querySelector<HTMLInputElement>('#deboraLicenseForm input[name="email"]');if(!input)return;input.value=button.dataset.deboraEmail||'';input.scrollIntoView?.({behavior:'smooth',block:'center'});input.focus({preventScroll:true})})}
function applyClientFilters(){const search=(document.getElementById('ownerClientSearch') as HTMLInputElement|null)?.value.trim().toLowerCase()||'',status=(document.getElementById('ownerClientStatus') as HTMLSelectElement|null)?.value||'all';let visible=0;document.querySelectorAll<HTMLElement>('[data-owner-client]').forEach(node=>{const show=(!search||String(node.dataset.search||'').includes(search))&&(status==='all'||String(node.dataset.status||'').split(' ').includes(status));node.hidden=!show;if(show)visible+=1});const empty=document.getElementById('ownerClientEmpty');if(empty)empty.hidden=visible>0}
function bindClientFilters(){['ownerClientSearch','ownerClientStatus'].forEach(id=>{const node=document.getElementById(id);node?.addEventListener(id==='ownerClientSearch'?'input':'change',applyClientFilters)})}
function bindCurrentView(){logout();bindNavigation();bindDeboraLicense();bindCompanyCreation();bindCompanyButtons();bindDeboraClientButtons();bindClientFilters();if(ownerView==='debora'){void bindDeboraObservability(api);void bindDeboraPartners(api)}if(ownerView==='leads'&&centralRole==='owner')void bindOwnerLeads(api);if(ownerView==='links'&&centralRole==='owner')void bindOwnerLinksAnalytics(api);if(ownerView==='marketing'&&centralRole==='owner')void bindOwnerMarketing(api);if(ownerView==='campo'&&centralRole==='owner')void bindOwnerCampo(api)}

function renderCurrentView(){
  ownerDetail=false;
  if(centralRole==='debora')ownerView='debora';
  const content=ownerView==='overview'?overviewView(ownerCompanies):ownerView==='obra'?companyForm():ownerView==='debora'?deboraView():ownerView==='clients'?clientsView(ownerCompanies):ownerView==='leads'?ownerLeadsSection():ownerView==='links'?ownerLinksAnalyticsSection():ownerView==='marketing'?ownerMarketingSection():ownerView==='campo'?ownerCampoSection():historyView();
  root().innerHTML=shell(content);bindCurrentView();notifyOwnerRendered();
}
async function refreshCompanies(){const {data}=await api.get<{companies:Company[];ownCompanies?:Company[]}>('/api/owner/companies');ownerCompanies=data.companies||[];ownCompanies=data.ownCompanies||[]}
async function refreshDeboraOverview(){const {data}=await api.get<{overview:DeboraOverview;clients?:DeboraClient[]}>('/api/owner/debora-overview');deboraOverview=data.overview||emptyDeboraOverview();deboraClients=data.clients||[]}
async function refreshLicenseHistory(){const {data}=await api.get<{events?:LicenseEvent[]}>('/api/owner/license-audit');licenseHistory=data.events||[]}

// O dia comercial termina à meia-noite de Brasília; o servidor guarda o instante seguinte.
const webUntil=(value?:string|null)=>value?new Date(Date.parse(value)-1).toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}):'';
const webOf=(c:Pick<Company,'license'|'own'|'webAccess'|'webAccessEffective'>)=>c.own?{webAccess:c.webAccess,webAccessEffective:c.webAccessEffective}:c.license;
export function webAccessLabel(c:Pick<Company,'license'|'own'|'webAccess'|'webAccessEffective'>){
  const web=webOf(c)?.webAccess;
  if(!web?.enabled)return 'Web não liberada';
  if(!webOf(c)?.webAccessEffective)return c.own?'Web liberada, mas vencida':'Web liberada, mas inativa: confira a validade e o status da licença';
  return web.expiresAt?`Web liberada até ${webUntil(web.expiresAt).split('-').reverse().join('/')}`:c.own?'Web liberada':'Web liberada até o fim da licença';
}
function webAccessForm(c:Company){
  if(!c.own&&(!c.license||c.reserved))return '<section class="owner-section"><h2>Obra na Mão Web</h2><p>Disponível depois que o cliente ativar a empresa.</p></section>';
  const web=webOf(c)?.webAccess;
  return `<form id="webAccessForm" data-testid="owner-web-access" class="owner-section owner-form-card"><div class="owner-section-head"><div><h2>Obra na Mão Web</h2><p id="webAccessState">${esc(webAccessLabel(c))}</p></div></div><label class="check"><input name="webEnabled" type="checkbox" ${web?.enabled?'checked':''}> Liberar a versão web</label><label class="check"><input name="workRead" type="checkbox" ${web?.workRead?'checked':''}> Equipe pode consultar as obras dela</label><label class="check"><input name="workWrite" type="checkbox" ${web?.workRead&&web?.workWrite?'checked':''}> Equipe pode editar as obras dela</label><div class="owner-form-grid"><label>Liberar até (vazio: ${c.own?'sem prazo':'até o fim da licença'})<input name="webExpiresAt" type="date" value="${esc(webUntil(web?.expiresAt))}"></label></div><p>Não muda o Desktop, os módulos nem a validade da licença.${!c.own&&!c.channels.includes('mobile')?' Para a equipe usar no celular, marque também o canal Web / mobile na licença.':''} Desligar bloqueia o acesso e a sincronização; os dados não são apagados.</p><div class="owner-form-actions"><button class="owner-primary" type="submit">Salvar acesso web</button><p id="webAccessResult" role="status"></p></div></form>`;
}
function bindWebAccess(c:Company){
  const form=document.getElementById('webAccessForm') as HTMLFormElement|null;if(!form)return;
  const read=form.querySelector<HTMLInputElement>('[name=workRead]')!,write=form.querySelector<HTMLInputElement>('[name=workWrite]')!;
  const sync=()=>{write.disabled=!read.checked;if(!read.checked)write.checked=false};
  read.onchange=sync;sync();
  form.onsubmit=async event=>{event.preventDefault();const values=new FormData(form),enabled=values.get('webEnabled')==='on',result=document.getElementById('webAccessResult')!,button=form.querySelector<HTMLButtonElement>('button')!;
    if(!enabled&&webOf(c)?.webAccess?.enabled&&!window.confirm(`Desligar a versão web de ${c.name}? O Desktop continua funcionando e os dados não são apagados.`))return;
    button.disabled=true;
    try{const {data}=await api.put<{company:Company}>(`/api/owner/companies/${encodeURIComponent(c.id)}/web-access`,enabled?{enabled:true,...(values.has('workRead')?{workRead:true,...(values.has('workWrite')?{workWrite:true}:{})}:{}),expiresAt:String(values.get('webExpiresAt')||'')||null}:{enabled:false});if(data.company)Object.assign(c,{license:data.company.license,webAccess:data.company.webAccess,webAccessEffective:data.company.webAccessEffective});document.getElementById('webAccessState')!.textContent=webAccessLabel(c);result.textContent=enabled?'Versão web liberada.':'Versão web desligada.';await Promise.all([refreshCompanies(),refreshLicenseHistory().catch(()=>{})])}
    catch(error){result.textContent=message(error)}finally{button.disabled=false}};
}
async function detail(id:string){
  if(centralRole!=='owner')return;
  const {data}=await api.get<{company:Company}>(`/api/owner/companies/${encodeURIComponent(id)}`),c=data.company;
  ownerView='clients';ownerDetail=true;
  root().innerHTML=shell(`<button id="backCompanies" class="owner-back-link" type="button">← Voltar para Obra na Mão</button><section class="owner-section"><div class="owner-section-head"><div><span class="owner-status status-${companyStatus(c)}">${state(c)}</span><h2>${esc(c.name)}</h2><p>Admin principal: ${esc(c.adminEmail)}${c.own?' · minha empresa, sem licença comercial.':' · liberação por e-mail.'}</p></div></div>${c.own?'':`<div class="owner-detail-grid"><article><span>Senha criada</span><strong>${c.passwordCreatedAt?esc(c.passwordCreatedAt):'Aguardando primeiro acesso'}</strong></article><article><span>Plano</span><strong>${esc(c.license?.plan||'Manual')}</strong></article><article><span>Validade</span><strong>${esc(c.license?.expiresAt||'Sem vencimento')}</strong></article></div>`}</section>${webAccessForm(c)}${c.own?'':`<form id="licenseForm" data-testid="owner-license-form" class="owner-section owner-form-card"><div class="owner-section-head"><div><h2>Licença da empresa</h2><p>Configuração exclusiva do Obra na Mão. Alterar estes campos não muda o e-mail principal.</p></div></div><div class="owner-form-grid"><label>Plano<input name="plan" value="${esc(c.license?.plan||'manual')}" required></label><label>Validade<input name="expiresAt" type="date" value="${esc(dateInput(c.license?.expiresAt))}"></label><label>Máx. usuários<input name="maxUsers" type="number" min="1" max="999" value="${esc(c.license?.maxUsers||10)}" required></label><label>Máx. obras<input name="maxProjects" type="number" min="1" max="999" value="${esc(c.license?.maxProjects||5)}" required></label><label>Máx. computadores<input name="maxDevices" type="number" min="1" max="999" value="${esc(c.license?.maxDevices||2)}" required></label></div><details class="owner-form-disclosure" data-owner-edit-options><summary>Editar módulos, canais e servidor</summary><div class="owner-form-disclosure-body"><div class="owner-form-block"><h3>Módulos</h3><div class="owner-choice-grid">${choices('modules',modules,c.modules)}</div></div><div class="owner-form-block"><h3>Canais</h3><div class="owner-choice-grid compact">${choices('channels',['desktop','mobile'],c.channels)}</div></div><div class="owner-form-block"><h3>Adicional comercial</h3><label class="check"><input name="advancedServer" type="checkbox" ${c.license?.advancedServer===true?'checked':''}> Servidor próprio avançado</label><p>Ative somente quando contratado. A desativação não apaga dados nem revoga servidores já instalados.</p></div></div></details><label>Status<select name="status"><option value="active" ${state(c)!=='Suspensa'?'selected':''}>Liberada</option><option value="suspended" ${state(c)==='Suspensa'?'selected':''}>Suspensa</option></select></label><div class="owner-form-actions"><button class="owner-primary">Salvar licença</button><p role="status" id="licenseResult"></p></div></form><section class="owner-section"><h2>Entrega da licença por e-mail</h2><p role="status" id="licenseDeliveryStatus">Consultando status do e-mail...</p><button type="button" class="owner-secondary" id="licenseDeliveryResend">Reenviar e-mail com código, downloads e guia PDF</button></section>`}<section class="owner-detail-columns"><article class="owner-section"><h2>Usuários</h2>${(c.users||[]).map(u=>`<p>${esc(u.name||u.email)} · ${esc(u.email)} · ${esc(u.role||'')}</p>`).join('')||'<p>Nenhum usuário ativado.</p>'}</article><article class="owner-section"><h2>Obras</h2>${(c.projects||[]).map(p=>`<p>${esc(p.name)}</p>`).join('')||'<p>Nenhuma obra cadastrada.</p>'}</article><article class="owner-section"><h2>Dispositivos</h2>${(c.devices||[]).map(d=>`<div class="owner-device-row"><p>${esc(d.name)} · ${esc(d.status||'')}</p><button type="button" class="owner-secondary" data-device-id="${esc(d.id)}" data-device-status="${esc(d.status||'active')}">${d.status==='revoked'?'Reativar dispositivo':'Revogar dispositivo'}</button></div>`).join('')||'<p>Nenhum desktop ativado.</p>'}</article></section>`);
  bindCurrentView();
  const deliveryStatus=document.getElementById('licenseDeliveryStatus');
  const resend=document.getElementById('licenseDeliveryResend') as HTMLButtonElement|null;
  const deliveryId=c.license?.id;
  const showDelivery=(delivery:any)=>{if(!deliveryStatus)return;const labels:Record<string,string>={sent:'E-mail enviado',queued:'Aguardando envio',sending:'Enviando',failed:'Envio pendente de nova tentativa',not_requested:'E-mail ainda não solicitado'};deliveryStatus.textContent=(labels[String(delivery?.status)]||'Status indisponível')+(delivery?.sentAt?' em '+new Date(delivery.sentAt).toLocaleString('pt-BR'):'')+(delivery?.error==='EMAIL_TRANSPORT_NOT_CONFIGURED'?' (transporte de e-mail não configurado)':'');};
  if(deliveryId){void api.get<{delivery:any}>('/api/owner/licenses/'+encodeURIComponent(deliveryId)+'/delivery').then(({data})=>showDelivery(data.delivery)).catch(()=>{if(deliveryStatus)deliveryStatus.textContent='Não foi possível consultar o envio.'});}
  else{if(deliveryStatus)deliveryStatus.textContent='Licença não encontrada.';if(resend)resend.disabled=true;}
  if(resend)resend.onclick=async()=>{
    if(!deliveryId)return;
    if(!window.confirm('Reenviar o código de ativação e o guia PDF para '+c.adminEmail+'?'))return;
    resend.disabled=true;if(deliveryStatus)deliveryStatus.textContent='Solicitando reenvio...';
    try{const {data}=await api.post<{delivery:any}>('/api/owner/licenses/'+encodeURIComponent(deliveryId)+'/delivery',{});showDelivery(data.delivery)}
    catch(e){if(deliveryStatus)deliveryStatus.textContent=message(e)}
    finally{resend.disabled=false}
  };
  document.getElementById('backCompanies')!.onclick=()=>{ownerView='clients';renderCurrentView()};
  document.querySelectorAll<HTMLButtonElement>('[data-device-id]').forEach(button=>button.onclick=async()=>{const current=button.dataset.deviceStatus||'active',next=current==='revoked'?'active':'revoked';if(next==='revoked'&&!window.confirm('Revogar somente este computador? A licença da empresa permanecerá inalterada.'))return;button.disabled=true;try{await api.put(`/api/owner/devices/${encodeURIComponent(button.dataset.deviceId||'')}`,{status:next});await detail(id)}catch(error){alert(message(error));button.disabled=false}});
  bindWebAccess(c);
  const licenseForm=document.getElementById('licenseForm');
  if(licenseForm)licenseForm.onsubmit=async e=>{e.preventDefault();const form=e.currentTarget as HTMLFormElement,button=form.querySelector<HTMLButtonElement>('button')!,values=new FormData(form),nextStatus=String(values.get('status')||'active');if(nextStatus==='suspended'&&companyStatus(c)!=='revoked'&&!window.confirm(`Suspender a licença de ${c.name}?`))return;button.disabled=true;try{await api.put(`/api/owner/companies/${encodeURIComponent(id)}`,{modules:selected(form,'modules'),channels:selected(form,'channels'),status:nextStatus,plan:values.get('plan'),expiresAt:values.get('expiresAt')||null,maxUsers:Number(values.get('maxUsers')),maxProjects:Number(values.get('maxProjects')),maxDevices:Number(values.get('maxDevices')),advancedServer:values.get('advancedServer')==='on'});document.getElementById('licenseResult')!.textContent='Licença atualizada.';await Promise.all([refreshCompanies(),refreshLicenseHistory().catch(()=>{})])}catch(error){document.getElementById('licenseResult')!.textContent=message(error)}finally{button.disabled=false}};
  notifyOwnerRendered();
}

async function render(){
  document.querySelector('.nav')?.setAttribute('style','display:none');document.querySelector('.top')?.setAttribute('style','display:none');
  if(!await auth.hasSession()){showOwnerLogin();return}
  try{
    const {data:access}=await api.get<{role:'owner'|'debora'}>('/api/central/access');
    if(access.role!=='owner'&&access.role!=='debora')throw new Error('Perfil administrativo inválido.');
    centralRole=access.role;
    document.title=centralRole==='debora'?'Central Artisys — Débora Lactação':'Central Artisys — Superadmin';
    if(centralRole==='owner')await refreshCompanies();
    if(centralRole==='debora'){ownerCompanies=[];ownerView='debora';licenseHistory=[]}
    try{await refreshDeboraOverview()}catch{deboraOverview=emptyDeboraOverview();deboraClients=[]}
    if(centralRole==='owner'){try{await refreshLicenseHistory()}catch{licenseHistory=[]}}
    renderCurrentView();
  }catch(e){root().innerHTML=`<section class="card"><h1>Central Artisys</h1><p>${esc(message(e))}</p><a href="./sistema.html#portal">Voltar</a></section>`}
}
export async function mountOwnerPortal(){centralRole='owner';ownerView='overview';createMessage='';deboraOverview=emptyDeboraOverview();deboraClients=[];licenseHistory=[];await render()}
