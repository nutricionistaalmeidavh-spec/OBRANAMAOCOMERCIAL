// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
const client = vi.hoisted(() => ({ get:vi.fn(), post:vi.fn(), isSignedIn:vi.fn(), getUser:vi.fn(), signIn:vi.fn(), signOut:vi.fn() }));
vi.mock('./cloudflare-client', () => ({ api:{get:client.get,post:client.post},auth:client }));
import { mountMhPortal, renderProjectChoice, unifyPortalHome } from './portal';

const bootstrap = (role:string) => ({
  role, needsClaim:false, company:{name:'Empresa teste'},project:{name:'Obra teste'},
  access:{modules:['dre','contracts','documents','measurements','obra360'],channels:['mobile']},
  platformAccess:{status:'active',systems:{gestao:{enabled:true,role:'admin'},obra360:{enabled:true,role:role==='admin'?'admin':'funcionario'},universidade:{enabled:true,role:'colaborador'}}},
});
const overview={updatedAt:'2026-09-03T14:20:00Z',metrics:[{key:'dre',label:'Resultado',value:5400000,kind:'money'}],attention:[{key:'documents',label:'Documentos a vencer em 30 dias',value:3,kind:'count'}]};
const byId = <T extends HTMLElement>(id:string) => document.getElementById(id) as T;
describe('Commercial login and overview DOM flows', () => {
  beforeEach(() => {
    vi.resetAllMocks();localStorage.clear();document.body.innerHTML='';location.hash='#portal';
    client.isSignedIn.mockReturnValue(false);client.getUser.mockResolvedValue(null);
  });
  it('renders the corporate login without phone fields and keeps phone controls on the collaborator route', async () => {
    await mountMhPortal();
    expect(document.querySelector('h1')?.textContent).toBe('Acesse sua operação');
    expect(document.querySelector('.cp-login-wordmark')?.getAttribute('aria-label')).toContain('Obra na Mão');
    expect(document.querySelector('.cp-google-mark')).not.toBeNull();
    expect(document.querySelector('.cp-vendor img')?.getAttribute('src')).toContain('artisys-icon.svg');
    expect(document.body.textContent).not.toContain('SISTEMA LIBERADO');
    expect(document.getElementById('phoneLogin')).toBeNull();
    expect(document.querySelector<HTMLAnchorElement>('.cp-login-switch')?.getAttribute('href')).toContain('#colaborador');
    client.signIn.mockRejectedValue(new Error('Login indisponível'));
    byId<HTMLButtonElement>('googleLogin').click();
    await vi.waitFor(()=>expect(byId('mhToast').textContent).toBe('Login indisponível'));

    location.hash='#colaborador';await mountMhPortal();
    expect(document.querySelector('h1')?.textContent).toBe('Acesso do colaborador');
    expect(document.getElementById('googleLogin')).toBeNull();
    byId<HTMLButtonElement>('togglePassword').click();expect(byId<HTMLInputElement>('phonePassword').type).toBe('text');
    expect(byId('togglePassword').getAttribute('aria-label')).toBe('Ocultar senha');
    byId<HTMLButtonElement>('togglePassword').click();expect(byId<HTMLInputElement>('phonePassword').type).toBe('password');
    expect(document.querySelector<HTMLAnchorElement>('.cp-login-switch')?.getAttribute('href')).toContain('#portal');
  });
  it('recovers a valid server session when the readable auth hint is missing', async () => {
    client.isSignedIn.mockReturnValue(false);
    client.getUser.mockResolvedValue({name:'Pessoa Teste',email:'person@example.test'});
    client.get.mockResolvedValue({data:bootstrap('employee')});
    await mountMhPortal();
    expect(document.querySelector('h1')?.textContent).toBe('Visão geral');
    expect(client.getUser).toHaveBeenCalled();
    expect(client.get.mock.calls.map(call=>call[0])).toContain('/api/bootstrap');
  });
  it.each(['employee','foreman'])('renders only permitted module navigation for %s and never fetches the overview', async role => {
    client.isSignedIn.mockReturnValue(true);client.getUser.mockResolvedValue({name:'Pessoa Teste',email:'person@example.test'});client.get.mockResolvedValue({data:bootstrap(role)});
    await mountMhPortal();
    expect(document.querySelector('h1')?.textContent).toBe('Visão geral');
    expect(document.querySelector('.cp-context span')?.textContent).toBe('Empresa teste');
    expect(document.querySelector('.cp-welcome p')?.textContent).toMatch(/^(Bom dia|Boa tarde|Boa noite), Pessoa$/);
    expect(Array.from(document.querySelectorAll('.cp-bottom-nav span')).map(node=>node.textContent)).toContain('Mais');
    expect(document.querySelector('[data-resource="gestao"]')).toBeNull();
    expect(document.querySelector('[data-resource="obra"]')).not.toBeNull();
    expect(document.querySelector('[data-resource="universidade"]')).toBeNull();
    expect(document.body.textContent).not.toContain('Resumo da gestão');
    expect(client.get.mock.calls.map(call=>call[0])).toEqual(['/api/central/access','/api/bootstrap']);
  });
  it('com o sistema na web, junta tudo em um menu só e volta ao normal sem ele',()=>{
    document.body.innerHTML='<main class="cp-dashboard"><section class="cp-welcome"><h1>Visão geral</h1></section><section id="portalModules"><h2>Seus módulos</h2></section></main>';
    unifyPortalHome('p1',true);
    expect(document.querySelector('main')?.classList.contains('is-web-home')).toBe(true);
    expect(document.querySelector('#portalModules h2')?.textContent).toBe('Outros acessos');
    unifyPortalHome('p1',false);
    expect(document.querySelector('main')?.classList.contains('is-web-home')).toBe(false);
    expect(document.querySelector('h1')?.textContent).toBe('Visão geral');
  });
  it('com o sistema na web, não pede obra no início: só a empresa; a obra é escolhida lá dentro',()=>{
    const page=(web:boolean)=>{document.body.innerHTML=`<main class="cp-dashboard${web?' is-web-home':''}"><div id="portalProjectSwitch"></div></main>`};
    const works=[{id:'p1',name:'Norte',company:'A',current:true},{id:'p2',name:'Sul',company:'A',current:false}],other={id:'p3',name:'Leste',company:'B',current:false};
    page(true);renderProjectChoice(works);
    expect(document.querySelector('#portalProjectSwitch select')).toBeNull();
    page(true);renderProjectChoice([...works,other]);
    expect([...document.querySelectorAll('#portalCompanySelect option')].map(node=>node.textContent)).toEqual(['A','B']);
    page(false);renderProjectChoice(works);
    expect([...document.querySelectorAll('#portalProjectSelect option')].map(node=>node.textContent)).toEqual(['Norte','Sul']);
  });
  it('shows real authorized aggregates and clears them immediately on logout', async () => {
    client.isSignedIn.mockReturnValue(true);
    client.getUser.mockResolvedValue({name:'Pessoa Teste',email:'person@example.test'});
    client.get.mockImplementation(async path=>({data:path==='/api/bootstrap'?bootstrap('admin'):overview}));
    await mountMhPortal();
    await vi.waitFor(()=>expect(document.body.textContent).toContain('54.000,00'));
    expect(document.body.textContent).toContain('3 documentos a vencer em 30 dias');
    expect(document.querySelector('[data-resource="gestao"]')?.getAttribute('href')).toBe('./gestao.html#gestao');
    byId<HTMLButtonElement>('logoutBtn').click();
    expect(document.body.textContent).not.toContain('54.000,00');
    expect(document.querySelector('h1')?.textContent).toBe('Acesse sua operação');
    expect(client.signOut).toHaveBeenCalledOnce();
  });
  it('does not insert an in-flight admin response after logout', async () => {
    let release!:(value:unknown)=>void;
    client.isSignedIn.mockReturnValue(true);
    client.getUser.mockResolvedValue({name:'Pessoa Teste',email:'person@example.test'});
    client.get.mockImplementation(path=>path==='/api/central/access'?Promise.reject(new Error('not a Central admin')):path==='/api/bootstrap'?Promise.resolve({data:bootstrap('admin')}):new Promise(resolve=>{release=resolve}));
    await mountMhPortal();byId<HTMLButtonElement>('logoutBtn').click();release({data:overview});
    await new Promise(resolve=>setTimeout(resolve,0));
    expect(document.body.textContent).not.toContain('54.000,00');
    expect(document.querySelector('#portalOverview')).toBeNull();
  });
  it('completes first access through the collaborator route and keeps phone users outside management', async () => {
    client.post.mockImplementation(async path => ({data:path==='/api/edu/access-status'?{needsPasswordSetup:true}:path==='/api/edu/first-access'?{token:'test-phone-session',participant:{id:'p1',name:'Colaborador Teste',phone:'11999990000',jobRole:'Encarregado'}}:{company:{name:'Empresa teste'},project:{name:'Obra de teste oculta'},access:{modules:['obra360']}}}));
    location.hash='#colaborador';await mountMhPortal();byId<HTMLInputElement>('phoneIdentity').value='11999990000';byId<HTMLButtonElement>('phoneFirst').click();
    await vi.waitFor(()=>expect(document.getElementById('phoneSetup')).not.toBeNull());
    byId<HTMLInputElement>('newPassword').value='test-password-only';byId<HTMLInputElement>('confirmPassword').value='different';
    byId<HTMLFormElement>('phoneSetup').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    expect(byId('mhToast').textContent).toBe('As senhas não coincidem.');
    byId<HTMLInputElement>('confirmPassword').value='test-password-only';
    byId<HTMLFormElement>('phoneSetup').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    await vi.waitFor(()=>expect(document.querySelector('h1')?.textContent).toBe('Visão geral'));
    expect(localStorage.getItem('obn-edu-session')).toBe('test-phone-session');
    expect(document.querySelector('.cp-context span')?.textContent).toBe('Empresa teste');
    expect(document.querySelector('[data-resource="gestao"]')).toBeNull();
    expect(document.querySelector('[data-resource="obra"]')).not.toBeNull();
    expect(client.get).not.toHaveBeenCalled();
  });

  it('validates the corporate session only once when mounting the portal', async () => {
    client.getUser.mockResolvedValue({name:'Pessoa Teste',email:'person@example.test'});
    client.get.mockImplementation(async path=>({data:path==='/api/bootstrap'?bootstrap('employee'):{role:'regular'}}));
    await mountMhPortal();
    expect(document.querySelector('h1')?.textContent).toBe('Visão geral');
    expect(client.getUser).toHaveBeenCalledTimes(1);
  });
  it('shows a stable branded loading screen while server authentication is pending', async () => {
    let complete!:(value:unknown)=>void;
    client.getUser.mockImplementation(()=>new Promise(resolve=>{complete=resolve}));
    const pending=mountMhPortal();
    expect(document.body.textContent).toContain('Carregando seus acessos');
    complete(null);
    await pending;
    expect(document.querySelector('h1')?.textContent).toBe('Acesse sua operação');
  });
  it('overlaps identity and Central access but gates Obra bootstrap until the product check completes', async () => {
    let finishUser!:(value:unknown)=>void;
    let finishCentral!:(value:unknown)=>void;
    client.isSignedIn.mockReturnValue(true);
    client.getUser.mockImplementation(()=>new Promise(resolve=>{finishUser=resolve}));
    client.get.mockImplementation(path=>path==='/api/central/access'
      ?new Promise(resolve=>{finishCentral=resolve})
      :Promise.resolve({data:bootstrap('employee')}));
    const pending=mountMhPortal();
    expect(client.get).toHaveBeenCalledWith('/api/central/access');
    expect(client.get.mock.calls.map(call=>call[0])).not.toContain('/api/bootstrap');
    finishUser({name:'Pessoa Teste',email:'person@example.test'});
    await Promise.resolve();
    expect(client.get.mock.calls.map(call=>call[0])).not.toContain('/api/bootstrap');
    finishCentral({data:{role:'regular'}});
    await pending;
    expect(client.get).toHaveBeenCalledWith('/api/bootstrap');
    expect(document.querySelector('h1')?.textContent).toBe('Visão geral');
  });
});
