import { api, auth, setSelectedProject } from './cloudflare-client';
import { APP_VERSION } from '../shared/version';
import './portal.css';
import { createIcons, Eye, EyeOff, ChevronRight, FileText, HardHat, GraduationCap, House, Ellipsis, LogOut, ArrowLeft, ShieldCheck, Plus, Building2 } from 'lucide';
import { canReadOverview } from '../shared/portal-overview';
import { loadPortalOverview, portalOverviewLoading } from './portal-overview';

type Role='admin'|'foreman'|'employee';
type SystemKey='gestao'|'obra360'|'universidade'|'finance';
type PlatformAccess={id:string;email:string;platformRole:string;status:'pending'|'active'|'blocked';employeeId?:string|null;companyIds:string[];projectIds:string[];systems:Record<SystemKey,{enabled:boolean;role:string}>};
type Bootstrap={needsClaim:boolean;authorized?:boolean;isOwner?:boolean;platformRole?:string;platformAccess?:PlatformAccess;role?:Role;access?:{modules:string[];channels:string[]};license?:{modules?:string[];channels?:string[]}|null;company?:{name?:string};project?:{id?:string;name?:string};projectCount?:number;user?:{email?:string;name?:string};membership?:{email?:string}};
type Participant={id:string;name:string;phone:string;email?:string|null;jobRole:string;mustChangePassword:boolean};

const SESSION='obn-edu-session';
type PasskeyScope='corporate'|'collaborator';
type PasskeyClient={
  supported:()=>boolean;
  login:(scope:PasskeyScope)=>Promise<{scope:PasskeyScope;token?:string;participant?:Participant}>;
  enroll:(scope:PasskeyScope,token?:string)=>Promise<{ok:boolean}>;
  list:(scope:PasskeyScope,token?:string)=>Promise<{credentials:{id:string;createdAt:string;lastUsedAt?:string|null}[]}>;
  remove:(scope:PasskeyScope,id:string,token?:string)=>Promise<{ok:boolean}>;
};
const passkeys=()=> (window as typeof window & {obnPasskeys?:PasskeyClient}).obnPasskeys;
const passkeyToken=(scope:PasskeyScope)=>scope==='collaborator'?localStorage.getItem(SESSION)||undefined:undefined;
async function signInWithPasskey(scope:PasskeyScope){
  const provider=passkeys();
  if(!provider?.supported())throw new Error('Este navegador não permite o uso de chaves de acesso.');
  const result=await provider.login(scope);
  if(scope==='collaborator'){
    if(!result.token||!result.participant)throw new Error('Sessão do colaborador inválida.');
    localStorage.setItem(SESSION,result.token);
    location.hash='#portal';
    await renderPhonePortal(result.participant);
    return;
  }
  location.hash='#portal';
  await renderCorporatePortal();
}
function bindPasskeyLogin(id:string,scope:PasskeyScope){
  const button=document.getElementById(id) as HTMLButtonElement|null;
  if(!button)return;
  if(!passkeys()?.supported()){button.hidden=true;return}
  button.addEventListener('click',async()=>{
    button.disabled=true;
    try{await signInWithPasskey(scope)}catch(error){toast(apiErr(error))}
    finally{button.disabled=false}
  });
}
async function showPasskeyManager(scope:PasskeyScope){
  const provider=passkeys();
  if(!provider?.supported())return toast('Chaves de acesso indisponíveis neste navegador.');
  const dialog=document.createElement('dialog');
  dialog.className='cp-passkey-dialog';
  dialog.innerHTML='<h2>Chaves de acesso</h2><p>Revogue aqui os dispositivos que não devem mais acessar a conta.</p><div class="cp-passkey-list"></div><button type="button" class="cp-text-button cp-passkey-close">Fechar</button>';
  document.body.appendChild(dialog);
  dialog.querySelector('.cp-passkey-close')?.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  const list=dialog.querySelector('.cp-passkey-list')!;
  const refresh=async()=>{
    list.textContent='Carregando…';
    try{
      const result=await provider.list(scope,passkeyToken(scope));
      list.textContent='';
      if(!result.credentials.length){list.textContent='Nenhuma chave cadastrada.';return}
      for(const [index,item] of result.credentials.entries()){
        const row=document.createElement('div');row.className='cp-passkey-row';
        const text=document.createElement('span');
        text.textContent='Chave '+(index+1)+' · '+new Date(item.createdAt).toLocaleDateString('pt-BR');
        const revoke=document.createElement('button');revoke.type='button';revoke.textContent='Revogar';
        revoke.addEventListener('click',async()=>{
          if(!confirm('Revogar esta chave de acesso?'))return;
          revoke.disabled=true;
          try{await provider.remove(scope,item.id,passkeyToken(scope));await refresh()}catch(error){toast(apiErr(error));revoke.disabled=false}
        });
        row.append(text,revoke);list.appendChild(row);
      }
    }catch(error){list.textContent='Não foi possível carregar suas chaves.';toast(apiErr(error))}
  };
  dialog.showModal();
  await refresh();
}
function bindPasskeyAccount(scope:PasskeyScope){
  const enroll=document.getElementById('passkeyEnroll') as HTMLButtonElement|null;
  const manage=document.getElementById('passkeyManage') as HTMLButtonElement|null;
  if(!passkeys()?.supported()){enroll?.remove();manage?.remove();return}
  enroll?.addEventListener('click',async()=>{
    enroll.disabled=true;
    try{await passkeys()!.enroll(scope,passkeyToken(scope));toast('Chave de acesso cadastrada. No próximo login, use Face ID, digital ou PIN.')}
    catch(error){toast(apiErr(error))}finally{enroll.disabled=false}
  });
  manage?.addEventListener('click',()=>void showPasskeyManager(scope));
}

