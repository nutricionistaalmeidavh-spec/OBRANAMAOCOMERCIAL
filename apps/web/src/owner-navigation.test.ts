// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client=vi.hoisted(()=>({hasSession:vi.fn(),signIn:vi.fn(),signOut:vi.fn(),get:vi.fn(),post:vi.fn(),put:vi.fn()}));
vi.mock('./cloudflare-client',()=>({
  auth:{hasSession:client.hasSession,signIn:client.signIn,signOut:client.signOut},
  api:{get:client.get,post:client.post,put:client.put}
}));

import { mountOwnerPortal } from './owner';

const companies=[
  {id:'c1',name:'Cliente Ativo',adminEmail:'ativo@example.test',status:'active',modules:['finance','obra360'],channels:['desktop','mobile'],usersCount:3,projectsCount:2,devicesCount:1,license:{id:'l1',plan:'manual',expiresAt:'2027-09-30T23:59:59.000Z',maxUsers:12,maxProjects:6,maxDevices:3},devices:[{id:'d1',name:'PC Administrativo',status:'active'}]},
  {id:'c2',name:'Cliente Pendente',adminEmail:'pendente@example.test',status:'pending',modules:['obra360'],channels:['desktop'],usersCount:1,projectsCount:0,devicesCount:0,license:{id:'l2',plan:'manual',maxUsers:5,maxProjects:2,maxDevices:1}}
];
const deboraOverview={clients:3,pro:1,freemium:2,expiring:1,revoked:1};
const deboraClients=[
  {email:'pro@debora.test',planCode:'pro_6m',status:'active',expiresAt:'2027-03-16T12:00:00.000Z',source:'mercado_livre_manual',expiring:false},
  {email:'expira@debora.test',planCode:'pro_6m',status:'active',expiresAt:'2026-09-30T12:00:00.000Z',source:'mercado_livre_manual',expiring:true},
  {email:'revogada@debora.test',planCode:'pro_6m',status:'revoked',expiresAt:'2027-01-01T12:00:00.000Z',source:'mercado_livre_manual',expiring:false},
];
const licenseEvents=[
  {id:'ev1',product:'obra-na-mao',email:'ativo@example.test',action:'created',source:'manual',actor:'owner@example.test',createdAt:'2026-09-16T10:00:00.000Z'},
  {id:'ev2',product:'debora-lactacao',email:'pro@debora.test',action:'grant',source:'mercado_livre_manual',actor:'owner@example.test',createdAt:'2026-09-16T11:00:00.000Z'},
];

async function mount(){
  document.body.innerHTML='<nav class="nav"></nav><header class="top"></header><main id="content"></main>';
  client.hasSession.mockResolvedValue(true);
  client.get.mockImplementation(async(path:string,query?:Record<string,unknown>)=>{
    if(path==='/api/central/access')return {data:{role:'owner'}};
    if(path==='/api/owner/debora-overview')return {data:{overview:deboraOverview,clients:deboraClients}};
    if(path==='/api/owner/license-audit')return {data:{events:licenseEvents}};
    if(path==='/api/owner/marketing-seo'&&query?.slug)return {data:{page:{slug:'catalog',name:'Vitrine de sistemas',href:'https://artisys.dev/sistemas/',path:'/sistemas/',images:[],effective:{title:'Sistemas ArtiSys',description:'Conheça os softwares ArtiSys para empresas de todos os segmentos e organize suas operações com tecnologia.',ogTitle:'',ogDescription:'',image:''},version:0}}};
    if(path==='/api/owner/marketing-seo')return {data:{pages:[{slug:'catalog',name:'Vitrine de sistemas',category:'Catálogo',href:'https://artisys.dev/sistemas/',path:'/sistemas/',images:[]}]}};
    const dates=Array.from({length:30},(_,i)=>new Date(Date.UTC(2026,9,17+i)).toISOString().slice(0,10));
    const last=i=>i===29;
    if(path.startsWith('/api/owner/marketing-analytics'))return {data:{
      days:30,timezone:'America/Sao_Paulo',
      summary:{views:14,productClicks:5,checkoutClicks:3,contactClicks:1,galleryClicks:0},
      catalog:{views:7,productClicks:0,checkoutClicks:0,contactClicks:0,galleryClicks:0},
      products:[{slug:'pdv-artisys',name:'PDV ArtiSys',views:7,productClicks:5,checkoutClicks:3,contactClicks:1,galleryClicks:0}],
      daily:dates.map((date,i)=>({date,views:last(i)?14:0,productClicks:last(i)?5:0,checkoutClicks:last(i)?3:0,contactClicks:last(i)?1:0,galleryClicks:0})),
      home:{views:9,clicks:4,destinations:[{id:'sistemas',label:'Sistemas',clicks:4}]},
      homeDaily:dates.map((date,i)=>({date,views:last(i)?9:0,clicks:last(i)?4:0})),
      vitrine:{views:11,clicks:6,destinations:[{id:'whatsapp',label:'WhatsApp',clicks:3},{id:'produto-artisys',label:'Produto ArtiSys (compra)',clicks:2},{id:'github',label:'GitHub (sistema gratuito)',clicks:1}]},
      vitrineDaily:dates.map((date,i)=>({date,views:last(i)?11:0,clicks:last(i)?6:0})),
      whatsapp:{total:1,byButton:[{page:'home',cta:'contato-projeto',clicks:1}]},
      whatsappDaily:dates.map((date,i)=>({date,clicks:last(i)?1:0})),
      diagnostic:{total:2,stages:[{step:'page_open',count:1},{step:'quick_open',count:1}]},
      diagnosticDaily:dates.map((date,i)=>({date,events:last(i)?2:0}))
    }};
    if(path.startsWith('/api/owner/links-analytics'))return {data:{
      days:30,timezone:'America/Sao_Paulo',views:4,clicks:2,interactionRate:50,
      links:[{id:'academy',label:'ArtiSys Academy',clicks:2}],
      daily:dates.map((date,i)=>({date,views:last(i)?4:0,clicks:last(i)?2:0}))
    }};
    if(path==='/api/owner/companies/c1')return {data:{company:companies[0]}};
    return {data:{companies}};
  });
  await mountOwnerPortal();
}

