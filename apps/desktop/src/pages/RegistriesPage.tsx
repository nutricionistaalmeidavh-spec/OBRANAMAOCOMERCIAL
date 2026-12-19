import { RegistryTable } from '../components/RegistryTable'
import { RegistryFields, type RegistryKind } from '../components/RegistryFields'
import { Edit3, Plus, Trash2 } from 'lucide-react'
import { FormEvent, useState } from 'react'
import { Button, Card, Confirm, Empty, FormActions, Loading, Modal, PageHeader, Segmented, Status } from '../components/ui'
import { Link } from 'react-router-dom'
import { useAsync } from '../hooks/useAsync'

const configs:any={
  empresas:{title:'Empresa',api:()=>window.fluxoDre.empresas},
  clientes:{title:'Cliente',api:()=>window.fluxoDre.clientes},
  fornecedores:{title:'Fornecedor',api:()=>window.fluxoDre.fornecedores}
}

export default function RegistriesPage(){
 const [tab,setTab]=useState('empresas'),[form,setForm]=useState<any>(null),[remove,setRemove]=useState<any>(null),[version,setVersion]=useState(0),cfg=configs[tab]
 const data=useAsync<any[]>(()=>cfg.api().list(),[tab,version])
 const submit=async(e:FormEvent)=>{e.preventDefault();await cfg.api().save({...form,status:form.status||'ativa'});setForm(null);setVersion(x=>x+1)}
 return <>
  <PageHeader title="Empresas e parceiros" description="Cadastros-base usados por obras, contas e documentos." actions={<Button icon={<Plus size={16}/>} onClick={()=>setForm({status:'ativa'})}>Novo {cfg.title.toLowerCase()}</Button>}/>
  <div className="toolbar"><Segmented value={tab} onChange={setTab} options={[{value:'empresas',label:'Empresas'},{value:'clientes',label:'Clientes'},{value:'fornecedores',label:'Fornecedores'}]}/></div>
  <Card>{data.loading?<Loading/>:data.data?.length?<RegistryTable rows={data.data} company={tab==='empresas'} renderStatus={value=><Status value={value}/>} renderActions={x=><div className="row-actions"><button className="icon-button" onClick={()=>setForm(x)}><Edit3 size={15}/></button><button className="icon-button" onClick={()=>setRemove(x)}><Trash2 size={15}/></button></div>}/>:<Empty title={`Nenhum ${cfg.title.toLowerCase()} cadastrado`}/>}</Card>
  <Modal open={!!form} title={`${form?.id?'Editar':'Novo'} ${cfg.title.toLowerCase()}`} onClose={()=>setForm(null)}><form onSubmit={submit}><div className="modal-body form-grid"><RegistryFields kind={tab as RegistryKind} value={form||{}} onChange={setForm}/>{tab==='empresas'&&<p style={{gridColumn:'1 / -1'}}>Escolha os documentos e benefícios em <Link to="/rh/ponto" onClick={()=>setForm(null)}>Folhas de ponto</Link>. A seleção fica salva para os próximos meses.</p>}</div><FormActions onCancel={()=>setForm(null)}/></form></Modal>
  <Confirm open={!!remove} title={`Excluir ${cfg.title.toLowerCase()}`} description="O cadastro será removido logicamente e os vínculos existentes serão preservados quando aplicável." danger onCancel={()=>setRemove(null)} onConfirm={async()=>{await cfg.api().remove(remove.id,remove.revision);setRemove(null);setVersion(x=>x+1)}}/>
 </>
}