const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] as string));
const digits=(v:string)=>v.replace(/\D/g,'');
const apiErr=(e:unknown)=>{const x=e as {response?:{data?:{error?:string;message?:string}};message?:string};return x.response?.data?.error||x.response?.data?.message||x.message||'Não foi possível concluir.'};

const icons = { Eye, EyeOff, ChevronRight, FileText, HardHat, GraduationCap, House, Ellipsis, LogOut, ArrowLeft, ShieldCheck, Plus, Building2 };
const icon = (name:string) => `<i data-lucide="${name}" aria-hidden="true"></i>`;
const googleMark = () => '<svg class="cp-google-mark" viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.205c0-.638-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.797 2.716v2.258h2.909c1.702-1.567 2.684-3.875 2.684-6.614z"/><path fill="#34A853" d="M9 18c2.43 0 4.468-.806 5.956-2.18l-2.909-2.259c-.806.54-1.836.86-3.047.86-2.344 0-4.328-1.585-5.036-3.714H.956v2.332A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.964 10.707A5.42 5.42 0 0 1 3.682 9c0-.592.102-1.168.282-1.707V4.961H.956A9 9 0 0 0 0 9c0 1.45.347 2.824.956 4.039l3.008-2.332z"/><path fill="#EA4335" d="M9 3.58c1.321 0 2.507.454 3.442 1.345l2.581-2.582C13.464.892 11.426 0 9 0A9 9 0 0 0 .956 4.961l3.008 2.332C4.672 5.164 6.656 3.58 9 3.58z"/></svg>';
const vendor = () => '<a class="cp-vendor" href="./" aria-label="ArtiSys — página principal" title="ArtiSys"><img src="./artisys-icon.svg" alt="ArtiSys" width="26" height="26"></a>';
function brand(){return '<span class="cp-wordmark">Obra <span>na Mão</span></span>'}
function portalGreeting(name:string){
  const first=name.trim().split(/\s+/)[0]||name;
  const hour=new Date().getHours();
  const greeting=hour<12?'Bom dia':hour<18?'Boa tarde':'Boa noite';
  return `${greeting}, ${first}`;
}

