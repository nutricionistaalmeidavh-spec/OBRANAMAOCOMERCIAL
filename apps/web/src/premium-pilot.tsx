import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {RegistryTable} from '../../desktop/src/components/RegistryTable';
import {RegistryFields} from '../../desktop/src/components/RegistryFields';
import {PremiumContractClient} from './premium-contract-client';
import {createPremiumRendererBridge} from './premium-renderer-bridge';
import './premium-pilot.css';
const tabs=[['empresas','Empresas'],['clientes','Clientes'],['fornecedores','Fornecedores']] as const;
type Tab=typeof tabs[number][0];
type Row=React.ComponentProps<typeof RegistryTable>['rows'][number]&{revision?:number;empresa_id?:number;[key:string]:unknown};
const PremiumWorkspace=React.lazy(()=>import('./premium-workspace').then(module=>({default:module.PremiumWorkspace})));
const defaultFactory=(id:string)=>new PremiumContractClient(id);
export function PremiumPilot({projectId,clientFactory=defaultFactory}:{projectId:string;clientFactory?:(id:string)=>PremiumContractClient}){
  const [workspace,setWorkspace]=React.useState(false);
  const [tab,setTab]=React.useState<Tab>('empresas'),[page,setPage]=React.useState(0),[open,setOpen]=React.useState(false);
  const [rows,setRows]=React.useState<Row[]>([]),[error,setError]=React.useState(''),[loading,setLoading]=React.useState(false),[refresh,setRefresh]=React.useState(0);
  const [access,setAccess]=React.useState(false),[writeAllowed,setWriteAllowed]=React.useState(false),[form,setForm]=React.useState<Record<string,unknown>|null>(null),[companies,setCompanies]=React.useState<Row[]>([]),[busy,setBusy]=React.useState(false),[deleteRow,setDeleteRow]=React.useState<Row|null>(null);
  const transport=React.useMemo(()=>clientFactory(projectId),[projectId,clientFactory]),bridge=React.useMemo(()=>createPremiumRendererBridge(transport),[transport]);
  React.useEffect(()=>{
    const controller=new AbortController();
    setAccess(false);setWriteAllowed(false);setWorkspace(false);setOpen(false);setRows([]);setForm(null);setDeleteRow(null);
    transport.status(controller.signal).then(status=>{
      if(!controller.signal.aborted){
        const authorized=status.authorized===true&&status.pilotEnabled===true&&status.pilotReadAllowed===true;
        setAccess(authorized);setWriteAllowed(authorized&&status.operationalReady===true);
      }
    }).catch(()=>{});
    return()=>controller.abort();
  },[transport]);
  React.useEffect(()=>{
    if(!open||!access)return;
    const controller=new AbortController();
    setRows([]);setError('');setLoading(true);
    bridge[tab].list({limit:50,offset:page*50}).then(result=>{
      if(!controller.signal.aborted){if(!Array.isArray(result))throw Error('Resposta inválida');setRows(result as Row[])}
    }).catch(cause=>{if(!controller.signal.aborted)setError(String(cause.message||cause))}).finally(()=>{if(!controller.signal.aborted)setLoading(false)});
    return()=>controller.abort();
  },[open,access,tab,page,bridge,refresh]);
  async function edit(row?:Row){
    if(!writeAllowed)return;
    setError('');
    try{if(tab!=='empresas')setCompanies(await bridge.empresas.list() as Row[]);setForm(row?{...row}:tab==='empresas'?{status:'ativa'}:{})}
    catch(cause){setError((cause as Error).message)}
  }
  async function save(event:React.FormEvent){
    event.preventDefault();if(!form||!writeAllowed||busy)return;setBusy(true);setError('');
    try{
      if(tab!=='empresas'&&!Number(form.empresa_id))throw Error('Selecione a empresa.');
      await bridge[tab].save(form);setForm(null);setRefresh(value=>value+1);
    }catch(cause){setError((cause as Error).message)}finally{setBusy(false)}
  }
  async function remove(){
    if(!deleteRow||!writeAllowed||busy)return;setBusy(true);setError('');
    try{await bridge[tab].remove(Number(deleteRow.id),deleteRow.revision);setDeleteRow(null);setRefresh(value=>value+1)}
    catch(cause){setError((cause as Error).message)}finally{setBusy(false)}
  }
  if(!access)return null;
  if(writeAllowed&&workspace)return <React.Suspense fallback={<p>Carregando módulos…</p>}><PremiumWorkspace client={transport} onClose={()=>setWorkspace(false)}/></React.Suspense>;
  return <section className="premium-pilot" aria-label="Web premium">
    <div className="premium-pilot-heading"><div><h2>Obra na Mão Web</h2>{writeAllowed&&<button type="button" onClick={()=>setWorkspace(true)}>Abrir módulos Web</button>}<p>{writeAllowed?'Ambiente operacional autorizado.':'Piloto somente leitura. Seus dados locais continuam inalterados.'}</p></div><button type="button" disabled={busy} onClick={()=>{setOpen(value=>!value);setForm(null);setDeleteRow(null)}}>{open?'Fechar consulta':'Consultar cadastros'}</button></div>
    {open&&<><div className="premium-pilot-tabs">{tabs.map(([value,label])=><button key={value} aria-pressed={tab===value} type="button" disabled={busy} onClick={()=>{setRows([]);setPage(0);setTab(value);setForm(null);setDeleteRow(null)}}>{label}</button>)}{writeAllowed&&<button type="button" disabled={busy} onClick={()=>void edit()}>Novo cadastro</button>}</div>
    {error&&<p role="alert">{error}</p>}
    {loading?<p role="status">Carregando cadastros…</p>:rows.length?<RegistryTable rows={rows} company={tab==='empresas'} renderActions={writeAllowed?row=><div className="premium-pilot-tabs"><button type="button" disabled={busy} onClick={()=>void edit(row as Row)}>Editar</button><button type="button" disabled={busy} onClick={()=>setDeleteRow(row as Row)}>Excluir</button></div>:undefined}/>:!error&&<p>Nenhum cadastro nesta página do ambiente piloto.</p>}
    {writeAllowed&&form&&<form className="premium-registry-form" onSubmit={save}><h3>{form.id?'Editar cadastro':'Novo cadastro'}</h3>{tab!=='empresas'&&<label className="field"><span>Empresa *</span><select required value={String(form.empresa_id??'')} onChange={event=>setForm({...form,empresa_id:Number(event.target.value)})}><option value="">Selecione</option>{companies.map(company=><option key={company.id} value={company.id}>{company.nome_fantasia||company.razao_social}</option>)}</select></label>}<RegistryFields kind={tab} value={form} onChange={setForm}/><div className="premium-pilot-tabs"><button type="submit" disabled={busy}>{busy?'Salvando…':'Salvar'}</button><button type="button" disabled={busy} onClick={()=>setForm(null)}>Cancelar</button></div></form>}
    {writeAllowed&&deleteRow&&<div role="alertdialog" aria-label="Confirmar exclusão"><p>Excluir o cadastro selecionado?</p><button type="button" disabled={busy} onClick={()=>void remove()}>Confirmar exclusão</button><button type="button" disabled={busy} onClick={()=>setDeleteRow(null)}>Cancelar</button></div>}
    <div className="premium-pilot-tabs"><button type="button" disabled={page===0||loading||busy} onClick={()=>setPage(value=>value-1)}>Anterior</button><button type="button" disabled={rows.length<50||loading||busy} onClick={()=>setPage(value=>value+1)}>Próxima</button></div></>}
  </section>;
}
let root:ReturnType<typeof createRoot>|undefined,host:HTMLElement|undefined;
export function unmountPremiumPilot(){root?.unmount();root=undefined;host=undefined}
export function mountPremiumPilot(target:HTMLElement,projectId:string){
  if(!target.isConnected)return;
  if(host!==target){unmountPremiumPilot();host=target;root=createRoot(target)}
  root?.render(<PremiumPilot key={projectId} projectId={projectId}/>);
}