function clickView(view:string){
  // Telas do mesmo assunto ficam em abas dentro do item do menu.
  const parent={obra:'clients',licenses:'overview',links:'marketing',leads:'marketing'}[view];
  if(parent)(document.querySelector(`[data-owner-view="${parent}"]`) as HTMLButtonElement).click();
  (document.querySelector(parent?`[data-owner-tab="${view}"]`:`[data-owner-view="${view}"]`) as HTMLButtonElement).click();
}

describe('Central Artisys owner navigation',()=>{
  beforeEach(()=>{vi.restoreAllMocks();vi.resetAllMocks();document.body.innerHTML='';});

  it('restores Google sign-in when the owner has no active session',async()=>{
    document.body.innerHTML='<nav class="nav"></nav><header class="top"></header><main id="content"></main>';
    client.hasSession.mockResolvedValue(false);
    client.signIn.mockResolvedValue(undefined);
    await mountOwnerPortal();
    const button=document.getElementById('centralGoogleLogin') as HTMLButtonElement;
    expect(button).not.toBeNull();
    expect(button.textContent).toContain('Entrar com Google');
    expect(document.querySelector('input[type="password"]')).toBeNull();
    button.click();
    await vi.waitFor(()=>expect(client.signIn).toHaveBeenCalledWith({scope:'openid email profile offline_access'}));
  });

  it('opens on a compact overview with product cards and operational metrics',async()=>{
    await mount();
    expect(document.querySelector('[data-owner-shell]')).not.toBeNull();
    expect(document.querySelectorAll('[data-owner-view]')).toHaveLength(5);
    expect(document.body.textContent).toContain('Resumo');
    expect(document.body.textContent).toContain('Obra na Mão');
    expect(document.body.textContent).toContain('Débora Lactação');
    expect(document.querySelector('[data-metric="companies"]')?.textContent).toContain('2');
    expect(document.querySelector('[data-metric="active"]')?.textContent).toContain('2');
    expect(document.getElementById('companyForm')).toBeNull();
    expect(document.getElementById('deboraLicenseForm')).toBeNull();
    expect(document.querySelector('a[href="./sistema.html#portal"]')).not.toBeNull();
  });

  it('opens Leads ArtiSys inside the existing owner navigation without exposing other products',async()=>{
    await mount();
    clickView('leads');
    expect(document.querySelector('[data-owner-current="leads"]')).not.toBeNull();
    expect(document.querySelector('[data-owner-leads-panel]')).not.toBeNull();
    await vi.waitFor(()=>expect(client.get).toHaveBeenCalledWith('/api/owner/leads'));
    expect(document.querySelector('[data-owner-view="debora"]')).not.toBeNull();
    expect(document.querySelector('[data-owner-view="clients"]')).not.toBeNull();
  });

  it('abre Campo e Rastreio pelo card do Início',async()=>{
    await mount();
    document.querySelector<HTMLButtonElement>('[data-owner-open="campo"]')!.click();
    expect(document.querySelector('[data-owner-campo]')).not.toBeNull();
    await vi.waitFor(()=>expect(client.get).toHaveBeenCalledWith('/api/owner/campo'));
    expect(document.querySelector('[data-owner-view="campo"]')?.getAttribute('aria-current')).toBe('page');
  });

  it('opens visits and clicks in the existing owner panel without a separate admin',async()=>{
    await mount();
    clickView('links');
    expect(document.querySelector('[data-owner-current="links"]')).not.toBeNull();
    expect(document.querySelector('[data-owner-links-panel]')).not.toBeNull();
    await vi.waitFor(()=>expect(client.get).toHaveBeenCalledWith('/api/owner/links-analytics',{days:30}));
    expect(document.querySelector('[data-owner-links-content]')?.textContent).toContain('ArtiSys Academy');
  });

  it('opens Marketing e SEO with 9-page selection, analytics and editable live metadata',async()=>{
    await mount();
    clickView('marketing');
    expect(document.querySelector('[data-owner-current="marketing"]')).not.toBeNull();
    expect(document.querySelector('[data-owner-marketing-panel]')).not.toBeNull();
    await vi.waitFor(()=>expect(client.get).toHaveBeenCalledWith('/api/owner/marketing-seo'));
    await vi.waitFor(()=>expect(client.get).toHaveBeenCalledWith('/api/owner/marketing-analytics',{days:30}));
    await vi.waitFor(()=>expect(client.get).toHaveBeenCalledWith('/api/owner/marketing-seo',{slug:'catalog'}));
    const input=document.querySelector<HTMLInputElement>('[data-seo-title]');
    await vi.waitFor(()=>expect(input?.value).toBe('Sistemas ArtiSys'));
    expect(document.querySelector('[data-seo-preview-title]')?.textContent).toContain('Sistemas ArtiSys');
    await vi.waitFor(()=>expect(document.querySelector('[data-marketing-home]')?.textContent).toContain('Página inicial'));
    await vi.waitFor(()=>expect(document.querySelector('[data-marketing-links]')?.textContent).toContain('Central de links'));
    await vi.waitFor(()=>expect(document.querySelector('[data-marketing-vitrine]')?.textContent).toContain('Vitrine ArtiSys · /vitrine'));
    expect(document.querySelector('[data-marketing-vitrine]')?.textContent).toContain('Aberturas da vitrine');
    expect(document.querySelector('[data-marketing-commerce]')?.textContent).toContain('Intenções de compra');
    expect(document.querySelector('[data-marketing-home]')?.textContent).toContain('9');
    expect(document.querySelector('[data-marketing-links]')?.textContent).toContain('ArtiSys Academy');
    expect(document.querySelector('[data-marketing-integrity]')?.textContent).toContain('Dados auditados');
    expect(document.querySelector('[data-marketing-whatsapp]')?.textContent).toContain('contato projeto');
    expect(document.querySelector('[data-marketing-funnel]')?.textContent).toContain('Formulários rápidos enviados');
    const body=document.body.innerHTML;
    expect(body).toContain('Publicar metadados');
    expect(body).not.toContain('confirmadas como vendas');
  });

  it('does not display failed links source as zero and still shows commercial metrics',async()=>{
    await mount();
    const previous=client.get.getMockImplementation()!;
    client.get.mockImplementation(async(path:string,query?:Record<string,unknown>)=>{
      if(path.startsWith('/api/owner/links-analytics'))throw new Error('Offline links');
      return previous(path,query);
    });
    clickView('marketing');
    await vi.waitFor(()=>expect(document.querySelector('[data-marketing-links]')?.textContent).toContain('Não foi possível carregar /links'));
    expect(document.querySelector('[data-marketing-commerce]')?.textContent).toContain('Intenções de compra');
    expect(document.querySelector('[data-marketing-integrity]')?.textContent).toContain('Uma fonte');
  });
  it('renders only lactation administration for an authorized Débora session',async()=>{
    document.body.innerHTML='<nav class="nav"></nav><header class="top"></header><main id="content"></main>';
    client.hasSession.mockResolvedValue(true);
    client.get.mockImplementation(async(path:string)=>{
      if(path==='/api/central/access')return {data:{role:'debora'}};
      if(path==='/api/owner/debora-overview')return {data:{overview:deboraOverview,clients:deboraClients}};
      throw new Error('Unexpected non-lactation API read: '+path);
    });
    await mountOwnerPortal();
    expect(document.querySelector('[data-owner-current="debora"]')).not.toBeNull();
    expect(document.querySelector('[data-owner-view="obra"]')).toBeNull();
    expect(document.querySelector('[data-owner-back]')).toBeNull();
    expect(document.querySelectorAll('[data-owner-view]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-owner-jump]')).toHaveLength(6);
    expect(document.getElementById('companyForm')).toBeNull();
    expect(document.querySelector('[data-metric="companies"]')).toBeNull();
    expect(document.getElementById('deboraLicenseForm')).not.toBeNull();
    expect(document.body.textContent).not.toContain('Cliente Ativo');
    expect(document.body.textContent).not.toContain('Minha operação');
    expect(client.get).not.toHaveBeenCalledWith('/api/owner/companies');
    expect(client.get).not.toHaveBeenCalledWith('/api/owner/license-audit');
  });

  it('has a collapsible, accessible task menu for owner without horizontal tab navigation',async()=>{
    await mount();
    const toggle=document.querySelector<HTMLButtonElement>('[data-owner-nav-toggle]');
    const menu=document.querySelector<HTMLElement>('#owner-nav-options');
    expect(toggle).not.toBeNull();
    expect(menu).not.toBeNull();
    expect(toggle?.getAttribute('aria-controls')).toBe('owner-nav-options');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    toggle?.click();
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(menu?.classList.contains('is-open')).toBe(true);
    clickView('clients');
    expect(document.querySelector('[data-owner-current="clients"]')).not.toBeNull();
    expect(document.querySelector<HTMLButtonElement>('[data-owner-nav-toggle]')?.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector<HTMLElement>('[data-owner-nav-current]')?.textContent).toContain('Obra na Mão');
  });

  it('offers task-based navigation to Débora without granting Obra access',async()=>{
    document.body.innerHTML='<nav class="nav"></nav><header class="top"></header><main id="content"></main>';
    client.hasSession.mockResolvedValue(true);
    client.get.mockImplementation(async(path:string)=>{
      if(path==='/api/central/access')return {data:{role:'debora'}};
      if(path==='/api/owner/debora-overview')return {data:{overview:deboraOverview,clients:deboraClients}};
      if(path.startsWith('/api/owner/debora-'))return {data:{items:[],partners:[],sales:[],summary:{},accounts:{}}};
      throw new Error('Unexpected Obra request: '+path);
    });
    const scroll=vi.fn();
    const previous=HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView=scroll;
    try{
      await mountOwnerPortal();
      const links=[...document.querySelectorAll<HTMLButtonElement>('[data-owner-jump]')];
      expect(links.map(x=>x.textContent?.trim())).toEqual(['Resumo','Consultoras','Licenças','Vendas','Uso do sistema','Parceiros']);
      expect(document.querySelector('[data-owner-view="obra"]')).toBeNull();
      expect(document.getElementById('debora-users')).not.toBeNull();
      expect(document.getElementById('debora-sales')).not.toBeNull();
      expect(document.getElementById('debora-partners')).not.toBeNull();
      document.querySelector<HTMLButtonElement>('[data-owner-nav-toggle]')?.click();
      document.querySelector<HTMLButtonElement>('[data-owner-jump="debora-users"]')?.click();
      expect(scroll).toHaveBeenCalled();
      expect(document.querySelector('[data-owner-nav-current]')?.textContent).toContain('Consultoras');
      expect(document.querySelector<HTMLButtonElement>('[data-owner-nav-toggle]')?.getAttribute('aria-expanded')).toBe('false');
      expect(client.get).not.toHaveBeenCalledWith('/api/owner/companies');
    }finally{HTMLElement.prototype.scrollIntoView=previous;}
  });

  it('closes task menu on Escape and restores button focus',async()=>{
    await mount();
    const toggle=document.querySelector<HTMLButtonElement>('[data-owner-nav-toggle]')!;
    toggle.click();
    toggle.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
  });


  it('consolidates the Débora dashboard into four essential metrics and discloses secondary license statuses',async()=>{
    document.body.innerHTML='<nav class="nav"></nav><header class="top"></header><main id="content"></main>';
    client.hasSession.mockResolvedValue(true);
    client.get.mockImplementation(async(path:string)=>{
      if(path==='/api/central/access')return {data:{role:'debora'}};
      if(path==='/api/owner/debora-overview')return {data:{overview:deboraOverview,clients:deboraClients}};
      if(path==='/api/owner/debora-observability/summary')return {data:{sales:{paid:7,realizedRevenueCents:14000},presence:{activeToday:4},accounts:{total:12}}};
      if(path.startsWith('/api/owner/debora-'))return {data:{items:[],partners:[],sales:[],summary:{}}};
      throw new Error('Unexpected Obra read: '+path);
    });
    await mountOwnerPortal();
    const headline=document.querySelectorAll('[data-debora-headline]');
    expect(headline).toHaveLength(4);
    await vi.waitFor(()=>expect(document.querySelector('[data-debora-headline="sales"]')?.textContent).toContain('7'));
    expect(document.querySelector('[data-debora-headline="pro"]')?.textContent).toContain('1');
    expect(document.querySelector('[data-debora-headline="active-today"]')?.textContent).toContain('4');
    const detailed=document.querySelector<HTMLDetailsElement>('[data-debora-license-details]');
    expect(detailed?.open).toBe(false);
    expect(detailed?.textContent).toContain('Expirando');
    expect(detailed?.textContent).toContain('Revogadas');
    expect(client.get).not.toHaveBeenCalledWith('/api/owner/companies');
  });

  it('keeps full Obra company controls but groups optional configuration in a disclosure',async()=>{
    await mount();
    clickView('obra');
    const custom=document.querySelector<HTMLDetailsElement>('[data-owner-company-options]');
    expect(custom).not.toBeNull();
    expect(custom?.open).toBe(false);
    const form=document.getElementById('companyForm') as HTMLFormElement;
    expect(form.querySelectorAll('input[name="modules"]:checked').length).toBeGreaterThan(0);
    expect(form.querySelector('input[name="advancedServer"]')).not.toBeNull();
    expect(form.querySelector('button[type="submit"]')).not.toBeNull();
  });

  it('separates Débora read-only license lookup from the explicit sale and grant form',async()=>{
    await mount();clickView('debora');
    const details=document.querySelector<HTMLDetailsElement>('[data-debora-grant-details]');
    expect(details?.open).toBe(false);
    expect(details?.querySelector('button[type="submit"]')?.textContent).toContain('Liberar');
    expect(document.getElementById('deboraLicenseStatus')?.closest('details')).toBeNull();
    expect(document.getElementById('deboraLicenseRevoke')?.closest('details')).toBeNull();
  });

  it('switches focused Débora tasks without unmounting forms or fetching Obra data',async()=>{
    document.body.innerHTML='<nav class="nav"></nav><header class="top"></header><main id="content"></main>';
    client.hasSession.mockResolvedValue(true);
    client.get.mockImplementation(async(path:string)=>{
      if(path==='/api/central/access')return {data:{role:'debora'}};
      if(path==='/api/owner/debora-overview')return {data:{overview:deboraOverview,clients:deboraClients}};
      if(path.startsWith('/api/owner/debora-'))return {data:{items:[],partners:[],sales:[],summary:{}}};
      throw new Error('Unexpected Obra read '+path);
    });
    await mountOwnerPortal();
    const shell=document.querySelector<HTMLElement>('[data-owner-shell]')!;
    expect(shell.dataset.ownerTask).toBe('debora-summary');
    document.querySelector<HTMLButtonElement>('[data-owner-jump="debora-license"]')!.click();
    expect(shell.dataset.ownerTask).toBe('debora-license');
    expect(document.getElementById('deboraLicenseForm')).not.toBeNull();
    document.querySelector<HTMLButtonElement>('[data-owner-jump="debora-sales"]')!.click();
    expect(shell.dataset.ownerTask).toBe('debora-sales');
    expect(document.getElementById('deboraLicenseForm')).not.toBeNull();
    expect(client.get).not.toHaveBeenCalledWith('/api/owner/companies');
  });

  it('shows one scoped menu for the superadmin while managing Débora Lactação',async()=>{
    await mount();
    clickView('debora');
    expect(document.querySelectorAll('[data-owner-view]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-owner-jump]')).toHaveLength(6);
    expect(document.querySelector('[data-owner-back]')).not.toBeNull();
    expect(document.querySelector('[data-owner-current="debora"]')).not.toBeNull();
    expect(document.querySelector('[data-owner-nav-current]')?.textContent).toBe('Resumo');
    expect(document.querySelector('[data-owner-nav-toggle]')?.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('.owner-nav-group')).toBeNull();
    expect(document.querySelector('h1')?.textContent).toContain('Débora Lactação');

    const toggle=document.querySelector<HTMLButtonElement>('[data-owner-nav-toggle]')!;
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    document.querySelector<HTMLButtonElement>('[data-owner-jump="debora-users"]')!.click();
    expect(document.querySelector<HTMLElement>('[data-owner-shell]')?.dataset.ownerTask).toBe('debora-users');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[data-owner-nav-current]')?.textContent).toBe('Consultoras');

    document.querySelector<HTMLButtonElement>('[data-owner-back]')!.click();
    expect(document.querySelector('[data-owner-current="overview"]')).not.toBeNull();
    expect(document.querySelectorAll('[data-owner-view]')).toHaveLength(5);
    expect(document.querySelectorAll('[data-owner-jump]')).toHaveLength(0);
    expect(document.querySelector('[data-owner-back]')).toBeNull();
    expect(document.getElementById('deboraLicenseForm')).toBeNull();
  });

  it('lista as licenças da Débora na área dela e preenche o formulário',async()=>{
    await mount();
    clickView('debora');
    expect(document.querySelectorAll('[data-debora-license-list] [data-debora-email]')).toHaveLength(deboraClients.length);
    const shortcut=document.querySelector<HTMLButtonElement>('[data-debora-email]')!;shortcut.click();
    expect((document.querySelector('#deboraLicenseForm input[name="email"]') as HTMLInputElement).value).toBe(shortcut.dataset.deboraEmail);
  });
  it('provisions Obra na Mão by email and keeps the code only as contingency',async()=>{
    await mount();
    clickView('obra');
    const form=document.getElementById('companyForm') as HTMLFormElement;
    expect(form).not.toBeNull();
    expect(document.body.textContent).toContain('liberação principal fica vinculada ao e-mail');
    (form.elements.namedItem('name') as HTMLInputElement).value='Nova Empresa';
    (form.elements.namedItem('adminEmail') as HTMLInputElement).value='nova@example.test';
    (form.elements.namedItem('plan') as HTMLInputElement).value='pro';
    (form.elements.namedItem('expiresAt') as HTMLInputElement).value='2027-12-31';
    (form.elements.namedItem('maxUsers') as HTMLInputElement).value='20';
    (form.elements.namedItem('maxProjects') as HTMLInputElement).value='8';
    (form.elements.namedItem('maxDevices') as HTMLInputElement).value='4';
    client.post.mockResolvedValue({data:{license:{code:'ABC123'}}});
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    await vi.waitFor(()=>expect(client.post).toHaveBeenCalledWith('/api/owner/companies',expect.objectContaining({name:'Nova Empresa',adminEmail:'nova@example.test',plan:'pro',expiresAt:'2027-12-31',maxUsers:20,maxProjects:8,maxDevices:4})));
    expect(document.getElementById('createResult')?.textContent).toContain('primeiro acesso é reconhecido por esse e-mail');
    expect(document.getElementById('createResult')?.textContent).toContain('Código de contingência');
  });

  it('libera só o Desktop por padrão e marca o celular junto com a web',async()=>{
    await mount();
    clickView('obra');
    const form=document.getElementById('companyForm') as HTMLFormElement,web=form.elements.namedItem('webEnabled') as HTMLInputElement;
    const channels=()=>[...form.querySelectorAll<HTMLInputElement>('input[name="channels"]:checked')].map(x=>x.value);
    expect([web.checked,channels()]).toEqual([false,['desktop']]);
    (form.elements.namedItem('name') as HTMLInputElement).value='Empresa';
    (form.elements.namedItem('adminEmail') as HTMLInputElement).value='d@example.test';
    (form.elements.namedItem('expiresAt') as HTMLInputElement).value='2027-12-31';
    client.post.mockResolvedValue({data:{license:{code:'ABC123'}}});
    const send=()=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    const sent=()=>client.post.mock.calls.filter(([path]:any[])=>path==='/api/owner/companies').map(([,body]:any[])=>body);
    send();await vi.waitFor(()=>expect(sent()).toHaveLength(1));
    expect(sent()[0].channels).toEqual(['desktop']);expect(sent()[0].webAccess).toBeUndefined();
    web.checked=true;web.dispatchEvent(new Event('change'));
    expect(channels()).toEqual(['desktop','mobile']);
    web.checked=false;web.dispatchEvent(new Event('change'));
    expect(channels()).toEqual(['desktop']);
  });

  it('só libera com o período escolhido por quem ativa',async()=>{
    await mount();
    clickView('obra');
    const form=document.getElementById('companyForm') as HTMLFormElement;
    const period=form.elements.namedItem('period') as HTMLSelectElement,until=form.elements.namedItem('expiresAt') as HTMLInputElement;
    (form.elements.namedItem('name') as HTMLInputElement).value='Empresa';
    (form.elements.namedItem('adminEmail') as HTMLInputElement).value='p@example.test';
    expect([period.value,until.value]).toEqual(['','']);
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    expect(client.post).not.toHaveBeenCalledWith('/api/owner/companies',expect.anything());
    expect(document.getElementById('createResult')?.textContent).toContain('Escolha o período');
    period.value='6';period.dispatchEvent(new Event('change'));
    expect(until.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    period.value='lifetime';period.dispatchEvent(new Event('change'));
    expect([until.value,until.disabled]).toEqual(['',true]);
    client.post.mockResolvedValue({data:{license:{code:'ABC123'}}});
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    await vi.waitFor(()=>expect(client.post).toHaveBeenCalledWith('/api/owner/companies',expect.objectContaining({lifetime:true,expiresAt:undefined})));
  });

  it('exposes plan, expiry and license limits in the company detail',async()=>{
    await mount();
    clickView('clients');
    (document.querySelector('[data-company="c1"]') as HTMLButtonElement).click();
    await vi.waitFor(()=>expect(document.getElementById('licenseForm')).not.toBeNull());
    const form=document.getElementById('licenseForm') as HTMLFormElement;
    expect((form.elements.namedItem('plan') as HTMLInputElement).value).toBe('manual');
    expect((form.elements.namedItem('expiresAt') as HTMLInputElement).value).toBe('2027-09-30');
    expect((form.elements.namedItem('maxUsers') as HTMLInputElement).value).toBe('12');
    expect((form.elements.namedItem('maxProjects') as HTMLInputElement).value).toBe('6');
    expect((form.elements.namedItem('maxDevices') as HTMLInputElement).value).toBe('3');
    client.put.mockResolvedValue({data:{ok:true}});
    (form.elements.namedItem('maxUsers') as HTMLInputElement).value='15';
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    await vi.waitFor(()=>expect(client.put).toHaveBeenCalledWith('/api/owner/companies/c1',expect.objectContaining({status:'active',plan:'manual',maxUsers:15,maxProjects:6,maxDevices:3})));
  });

  it('permite habilitar Servidor próprio avançado em uma licença já criada, sem gerar nova licença',async()=>{
    await mount()
    clickView('clients');
    (document.querySelector('[data-company="c1"]') as HTMLButtonElement).click()
    await vi.waitFor(()=>expect(document.getElementById('licenseForm')).not.toBeNull())
    const form=document.getElementById('licenseForm') as HTMLFormElement
    const advanced=form.elements.namedItem('advancedServer') as HTMLInputElement
    expect(advanced).not.toBeNull()
    expect(advanced.checked).toBe(false)
    expect(document.body.textContent).toContain('Editar módulos, canais e servidor')
    advanced.checked=true
    client.put.mockResolvedValue({data:{ok:true}})
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))
    await vi.waitFor(()=>expect(client.put).toHaveBeenCalledWith('/api/owner/companies/c1',expect.objectContaining({
      advancedServer:true,plan:'manual',maxUsers:12,maxProjects:6,maxDevices:3
    })))
    expect(client.post).not.toHaveBeenCalledWith('/api/owner/companies',expect.anything())
    expect(document.getElementById('licenseResult')?.textContent).toContain('Licença atualizada')
  })

  it('libera e desliga a versão web sem tocar na licença do Desktop',async()=>{
    await mount();clickView('clients');
    (document.querySelector('[data-company="c1"]') as HTMLButtonElement).click();
    await vi.waitFor(()=>expect(document.getElementById('webAccessForm')).not.toBeNull());
    const form=document.getElementById('webAccessForm') as HTMLFormElement,send=()=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    expect(document.getElementById('webAccessState')?.textContent).toBe('Web não liberada');
    const web=(enabled:boolean)=>({data:{company:{...companies[0],license:{...companies[0].license,webAccess:{enabled,expiresAt:null},webAccessEffective:enabled}}}});
    client.put.mockResolvedValue(web(true));(form.elements.namedItem('webEnabled') as HTMLInputElement).checked=true;send();
    await vi.waitFor(()=>expect(document.getElementById('webAccessState')?.textContent).toBe('Web liberada até o fim da licença'));
    expect(client.put).toHaveBeenCalledWith('/api/owner/companies/c1/web-access',{enabled:true,expiresAt:null});
    vi.spyOn(window,'confirm').mockReturnValue(true);client.put.mockResolvedValue(web(false));
    (form.elements.namedItem('webEnabled') as HTMLInputElement).checked=false;send();
    await vi.waitFor(()=>expect(client.put).toHaveBeenCalledWith('/api/owner/companies/c1/web-access',{enabled:false}));
    expect(client.put).not.toHaveBeenCalledWith('/api/owner/companies/c1',expect.anything());
  });

  it('manages a device independently without changing the company license',async()=>{
    await mount();
    clickView('clients');
    (document.querySelector('[data-company="c1"]') as HTMLButtonElement).click();
    await vi.waitFor(()=>expect(document.querySelector('[data-device-id="d1"]')).not.toBeNull());
    const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
    client.put.mockResolvedValue({data:{ok:true,status:'revoked'}});
    (document.querySelector('[data-device-id="d1"]') as HTMLButtonElement).click();
    await vi.waitFor(()=>expect(client.put).toHaveBeenCalledWith('/api/owner/devices/d1',{status:'revoked'}));
    expect(confirm).toHaveBeenCalledWith('Revogar somente este computador? A licença da empresa permanecerá inalterada.');
    expect(client.put).not.toHaveBeenCalledWith('/api/owner/companies/c1',expect.anything());
  });

  it('keeps Débora licensing in a dedicated product view, exposes SEO and preserves its endpoint',async()=>{
    await mount();
    clickView('debora');
    const form=document.getElementById('deboraLicenseForm') as HTMLFormElement;
    expect(form).not.toBeNull();
    expect(document.body.textContent).toContain('Liberar / renovar 6 meses');
    expect(document.querySelector('[data-debora-metric="clients"]')?.textContent).toContain('3');
    expect(document.querySelector('a[href="https://deboralactacao.com/admin/seo/"]')).not.toBeNull();
    (form.elements.namedItem('email') as HTMLInputElement).value='consultora@example.test';
    client.post.mockResolvedValue({data:{state:'active',grant:{email:'consultora@example.test',status:'active',plan_code:'pro_6m'}}});
    document.querySelector<HTMLDetailsElement>('[data-debora-grant-details]')!.open=true;
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    await vi.waitFor(()=>expect(client.post).toHaveBeenCalledWith('/api/owner/debora-license',{
      action:'grant',
      email:'consultora@example.test',
      sale:{acquisitionChannel:'mercado_livre',paymentStatus:'paid',amountCents:null,externalOrderRef:null},
    }));
  });

  it('separa por produto: Obra na Mão só mostra clientes do Obra na Mão',async()=>{
    await mount();
    expect([...document.querySelectorAll('[data-owner-view]')].map(node=>node.textContent)).toEqual(['Início','Obra na Mão','Débora Lactação','Campo e Rastreio','Marketing e SEO']);
    clickView('clients');
    expect([...document.querySelectorAll('[data-owner-tab]')].map(node=>node.textContent)).toEqual(['Clientes','Nova empresa']);
    expect(document.body.textContent).toContain('Cliente Ativo');
    expect(document.body.textContent).not.toContain('pro@debora.test');
    expect(document.querySelector('[data-company="c1"]')?.closest('article')?.textContent).toContain('Validade 30/09/2027');
    const search=document.getElementById('ownerClientSearch') as HTMLInputElement;
    search.value='pendente';search.dispatchEvent(new Event('input',{bubbles:true}));
    expect(Array.from(document.querySelectorAll<HTMLElement>('[data-owner-client]')).filter(node=>!node.hidden)).toHaveLength(1);
    clickView('licenses');
    expect(document.body.textContent).toContain('Histórico de alterações');
    expect(document.body.textContent).toContain('pro@debora.test');
  });

  it('mostra as empresas do dono à parte, só com a liberação da web',async()=>{
    const mine={id:'own1',name:'Minha Construtora',adminEmail:'dono@example.test',status:'active',own:true,license:null,webAccess:{enabled:false,expiresAt:null},webAccessEffective:false,modules:[],channels:[],usersCount:0,projectsCount:1,devicesCount:1,devices:[]};
    await mount();const base=client.get.getMockImplementation()!;
    client.get.mockImplementation(async(path:string,query?:Record<string,unknown>)=>path==='/api/owner/companies'?{data:{companies,ownCompanies:[mine]}}:path==='/api/owner/companies/own1'?{data:{company:mine}}:base(path,query));
    await mountOwnerPortal();clickView('clients');
    const card=document.querySelector('[data-own-company]')!;expect(card.textContent).toContain('Minha Construtora');expect(card.textContent).toContain('Web não liberada');
    (card.querySelector('[data-company]') as HTMLButtonElement).click();
    await vi.waitFor(()=>expect(document.getElementById('webAccessForm')).not.toBeNull());
    expect(document.getElementById('licenseForm')).toBeNull();
    client.put.mockResolvedValue({data:{company:{...mine,webAccess:{enabled:true,expiresAt:null},webAccessEffective:true}}});
    const form=document.getElementById('webAccessForm') as HTMLFormElement;(form.elements.namedItem('webEnabled') as HTMLInputElement).checked=true;
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    await vi.waitFor(()=>expect(document.getElementById('webAccessState')?.textContent).toBe('Web liberada'));
    expect(client.put).toHaveBeenCalledWith('/api/owner/companies/own1/web-access',{enabled:true,expiresAt:null});
  });

  it('volta para a lista ao tocar em Clientes com um cliente aberto',async()=>{
    await mount();clickView('clients');
    (document.querySelector('[data-company="c1"]') as HTMLButtonElement).click();
    await vi.waitFor(()=>expect(document.getElementById('licenseForm')).not.toBeNull());
    expect(document.querySelectorAll('[data-owner-tab]')).toHaveLength(0);
    clickView('clients');
    expect(document.getElementById('ownerClientSearch')).not.toBeNull();
  });

  it('requires confirmation before revoking a Debora license',async()=>{
    await mount();
    clickView('debora');
    const form=document.getElementById('deboraLicenseForm') as HTMLFormElement;
    (form.elements.namedItem('email') as HTMLInputElement).value='pro@debora.test';
    const confirm=vi.spyOn(window,'confirm').mockReturnValue(false);
    (document.getElementById('deboraLicenseRevoke') as HTMLButtonElement).click();
    expect(confirm).toHaveBeenCalled();
    expect(client.post).not.toHaveBeenCalledWith('/api/owner/debora-license',expect.objectContaining({action:'revoke'}));
  });

  it('keeps the Obra na Mão admin usable when Debora reads are unavailable',async()=>{
    document.body.innerHTML='<nav class="nav"></nav><header class="top"></header><main id="content"></main>';
    client.hasSession.mockResolvedValue(true);
    client.get.mockImplementation(async(path:string)=>{
      if(path==='/api/central/access')return {data:{role:'owner'}};
      if(path==='/api/owner/debora-overview'||path==='/api/owner/license-audit')throw new Error('optional admin data unavailable');
      return {data:{companies}};
    });
    await mountOwnerPortal();
    expect(document.querySelector('[data-owner-shell]')).not.toBeNull();
    clickView('obra');
    expect(document.getElementById('companyForm')).not.toBeNull();
  });
});