let disposePremiumPilot:(()=>void)|null=null;
function setBody(html:string){disposePremiumPilot?.();disposePremiumPilot=null;document.body.className='mh-portal-body';document.body.innerHTML=`<div id="mhPortal">${html}</div><div id="mhToast" class="mh-toast" role="status" aria-live="polite"></div>`;createIcons({icons});}
function showPortalLoading(){
  // The previous page must never remain visible while identity and permissions resolve.
  setBody('<main class="cp-startup" role="status" aria-live="polite"><span class="cp-startup-mark">Obra na Mão</span><span class="cp-startup-spinner" aria-hidden="true"></span><p>Carregando seus acessos…</p></main>');
}
function toast(text:string){const e=document.getElementById('mhToast');if(!e)return;e.textContent=text;e.classList.add('show');setTimeout(()=>e.classList.remove('show'),4500)}
function card(key:string,title:string,text:string,href:string,_icon:string,role?:string){const names:Record<string,string>={gestao:'file-text',obra:'hard-hat',acessos:'shield-check',ativar:'plus',cobranca:'file-text'};return `<a class="cp-module" data-resource="${esc(key)}" href="${esc(href)}" aria-label="${esc(title)}${role?` — ${esc(role)}`:''}" title="${esc(text)}">${icon(names[key]||'file-text')}<span>${esc(title)}</span>${icon('chevron-right')}</a>`}

export function semLicenca(b:Pick<Bootstrap,'needsClaim'|'isOwner'|'platformRole'|'platformAccess'>){
  const status=b.platformAccess?.status;
  return !!b.needsClaim&&!b.isOwner&&b.platformRole!=='superadmin'&&status!=='pending'&&status!=='blocked';
}

