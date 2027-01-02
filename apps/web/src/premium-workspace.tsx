import * as React from 'react';
import {MemoryRouter,NavLink,Routes,Route,Navigate,useLocation,useSearchParams} from 'react-router-dom';
import {WorkContextProvider} from '../../desktop/src/hooks/useWorkContext';
import {WorkContextBar} from '../../desktop/src/components/WorkContextBar';
import {ErrorBoundary} from '../../desktop/src/components/ErrorBoundary';
import {PremiumContractClient} from './premium-contract-client';
import {createPremiumRendererBridge} from './premium-renderer-bridge';
import {PremiumDocuments} from './premium-documents';
import {PremiumRegistryImport} from './premium-registry-import';
import {PremiumUniversalImport} from './premium-universal-import';
import {createRhAdapters} from './premium-rh-adapters';
import {premiumPortal} from './premium-portal';
import {PremiumSettingsPage} from './premium-settings-page';
import {ArrowLeft,ChevronDown,FileArchive,FileSpreadsheet,Menu,Upload,X,type LucideIcon} from 'lucide-react';
import artisysLogo from '../../desktop/src/assets/artisys-logo.svg';
import {matchesNavigation} from '../../desktop/src/utils/ux';
import {CLASSIC_NAVIGATION_GROUPS,COMMAND_NAVIGATION_GROUPS,routeClassName} from '../../desktop/src/routes/registry';
import {createOfficeAdapters} from './premium-office-adapters';
import {PremiumTimePage} from './premium-time-page';
import {toUpload,downloadBytes,exportBrowserSpreadsheet} from './premium-browser-files';
import {centralWorkOverview} from '../../desktop/electron/services/works-overview-core.mjs';
import {AREAS} from '../../desktop/electron/services/universal-import-areas.mjs';
import '../../desktop/src/styles/index.css';
import '../../desktop/src/styles/enhancements.css';
import '../../desktop/src/styles/kpi-overflow-fix.css';
import '../../desktop/src/modules/command-center/command-center.css';
import '../../desktop/src/modules/command-center/artisys-desktop.css';
import '../../desktop/src/modules/command-center/artisys-rh.css';
import '../../desktop/src/modules/command-center/artisys-operations.css';
import '../../desktop/src/modules/command-center/artisys-utilities.css';
import '../../desktop/src/modules/command-center/artisys-acabamento.css';
import './premium-workspace.css';
import {canOpenScreen} from './premium-access';
const screens=[
 {path:'/rh/funcionarios',label:'Funcionários',page:React.lazy(()=>import('../../desktop/src/pages/EmployeesPage'))},
 {path:'/rh/admissoes',label:'Admissões',page:React.lazy(()=>import('../../desktop/src/pages/EmployeeRegistrationPage'))},
 {path:'/rh/remuneracao',label:'Cargos e remuneração',page:React.lazy(()=>import('../../desktop/src/pages/CompensationPage'))},
 {path:'/rh/modelos',label:'Modelos admissionais',page:React.lazy(()=>import('../../desktop/src/pages/HrTemplatesPage'))},
 {path:'/rh/folha',label:'Folha',page:React.lazy(()=>import('../../desktop/src/pages/PayrollPage'))},
 {path:'/',label:'Painel',page:React.lazy(()=>import('../../desktop/src/modules/command-center/DashboardPage'))},
 {path:'/obras',label:'Obras',page:React.lazy(()=>import('../../desktop/src/pages/WorksPage'))},
 {path:'/orcamento',label:'Orçamento',page:React.lazy(()=>import('../../desktop/src/pages/BudgetPage'))},
 {path:'/planejamento',label:'Planejamento',page:React.lazy(()=>import('../../desktop/src/pages/SchedulePage'))},
 {path:'/medicoes',label:'Medições',page:React.lazy(()=>import('../../desktop/src/pages/MeasurementsPage'))},
 {path:'/rdo',label:'Diário de obra',page:React.lazy(()=>import('../../desktop/src/pages/DailyReportPage'))},
 {path:'/frentes',label:'Etapas e subetapas',page:React.lazy(()=>import('../../desktop/src/pages/FrontsPage'))},
 {path:'/estoque',label:'Estoque',page:React.lazy(()=>import('../../desktop/src/pages/StockPage'))},
 {path:'/compras',label:'Compras',page:React.lazy(()=>import('../../desktop/src/pages/ProcurementPage'))},
 {path:'/tarefas',label:'Tarefas',page:React.lazy(()=>import('../../desktop/src/pages/TasksPage'))},
 {path:'/financeiro',label:'Contas',page:React.lazy(()=>import('../../desktop/src/modules/command-center/FinancePage'))},
 {path:'/dre',label:'DRE',page:React.lazy(()=>import('../../desktop/src/modules/command-center/DrePage'))},
 {path:'/financeiro/bancos',label:'Contas bancárias',page:React.lazy(()=>import('../../desktop/src/pages/BankAccountsPage'))},
 {path:'/financeiro/fluxo-caixa',label:'Fluxo de caixa',page:React.lazy(()=>import('../../desktop/src/pages/CashFlowPage'))},
 {path:'/contratos',label:'Contratos',page:React.lazy(()=>import('../../desktop/src/pages/ContractsPage'))}
];
const labels:Record<string,string>={...Object.fromEntries(screens.map(screen=>[screen.path,screen.label])),'/rh/ponto':'Ponto','/documentos':'Documentos','/importacao':'Importar cadastros','/importacao/universal':'Importador universal','/configuracoes':'Configurações'};
// Mesma ordem e mesmos ícones do menu do Desktop; aqui cada tela tem seu próprio item.
const menu:[string,string[]][]=[
 ['Visão geral',['/']],
 ['Financeiro',['/dre','/financeiro','/financeiro/bancos','/financeiro/fluxo-caixa','/orcamento','/medicoes']],
 ['Suprimentos',['/estoque','/compras','/contratos']],
 ['Obras',['/obras','/frentes','/planejamento','/rdo','/tarefas']],
 ['Pessoas & RH',['/rh/funcionarios','/rh/admissoes','/rh/remuneracao','/rh/ponto','/rh/folha','/rh/modelos']],
 ['Configurações',['/documentos','/importacao','/importacao/universal','/configuracoes']]
];
const icons:Record<string,LucideIcon>={...Object.fromEntries([...CLASSIC_NAVIGATION_GROUPS,...COMMAND_NAVIGATION_GROUPS].flatMap(group=>group.items).map(item=>[item.to,item.icon])),'/documentos':FileArchive,'/importacao':FileSpreadsheet,'/importacao/universal':Upload};
const place=(pathname:string)=>pathname.startsWith('/obras/')?{section:'Obras',label:'Detalhes da obra'}:{section:menu.find(([,paths])=>paths.includes(pathname))?.[0]||'',label:labels[pathname]||''};
const WorkDetail=React.lazy(()=>import('../../desktop/src/pages/WorkDetailPage'));
// As planilhas de cada tela abrem a importação já na área e na empresa corretas.
function ImportEntry({client}:{client:PremiumContractClient}){
 const [params]=useSearchParams(),area=params.get('area')||'';
 return Object.hasOwn(AREAS,area)?<PremiumUniversalImport client={client} initialArea={area} initialCompany={params.get('empresa')||''}/>:<PremiumRegistryImport client={client}/>;
}
// No celular o menu fica recolhido e mostra a tela atual; no computador continua na lateral.
function ModulesNav({onClose,permissions,restricted,workQuery}:{workQuery:string;restricted?:boolean;onClose:()=>void;permissions?:Record<string,string[]>}){
 const {pathname}=useLocation(),[open,setOpen]=React.useState(false),[search,setSearch]=React.useState(''),[closed,setClosed]=React.useState<string[]>([]),nav=React.useRef<HTMLElement>(null);
 React.useEffect(()=>{setOpen(false);setSearch('');window.scrollTo?.(0,0)},[pathname]);
 React.useEffect(()=>{nav.current?.querySelector('a.active')?.scrollIntoView?.({block:'nearest'})},[open]);
 const groups=menu.map(([group,paths])=>[group,paths.filter(path=>canOpenScreen(path,permissions,restricted)&&matchesNavigation(group+' '+labels[path],search))] as const).filter(([,paths])=>paths.length);
 return <aside className={'premium-modules sidebar command-sidebar'+(open?' is-open':'')} onKeyDown={event=>{if(event.key==='Escape')setOpen(false)}}>
  <div className="brand artisys-brand"><img src={artisysLogo} alt="ArtiSys"/><span className="artisys-edition">WEB</span>
   <button type="button" className="premium-menu-toggle" aria-expanded={open} aria-controls="premium-modules-nav" onClick={()=>setOpen(value=>!value)}><span>Menu</span> <strong>{place(pathname).label||'Escolher tela'}</strong>{open?<X size={20} aria-hidden="true"/>:<Menu size={20} aria-hidden="true"/>}</button></div>
  <div className="premium-menu-panel">
   <input className="nav-search" type="search" aria-label="Buscar página no menu" placeholder="Buscar página…" value={search} onChange={event=>setSearch(event.target.value)}/>
   <nav ref={nav} id="premium-modules-nav" aria-label="Módulos Web">{groups.map(([group,paths])=>{const expanded=!!search||!closed.includes(group);return <div className="nav-group" key={group} role="group" aria-label={group}>
    <button type="button" className="nav-group-toggle" aria-expanded={expanded} onClick={()=>setClosed(old=>old.includes(group)?old.filter(item=>item!==group):[...old,group])}><span>{group}</span><ChevronDown size={14} aria-hidden="true"/></button>
    {expanded&&paths.map(path=>{const Icon=icons[path];return <NavLink key={path} end to={path+workQuery} onClick={()=>setOpen(false)}>{Icon&&<Icon size={17} aria-hidden="true"/>}<span>{labels[path]}</span></NavLink>})}</div>})}
    {!groups.length&&<p role="status">Nenhuma página encontrada.</p>}</nav>
   <button type="button" className="premium-portal-link" onClick={onClose}><ArrowLeft size={16} aria-hidden="true"/>Voltar ao portal</button>
  </div>
 </aside>;
}
function Topbar(){
 const {section,label}=place(useLocation().pathname);
 return <header className="artisys-topbar premium-topbar"><div className="artisys-breadcrumb"><span>{section}</span><i>/</i><strong>{label}</strong></div><div className="artisys-topbar-status"><span className="artisys-sync-dot"/>Obra na Mão <b>Web</b></div></header>;
}
// Um erro numa tela não pode impedir a abertura das outras.
function ScreenBoundary({children}:{children:React.ReactNode}){return <ErrorBoundary key={useLocation().pathname}>{children}</ErrorBoundary>}
/** Listas viram cartões no celular: cada célula recebe o nome da sua coluna. Planilhas e tabelas com campos ficam como estão. */
export function labelTables(host:HTMLElement){
 const apply=()=>{for(const table of host.querySelectorAll('table:not([data-own-cards])')){
  const heads=[...table.querySelectorAll('thead tr')],names=[...(heads[0]?.children||[])].map(cell=>(cell.textContent||'').trim()),rows=[...table.querySelectorAll('tbody tr')];
  const simple=heads.length===1&&names.length>=4&&rows.length>0&&!table.querySelector('tbody :is(input,select,textarea)')&&rows.every(row=>row.children.length===names.length);
  if(!simple){if(table.hasAttribute('data-cards'))table.removeAttribute('data-cards');continue}
  if(!table.hasAttribute('data-cards'))table.setAttribute('data-cards','');
  for(const row of rows)[...row.children].forEach((cell,index)=>{if(cell.getAttribute('data-label')!==names[index])cell.setAttribute('data-label',names[index])});
 }};
 apply();const observer=new MutationObserver(apply);observer.observe(host,{childList:true,subtree:true,characterData:true});
 return()=>observer.disconnect();
}
// O CSS do Desktop usa a classe da rota para o acabamento de cada tela.
function ScreenFrame({children}:{children:React.ReactNode}){
 const host=React.useRef<HTMLDivElement>(null);React.useEffect(()=>host.current?labelTables(host.current):undefined,[]);
 return <div ref={host} className={'premium-content artisys-desktop-shell '+routeClassName(useLocation().pathname)}>{children}</div>;
}
function pickFile(options:{accept?:string}={}):Promise<File|null>{
 return new Promise(resolve=>{const input=document.createElement('input');input.type='file';input.style.display='none';document.body.append(input);
 if(options.accept)input.accept=options.accept;
 const done=(file:File|null)=>{input.remove();resolve(file)};
 input.addEventListener('change',()=>done(input.files?.[0]||null),{once:true});input.addEventListener('cancel',()=>done(null),{once:true});input.click()});
}
function workspaceBridge(client:PremiumContractClient,status:any,scopeKey:string){
 const base=createPremiumRendererBridge(client);
 const listeners=new Set<(event:any)=>void>();
 const notifyStock=(result:any)=>{for(const listener of listeners)listener(result?.obra_id?{obra_id:result.obra_id}:{});return result};
 const listAll=async(table:string,filters:Record<string,unknown>)=>{const result:any[]=[];for(let offset=0;offset<=5000;offset+=200){const rows=await client.list(table,{...filters,limit:200,offset});result.push(...rows);if(result.length>5000)throw Error('Consulta ultrapassou o limite do resumo.');if(rows.length<200)return result}throw Error('Consulta ultrapassou o limite do resumo.')};
 const importForWork=async(data:any,selected?:File)=>{const file=selected||await pickFile();if(!file)return null;const work=await client.get('obras',Number(data.obra_id));
  if(!work?.empresa_id)throw Error('Obra sem empresa vinculada.');
  const document={empresa_id:Number(work.empresa_id),obra_id:Number(work.id),titulo:String(data.title||data.titulo||file.name),categoria:String(data.categoria||'documento_obra'),...Object.fromEntries(['frente_id','rdo_id','medicao_id','contrato_id','pedido_compra_id'].filter(k=>data[k]).map(k=>[k,Number(data[k])]))};
  const saved:any=await client.uploadDocument({file:await toUpload(file),document});return saved?.document||saved;
 };
 const moduleState=(module:string)=>{if(!status.moduleStates||typeof status.moduleStates[module]!=='string')throw Error('Estado do módulo não homologado.');return status.moduleStates[module]};
 const downloadFile=async(path:string)=>{const match=/^server:\/\/file\/(\d+)$/.exec(path);const file=match?await client.get('arquivos',Number(match[1])):(await client.list('arquivos',{caminho:path,limit:1}))[0];if(!file)throw Error('Arquivo não localizado na empresa.');return downloadBytes(await client.downloadFile(file.id),file.nome_original||'documento',file.mime_type||'application/octet-stream')};
 const exportStock=async(payload:any)=>{const filters=payload.filters||{},result=await client.procurementStockExport(filters);
  const fields=filters.history===true?[['empresa_nome','Empresa'],['obra_nome','Obra'],['etapa_nome','Etapa'],['descricao','Material'],['unidade','Unidade'],['tipo','Tipo'],['quantidade','Quantidade'],['data','Data']]:[['empresa_nome','Empresa'],['obra_nome','Obra'],['etapa_nome','Etapa'],['descricao','Material'],['unidade','Unidade'],['entradas','Entradas'],['saidas','Saídas'],...(filters.frente_id?[['liquido_etapa','Líquido da etapa']]:[]),['saldo','Saldo físico da obra'],['custo_medio_centavos','Custo médio estimado (R$)'],['saldo_estimado_centavos','Saldo valorizado estimado (R$)']];
  const rows=result.rows.map((row:any)=>Object.fromEntries(fields.map(([key])=>[key,key.endsWith('_centavos')&&row[key]!=null?row[key]/100:row[key]??''])));
  return exportBrowserSpreadsheet({format:payload.format,filename:'estoque',columns:fields.map(([key,label])=>({key,label})),rows});
 };
 const template=async(area:string)=>{const config=(AREAS as Record<string,{fields:string[]}>)[area];if(!config)throw Error('Modelo não homologado.');return {path:downloadBytes('\ufeff'+config.fields.join(';')+'\r\n',area+'.csv','text/csv;charset=utf-8')}};
 const importAttachment=async(data:any)=>{const selected=await pickFile();if(!selected)return null;const item=await client.get('medicoes',Number(data.medicao_id));return importForWork({obra_id:item.obra_id,frente_id:item.frente_id,medicao_id:item.id,categoria:'medicao',title:'Medição '+(item.numero||item.id)},selected)};
 const rh=createRhAdapters(client,base,listAll,pickFile,scopeKey);
 const office=createOfficeAdapters(client,base,pickFile);
 return {...base,...rh,...(status.restricted?{teamAccess:status}:{}),folha:{...base.folha,...office.folha},ponto:{...base.ponto,...office.ponto},online:{...premiumPortal(scopeKey).online,...office.online},locais:{...base.locais,...office.locais},
  obras:{...base.obras,overview:(id:number)=>centralWorkOverview({get:(table:string,record:number)=>client.get(table,record),list:listAll},moduleState,id)},
  product:{getEdition:async()=>{if(!['empreiteira','construtora'].includes(status.edition))throw Error('Edição não homologada.');return {edition:status.edition}}},
  importadorUniversal:{template},
  operationalSheet:{exportFile:exportBrowserSpreadsheet,...office.sheets},
  medicoes:{...base.medicoes,importAttachment},
  contratos:{...base.contratos,create:(data:any)=>client.contractCreate({...data,expectedRevision:data.expectedRevision??data.revision,edition:status.edition}),
   addendum:async(data:any)=>client.contractAddendum({...data,expectedContractRevision:(await client.get('contratos_obra',Number(data.contrato_id)) as any).revision})},
  compras:{...base.compras,stockExport:exportStock,moveStock:async(data:any)=>notifyStock(await base.compras.moveStock(data)),receiveMaterial:async(data:any)=>notifyStock(await base.compras.receiveMaterial(data)),receiveMany:async(data:any)=>notifyStock(await client.request('POST','/api/v1/procurement/receive-many',{body:data})),onStockChanged:(listener:(event:any)=>void)=>{listeners.add(listener);return()=>listeners.delete(listener)}},
  storage:{state:async()=>({mode:'server',operationalMode:'web-premium'}),moduleState:async(module:string)=>{
  return {state:moduleState(module),batchEditing:status.writeEnabled!==false};
 }},documentos:{...base.documentos,...rh.admissionDocuments,importForWork,uploadForWork:async(data:any,file:File)=>{const head=new Uint8Array(await file.slice(0,5).arrayBuffer()),hex=[...head].map(value=>value.toString(16).padStart(2,'0')).join('');if(!/^(255044462d|89504e470d|ffd8ff)/.test(hex))throw Error('Escolha um arquivo PDF, PNG ou JPG válido.');return importForWork(data,file)},open:downloadFile,generate:rh.generateAdmission}};
}
// Installed only on the private Web renderer and only after the authoritative
// server reports operationalReady. Never overrides a real Electron preload.
export function PremiumWorkspace({client,onClose,scopeKey,initialPath=''}:{client:PremiumContractClient;onClose:()=>void;scopeKey:string;initialPath?:string}){
 const portal=React.useMemo(()=>premiumPortal(scopeKey),[scopeKey]);
 const [restricted,setRestricted]=React.useState(false);
 const [writeEnabled,setWriteEnabled]=React.useState(true),current=React.useRef<any>(null);
 const [ready,setReady]=React.useState(false),[error,setError]=React.useState('');
 React.useEffect(()=>{
  let active=true,installed:any;const win=window as any;
  client.status().then(status=>{
   if(!active)return;
   if(status.authorized!==true||status.pilotEnabled!==true||status.pilotReadAllowed!==true||status.operationalReady!==true)throw Error('A operação integral ainda não foi autorizada.');
   if(win.fluxoDre)throw Error('O renderer local está ativo; não é permitido trocar a fonte operacional.');
   if(status.restricted){
     const selected=Number(new URLSearchParams(location.search).get('obra'));
     const work=status.works.find((w:any)=>w.id===selected)??(status.works.length===1?status.works[0]:null);
     status.selected=work?.id??0;
     if(selected&&!work){
       const url=new URL(location.href);
       url.searchParams.set('obra',String(status.works[0].id));
       location.replace(url.href);return;
     }
     client.selectWork(status.selected,status);
     if(work)status.permissions=work.permissions;
   }
   current.current=status;installed=workspaceBridge(client,status,status.restricted?JSON.stringify([status.scopeKey,status.selected]):scopeKey);Object.defineProperty(win,'fluxoDre',{value:installed,configurable:true});
   setRestricted(status.restricted===true);setWriteEnabled(status.writeEnabled!==false);setReady(true);
  }).catch(e=>{if(active)setError(e.message)});
  return()=>{active=false;if(installed&&win.fluxoDre===installed)delete win.fluxoDre};
 },[client,scopeKey]);
 React.useEffect(()=>{
  if(!ready||!restricted)return;
  let alive=true,busy=false;
  const refresh=async()=>{
   if(busy||!alive)return;
   busy=true;
   try{
    const next=await client.status();
    if(!alive)return;
    if(next.scopeKey===current.current.scopeKey&&next.writeEnabled===current.current.writeEnabled&&next.pilotReadAllowed)return;
    setReady(false);
    location.reload();
   }catch{
    if(!alive)return;
    setReady(false);
    for(const work of current.current.works){
      if(!work.projectId||work.projectId===scopeKey)continue;
      const other=await new PremiumContractClient(work.projectId).status().catch(()=>null);
      if(other?.pilotReadAllowed){location.replace('./premium.html?project='+encodeURIComponent(work.projectId));return}
    }
    onClose();
   }finally{busy=false}
  };
  const timer=setInterval(refresh,15000);
  window.addEventListener('premium:check-access',refresh);
  window.addEventListener('focus',refresh);
  return ()=>{alive=false;clearInterval(timer);window.removeEventListener('premium:check-access',refresh);window.removeEventListener('focus',refresh)};
 },[ready,restricted,client,onClose,scopeKey]);
 if(error)return <section><p role="alert">{error}</p><button onClick={onClose}>Voltar</button></section>;
 if(!ready)return <p role="status" className="premium-boot">Abrindo o sistema…</p>;
 const permissions=current.current?.permissions,wanted=Object.hasOwn(labels,initialPath)?initialPath:'/';
 const start=canOpenScreen(wanted,permissions,restricted)?wanted:menu.flatMap(([,paths])=>paths).find(path=>canOpenScreen(path,permissions,restricted))||'/configuracoes';
 if(restricted&&start==='/configuracoes')return <section><p>Não há telas liberadas para esta obra.</p><button onClick={onClose}>Voltar</button></section>;
 const workQuery=restricted&&current.current.selected?"?obra="+current.current.selected:"";
 return <div className="premium-full-workspace"><MemoryRouter initialEntries={[start+workQuery]}><WorkContextProvider persistKey={null}><div className="premium-layout"><ModulesNav workQuery={workQuery} restricted={restricted} onClose={onClose} permissions={permissions}/><div className="premium-main">{restricted&&<aside className="premium-readonly">Valores das suas obras <select aria-label="Obra da equipe" value={current.current.selected} onChange={e=>{const url=new URL(location.href);url.searchParams.set('obra',e.target.value);location.assign(url.href)}}>
 {current.current.works.length>1&&<option value="0">Todas as obras permitidas</option>}
 {current.current.works.map((w:any)=><option key={w.id} value={w.id}>{w.name}</option>)}</select></aside>}<Topbar/><ScreenFrame>{!writeEnabled&&<p role="status" className="premium-readonly">A web está liberada só para consulta. {restricted?'A equipe tem acesso somente para consulta.':current.current?.principal===false?'O administrador principal da empresa pode liberar a edição.':'Para alterar dados por aqui, abra Configurações e libere a edição.'}</p>}<WorkContextBar/><ScreenBoundary><React.Suspense fallback={<p role="status">Carregando módulo…</p>}><Routes>{screens.filter(screen=>!restricted||canOpenScreen(screen.path,permissions,true)).map(screen=><Route key={screen.path} path={screen.path} element={<screen.page/>}/>)}{(!restricted||canOpenScreen("/rh/ponto",permissions,true))&&<Route path="/rh/ponto" element={<PremiumTimePage client={client}/>}/>}<Route path="/rh" element={<Navigate to="/rh/funcionarios" replace/>}/>{(!restricted||canOpenScreen("/obras",permissions,true))&&<Route path="/obras/:id" element={<WorkDetail/>}/>}{(!restricted||canOpenScreen("/documentos",permissions,true))&&<Route path="/documentos" element={<PremiumDocuments client={client}/>}/>}{!restricted&&<><Route path="/configuracoes" element={<PremiumSettingsPage client={client} portal={portal} onEditingOpened={()=>{if(current.current)current.current.writeEnabled=true;setWriteEnabled(true)}}/>}/><Route path="/importacao" element={<ImportEntry client={client}/>}/><Route path="/importacao/universal" element={<PremiumUniversalImport client={client}/>}/></>}<Route path="*" element={<Navigate to={restricted?start:"/tarefas"} replace/>}/></Routes></React.Suspense></ScreenBoundary></ScreenFrame></div></div></WorkContextProvider></MemoryRouter></div>
}
