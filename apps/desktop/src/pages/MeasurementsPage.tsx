import {canAct} from '../utils/teamAccess'
import { useSearchParams } from 'react-router-dom'
import { batchEditing } from '../utils/batch-editing'
import { Edit3, Paperclip, Plus, FileSpreadsheet } from 'lucide-react'
import OperationalSheetGrid,{type SheetColumn,type SheetRow} from '../components/OperationalSheetGrid'
import MeasurementsProgressPanel from '../components/MeasurementsProgressPanel'
import {parseBrDecimal} from '../utils/operational-sheet'
import { FormEvent, useState } from 'react'
import { Button, Card, Empty, ErrorState, Field, FormActions, Loading, Modal, PageHeader, Status } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { brDate, brl, currentCompetence, toCents, today } from '../utils/format'

const blank = { obra_id: '', frente_id: '', contrato_id: '', empresa_id: '', numero: '', get competencia() { return currentCompetence() }, get data() { return today() }, get vencimento() { return today() }, periodo_inicio: '', periodo_fim: '', status: 'rascunho', descricao: '', retencoes: '0', descontos: '0', valor_bruto: '0', observacoes: '', itens: [] }

export default function MeasurementsPage() {
  const [params] = useSearchParams()
  const [work, setWork] = useState(params.get('obra') || '')
  const [form, setForm] = useState<any>(null)
  const [notice, setNotice] = useState('')
  const [progressOpen,setProgressOpen]=useState(false)
  const [progressCompetence,setProgressCompetence]=useState(currentCompetence())
  const [editItemsGrid,setEditItemsGrid]=useState(false)
  const [itemNotice,setItemNotice]=useState('')
  const planningStorage=useAsync(()=>window.fluxoDre.storage.moduleState('planning'),[])
  const works = useAsync(() => window.fluxoDre.obras.list(), [])
  const storage = useAsync(() => window.fluxoDre.storage.state(), [])
  const documentsStorage = useAsync(() => window.fluxoDre.storage.moduleState('documents'), [])
  const serverMode = storage.data?.mode === 'server'
  const documentsActive = !serverMode || documentsStorage.data?.state === 'central-active'
  const companies = useAsync(() => window.fluxoDre.empresas.list(), [])
  const fronts = useAsync(() => work ? window.fluxoDre.frentes.list({ obra_id: Number(work) }) : Promise.resolve([]), [work])
  const contracts = useAsync(() => work ? window.fluxoDre.contratos.list({ obra_id: Number(work) }) : Promise.resolve([]), [work])
  const budget = useAsync(() => work ? window.fluxoDre.orcamentos.list({ obra_id: Number(work) }) : Promise.resolve([]), [work])
  const items = useAsync(() => work ? window.fluxoDre.medicoes.list({ obra_id: Number(work) }) : Promise.resolve([]), [work])
  const measuredSoFar = useAsync(async () => {
    const active = (items.data || []).filter((m: any) => !m.deleted_at && m.status !== 'cancelada')
    const lists = await Promise.all(active.map((m: any) => window.fluxoDre.medicoes.itensMedidos.list({ medicao_id: m.id }).then((rows: any[]) => rows.map(r => ({ ...r, medicao_id: m.id })))))
    return lists.flat()
  }, [items.data])
  const localPlanning=batchEditing(planningStorage.data)
  const progress=useAsync(()=>progressOpen&&work&&localPlanning
    ?window.fluxoDre.operationalSheet.p1Measurements({obraId:Number(work),competencia:progressCompetence})
    :Promise.resolve({items:[],contracts:[],competencia:progressCompetence}),
    [progressOpen,work,localPlanning,progressCompetence,items.data])
  const itemColumns:SheetColumn[]=[
    {key:'descricao',label:'Item',width:230,edit:true},
    {key:'item_orcamentario_id',label:'Item orçamentário',kind:'select',edit:true,
      options:[{value:'',label:'Selecione item'},...(budget.data||[]).map((b:any)=>({value:String(b.id),label:b.descricao}))]},
    {key:'unidade',label:'Unidade',edit:true},
    {key:'quantidade_total',label:'Quantidade prevista',edit:true,kind:'decimal'},
    {key:'quantidade_periodo',label:'Quantidade medida',edit:true,kind:'decimal'},
    {key:'valor_periodo',label:'Valor do período R$',edit:true,kind:'money'},
    {key:'justificativa_excesso',label:'Justificativa excesso',edit:true,width:220}
  ]
  const measuredRows:SheetRow[]=(form?.itens||[]).map((row:any,index:number)=>({id:index+1,...row}))
  const applyMeasured=async(changed:SheetRow[])=>{
    const updates=new Map<number,any>()
    for(const row of changed){
      const quantity=parseBrDecimal(row.quantidade_periodo)
      const total=parseBrDecimal(row.quantidade_total)
      const money=parseBrDecimal(row.valor_periodo)
      if(quantity===null||quantity<0||total===null||total<0||money===null||money<0)throw new Error('Quantidades e valores devem ser números não negativos.')
      const selected=budget.data?.find((b:any)=>b.id===Number(row.item_orcamentario_id))
      if(!selected)throw new Error('Selecione um item orçamentário válido.')
      if(!String(row.descricao||'').trim())throw new Error('Informe a descrição do item.')
      updates.set(Number(row.id),{item_orcamentario_id:Number(row.item_orcamentario_id),descricao:String(row.descricao),
        unidade:String(row.unidade||selected.unidade||'un'),quantidade_total:String(total),
        quantidade_periodo:String(quantity),valor_periodo:String(money).replace('.',','),
        justificativa_excesso:String(row.justificativa_excesso||'')})
    }
    setForm((prev:any)=>prev?{...prev,itens:(prev.itens||[]).map((row:any,index:number)=>({...row,...(updates.get(index+1)||{})}))}:null)
    setItemNotice('Alterações aplicadas ao rascunho. Salve a medição para gravar os dados.')
  }
  const loadError = works.error || companies.error || fronts.error || contracts.error || budget.error || items.error
  async function open(item?: any) {
    setEditItemsGrid(false)
    setItemNotice('')
    if (!item) {
      setForm({ ...blank, obra_id: work })
      return
    }
    const measuredItems = await window.fluxoDre.medicoes.itensMedidos.list({ medicao_id: item.id }).catch(() => [])
    setForm({
      ...item,
      frente_id: item.frente_id || '',
      contrato_id: item.contrato_id || '',
      empresa_id: '',
      vencimento: item.data,
      retencoes: (item.retencoes_centavos / 100).toFixed(2).replace('.', ','),
      descontos: (item.descontos_centavos / 100).toFixed(2).replace('.', ','),
      valor_bruto: (item.valor_bruto_centavos / 100).toFixed(2).replace('.', ','),
      itens: measuredItems.map((row: any) => ({ ...row, item_orcamentario_id: row.item_orcamentario_id || '', quantidade_periodo: String(row.quantidade_periodo), valor_periodo: (row.valor_periodo_centavos / 100).toFixed(2).replace('.', ',') }))
    })
  }
  const addMeasuredItem = () => setForm((current: any) => ({ ...(current || blank), itens: [...(current?.itens || []), { item_orcamentario_id: '', descricao: '', unidade: 'un', quantidade_total: '0', quantidade_periodo: '0', valor_periodo: '0', justificativa_excesso: '' }] }))
  const changeItem = (index: number, field: string, value: string) => setForm((current: any) => ({ ...(current || blank), itens: (current?.itens || []).map((row: any, i: number) => i === index ? { ...row, [field]: value } : row) }))
  const removeItem = (index: number) => setForm((current: any) => ({ ...(current || blank), itens: (current?.itens || []).filter((_: any, i: number) => i !== index) }))
  async function submit(event: FormEvent) {
    event.preventDefault()
    const measuredItems = form.itens || []
    const gross = measuredItems.length ? measuredItems.reduce((sum: number, item: any) => sum + toCents(item.valor_periodo), 0) : toCents(form.valor_bruto)
    const ret = toCents(form.retencoes)
    const disc = toCents(form.descontos)
    await window.fluxoDre.medicoes.saveWithItems({
      ...form,
      obra_id: Number(form.obra_id),
      frente_id: form.frente_id ? Number(form.frente_id) : null,
      contrato_id: form.contrato_id ? Number(form.contrato_id) : null,
      retencoes_centavos: ret,
      descontos_centavos: disc,
      valor_bruto_centavos: gross,
      valor_liquido_centavos: Math.max(0, gross - ret - disc),
      itens: measuredItems.map((item: any) => ({ ...item, item_orcamentario_id: item.item_orcamentario_id ? Number(item.item_orcamentario_id) : null, quantidade_total: Number(item.quantidade_total || 0), quantidade_periodo: Number(item.quantidade_periodo || 0), valor_periodo_centavos: toCents(item.valor_periodo) })),
      conta: form.empresa_id ? { empresa_id: Number(form.empresa_id), competencia: form.competencia, vencimento: form.vencimento } : null
    })
    setWork(String(form.obra_id))
    setForm(null)
    items.reload()
    progress.reload()
  }
  async function attach(medicao: any) {
    const result = await window.fluxoDre.medicoes.importAttachment({ medicao_id: medicao.id })
    setNotice(result ? `Anexo vinculado à medição ${medicao.numero}.` : '')
  }
  if (loadError) return <Card><ErrorState error={loadError} retry={() => { works.reload(); companies.reload(); fronts.reload(); contracts.reload(); budget.reload(); items.reload() }}/></Card>
  return <>
    <PageHeader title="Medições" description="Registre avanços por item/etapa, anexe PDFs e acompanhe faturamento/recebimento." actions={<div className="row-actions">{canAct('planning','edit',work) && canAct('finance','edit',work) && <Button variant="secondary" icon={<FileSpreadsheet size={15}/>} disabled={!work} onClick={()=>setProgressOpen(v=>!v)}>{progressOpen?'Ocultar planilhas':'Planilhas de medição'}</Button>}{canAct('planning','create',work) && canAct('finance','create',work) && <Button icon={<Plus size={16}/>} disabled={!work} onClick={() => open()}>Nova medição</Button>}</div>}/>
    <div className="filters"><Field label="Obra"><select value={work} onChange={(event) => setWork(event.target.value)}><option value="">Selecione</option>{works.data?.map((item: any) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select></Field></div>
    {notice && <div className="success-box">{notice}</div>}
    <Card>{items.loading ? <Loading/> : items.data?.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Número</th><th>Etapa</th><th>Contrato</th><th>Período</th><th>Status</th><th className="number">Líquido</th><th/></tr></thead><tbody>{items.data.map((item: any) => <tr key={item.id}><td><strong>{item.numero}</strong><small>{item.descricao}</small></td><td>{fronts.data?.find((front: any) => front.id === item.frente_id)?.nome || 'Obra geral'}</td><td>{contracts.data?.find((contract: any) => contract.id === item.contrato_id)?.numero || '-'}</td><td>{brDate(item.periodo_inicio || item.data)} a {brDate(item.periodo_fim || item.data)}</td><td><Status value={item.status}/></td><td className="number">{brl(item.valor_liquido_centavos,item.obra_id)}</td><td><div className="row-actions">{canAct('planning','edit',work) && canAct('finance','edit',work) && <button className="icon-button" title="Editar" onClick={() => open(item)}><Edit3 size={15}/></button>}{canAct('planning','edit',work) && canAct('documents','create',work) && <button className="icon-button" title={documentsActive ? "Anexar PDF ou comprovante" : "Documentos ainda não estão ativos no servidor"} disabled={!documentsActive} onClick={() => attach(item)}><Paperclip size={15}/></button>}</div></td></tr>)}</tbody></table></div> : <Empty title={work ? 'Nenhuma medição' : 'Selecione uma obra'} description="Cadastre a medição e anexe boletins, memória de cálculo ou notas."/>}</Card>
    {progressOpen&&work&&<div className="filters" style={{marginTop:14}}><Field label="Competência do mapa de medição"><input type="month" value={progressCompetence} onChange={e=>setProgressCompetence(e.target.value)}/></Field></div>}
    {progressOpen&&work&&(localPlanning
      ?progress.loading?<Card><Loading label="Calculando saldos de medição..."/></Card>:progress.error?<p role="alert">{progress.error.message}</p>:<MeasurementsProgressPanel progress={progress.data||{items:[],contracts:[],competencia:progressCompetence}} obraId={Number(work)}/>
      :<Card><p className="card-body">As planilhas consolidadas de medição ainda não estão homologadas no modo servidor. Continue usando o formulário individual, sem gravar cópias locais.</p></Card>)}
    <Modal open={!!form} title={form?.id ? 'Editar medição' : 'Nova medição'} onClose={() => setForm(null)} size="xl"><form onSubmit={submit}><div className="modal-body">
      <div className="form-grid form-grid-3">
        <Field label="Obra" required><select required value={form?.obra_id || ''} onChange={(event) => { setForm({ ...form, obra_id: event.target.value, frente_id: '', contrato_id: '' }); setWork(event.target.value) }}><option value="">Selecione</option>{works.data?.map((item: any) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select></Field>
        <Field label="Etapa"><select value={form?.frente_id || ''} onChange={(event) => setForm({ ...form, frente_id: event.target.value })}><option value="">Obra geral</option>{fronts.data?.map((item: any) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select></Field>
        <Field label="Contrato"><select value={form?.contrato_id || ''} onChange={(event) => setForm({ ...form, contrato_id: event.target.value })}><option value="">Sem contrato</option>{contracts.data?.map((item: any) => <option key={item.id} value={item.id}>{item.numero || item.descricao}</option>)}</select></Field>
        <Field label="Número" required><input required value={form?.numero || ''} onChange={(event) => setForm({ ...form, numero: event.target.value })}/></Field>
        <Field label="Competência"><input type="month" value={form?.competencia || ''} onChange={(event) => setForm({ ...form, competencia: event.target.value })}/></Field>
        <Field label="Status"><select value={form?.status || 'rascunho'} onChange={(event) => setForm({ ...form, status: event.target.value })}><option value="rascunho">Rascunho</option><option value="enviada">Enviada</option><option value="aprovada">Aprovada</option><option value="faturada">Faturada</option><option value="recebida">Recebida</option><option value="cancelada">Cancelada</option></select></Field>
        <Field label="Início"><input type="date" value={form?.periodo_inicio || ''} onChange={(event) => setForm({ ...form, periodo_inicio: event.target.value })}/></Field>
        <Field label="Fim"><input type="date" value={form?.periodo_fim || ''} onChange={(event) => setForm({ ...form, periodo_fim: event.target.value })}/></Field>
        <Field label="Vencimento financeiro"><input type="date" value={form?.vencimento || ''} onChange={(event) => setForm({ ...form, vencimento: event.target.value })}/></Field>
        <Field label="Empresa para receber"><select value={form?.empresa_id || ''} onChange={(event) => setForm({ ...form, empresa_id: event.target.value })}><option value="">Não gerar conta</option>{companies.data?.map((item: any) => <option key={item.id} value={item.id}>{item.nome_fantasia || item.razao_social}</option>)}</select></Field>
        <Field label="Valor bruto manual"><input value={form?.valor_bruto || ''} onChange={(event) => setForm({ ...form, valor_bruto: event.target.value })}/></Field>
        <Field label="Retenções"><input value={form?.retencoes || ''} onChange={(event) => setForm({ ...form, retencoes: event.target.value })}/></Field>
        <Field label="Descontos"><input value={form?.descontos || ''} onChange={(event) => setForm({ ...form, descontos: event.target.value })}/></Field>
        <Field label="Descrição" wide><textarea value={form?.descricao || ''} onChange={(event) => setForm({ ...form, descricao: event.target.value })}/></Field>
      </div>
      <section className="rdo-section"><div><h3>Itens medidos</h3><div className="row-actions"><Button type="button" variant="secondary" icon={<FileSpreadsheet size={14}/>} onClick={()=>setEditItemsGrid(v=>!v)}>{editItemsGrid?'Editar por formulário':'Editar em planilha'}</Button><Button type="button" variant="secondary" icon={<Plus size={14}/>} onClick={addMeasuredItem}>Adicionar item</Button></div></div>{itemNotice&&<p role="status">{itemNotice}</p>}
      {editItemsGrid&&<OperationalSheetGrid key={form?.id||'nova'} area="medicoes" title="Itens da medição — rascunho" rows={measuredRows} columns={itemColumns} filename={'itens-medicao-'+(form?.numero||'nova')} showImport={false} onCommit={applyMeasured} commitLabel="Aplicar" commitSuccessMessage="Alterações aplicadas ao formulário; confirme Salvar medição."/>}
      {(()=>{const rows=(form?.itens||[]).filter((r:any)=>r.item_orcamentario_id);if(!rows.length)return null;return <ul className="measurement-balance-hints">{rows.map((r:any,i:number)=>{const b=budget.data?.find((x:any)=>x.id===Number(r.item_orcamentario_id));if(!b)return null;const prev=(measuredSoFar.data||[]).filter((m:any)=>Number(m.item_orcamentario_id)===b.id&&Number(m.medicao_id)!==Number(form?.id||0)).reduce((t:number,m:any)=>t+Number(m.quantidade_periodo||0),0);const rest=Math.max(Number(b.quantidade)-prev,0);const now=parseBrDecimal(String(r.quantidade_periodo||'0'))||0;const over=now>rest+1e-9;return <li key={i} className={over?'notice':''}>{b.descricao}: orçado {b.quantidade} {b.unidade} · já medido {Math.round(prev*1000)/1000} · <strong>restante {Math.round(rest*1000)/1000}</strong>{over&&<> · esta medição ({now}) ultrapassa o restante — preencha a justificativa de excesso</>}</li>})}</ul>})()}
      {!editItemsGrid&&(form?.itens || []).map((row: any, index: number) => <div className="rdo-row rdo-occurrence" key={index}><select value={row.item_orcamentario_id || ''} onChange={(event) => { const budgetItem = budget.data?.find((item: any) => item.id === Number(event.target.value)); changeItem(index, 'item_orcamentario_id', event.target.value); if (budgetItem) { changeItem(index, 'descricao', budgetItem.descricao); changeItem(index, 'unidade', budgetItem.unidade); changeItem(index, 'quantidade_total', String(budgetItem.quantidade)) } }}><option value="">Item livre</option>{budget.data?.map((item: any) => <option key={item.id} value={item.id}>{item.descricao}</option>)}</select><input placeholder="Descrição" value={row.descricao || ''} onChange={(event) => changeItem(index, 'descricao', event.target.value)}/><input placeholder="Un" value={row.unidade || 'un'} onChange={(event) => changeItem(index, 'unidade', event.target.value)}/><input type="number" min="0" step="0.001" placeholder="Total" value={row.quantidade_total || ''} onChange={(event) => changeItem(index, 'quantidade_total', event.target.value)}/><input type="number" min="0" step="0.001" placeholder="Medido" value={row.quantidade_periodo || ''} onChange={(event) => changeItem(index, 'quantidade_periodo', event.target.value)}/><input placeholder="Valor período" value={row.valor_periodo || ''} onChange={(event) => changeItem(index, 'valor_periodo', event.target.value)}/><button type="button" className="icon-button" onClick={() => removeItem(index)}>x</button></div>)}</section>
    </div><FormActions onCancel={() => setForm(null)} submitLabel="Salvar medição"/></form></Modal>
  </>
}
