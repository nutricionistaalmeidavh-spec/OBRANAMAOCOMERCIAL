import * as React from 'react';
import {MemoryRouter,NavLink,Routes,Route,Navigate} from 'react-router-dom';
import {WorkContextProvider} from '../../desktop/src/hooks/useWorkContext';
import {WorkContextBar} from '../../desktop/src/components/WorkContextBar';
import {ErrorBoundary} from '../../desktop/src/components/ErrorBoundary';
import type {PremiumContractClient} from './premium-contract-client';
import {createPremiumRendererBridge} from './premium-renderer-bridge';
import {PremiumDocuments} from './premium-documents';
import {PremiumRegistryImport} from './premium-registry-import';
import {toUpload} from './premium-browser-files';
import '../../desktop/src/styles/index.css';
import '../../desktop/src/styles/enhancements.css';
import '../../desktop/src/modules/command-center/command-center.css';
import './premium-workspace.css';
const screens=[
 {path:'/tarefas',label:'Tarefas',page:React.lazy(()=>import('../../desktop/src/pages/TasksPage'))},
 {path:'/financeiro',label:'Contas',page:React.lazy(()=>import('../../desktop/src/modules/command-center/FinancePage'))},
 {path:'/dre',label:'DRE',page:React.lazy(()=>import('../../desktop/src/modules/command-center/DrePage'))},
 {path:'/financeiro/bancos',label:'Contas bancárias',page:React.lazy(()=>import('../../desktop/src/pages/BankAccountsPage'))},
 {path:'/financeiro/fluxo-caixa',label:'Fluxo de caixa',page:React.lazy(()=>import('../../desktop/src/pages/CashFlowPage'))},
 {path:'/contratos',label:'Contratos',page:React.lazy(()=>import('../../desktop/src/pages/ContractsPage'))}
];
function pickFile():Promise<File|null>{
 return new Promise(resolve=>{const input=document.createElement('input');input.type='file';input.style.display='none';document.body.append(input);
 const done=(file:File|null)=>{input.remove();resolve(file)};
 input.addEventListener('change',()=>done(input.files?.[0]||null),{once:true});input.addEventListener('cancel',()=>done(null),{once:true});input.click()});
}
function workspaceBridge(client:PremiumContractClient,status:any){
 const base=createPremiumRendererBridge(client);
 const importForWork=async(data:any)=>{const file=await pickFile();if(!file)return null;const work=await client.get('obras',Number(data.obra_id));
  if(!work?.empresa_id)throw Error('Obra sem empresa vinculada.');
  const document={empresa_id:Number(work.empresa_id),obra_id:Number(work.id),titulo:String(data.title||data.titulo||file.name),categoria:String(data.categoria||'documento_obra'),...Object.fromEntries(['frente_id','rdo_id','medicao_id','contrato_id','pedido_compra_id'].filter(k=>data[k]).map(k=>[k,Number(data[k])]))};
  return client.uploadDocument({file:await toUpload(file),document});
 };
 return {...base,storage:{state:async()=>({mode:'server',operationalMode:'web-premium'}),moduleState:async(module:string)=>{
  if(!status.moduleStates||typeof status.moduleStates[module]!=='string')throw Error('Estado do módulo não homologado.');
  return {state:status.moduleStates[module]};
 }},documentos:{...base.documentos,importForWork},conflicts:{onRevisionConflict:()=>()=>{}}};
}
// Installed only on the private Web renderer and only after the authoritative
// server reports operationalReady. Never overrides a real Electron preload.
export function PremiumWorkspace({client,onClose}:{client:PremiumContractClient;onClose:()=>void}){
 const [ready,setReady]=React.useState(false),[error,setError]=React.useState('');
 React.useEffect(()=>{
  let active=true,installed:any;const win=window as any;
  client.status().then(status=>{
   if(!active)return;
   if(status.authorized!==true||status.pilotEnabled!==true||status.pilotReadAllowed!==true||status.operationalReady!==true)throw Error('A operação integral ainda não foi autorizada.');
   if(win.fluxoDre)throw Error('O renderer local está ativo; não é permitido trocar a fonte operacional.');
   installed=workspaceBridge(client,status);Object.defineProperty(win,'fluxoDre',{value:installed,configurable:true});
   setReady(true);
  }).catch(e=>{if(active)setError(e.message)});
  return()=>{active=false;if(installed&&win.fluxoDre===installed)delete win.fluxoDre};
 },[client]);
 if(error)return <section><p role="alert">{error}</p><button onClick={onClose}>Voltar</button></section>;
 if(!ready)return <p role="status">Validando ambiente operacional…</p>;
 return <div className="premium-full-workspace"><MemoryRouter initialEntries={['/tarefas']}><WorkContextProvider persistKey={null}><header><h1>Obra na Mão Web</h1><button type="button" onClick={onClose}>Voltar ao portal</button></header><nav aria-label="Módulos Web">{screens.map(screen=><NavLink key={screen.path} end to={screen.path}>{screen.label}</NavLink>)}<NavLink to="/documentos">Documentos</NavLink><NavLink to="/importacao">Importar cadastros</NavLink></nav><WorkContextBar/><ErrorBoundary><React.Suspense fallback={<p role="status">Carregando módulo…</p>}><Routes>{screens.map(screen=><Route key={screen.path} path={screen.path} element={<screen.page/>}/>)}<Route path="/documentos" element={<PremiumDocuments client={client}/>}/><Route path="/importacao" element={<PremiumRegistryImport client={client}/>}/><Route path="*" element={<Navigate to="/tarefas" replace/>}/></Routes></React.Suspense></ErrorBoundary></WorkContextProvider></MemoryRouter></div>
}
