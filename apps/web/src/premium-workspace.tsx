import * as React from 'react';
import {MemoryRouter,NavLink,Routes,Route,Navigate,useLocation,useSearchParams} from 'react-router-dom';
import {WorkContextProvider} from '../../desktop/src/hooks/useWorkContext';
import {WorkContextBar} from '../../desktop/src/components/WorkContextBar';
import {ErrorBoundary} from '../../desktop/src/components/ErrorBoundary';
import type {PremiumContractClient} from './premium-contract-client';
import {createPremiumRendererBridge} from './premium-renderer-bridge';
import {PremiumDocuments} from './premium-documents';
import {PremiumRegistryImport} from './premium-registry-import';
import {PremiumUniversalImport} from './premium-universal-import';
import {createRhAdapters} from './premium-rh-adapters';
import {premiumPortal} from './premium-portal';
import {PremiumSettingsPage} from './premium-settings-page';
import {routeClassName} from '../../desktop/src/routes/registry';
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
import './premium-workspace.css';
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
const menu:[string,string[]][]=[
 ['Geral',['/','/tarefas','/documentos']],
 ['Obras',['/obras','/orcamento','/planejamento','/frentes','/rdo','/medicoes','/contratos','/estoque','/compras']],
 ['Financeiro',['/financeiro','/financeiro/bancos','/financeiro/fluxo-caixa','/dre']],
 ['RH',['/rh/funcionarios','/rh/admissoes','/rh/remuneracao','/rh/modelos','/rh/ponto','/rh/folha']],
 ['Sistema',['/importacao','/importacao/universal','/configuracoes']]
];
const WorkDetail=React.lazy(()=>import('../../desktop/src/pages/WorkDetailPage'));
// As planilhas de cada tela abrem a importação já na área e na empresa corretas.
function ImportEntry({client}:{client:PremiumContractClient}){
 const [params]=useSearchParams(),area=params.get('area')||'';
 return Object.hasOwn(AREAS,area)?<PremiumUniversalImport client={client} initialArea={area} initialCompany={params.get('empresa')||''}/>:<PremiumRegistryImport client={client}/>;
}
// Um erro numa tela não pode impedir a abertura das outras.
function ScreenBoundary({children}:{children:React.ReactNode}){return <ErrorBoundary key={useLocation().pathname}>{children}</ErrorBoundary>}
// O CSS do Desktop usa a classe da rota para o acabamento de cada tela.
function ScreenFrame({children}:{children:React.ReactNode}){
 return <div className={'premium-content artisys-desktop-shell '+routeClassName(useLocation().pathname)}>{children}</div>;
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
  return client.uploadDocument({file:await toUpload(file),document});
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
 return {...base,...rh,folha:{...base.folha,...office.folha},ponto:{...base.ponto,...office.ponto},online:{...premiumPortal(scopeKey).online,...office.online},locais:{...base.locais,...office.locais},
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
 }},documentos:{...base.documentos,...rh.admissionDocuments,importForWork,open:downloadFile,generate:rh.generateAdmission}};
}
// Installed only on the private Web renderer and only after the authoritative
// server reports operationalReady. Never overrides a real Electron preload.
export function PremiumWorkspace({client,onClose,scopeKey}:{client:PremiumContractClient;onClose:()=>void;scopeKey:string}){
 const portal=React.useMemo(()=>premiumPortal(scopeKey),[scopeKey]);
 const [writeEnabled,setWriteEnabled]=React.useState(true);
 const [ready,setReady]=React.useState(false),[error,setError]=React.useState('');
 React.useEffect(()=>{
  let active=true,installed:any;const win=window as any;
  client.status().then(status=>{
   if(!active)return;
   if(status.authorized!==true||status.pilotEnabled!==true||status.pilotReadAllowed!==true||status.operationalReady!==true)throw Error('A operação integral ainda não foi autorizada.');
   if(win.fluxoDre)throw Error('O renderer local está ativo; não é permitido trocar a fonte operacional.');
   installed=workspaceBridge(client,status,scopeKey);Object.defineProperty(win,'fluxoDre',{value:installed,configurable:true});
   setWriteEnabled(status.writeEnabled!==false);setReady(true);
  }).catch(e=>{if(active)setError(e.message)});
  return()=>{active=false;if(installed&&win.fluxoDre===installed)delete win.fluxoDre};
 },[client,scopeKey]);
 if(error)return <section><p role="alert">{error}</p><button onClick={onClose}>Voltar</button></section>;
 if(!ready)return <p role="status">Validando ambiente operacional…</p>;
 return <div className="premium-full-workspace"><MemoryRouter initialEntries={['/tarefas']}><WorkContextProvider persistKey={null}><header><h1>Obra na Mão Web</h1><button type="button" onClick={onClose}>Voltar ao portal</button></header><div className="premium-layout"><nav aria-label="Módulos Web">{menu.map(([group,paths])=><div key={group} role="group" aria-label={group}><span>{group}</span>{paths.map(path=><NavLink key={path} end to={path}>{labels[path]}</NavLink>)}</div>)}</nav><ScreenFrame>{!writeEnabled&&<p role="status" className="premium-readonly">A web está liberada só para consulta. Para alterar dados, use o Desktop ou libere a edição na web em Configurações, no computador principal.</p>}<WorkContextBar/><ScreenBoundary><React.Suspense fallback={<p role="status">Carregando módulo…</p>}><Routes>{screens.map(screen=><Route key={screen.path} path={screen.path} element={<screen.page/>}/>)}<Route path="/rh/ponto" element={<PremiumTimePage client={client}/>}/><Route path="/rh" element={<Navigate to="/rh/funcionarios" replace/>}/><Route path="/obras/:id" element={<WorkDetail/>}/><Route path="/documentos" element={<PremiumDocuments client={client}/>}/><Route path="/configuracoes" element={<PremiumSettingsPage client={client} portal={portal}/>}/><Route path="/importacao" element={<ImportEntry client={client}/>}/><Route path="/importacao/universal" element={<PremiumUniversalImport client={client}/>}/><Route path="*" element={<Navigate to="/tarefas" replace/>}/></Routes></React.Suspense></ScreenBoundary></ScreenFrame></div></WorkContextProvider></MemoryRouter></div>
}