// Sem planos mensais: a licença é comprada na página do Obra na Mão.
const SEM_LICENCA='<article class="mh-empty"><h3>Sua conta ainda não tem licença</h3><p>Se você já comprou, ative com o código da licença. Se trabalha em uma empresa cliente, peça o acesso ao administrador.</p><a class="mh-primary" href="./obra.html#obra">Ativar com código</a><p><a href="/sistemas/obra-na-mao/">Conhecer e comprar o Obra na Mão</a></p></article>';
function publicHome(){
  setBody(`<main class="cp-login">
    <a class="cp-back" href="./">${icon('arrow-left')}<span>Página principal</span></a>
    <div class="cp-login-content"><div class="cp-login-brand"><div class="cp-login-wordmark" role="img" aria-label="Obra na Mão — gestão de obras">Obra <span>na Mão</span></div></div>
    <section class="cp-login-form" aria-labelledby="loginTitle"><h1 id="loginTitle">Acesse sua operação</h1><p>Entre com a conta responsável pela sua empresa.</p>
    <button id="googleLogin" type="button" class="cp-google">${googleMark()}<span>Continuar com Google</span></button>
    <button id="passkeyCompany" type="button" class="cp-google cp-passkey-login">Entrar com Face ID ou chave de acesso</button></section></div>
    <a class="cp-login-switch" href="./sistema.html#colaborador"><span>Acesso do colaborador</span>${icon('chevron-right')}</a>
    <footer class="cp-login-footer"><span>Controle total da obra <small class="cp-version">v${APP_VERSION}</small></span>${vendor()}</footer>
  </main>`);
  document.getElementById('googleLogin')?.addEventListener('click',async()=>{try{await auth.signIn({scope:'openid email profile'})}catch(e){toast(apiErr(e))}});
  bindPasskeyLogin('passkeyCompany','corporate');
}
function collaboratorHome(){
  setBody(`<main class="cp-login cp-collaborator-login">
    <a class="cp-back" href="./">${icon('arrow-left')}<span>Página principal</span></a>
    <div class="cp-login-content"><div class="cp-login-brand"><div class="cp-login-wordmark" role="img" aria-label="Obra na Mão — gestão de obras">Obra <span>na Mão</span></div></div>
    <section class="cp-login-form" aria-labelledby="collaboratorLoginTitle"><h1 id="collaboratorLoginTitle">Acesso do colaborador</h1><p>Use o celular liberado pela sua empresa e a sua senha.</p>
    <form id="phoneLogin">
      <label for="phoneIdentity">Celular</label><input id="phoneIdentity" type="tel" inputmode="tel" autocomplete="username" placeholder="(11) 99999-9999" required maxlength="22">
      <label for="phonePassword">Senha</label><div class="cp-password"><input id="phonePassword" type="password" autocomplete="current-password" required><button id="togglePassword" type="button" aria-label="Mostrar senha" aria-pressed="false">${icon('eye')}</button></div>
      <button class="mh-primary" id="phoneSubmit" type="submit">Entrar</button>
      <button class="cp-text-button" type="button" id="phoneFirst">Primeiro acesso</button>
    </form><button id="passkeyCollaborator" type="button" class="cp-google cp-passkey-login">Entrar com Face ID ou chave de acesso</button></section></div>
    <a class="cp-login-switch" href="./sistema.html#portal"><span>Acesso da empresa</span>${icon('chevron-right')}</a>
    <footer class="cp-login-footer"><span>Acesso exclusivo de colaboradores <small class="cp-version">v${APP_VERSION}</small></span>${vendor()}</footer>
  </main>`);
  document.getElementById('togglePassword')?.addEventListener('click',()=>{
    const input=document.getElementById('phonePassword') as HTMLInputElement,button=document.getElementById('togglePassword')!;
    const visible=input.type==='password';input.type=visible?'text':'password';button.setAttribute('aria-pressed',String(visible));button.setAttribute('aria-label',visible?'Ocultar senha':'Mostrar senha');button.innerHTML=icon(visible?'eye-off':'eye');createIcons({icons});
  });
  document.getElementById('phoneLogin')?.addEventListener('submit',async e=>{
    e.preventDefault();
    const identifier=(document.getElementById('phoneIdentity') as HTMLInputElement).value.trim();
    const password=(document.getElementById('phonePassword') as HTMLInputElement).value;
    if(digits(identifier).length<10||!password)return toast('Informe celular e senha.');
    const submit=document.getElementById('phoneSubmit') as HTMLButtonElement;submit.disabled=true;submit.textContent='Entrando…';
    try{
      const data=(await api.post('/api/edu/login',{identifier,password})).data as {token:string;participant:Participant};
      localStorage.setItem(SESSION,data.token);location.hash='#portal';await renderPhonePortal(data.participant)
    }catch(err){toast(apiErr(err))}finally{submit.disabled=false;submit.textContent='Entrar'}
  });
  document.getElementById('phoneFirst')?.addEventListener('click',showFirstAccess);
  bindPasskeyLogin('passkeyCollaborator','collaborator');
}
async function showFirstAccess(){
  const identifier=(document.getElementById('phoneIdentity') as HTMLInputElement|null)?.value.trim()||'';
  if(digits(identifier).length<10)return toast('Informe o celular liberado pela empresa.');
  try{
    const state=(await api.post('/api/edu/access-status',{identifier})).data as {needsPasswordSetup:boolean};
    if(!state.needsPasswordSetup)return toast('Este celular já possui senha.');
    const form=document.getElementById('phoneLogin') as HTMLFormElement|null;if(!form)return;
    form.outerHTML=`<form id="phoneSetup"><label>Celular<input value="${esc(identifier)}" disabled></label><label>Crie sua senha<input id="newPassword" type="password" minlength="8" autocomplete="new-password" required></label><label>Confirme a senha<input id="confirmPassword" type="password" minlength="8" autocomplete="new-password" required></label><button type="submit" class="mh-primary" id="createPassword">Criar senha e entrar</button><button type="button" class="cp-text-button" id="backToLogin">Voltar ao login</button></form>`;
    document.getElementById('backToLogin')?.addEventListener('click',collaboratorHome);
    (document.getElementById('newPassword') as HTMLInputElement)?.focus();
    document.getElementById('phoneSetup')?.addEventListener('submit',async(event)=>{
      event.preventDefault();
      const password=(document.getElementById('newPassword') as HTMLInputElement).value,confirm=(document.getElementById('confirmPassword') as HTMLInputElement).value;
      if(password.length<8)return toast('Use ao menos 8 caracteres.');if(password!==confirm)return toast('As senhas não coincidem.');
      try{
        const data=(await api.post('/api/edu/first-access',{identifier,password})).data as {token:string;participant:Participant};
        localStorage.setItem(SESSION,data.token);location.hash='#portal';await renderPhonePortal(data.participant)
      }catch(err){toast(apiErr(err))}
    })
  }catch(err){toast(apiErr(err))}
}
// Com o sistema completo na web, o início é um menu só: saem o resumo publicado pelo Desktop e a Gestão, que repetem o que ele já tem.
const WEB_HOME='obn_web_home';
const webHomeHint=()=>{try{return localStorage.getItem(WEB_HOME)||''}catch{return ''}};
export function unifyPortalHome(projectId:string,ready:boolean){
  const main=document.querySelector<HTMLElement>('.cp-dashboard');if(!main)return;
  main.classList.toggle('is-web-home',ready);
  // Lembra por aparelho para a tela já abrir no formato certo, sem piscar.
  try{if(ready)localStorage.setItem(WEB_HOME,projectId);else if(webHomeHint()===projectId)localStorage.removeItem(WEB_HOME)}catch{}
  const title=document.querySelector('.cp-welcome h1'),modules=document.querySelector('#portalModules h2');
  if(title)title.textContent=ready?'Início':'Visão geral';if(modules)modules.textContent=ready?'Outros acessos':'Seus módulos';
  const nav=document.querySelector('#navObra span');if(nav)nav.textContent=ready?'Obra360':'Obras';
  renderProjectChoice();
}
function portalShell(name:string,meta:string,cards:string,context?:Bootstrap,passkeyScope?:PasskeyScope){
  portalProjects=[];
  const hasObra=cards.includes('data-resource="obra"');
  const initials=name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase();
  setBody(`<header class="cp-header"><div class="cp-header-inner">${brand()}<details class="cp-account"><summary aria-label="Menu da conta">${esc(initials||'EU')}</summary><div><strong>${esc(name)}</strong><a href="./">Página principal</a>${passkeyScope?'<button id="passkeyEnroll" type="button">Cadastrar chave de acesso</button><button id="passkeyManage" type="button">Gerenciar chaves</button>':''}<button id="logoutBtn" type="button">${icon('log-out')}Sair</button></div></details></div></header>
    <main class="cp-dashboard"><div class="cp-context">${icon('building-2')}<span>${esc(meta)}</span></div><div id="portalProjectSwitch"></div><div id="portalPremiumPilot"></div>
    <section class="cp-welcome"><h1>Visão geral</h1><p>${esc(portalGreeting(name))}</p></section>
    <div class="cp-dashboard-grid"><div id="portalOverview" aria-live="polite">${context&&canReadOverview(context)?portalOverviewLoading():''}</div>
    <section class="cp-section cp-module-section" id="portalModules"><h2>Seus módulos</h2><div class="cp-modules">${cards}</div></section></div>
    <footer class="cp-dashboard-footer"><span>Acessos conforme seu perfil. <small class="cp-version">v${APP_VERSION}</small></span>${vendor()}</footer></main>
    <nav class="cp-bottom-nav" aria-label="Navegação principal"><a href="#portal" aria-current="page">${icon('house')}<span>Início</span></a>${hasObra?`<a id="navObra" href="./obra.html#obra">${icon('hard-hat')}<span>Obras</span></a>`:''}<button id="moreModules" type="button">${icon('ellipsis')}<span>Mais</span></button></nav>`);
  document.getElementById('logoutBtn')?.addEventListener('click',()=>void logout());
  if(passkeyScope)bindPasskeyAccount(passkeyScope);
  document.getElementById('moreModules')?.addEventListener('click',()=>{document.getElementById('portalModules')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'center'});document.querySelector<HTMLAnchorElement>('.cp-module')?.focus({preventScroll:true})});
  if(context&&canReadOverview(context)){
    const target=document.getElementById('portalOverview')!;
    const refresh=async()=>{const html=await loadPortalOverview(context);if(!target.isConnected)return;target.innerHTML=html;target.querySelector('#retryOverview')?.addEventListener('click',()=>void refresh());};
    void refresh();
  }
}
async function renderPhonePortal(p:Participant){
  let cards='',meta=`${p.jobRole||'Colaborador'} · acesso por celular`;
  try{
    const token=localStorage.getItem(SESSION)||'',b=(await api.post('/api/phone/bootstrap',{token})).data as Bootstrap;
    if(b.access?.modules?.includes('obra360'))cards=card('obra','Obra360','Dias, etapas, equipe, presença e rotina de campo.','./obra.html#obra','⌂','encarregado')+cards;
    meta=b.company?.name||'Empresa';
  }catch{}
  if(!cards)cards='<article class="mh-empty"><h3>Nenhum sistema liberado</h3><p>Procure o administrador da sua empresa.</p></article>';
  portalShell(p.name,meta,cards,undefined,'collaborator')
}
async function corporateCentralAccess(){
  try{return (await api.get<{role:string}>('/api/central/access')).data}
  catch{return null}
}
async function renderCorporatePortal(verifiedUser?:Awaited<ReturnType<typeof auth.getUser>>,centralRequest?:Promise<{role:string}|null>){
  try{
    const user=verifiedUser??await auth.getUser();if(!user)return publicHome();
    // Confirm the product gate before requesting Obra data. The central lookup
    // starts alongside auth/me for existing sessions, not after it.
    const central=await (centralRequest??corporateCentralAccess());
    if(central?.role==='debora'){location.replace('./sistema.html#owner');return}
    const b=(await api.get<Bootstrap>('/api/bootstrap')).data,pa=b.platformAccess;
    if(pa?.status==='blocked'){portalShell(user.name||user.email||'Usuário','Acesso bloqueado','<article class="mh-empty"><h3>Acesso bloqueado</h3><p>Procure o administrador da sua empresa.</p></article>');return}
    if(pa?.status==='pending'){
      portalShell(user.name||user.email||'Usuário','Credencial provisória pendente','<article class="mh-empty"><h3>Ativar credencial</h3><p>Informe o código provisório fornecido pelo administrador.</p><input id="platformCode" maxlength="12" placeholder="CÓDIGO"><button id="claimPlatform" class="mh-primary">Ativar acesso</button></article>');
      document.getElementById('claimPlatform')?.addEventListener('click',async()=>{try{const code=(document.getElementById('platformCode') as HTMLInputElement).value.trim().toUpperCase();await api.post('/api/platform/claim',{code});await renderCorporatePortal()}catch(e){toast(apiErr(e))}});return
    }
    if(semLicenca(b)){portalShell(user.name||user.email||'Usuário','Conta sem licença',SEM_LICENCA,b);return}
    const systems=pa?.systems,field=b.isOwner||b.platformRole==='superadmin'||b.access?.channels?.includes('mobile')!==false;let cards='';
    if(field&&systems?.gestao?.enabled&&b.role==='admin'&&!b.needsClaim&&b.access?.modules?.some(module=>['rh','dre','contracts','procurement','measurements','documents'].includes(module)))cards+=card('gestao','Gestão','RH, documentos, contratos, compras, medições e visão administrativa.','./gestao.html#gestao','▥',systems.gestao.role);
    if(field&&systems?.obra360?.enabled&&!b.needsClaim)cards+=card('obra','Obra360','Dias, etapas, equipe, tarefas, RDO e rotina de campo.','./obra.html#obra','⌂',systems.obra360.role);
    if(b.platformRole==='superadmin'||b.isOwner)cards+=card('acessos','Central Artisys','Empresas clientes, licenças e ativações independentes.','./sistema.html#owner','◇','superadmin');
    if(b.needsClaim)cards+=card('ativar','Ativar operação','Conclua a configuração da empresa e da primeira obra.','./obra.html#obra','+');
    if(!cards)cards='<article class="mh-empty"><h3>Nenhum sistema liberado</h3><p>Seu login está válido, mas ainda não há módulos liberados para este perfil.</p></article>';
    portalShell(user.name||user.email||'Usuário',`${b.platformRole==='superadmin'?'Superadmin · ':''}${b.company?.name||'Empresa'}`,cards,b,'corporate');if(Number(b.projectCount||0)>1)void hydrateProjectSwitch();
    if(b.project?.id){if(b.role==='admin'&&webHomeHint()===b.project.id)unifyPortalHome(b.project.id,true);const host=document.getElementById('portalPremiumPilot'),projectId=b.project.id;if(host)void import('./premium-pilot').then(module=>{if(host.isConnected){module.mountPremiumPilot(host,projectId,ready=>unifyPortalHome(projectId,ready));disposePremiumPilot=module.unmountPremiumPilot}}).catch(()=>{})}
  }catch(e){publicHome();toast(apiErr(e))}
}
async function openPortal(){
  location.hash='#portal';
  const centralRequest=auth.isSignedIn()?corporateCentralAccess():undefined;
  const user=await auth.getUser();
  if(user){await renderCorporatePortal(user,centralRequest);return}
  const token=localStorage.getItem(SESSION);
  if(token){try{const data=(await api.post('/api/edu/me',{token})).data as {participant:Participant};await renderPhonePortal(data.participant);return}catch{localStorage.removeItem(SESSION)}}
  publicHome()
}
async function openCollaborator(){
  if(location.hash!=='#colaborador')location.hash='#colaborador';
  const token=localStorage.getItem(SESSION);
  if(token){try{const data=(await api.post('/api/edu/me',{token})).data as {participant:Participant};location.hash='#portal';await renderPhonePortal(data.participant);return}catch{localStorage.removeItem(SESSION)}}
  collaboratorHome()
}
async function logout(){
  const hadPhoneSession=!!localStorage.getItem(SESSION);localStorage.removeItem(SESSION);
  const hinted=auth.isSignedIn();
  if(hinted){publicHome();await auth.signOut();return}
  if(await auth.getUser()){publicHome();await auth.signOut();return}
  if(hadPhoneSession){location.hash='#colaborador';collaboratorHome();return}
  location.hash='';publicHome()
}
export async function mountMhPortal(){
  document.title='Obra na Mão — Acesso e visão geral';
  showPortalLoading();
  if(['#phone-login','#celular'].includes(location.hash))location.hash='#colaborador';
  if(location.hash==='#colaborador'){await openCollaborator();return}
  if(location.hash==='#portal'){await openPortal();return}
  const centralRequest=auth.isSignedIn()?corporateCentralAccess():undefined;
  const user=await auth.getUser();
  if(user){location.hash='#portal';await renderCorporatePortal(user,centralRequest);return}
  publicHome()
}

