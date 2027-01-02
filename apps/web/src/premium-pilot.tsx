import {canOpenScreen} from './premium-access';
import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {PremiumContractClient} from './premium-contract-client';
import {premiumPortal} from './premium-portal';
import './premium-pilot.css';
const shortcuts=[['/','Painel'],['/obras','Obras'],['/medicoes','Medições'],['/estoque','Estoque'],['/compras','Compras'],['/financeiro','Contas'],['/dre','DRE'],['/rh/funcionarios','Funcionários'],['/rh/ponto','Ponto'],['/rh/folha','Folha']] as const;
const defaultFactory=(id:string)=>new PremiumContractClient(id);
export function PremiumPilot({projectId,clientFactory=defaultFactory,onReady}:{projectId:string;onReady?:(ready:boolean)=>void;clientFactory?:(id:string)=>PremiumContractClient}){
  const [access,setAccess]=React.useState<any>(null);
  const [ready,setReady]=React.useState(false),[startFrom,setStartFrom]=React.useState<''|'desktop'|'web'>(''),[edition,setEdition]=React.useState(''),[busy,setBusy]=React.useState(false),[error,setError]=React.useState('');
  const transport=React.useMemo(()=>clientFactory(projectId),[projectId,clientFactory]);
  React.useEffect(()=>{
    const controller=new AbortController();
    setReady(false);setStartFrom('');
    transport.status(controller.signal).then(status=>{
      if(controller.signal.aborted)return;
      setAccess(status);
      onReady?.(status.authorized===true&&status.pilotEnabled===true&&status.pilotReadAllowed===true&&status.operationalReady===true);
      if(status.authorized!==true||status.pilotEnabled!==true||status.pilotReadAllowed!==true)return;
      if(status.operationalReady===true)setReady(true);else setStartFrom(status.startFrom==='web'?'web':'desktop');
    }).catch(()=>{});
    return()=>controller.abort();
  },[transport,onReady]);
  const link=(path?:string)=>'./premium.html?project='+encodeURIComponent(projectId)+(path?'&tela='+encodeURIComponent(path):'');
  async function start(event:React.FormEvent){
    event.preventDefault();if(busy)return;setBusy(true);setError('');
    try{await premiumPortal(projectId).start(edition);location.assign(link())}
    catch(cause){setError((cause as Error).message);setBusy(false)}
  }
  // Liberada na licença, mas ainda sem dados na web.
  if(startFrom)return <section className="premium-pilot" aria-label="Web premium"><h2>Obra na Mão Web</h2>
    {startFrom==='desktop'?<p>Sua versão web está liberada. No computador onde estão os dados, abra o Obra na Mão, entre em Configurações e escolha “Levar os dados para a web”.</p>
     :<form onSubmit={start}><p>Sua versão web está liberada. Já tem dados no Obra na Mão Desktop? Vincule o computador antes de começar. Se vai usar só a web, escolha como sua empresa trabalha:</p>
      <label className="field"><span>Tipo de empresa</span><select required value={edition} disabled={busy} onChange={event=>setEdition(event.target.value)}><option value="">Selecione</option><option value="construtora">Construtora</option><option value="empreiteira">Empreiteira</option></select></label>
      <button type="submit" disabled={busy||!edition}>{busy?'Preparando…':'Começar pela web'}</button></form>}
    {error&&<p role="alert">{error}</p>}</section>;
  if(!ready)return null;
  return <section className="premium-pilot" aria-label="Sistema">
    <a className="premium-pilot-open" href={link()}>Abrir o sistema</a>
    <nav className="premium-pilot-shortcuts" aria-label="Ir direto para">{shortcuts.filter(([path])=>!access?.restricted||canOpenScreen(path,access.permissions,true)).map(([path,label])=><a key={path} href={link(path)}>{label}</a>)}</nav>
  </section>;
}
let root:ReturnType<typeof createRoot>|undefined,host:HTMLElement|undefined;
export function unmountPremiumPilot(){root?.unmount();root=undefined;host=undefined}
export function mountPremiumPilot(target:HTMLElement,projectId:string,onReady?:(ready:boolean)=>void){
  if(!target.isConnected)return;
  if(host!==target){unmountPremiumPilot();host=target;root=createRoot(target)}
  root?.render(<PremiumPilot key={projectId} projectId={projectId} onReady={onReady}/>);
}
