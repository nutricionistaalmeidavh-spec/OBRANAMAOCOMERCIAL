import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {RegistryTable} from '../../desktop/src/components/RegistryTable';
import {PremiumContractClient} from './premium-contract-client';
import {createPremiumRendererBridge} from './premium-renderer-bridge';
import './premium-pilot.css';
const tabs=[['empresas','Empresas'],['clientes','Clientes'],['fornecedores','Fornecedores']] as const;
type Tab=typeof tabs[number][0];
function PremiumPilot({projectId}:{projectId:string}){
  const [tab,setTab]=React.useState<Tab>('empresas'),[page,setPage]=React.useState(0),[open,setOpen]=React.useState(false);
  const [rows,setRows]=React.useState<React.ComponentProps<typeof RegistryTable>['rows']>([]),[error,setError]=React.useState(''),[loading,setLoading]=React.useState(false);
  const [access,setAccess]=React.useState(false),transport=React.useMemo(()=>new PremiumContractClient(projectId),[projectId]);
  const bridge=React.useMemo(()=>createPremiumRendererBridge(transport),[transport]);
  React.useEffect(()=>{
    const controller=new AbortController();
    setAccess(false);setOpen(false);setRows([]);
    transport.status(controller.signal).then(status=>{
      if(!controller.signal.aborted)setAccess(status.authorized===true&&status.pilotEnabled===true&&status.pilotReadAllowed===true);
    }).catch(()=>{});
    return()=>controller.abort();
  },[transport]);
  React.useEffect(()=>{
    if(!open||!access)return;
    const controller=new AbortController();
    setRows([]);setError('');setLoading(true);
    bridge[tab].list({limit:50,offset:page*50}).then(result=>{
      if(!controller.signal.aborted){if(!Array.isArray(result))throw Error('Resposta inválida');setRows(result)}
    }).catch(cause=>{if(!controller.signal.aborted)setError(String(cause.message||cause))}).finally(()=>{if(!controller.signal.aborted)setLoading(false)});
    return()=>controller.abort();
  },[open,access,tab,page,bridge]);
  if(!access)return null;
  return <section className="premium-pilot" aria-label="Web premium"><div className="premium-pilot-heading"><div><h2>Obra na Mão Web</h2><p>Piloto somente leitura. Seus dados locais continuam inalterados.</p></div><button type="button" onClick={()=>setOpen(value=>!value)}>{open?'Fechar consulta':'Consultar cadastros'}</button></div>{open&&<><div className="premium-pilot-tabs">{tabs.map(([value,label])=><button key={value} aria-pressed={tab===value} type="button" onClick={()=>{setRows([]);setPage(0);setTab(value)}}>{label}</button>)}</div>{error?<p role="alert">{error}</p>:loading?<p role="status">Carregando cadastros…</p>:rows.length?<RegistryTable rows={rows} company={tab==='empresas'}/>:<p>Nenhum cadastro nesta página do ambiente piloto.</p>}<div className="premium-pilot-tabs"><button type="button" disabled={page===0||loading} onClick={()=>setPage(value=>value-1)}>Anterior</button><button type="button" disabled={rows.length<50||loading} onClick={()=>setPage(value=>value+1)}>Próxima</button></div></>}</section>;
}
let root:ReturnType<typeof createRoot>|undefined,host:HTMLElement|undefined;
export function unmountPremiumPilot(){root?.unmount();root=undefined;host=undefined}
export function mountPremiumPilot(target:HTMLElement,projectId:string){
  if(!target.isConnected)return;
  if(host!==target){unmountPremiumPilot();host=target;root=createRoot(target)}
  root?.render(<PremiumPilot key={projectId} projectId={projectId}/>);
}