type PortalProject={id:string;name:string;company?:string;current:boolean};
let portalProjects:PortalProject[]=[];
const openProject=(id:string)=>{setSelectedProject(id);location.reload()};
/** Quem tem várias obras escolhe onde entrar. Com o sistema completo, a obra é escolhida lá dentro e no Obra360: aqui só a empresa. */
export async function hydrateProjectSwitch(){
  if(!document.getElementById('portalProjectSwitch'))return;
  try{portalProjects=(await api.get<{projects:PortalProject[]}>('/api/projects/mine')).data.projects||[]}catch{portalProjects=[]}
  renderProjectChoice();
}
export function renderProjectChoice(projects=portalProjects){
  const host=document.getElementById('portalProjectSwitch'),main=document.querySelector<HTMLElement>('.cp-dashboard');if(!host||!main)return;
  const web=main.classList.contains('is-web-home'),current=projects.find(p=>p.current)||projects[0],companyOf=(p:PortalProject)=>p.company||'',companies=[...new Set(projects.map(companyOf))];
  main.classList.toggle('has-company-switch',web&&companies.length>1);
  if(projects.length<2){host.innerHTML='';return}
  const option=(value:string,label:string,selected:boolean)=>`<option value="${esc(value)}"${selected?' selected':''}>${esc(label)}</option>`;
  if(web){
    host.innerHTML=companies.length>1?`<label class="cp-project-switch">Empresa <select id="portalCompanySelect">${companies.map(name=>option(projects.find(p=>companyOf(p)===name)!.id,name||'Outra empresa',name===companyOf(current))).join('')}</select></label>`:'';
    host.querySelector('select')?.addEventListener('change',event=>openProject((event.target as HTMLSelectElement).value));
    return;
  }
  // Obras de empresas diferentes ficam separadas: cada empresa tem os próprios dados e a própria liberação da web.
  const list=(items:PortalProject[])=>items.map(p=>option(p.id,p.name,p.current)).join('');
  host.innerHTML=`<label class="cp-project-switch">Obra <select id="portalProjectSelect">${companies.length>1?companies.map(name=>`<optgroup label="${esc(name||'Outra empresa')}">${list(projects.filter(p=>companyOf(p)===name))}</optgroup>`).join(''):list(projects)}</select></label>`;
  host.querySelector('select')?.addEventListener('change',event=>openProject((event.target as HTMLSelectElement).value));
}
