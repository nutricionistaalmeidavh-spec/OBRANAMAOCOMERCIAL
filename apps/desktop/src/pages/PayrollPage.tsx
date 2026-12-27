import { ROUTES } from '../routes/registry'
import { RhMigrationNotice } from "../components/RhMigrationNotice"
import { Link } from 'react-router-dom'
import { useWorkContext } from '../hooks/useWorkContext'
import { ArrowLeft, CheckCircle2, Clock3, Download, Edit3, FileText, Info, Plus, Trash2, UploadCloud, UserRound } from 'lucide-react'
import { FormEvent, useEffect, useState } from 'react'
import { brDate, brl, competenceLabel, monthName, payrollDue, toCents, today } from '../utils/format'
import { useAsync } from '../hooks/useAsync'
import { Button, Card, Empty, Field, FormActions, Loading, Modal, PageHeader, Segmented, Status } from '../components/ui'
import PayrollImportModal from '../components/PayrollImportModal'
import './payroll-review.css'

type PendingPayment = {
  funcionario_id: number
  funcionario_nome: string
  cargo_nome: string
  competencia: string
  quinzena: number
  valor_centavos: number
}

type CompanyExpense = {
  id: number
  descricao: string
  categoria_nome: string | null
  vencimento: string | null
  status: string | null
  valor_centavos: number
}

const paymentKey = (row: PendingPayment) => `${row.funcionario_id}-${row.quinzena}`
const paymentTotal = (rows: PendingPayment[]) => rows.reduce((sum, row) => sum + row.valor_centavos, 0)
const totalOrDash = (value: number) => value ? brl(value) : '—'
const people = (count: number) => `${count} ${count === 1 ? 'pessoa' : 'pessoas'}`
const groupTotal = (group: any) => Object.values(group || {}).reduce<number>((sum, value) => sum + Number(value || 0), 0)
/** Servidor da empresa em versão anterior não informa as quinzenas: monta com o que está pendente. */
async function withFortnights(data: any, competencia: string) {
  if (!data?.employees?.length || data.employees[0].quinzenas) return data
  const pending = await window.fluxoDre.folha.pending(competencia)
  const read = (id: number, quinzena: number) => {
    const value = pending.find(row => row.funcionario_id === id && row.quinzena === quinzena)?.valor_centavos || 0
    return { total_centavos: value, pendente_centavos: value, pago: false, data: null }
  }
  return { ...data, employees: data.employees.map((row: any) => ({ ...row, quinzenas: { 1: read(row.funcionario_id, 1), 2: read(row.funcionario_id, 2) } })) }
}
/** No celular e em telas estreitas o detalhe da pessoa abre em uma janela. */
function useNarrow() {
  const query = '(max-width:1180px)'
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const media = window.matchMedia(query), change = () => setNarrow(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  return narrow
}
const paymentMethods = ['PIX', 'Transferência', 'Dinheiro', 'Boleto', 'Cartão']


const variables=[
  {tipo:'diaria',descricao:'Diária',natureza:'credito'},
  {tipo:'permuta',descricao:'Permuta',natureza:'credito'},
  {tipo:'vale_salario',descricao:'Vale / adiantamento',natureza:'credito',quinzena:2},
  {tipo:'empreita',descricao:'Empreita',natureza:'credito'},
  {tipo:'ajuste',descricao:'Ajuste',natureza:'credito'},
  {tipo:'falta',descricao:'Falta',natureza:'desconto'},
  {tipo:'outro_desconto',descricao:'Outro desconto',natureza:'desconto'}
]

const overviewGroups=[
  {key:'remuneracao',label:'Remuneração',columns:[
    {key:'remuneracao.salario',label:'Salário',field:'salario_centavos'},
    {key:'remuneracao.vale_adiantamento',label:'Vale / adiant.',field:'vale_adiantamento_centavos'},
    {key:'remuneracao.diarias',label:'Diárias',field:'diarias_centavos'},
    {key:'remuneracao.empreitas',label:'Empreitas',field:'empreitas_centavos'},
    {key:'remuneracao.outros',label:'Outros',field:'outros_centavos'}
  ]},
  {key:'beneficios',label:'Benefícios',columns:[
    {key:'beneficios.alimentacao',label:'Alimentação',field:'alimentacao_centavos'},
    {key:'beneficios.transporte',label:'Transporte',field:'transporte_centavos'},
    {key:'beneficios.outros',label:'Outros',field:'outros_centavos'}
  ]},
  {key:'descontos',label:'Descontos',columns:[
    {key:'descontos.faltas',label:'Faltas',field:'faltas_centavos'},
    {key:'descontos.outros',label:'Outros',field:'outros_centavos'}
  ]},
  {key:'encargos',label:'Encargos',columns:[
    {key:'encargos.inss',label:'INSS',field:'inss_centavos'},
    {key:'encargos.fgts',label:'FGTS',field:'fgts_centavos'},
    {key:'encargos.outros',label:'Outros',field:'outros_centavos'}
  ]}
]
const editableOverviewTypes:Record<string,{tipo:string;descricao:string;natureza:'credito'|'desconto';quinzena:number}>={
  'remuneracao.vale_adiantamento':{tipo:'vale_salario',descricao:'Vale / adiantamento',natureza:'credito',quinzena:2},
  'remuneracao.diarias':{tipo:'diaria',descricao:'Diária',natureza:'credito',quinzena:1},
  'remuneracao.empreitas':{tipo:'empreita',descricao:'Empreita',natureza:'credito',quinzena:1},
  'remuneracao.outros':{tipo:'ajuste',descricao:'Ajuste',natureza:'credito',quinzena:1},
  'descontos.faltas':{tipo:'falta',descricao:'Falta',natureza:'desconto',quinzena:1},
  'descontos.outros':{tipo:'outro_desconto',descricao:'Outro desconto',natureza:'desconto',quinzena:1}
}
const overviewColumns=overviewGroups.flatMap(group=>group.columns.map(column=>({...column,group:group.key})))
const overviewValue=(row:any,column:any)=>Number(row?.[column.group]?.[column.field]||0)
const overviewMoney=(value:number,group?:string)=>value===0?'—':brl(group==='descontos'?-Math.abs(value):value)

export default function PayrollPage(){
  const [tab,setTab]=useState('pessoas')
  const narrow = useNarrow()
  const [panelOpen, setPanelOpen] = useState(false)
  const [formError, setFormError] = useState('')
  const [excluded, setExcluded] = useState<string[]>([])
  const [review, setReview] = useState<{ competencia: string; rows: PendingPayment[] } | null>(null)
  const [paymentDate, setPaymentDate] = useState(today)
  const [paymentMethod, setPaymentMethod] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [recalculateOpen, setRecalculateOpen] = useState(false)
  const [batchResult, setBatchResult] = useState<{ competencia: string; confirmed: string[]; failures: string[] } | null>(null)
  const [tableZoom,setTableZoom]=useState(100)
  const { competencia, empresaId, obraId, update, setCompetencia } = useWorkContext()
  const [employee,setEmployee]=useState('')
  const [version,setVersion]=useState(0)
  const [modal,setModal]=useState(false)
  const [importModal,setImportModal]=useState(false)
  const [cellDetail,setCellDetail]=useState<any>(null)
  const [message,setMessage]=useState('')
  const [exporting,setExporting]=useState<''|'xlsx'|'pdf'>('')
  const [form,setForm]=useState<any>({tipo:'diaria',descricao:'Diária',natureza:'credito',quinzena:1,valor:''})
  const employees=useAsync(()=>window.fluxoDre.funcionarios.list().then((rows:any[])=>rows.filter(row=>!['inativo','inativa'].includes(String(row.status||'').trim().toLowerCase()))),[])
  const cargos=useAsync(()=>window.fluxoDre.cargos.list(),[])
  const companies=useAsync(()=>window.fluxoDre.empresas.list({status:'ativa'}),[])
  const works=useAsync(()=>window.fluxoDre.obras.list(empresaId?{empresa_id:Number(empresaId)}:{}),[empresaId])
  const overview=useAsync(()=>tab!=='funcionarios'?window.fluxoDre.folha.overview({competencia,empresa_id:empresaId?Number(empresaId):null,obra_id:obraId?Number(obraId):null}).then(data=>withFortnights(data,competencia)):Promise.resolve(null),[tab==='funcionarios',competencia,empresaId,obraId,version])
  const currentOverview = overview.data?.competencia === competencia ? overview.data : null
  const staff: any[] = currentOverview?.employees || []
  const fortnight = (quinzena: number) => {
    const rows = staff.filter(row => row.quinzenas?.[quinzena]?.total_centavos > 0)
    const open = rows.filter(row => row.quinzenas[quinzena].pendente_centavos > 0)
    const dates = rows.map(row => row.quinzenas[quinzena].data).filter(Boolean).sort()
    return {
      quinzena, count: rows.length, paid: rows.length - open.length, lastDate: dates.at(-1) || null,
      total: rows.reduce((sum, row) => sum + row.quinzenas[quinzena].total_centavos, 0),
      pending: open.map((row): PendingPayment => ({ funcionario_id: row.funcionario_id, funcionario_nome: row.funcionario_nome, cargo_nome: row.cargo_nome, competencia, quinzena, valor_centavos: row.quinzenas[quinzena].pendente_centavos }))
    }
  }
  const chosen = review ? review.rows.filter(row => !excluded.includes(paymentKey(row))) : []

  // Abrir a tela só lê. Gravar a folha e a conta a pagar depende deste pedido.
  const generatePayroll = async (recalcular = false) => {
    if (generating) return
    setGenerating(true)
    setMessage('')
    try {
      await window.fluxoDre.folha.generate({ competencia, empresa_id: empresaId ? Number(empresaId) : null, recalcular })
      setMessage(`Folha de ${competenceLabel(competencia)} ${recalcular ? 'recalculada' : 'gravada'} e conta a pagar atualizada.`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setRecalculateOpen(false)
      setVersion(value => value + 1)
      setGenerating(false)
    }
  }

  const openPaymentReview = (rows: PendingPayment[]) => {
    setPaymentDate(today())
    setPaymentMethod('')
    setExcluded([])
    setReview({ competencia, rows })
  }

  const confirmBatch = async (event: FormEvent) => {
    event.preventDefault()
    if (!review || review.competencia !== competencia || confirming || !chosen.length || !paymentDate || paymentDate > today() || !paymentMethods.includes(paymentMethod)) return
    setConfirming(true)
    const confirmed: string[] = []
    const failures: string[] = []
    try {
      const latest = await window.fluxoDre.folha.pending(review.competencia)
      for (const row of chosen) {
        const label = `${row.funcionario_nome} · ${row.quinzena}ª quinzena`
        try {
          const current = latest.find(item => paymentKey(item) === paymentKey(row))
          if (!current) throw new Error('O pagamento já foi confirmado ou deixou de estar pendente.')
          if (current.valor_centavos !== row.valor_centavos) throw new Error('O valor mudou. Revise a folha.')
          const employee = await window.fluxoDre.folha.employee({ funcionario_id: row.funcionario_id, competencia: review.competencia })
          await window.fluxoDre.folha.confirm({
            funcionario_id: row.funcionario_id,
            competencia: review.competencia,
            quinzena: row.quinzena,
            data: paymentDate,
            forma_pagamento: paymentMethod,
            expectedAmount: row.valor_centavos,
            expectedRevision: employee.sheet?.revision,
            generateDocuments: false
          })
          confirmed.push(label)
        } catch (error) {
          failures.push(`${label} · ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    } catch (error) {
      failures.push(`Não foi possível consultar o que falta pagar. ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setBatchResult({ competencia: review.competencia, confirmed, failures })
      setReview(null)
      setVersion(value => value + 1)
      setConfirming(false)
    }
  }

  const payroll=useAsync(()=>['pessoas','funcionarios'].includes(tab)&&employee?window.fluxoDre.folha.employee({funcionario_id:Number(employee),competencia}):Promise.resolve(null),[['pessoas','funcionarios'].includes(tab),employee,competencia,version])
  const rows=payroll.data?.launches||[]
  const first=rows.filter((row:any)=>row.quinzena===1)
  const second=rows.filter((row:any)=>row.quinzena===2)
  const payment=(quinzena:number)=>payroll.data?.payments.find((item:any)=>item.quinzena===quinzena&&item.status==='pago')
  const totals=(items:any[])=>items.reduce((result,row)=>{result[row.natureza]+=row.valor_centavos;return result},{credito:0,desconto:0})
  const firstTotals=totals(first),secondTotals=totals(second)
  const hasPaidOnly = (items:any[]) => items.length > 0 && items.every(row=>row.status==='pago')
  const amountPending = (items:any[]) => {
    const pendingTotals = totals(items.filter(row=>row.status==='pendente'))
    return Math.max(0,pendingTotals.credito-pendingTotals.desconto)
  }
  const totalAll={credito:firstTotals.credito+secondTotals.credito,desconto:firstTotals.desconto+secondTotals.desconto}
  const selectedEmployee=employees.data?.find((item:any)=>item.id===Number(employee))
  const selectedCargo=cargos.data?.find((item:any)=>item.id===selectedEmployee?.cargo_id)
  const importCompanyId=empresaId||(companies.data?.length===1?String(companies.data[0].id):'')
  const selectedCompany=companies.data?.find((item:any)=>item.id===Number(importCompanyId))
  const selectedWork=works.data?.find((item:any)=>item.id===Number(obraId))
  const exportOverview=async(format:'xlsx'|'pdf')=>{
    setMessage('')
    setExporting(format)
    try{
      const result=await window.fluxoDre.folha.exportOverview({
        format,
        competencia,
        empresa_id:importCompanyId?Number(importCompanyId):null,
        obra_id:obraId?Number(obraId):null,
        empresa_nome:selectedCompany?.nome_fantasia||selectedCompany?.razao_social||'',
        obra_nome:selectedWork?.nome||''
      })
      if(!result?.canceled)setMessage('Exportação '+(format==='xlsx'?'Excel':'PDF')+' salva em '+result.path+'.')
    }catch(error:any){setMessage(error?.message||String(error))}
    finally{setExporting('')}
  }


  const openEmployeePayroll=(row:any)=>{
    setPanelOpen(false)
    setEmployee(String(row.funcionario_id))
    setTab('funcionarios')
  }

  const openCellDetail=(row:any,column:any,value:number)=>{
    setCellDetail({
      kind:'employee',
      title:`${row.funcionario_nome} · ${column.label}`,
      subtitle:row.cargo_nome,
      value,
      group:column.group,
      employeeId:row.funcionario_id,
      sources:row.sources?.[column.key]||[]
    })
  }
  const openCompanyExpenseDetail=(row:any)=>setCellDetail({
    kind:'company',
    title:row.descricao,
    subtitle:row.categoria_nome||'Despesa da empresa',
    value:row.valor_centavos,
    accountId:row.id,
    sources:row.sources||[]
  })
  const openMatrixNew=(row:any,column:any)=>{
    const variable=editableOverviewTypes[column.key]
    if(!variable)return
    setEmployee(String(row.funcionario_id))
    setFormError('');setForm({...variable,valor:'',data:today()})
    setModal(true)
  }
  const editMatrixSource=async(source:any)=>{
    if(source.kind!=='folha_lancamento'||source.origem!=='variavel'||!cellDetail?.employeeId)return
    try{
      const data=await window.fluxoDre.folha.employee({funcionario_id:Number(cellDetail.employeeId),competencia})
      const launch=data.launches?.find((item:any)=>Number(item.id)===Number(source.id))
      if(!launch?.editavel||launch.status==='pago'||launch.origem!=='variavel')throw new Error('Este lançamento está bloqueado ou não é uma variável editável.')
      setEmployee(String(cellDetail.employeeId))
      setForm({...launch,valor:(Number(launch.valor_centavos||0)/100).toFixed(2).replace('.',',')})
      setCellDetail(null);setModal(true)
    }catch(e){setMessage(e instanceof Error?e.message:'Não foi possível editar esta origem.')}
  }
  const SmartCell=({row,column}:{row:any,column:any})=>{
    const value=overviewValue(row,column)
    if(!value)return <td className="payroll-overview-empty">{editableOverviewTypes[column.key]?<button type="button" className="payroll-overview-cell" title="Criar lançamento variável nesta célula" onClick={()=>openMatrixNew(row,column)}>+ variável</button>:'—'}</td>
    return <td><button className={`payroll-overview-cell ${column.group==='descontos'?'is-discount':''}`} onClick={()=>openCellDetail(row,column,value)} title="Ver origem do valor">{overviewMoney(value,column.group)}</button></td>
  }

  const openVariable=(row?:any,quinzena=1)=>{setFormError('');setForm(row?{...row,valor:(row.valor_centavos/100).toFixed(2).replace('.',',')}:{tipo:quinzena===2?'vale_salario':'diaria',descricao:quinzena===2?'Vale / adiantamento':'Diária',natureza:'credito',quinzena,valor:''});setModal(true)}
  const submit=async(event:FormEvent)=>{
    event.preventDefault();setFormError('')
    try{
      await window.fluxoDre.folha.saveVariable({...form,funcionario_id:Number(employee),competencia,valor_centavos:toCents(form.valor)})
      setModal(false);setVersion(v=>v+1);setMessage('Lançamento salvo.')
    }catch(error){setFormError(error instanceof Error?error.message:String(error))}
  }
  const removeVariable=async(id:number)=>{
    setMessage('')
    try{await window.fluxoDre.folha.removeVariable(id);setVersion(v=>v+1)}catch(error){setMessage(error instanceof Error?error.message:String(error))}
  }
  const selectType=(event:React.ChangeEvent<HTMLSelectElement>)=>{const item=variables.find(x=>x.tipo===event.target.value)!;setForm({...form,...item,quinzena:item.quinzena||form.quinzena})}
  const confirm=async(quinzena:number)=>{setMessage('');try{const result:any=await window.fluxoDre.folha.confirm({funcionario_id:Number(employee),competencia,quinzena,data:today(),forma_pagamento:'PIX',expectedRevision:payroll.data?.sheet?.revision,expectedAmount:amountPending(quinzena===1?first:second)});setVersion(v=>v+1);if(quinzena===1)setMessage(result?.documentError?'Pagamento confirmado, mas os documentos mensais não foram gerados: '+result.documentError:typeof window.fluxoDre?.ponto?.generate!=='function'?'Pagamento confirmado. Emita os documentos no módulo de ponto.':'Pagamento confirmado. A ficha de ponto e os recibos mensais foram gerados juntos na pasta do mês.');else setMessage(`${quinzena}ª quinzena confirmada e registrada.`)}catch(error:any){setMessage(error?.message||String(error))}}
  const VariableRows=({items}:{items:any[]})=><div className="variable-list">{items.filter(row=>row.editavel).map((row:any)=><div className="variable-row" key={row.id}><div><strong>{row.descricao}</strong><small>{row.natureza==='desconto'?'Desconto variável':'Crédito variável'}{row.status==='pago'?' · Pago':''}</small></div><span className={row.natureza==='desconto'?'amount-negative':'amount-positive'}>{brl(row.valor_centavos)}</span>{row.status!=='pago'&&<div className="row-actions"><button className="icon-button" aria-label={'Editar '+row.descricao} onClick={()=>openVariable(row)}><Edit3 size={14}/></button><button className="icon-button danger-icon" aria-label={'Excluir '+row.descricao} onClick={()=>void removeVariable(row.id)}><Trash2 size={14}/></button></div>}</div>)}</div>

  const companyExpenses = () => {
    if (overview.loading) return <Card><Loading label="Consolidando despesas da competência..."/></Card>
    if (overview.error) return <Card className="payroll-review-card"><Empty title="Não foi possível carregar as despesas" description={overview.error.message}
      action={<Button variant="secondary" onClick={() => void overview.reload()}>Tentar novamente</Button>}/></Card>
    const data = overview.data
    if (!data || data.competencia !== competencia) return null
    const expenses: CompanyExpense[] = data.company_expenses || []
    const groups = new Map<string, CompanyExpense[]>()
    for (const row of expenses) {
      const category = row.categoria_nome || 'Outras despesas'
      const group = groups.get(category) || []
      group.push(row)
      groups.set(category, group)
    }
    const total = expenses.reduce((sum, row) => sum + row.valor_centavos, 0)
    const financeHref = '/financeiro?' + new URLSearchParams({ tipo: 'pagar', competencia, empresa: empresaId, obra: obraId })
    const financeLink = <Link className="button button-secondary" to={financeHref}>Abrir contas a pagar</Link>
    const staffCost = Number(data.totals?.custo_funcionarios_centavos || 0)
    return <Card className="company-expenses-card payroll-review-card">
      <dl className="payroll-cost">
        <div><dt>Folha com encargos</dt><dd>{brl(staffCost)}</dd></div>
        <div><dt>Despesas da empresa</dt><dd>{brl(total)}</dd></div>
        <div><dt>Custo total da competência</dt><dd>{brl(staffCost + total)}</dd></div>
      </dl>
      <div className="section-heading">
        <div><h2>Despesas e encargos da competência</h2><p>{competenceLabel(competencia)} · valores de contas a pagar, excluída a própria folha.</p></div>
        <strong>{brl(total)}</strong>
      </div>
      {groups.size > 0 ? <div className="payroll-expense-groups">
        {Array.from(groups, ([category, rows]) => <details key={category}>
          <summary><strong>{category}</strong><span>{rows.length} lançamento(s) · {brl(rows.reduce((sum, row) => sum + row.valor_centavos, 0))}</span></summary>
          <div className="table-wrap"><table className="data-table">
            <thead><tr><th>Lançamento</th><th>Vencimento</th><th>Situação</th><th className="number">Valor</th><th>Ações</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.id}>
              <td>{row.descricao}</td><td>{row.vencimento ? brDate(row.vencimento) : '—'}</td>
              <td>{row.status ? <Status value={row.status}/> : '—'}</td>
              <td className="number">{brl(row.valor_centavos)}</td>
              <td><Button variant="secondary" onClick={() => openCompanyExpenseDetail(row)}>Ver origem</Button></td>
            </tr>)}</tbody>
          </table></div>
        </details>)}
      </div> : <Empty title="Nenhuma despesa ou encargo neste período" description="As contas a pagar aparecem aqui conforme a competência, a empresa e a obra." action={financeLink}/>}
      <div className="header-actions payroll-expense-links">{groups.size > 0 && financeLink}<Link className="button button-secondary" to="/dre">Abrir DRE</Link></div>
    </Card>
  }

  /** Servidor da empresa em versão anterior não informa a situação da folha: sem aviso, como era antes. */
  const sheetNotice = () => {
    const sheet = currentOverview?.folha
    if (!sheet || !['nao_gerada', 'desatualizada', 'paga'].includes(sheet.situacao)) return null
    if (sheet.situacao === 'paga') return <div className="payroll-sheet-notice is-paid" role="status">
      <p><CheckCircle2 size={15} aria-hidden="true"/> A conta desta folha já tem pagamento. Os valores ficam como foram gravados, mesmo que o cadastro mude.</p>
      <Button variant="secondary" disabled={generating} onClick={() => setRecalculateOpen(true)}>Recalcular folha</Button>
    </div>
    const missing = sheet.situacao === 'nao_gerada', others = sheet.outras_contas || []
    return <div className="payroll-sheet-notice" role="status">
      <div>
        <strong>{missing ? 'Esta folha ainda não está em contas a pagar' : 'A folha mudou depois de gerada'}</strong>
        <p>{missing ? `Os valores abaixo são uma prévia do cadastro. Ao gerar, eles são gravados e a conta de ${brl(sheet.valor_centavos)} entra com vencimento em ${brDate(payrollDue(competencia))}.`
          : `Contas a pagar ainda mostra ${brl(sheet.conta_centavos)}. Com o cadastro atual, a folha dá ${brl(sheet.valor_centavos)}.`}</p>
        {missing && others.length > 0 && <p className="payroll-sheet-warning">Já {others.length === 1 ? 'existe uma conta' : `existem ${others.length} contas`} de folha neste mês: {others.slice(0, 2).map((row: any) => `${row.descricao}, ${brl(row.valor_centavos)}`).join('; ')}{others.length > 2 ? ' e outras' : ''}. Gerar cria mais uma.</p>}
      </div>
      <Button disabled={generating} onClick={() => void generatePayroll()}>{generating ? 'Gravando…' : missing ? 'Gerar folha' : 'Atualizar folha'}</Button>
    </div>
  }

  const selectedRow = staff.find(row => String(row.funcionario_id) === employee) || null
  // No computador, a primeira pessoa já aparece aberta ao lado da lista.
  useEffect(() => {
    if (tab !== 'pessoas' || !currentOverview) return
    if (!staff.some(row => String(row.funcionario_id) === employee)) setEmployee(staff.length ? String(staff[0].funcionario_id) : '')
  }, [tab, currentOverview, employee])

  const fortnightAmount = (row: any, quinzena: number) => {
    const value = row.quinzenas?.[quinzena]
    if (!value?.total_centavos) return <span className="payroll-none">—</span>
    return value.pago ? <span className="payroll-paid" title={value.data ? `Paga em ${brDate(value.data)}` : 'Paga'}><CheckCircle2 size={14} aria-label="Paga"/>{brl(value.total_centavos)}</span> : <strong>{brl(value.pendente_centavos)}</strong>
  }

  const personDetail = (row: any) => {
    const detail = payroll.data?.employee?.id === row.funcionario_id ? payroll.data : null
    // Encargos são custo da empresa e não entram no que a pessoa recebe.
    const company = new Set(['encargos.inss', 'encargos.fgts', 'encargos.outros'].flatMap(key => (row.sources?.[key] || []).map((source: any) => Number(source.id))))
    const lines = (detail?.launches || []).filter((item: any) => Number(item.valor_centavos) && !company.has(Number(item.id)))
    return <div className="payroll-person">
      {payroll.error ? <p role="alert">{payroll.error.message}</p> : !detail ? <Loading label="Abrindo a folha da pessoa..."/> : <>
        {[1, 2].map(quinzena => {
          const items = lines.filter((item: any) => Number(item.quinzena) === quinzena), value = row.quinzenas?.[quinzena]
          if (!items.length) return null
          return <section key={quinzena} aria-label={`${quinzena}ª quinzena`}>
            <h3>{quinzena}ª quinzena</h3>
            <ul>{items.map((item: any) => <li key={item.id}>
              <span>{item.descricao}</span>
              {Boolean(item.editavel) && item.status !== 'pago' && <span className="row-actions"><button className="icon-button" aria-label={`Editar ${item.descricao}`} onClick={() => { setPanelOpen(false); openVariable(item) }}><Edit3 size={14}/></button><button className="icon-button danger-icon" aria-label={`Excluir ${item.descricao}`} onClick={() => void removeVariable(item.id)}><Trash2 size={14}/></button></span>}
              <b className={item.natureza === 'desconto' ? 'is-discount' : ''}>{item.natureza === 'desconto' ? `−${brl(item.valor_centavos)}` : brl(item.valor_centavos)}</b>
            </li>)}</ul>
            <p className={value?.pago ? 'is-paid' : 'is-open'}><span>{value?.pago ? value.data ? `Paga em ${brDate(value.data)}` : 'Paga' : 'A pagar'}</span><b>{brl(value?.pago ? value.total_centavos : value?.pendente_centavos || 0)}</b></p>
          </section>
        })}
        {!lines.length && <p className="payroll-none">Sem valores nesta competência. Defina o salário do cargo ou lance um adicional.</p>}
        <p className="payroll-person-total"><span>Total do mês</span><b>{brl(row.total_funcionario_centavos)}</b></p>
      </>}
      {(!row.quinzenas?.[1]?.pago || !row.quinzenas?.[2]?.pago) && <Button variant="secondary" icon={<Plus size={15}/>} onClick={() => { setPanelOpen(false); openVariable(undefined, row.quinzenas?.[1]?.pago ? 2 : 1) }}>Lançar adicional ou desconto</Button>}
      <div className="payroll-person-links"><button type="button" onClick={() => openEmployeePayroll(row)}>Abrir folha da pessoa</button><Link to={ROUTES.rhTime}>Ver ponto</Link></div>
    </div>
  }

  const peopleView = () => {
    if (overview.loading && !currentOverview) return <Card><Loading label="Calculando a folha do mês..."/></Card>
    if (overview.error) return <Card><Empty title="Não foi possível carregar a folha" description={overview.error.message} action={<Button variant="secondary" onClick={() => void overview.reload()}>Tentar novamente</Button>}/></Card>
    if (!staff.length) return <Card><Empty title="Nenhum funcionário ativo nesta folha" description={obraId || empresaId ? 'Mude a empresa ou a obra para ver outras pessoas.' : 'Cadastre ou ative um funcionário para montar a folha.'} action={<Link className="button button-secondary" to={ROUTES.rhEmployees}>Ir para Funcionários</Link>}/></Card>
    const result = batchResult?.competencia === competencia ? batchResult : null
    const periods = [fortnight(1), fortnight(2)]
    const next = periods.find(item => item.pending.length)?.quinzena
    const sum = (read: (row: any) => number) => staff.reduce((total, row) => total + read(row), 0)
    return <>
      {sheetNotice()}
      {result && <div className="payroll-batch-result" role="status">
        <strong>{result.confirmed.length} {result.confirmed.length === 1 ? 'pagamento registrado' : 'pagamentos registrados'}{result.failures.length > 0 && `, ${result.failures.length} para revisar`}</strong>
        {result.confirmed.length > 0 && <details><summary>Ver pagamentos registrados</summary><ul>{result.confirmed.map(label => <li key={label}>{label}</li>)}</ul></details>}
        {result.failures.length > 0 && <ul>{result.failures.map((text, index) => <li key={index}>{text}</li>)}</ul>}
      </div>}
      <div className="payroll-status">
        <Card><span>Total do mês, {people(staff.length)}</span><strong className="is-main">{brl(currentOverview.totals.total_funcionarios_centavos)}</strong></Card>
        {periods.map(item => <Card key={item.quinzena} className={item.quinzena === next ? 'is-next' : ''}>
          <div><span>{item.quinzena}ª quinzena{item.pending.length > 0 && item.paid > 0 ? `, ${item.paid} de ${item.count} pagas` : item.pending.length ? `, a pagar até ${brDate(payrollDue(competencia)).slice(0, 5)}` : ''}</span>
            {item.count > 0 && <strong>{brl(item.pending.length ? paymentTotal(item.pending) : item.total)}</strong>}</div>
          {item.pending.length ? <Button variant={item.quinzena === next ? 'primary' : 'secondary'} disabled={confirming} onClick={() => openPaymentReview(item.pending)}>Revisar e pagar {people(item.pending.length)}</Button>
            : item.count ? <span className="payroll-paid"><CheckCircle2 size={14}/>{item.lastDate ? `Paga em ${brDate(item.lastDate)}` : 'Paga'}</span> : <span className="payroll-none">Sem lançamentos</span>}
        </Card>)}
      </div>
      {periods.every(item => item.pending.length > 0) && <div className="payroll-both"><button type="button" disabled={confirming} onClick={() => openPaymentReview(periods.flatMap(item => item.pending))}>Pagar as duas quinzenas juntas</button></div>}
      <div className="payroll-people">
        <Card>
          <table data-own-cards="">
            <thead><tr><th>Pessoa</th><th>Salário</th><th>Adicionais</th><th>Benefícios</th><th>Descontos</th><th>1ª quinzena</th><th>2ª quinzena</th></tr></thead>
            <tbody>{staff.map(row => {
              const extras = groupTotal(row.remuneracao) - Number(row.remuneracao.salario_centavos || 0), discounts = groupTotal(row.descontos), selected = String(row.funcionario_id) === employee
              return <tr key={row.funcionario_id} className={selected && !narrow ? 'is-selected' : ''}>
                <th scope="row"><button type="button" aria-pressed={narrow ? undefined : selected} onClick={() => { setEmployee(String(row.funcionario_id)); setPanelOpen(true) }}>{row.funcionario_nome}</button><small>{row.cargo_nome}</small></th>
                <td data-label="Salário">{brl(row.remuneracao.salario_centavos)}</td>
                <td data-label="Adicionais" className={extras ? '' : 'is-empty'}>{extras ? brl(extras) : '—'}</td>
                <td data-label="Benefícios" className={groupTotal(row.beneficios) ? '' : 'is-empty'}>{groupTotal(row.beneficios) ? brl(groupTotal(row.beneficios)) : '—'}</td>
                <td data-label="Descontos" className={discounts ? 'is-discount' : 'is-empty'}>{discounts ? `−${brl(discounts)}` : '—'}</td>
                <td data-label="1ª quinzena">{fortnightAmount(row, 1)}</td>
                <td data-label="2ª quinzena">{fortnightAmount(row, 2)}</td>
              </tr>
            })}</tbody>
            <tfoot><tr><th scope="row">Total</th>
              <td data-label="Salário">{brl(sum(row => row.remuneracao.salario_centavos))}</td>
              <td data-label="Adicionais">{totalOrDash(sum(row => groupTotal(row.remuneracao) - Number(row.remuneracao.salario_centavos || 0)))}</td>
              <td data-label="Benefícios">{brl(sum(row => groupTotal(row.beneficios)))}</td>
              <td data-label="Descontos">{totalOrDash(sum(row => groupTotal(row.descontos)))}</td>
              <td data-label="1ª quinzena">{brl(periods[0].total)}</td><td data-label="2ª quinzena">{totalOrDash(periods[1].total)}</td>
            </tr></tfoot>
          </table>
        </Card>
        {!narrow && selectedRow && <Card className="payroll-side"><header><h2>{selectedRow.funcionario_nome}</h2><p>{selectedRow.cargo_nome}</p></header>{personDetail(selectedRow)}</Card>}
      </div>
      <Modal open={narrow && panelOpen && !!selectedRow} title={selectedRow?.funcionario_nome || ''} onClose={() => setPanelOpen(false)} size="sm">{selectedRow && <div className="modal-body">{personDetail(selectedRow)}</div>}</Modal>
    </>
  }

  const OverviewMatrix=()=>{
    if(overview.loading)return <Card><Loading label="Montando a planilha..."/></Card>
    const data=overview.data
    if(!data)return <Card><Empty title="Não foi possível carregar a planilha" description="Revise a competência e tente novamente."/></Card>
    if(!data.employees?.length&&!data.company_expenses?.length)return <Card><Empty title="Sem dados nesta competência" description="A planilha é preenchida a partir da folha e das contas a pagar."/></Card>
    return <Card className="payroll-overview-card">
      <div className="payroll-overview-intro"><div><h2>Planilha completa</h2><p>Clique em um valor para ver sua origem e editar variáveis pendentes. Células vazias das rubricas variáveis permitem novos lançamentos; salário, benefícios e encargos permanecem protegidos.</p></div><span>{competenceLabel(competencia)}</span></div>
      <div className="payroll-overview-wrap"><table className="payroll-overview-table" style={{zoom:tableZoom/100}}>
        <thead>
          <tr><th rowSpan={2} className="payroll-overview-sticky">Funcionário / despesa</th>{overviewGroups.map(group=><th key={group.key} colSpan={group.columns.length} className={'overview-group '+group.key}>{group.label}</th>)}<th rowSpan={2} className="overview-total-head">Total funcionário</th><th rowSpan={2} className="overview-cost-head">Custo empresa</th></tr>
          <tr>{overviewGroups.flatMap(group=>group.columns.map(column=><th key={column.key} className={'overview-subhead '+group.key}>{column.label}</th>))}</tr>
        </thead>
        <tbody>
          {data.employees.map((row:any)=><tr key={row.funcionario_id}><th className="payroll-overview-sticky payroll-overview-person"><button type="button" className="payroll-overview-person-link" title="Abrir folha do funcionário" onClick={()=>openEmployeePayroll(row)}><strong>{row.funcionario_nome}</strong><small>{row.cargo_nome||'Sem cargo'}</small></button></th>{overviewColumns.map(column=><SmartCell key={column.key} row={row} column={column}/>)}<td className="payroll-overview-total-cell">{brl(row.total_funcionario_centavos)}</td><td className="payroll-overview-cost-cell">{brl(row.custo_empresa_centavos)}</td></tr>)}
          {data.company_expenses?.length>0&&<>
          <tr className="payroll-overview-section-row"><th colSpan={overviewColumns.length+3}>Despesas da empresa</th></tr>
          {data.company_expenses.map((row:any)=><tr key={'expense-'+row.id}><th className="payroll-overview-sticky payroll-overview-person"><strong>{row.descricao}</strong><small>{row.categoria_nome||'Outras despesas'}</small></th><td colSpan={overviewColumns.length} className="payroll-overview-company-space">Conta a pagar da competência</td><td className="payroll-overview-empty">—</td><td><button className="payroll-overview-cell payroll-overview-company-cell" onClick={()=>openCompanyExpenseDetail(row)} title="Ver origem do valor">{brl(row.valor_centavos)}</button></td></tr>)}
          </>}
          <tr className="payroll-overview-total"><th className="payroll-overview-sticky">Total da competência</th>{overviewColumns.map(column=><td key={column.key}>{overviewMoney(Number(data.totals?.by_column_centavos?.[column.key]||0),column.group)}</td>)}<td>{brl(data.totals?.total_funcionarios_centavos||0)}</td><td>{brl(data.totals?.custo_competencia_centavos||0)}</td></tr>
        </tbody>
      </table></div>
    </Card>
  }

  return <>
    <RhMigrationNotice/>
    <PageHeader title={`Folha de ${monthName(competencia)}`} description="O que cada pessoa recebe no mês e o que falta pagar." actions={tab==='funcionarios'?<div className="header-actions"><Button variant="secondary" icon={<ArrowLeft size={16}/>} onClick={()=>setTab('pessoas')}>Voltar para a folha</Button>{employee&&<Button icon={<Plus size={16}/>} onClick={()=>openVariable()}>Lançar adicional ou desconto</Button>}</div>:<div className="header-actions payroll-overview-actions"><Button variant="secondary" icon={<Download size={15}/>} disabled={!!exporting} onClick={()=>exportOverview('xlsx')}>{exporting==='xlsx'?'Exportando...':'Excel'}</Button><Button variant="secondary" icon={<FileText size={15}/>} disabled={!!exporting} onClick={()=>exportOverview('pdf')}>{exporting==='pdf'?'Exportando...':'PDF'}</Button><Button variant="secondary" icon={<UploadCloud size={16}/>} onClick={()=>setImportModal(true)}>Importar planilha</Button></div>}/>
    <Card className="payroll-overview-filter">
      <Field label="Competência"><input type="month" value={competencia} disabled={confirming} onChange={event=>setCompetencia(event.target.value)}/></Field>
      {tab==='funcionarios'?<Field label="Funcionário" wide><select value={employee} onChange={event=>setEmployee(event.target.value)}><option value="">Selecione um funcionário...</option>{employees.data?.map((item:any)=><option key={item.id} value={item.id}>{item.nome} · CPF {item.cpf||'não informado'} · {cargos.data?.find((cargo:any)=>cargo.id===item.cargo_id)?.nome||'Sem cargo'}</option>)}</select></Field>:<>
        <Field label="Empresa"><select value={empresaId} disabled={confirming} onChange={event=>update({empresaId:event.target.value})}><option value="">Todas</option>{companies.data?.map((item:any)=><option key={item.id} value={item.id}>{item.nome_fantasia||item.razao_social}</option>)}</select></Field>
        <Field label="Obra"><select value={obraId} disabled={confirming} onChange={event=>update({obraId:event.target.value})}><option value="">Todas as obras</option>{works.data?.map((item:any)=><option key={item.id} value={item.id}>{item.nome}</option>)}</select></Field>
      </>}
    </Card>
    {tab!=='funcionarios'&&<div className="toolbar payroll-tabs"><Segmented value={tab} onChange={setTab} options={[{value:'pessoas',label:'Pessoas'},{value:'overview',label:'Planilha completa'},{value:'empresa',label:'Encargos e despesas da empresa'}]}/>{tab==='overview'&&<label className="payroll-zoom-control">Tamanho <select aria-label="Tamanho da planilha" value={tableZoom} onChange={event=>setTableZoom(Number(event.target.value))}>{[100,125,150,175,200].map(value=><option key={value} value={value}>{value}%</option>)}</select></label>}</div>}

    {tab==='pessoas'?peopleView():tab==='overview'?<OverviewMatrix/>:tab==='empresa'?companyExpenses():!employee?<Card><Empty title={employees.data&&!employees.data.length?"Nenhum funcionário ativo cadastrado":"Selecione um funcionário"} description={employees.data&&!employees.data.length?"Cadastre ou ative um funcionário em RH para que ele apareça aqui.":"Os valores fixos do cargo serão preparados automaticamente para a competência escolhida."} action={employees.data&&!employees.data.length?<Link className="button button-secondary" to={ROUTES.rhEmployees}>Ir para Funcionários</Link>:undefined}/></Card>:payroll.loading?<Card><Loading label="Preparando valores fixos e pagamentos..."/></Card>:payroll.data&&<>
      <div className="employee-payroll-banner"><span className="employee-banner-avatar">{selectedEmployee?.nome?.slice(0,1).toUpperCase()}</span><div><strong>{selectedEmployee?.nome}</strong><span>{selectedCargo?.nome||'Sem cargo'} · {competenceLabel(competencia)}</span></div><div className="banner-total"><small>Total previsto</small><b>{brl(totalAll.credito-totalAll.desconto)}</b></div></div>
      <div className="payroll-summary-grid"><Card><span>Proventos</span><strong className="amount-positive">{brl(totalAll.credito)}</strong></Card><Card><span>Descontos</span><strong className="amount-negative">{brl(totalAll.desconto)}</strong></Card><Card><span>Líquido</span><strong>{brl(totalAll.credito-totalAll.desconto)}</strong></Card></div>

      <Card className="payroll-period-card">
        <div className="payroll-period-header"><div><h2>1ª Quinzena — Pagamento mensal</h2><p>Salário e benefícios fixos vinculados ao cargo.</p></div>{(payment(1)||hasPaidOnly(first))?<Status value="pago"/>:<span className="status status-warning"><Clock3 size={12}/> Pendente</span>}</div>
        <div className="payroll-period-body"><h3>Valores fixos</h3><div className="fixed-values-grid">{first.filter((row:any)=>!row.editavel).map((row:any)=><label key={row.id}><span>{row.descricao}</span><div className="locked-value">{brl(row.valor_centavos)}<small>{row.status==='pago'?'Pago':'Vinculado ao cargo'}</small></div></label>)}</div>
        <div className="variable-heading"><h3>Variáveis da competência</h3>{!payment(1)&&<Button variant="secondary" icon={<Plus size={14}/>} onClick={()=>openVariable(undefined,1)}>Adicionar</Button>}</div><VariableRows items={first}/></div>
        <div className="payroll-total-bar"><div><span>Total bruto</span><strong className="amount-positive">{brl(firstTotals.credito)}</strong></div><div><span>Descontos</span><strong className="amount-negative">{brl(firstTotals.desconto)}</strong></div><div className="payroll-payable"><span>A pagar</span><strong>{brl(amountPending(first))}</strong></div><div className="payroll-actions">{payment(1)?<span className="paid-confirmation"><CheckCircle2 size={17}/> Pago em {payment(1).data}</span>:hasPaidOnly(first)?<span className="paid-confirmation">Créditos baixados</span>:<><span className="payroll-save-state">{first.some((row:any)=>row.id<0)?'Prévia do cadastro · ainda não gravada':'Lançamentos já salvos · pagamento pendente'}</span><Button icon={<CheckCircle2 size={16}/>} onClick={()=>confirm(1)}>Confirmar pagamento</Button></>}</div></div>
      </Card>

      <Card className="payroll-period-card second-period">
        <div className="payroll-period-header"><div><h2>2ª Quinzena — Vale / adiantamento</h2><p>Este valor pode ser alterado e será considerado no fechamento.</p></div>{(payment(2)||hasPaidOnly(second))?<Status value="pago"/>:<span className="status status-warning"><Clock3 size={12}/> Pendente</span>}</div>
        <div className="payroll-period-body"><VariableRows items={second}/>{!second.length&&!payment(2)&&<Empty title="Nenhum adiantamento lançado" description="Adicione somente quando houver vale, permuta ou outro valor variável." action={<Button variant="secondary" icon={<Plus size={14}/>} onClick={()=>openVariable(undefined,2)}>Adicionar vale</Button>}/>}</div>
        <div className="payroll-total-bar compact"><div className="payroll-payable"><span>A pagar</span><strong>{brl(amountPending(second))}</strong></div><div className="payroll-actions">{payment(2)?<span className="paid-confirmation"><CheckCircle2 size={17}/> Pago em {payment(2).data}</span>:hasPaidOnly(second)?<span className="paid-confirmation">Créditos baixados</span>:<Button icon={<CheckCircle2 size={16}/>} disabled={!second.length} onClick={()=>confirm(2)}>Confirmar pagamento</Button>}</div></div>
      </Card>
    </>}
    {message&&<div className="success-box" style={{marginTop:14}}>{message}</div>}
    <PayrollImportModal open={importModal} onClose={()=>setImportModal(false)} competencia={competencia} empresaId={importCompanyId} obraId={obraId} onImported={()=>setVersion(value=>value+1)}/>
    <Modal open={!!cellDetail} title="Origem do valor" onClose={()=>setCellDetail(null)} size="sm">{cellDetail&&<div className="modal-body payroll-source-detail"><div className="payroll-source-heading"><span className="payroll-source-icon"><Info size={18}/></span><div><strong>{cellDetail.title}</strong><small>{cellDetail.subtitle}</small></div><b>{brl(cellDetail.group==='descontos'?-Math.abs(cellDetail.value):cellDetail.value)}</b></div><div className="payroll-source-list">{cellDetail.sources?.length?cellDetail.sources.map((source:any,index:number)=><div className="payroll-source-row" key={(source.kind||'source')+'-'+(source.id||index)}><div><strong>{source.id<0?'Prévia do cadastro, ainda não gravada':<>{source.kind==='conta'?'Conta a pagar':'Lançamento da folha'} #{source.id||'—'}</>}</strong><small>{source.origem?('Origem: '+source.origem):'Origem registrada no lançamento'}{source.importacao_linha_id?(' · linha importada #'+source.importacao_linha_id):''}</small></div>{source.kind==='folha_lancamento'&&source.origem==='variavel'&&<Button variant="secondary" onClick={()=>void editMatrixSource(source)}>Editar variável</Button>}</div>):<div className="notice">Nenhuma referência de origem foi encontrada para este valor.</div>}</div><div className="payroll-source-actions">{cellDetail.kind==='employee'?<Button variant="secondary" onClick={()=>{setEmployee(String(cellDetail.employeeId));setTab('funcionarios');setCellDetail(null)}}>Abrir funcionário</Button>:<Link className="button button-secondary" to={'/financeiro?' + new URLSearchParams({ tipo: 'pagar', competencia, empresa: empresaId, obra: obraId })} onClick={()=>setCellDetail(null)}>Abrir contas a pagar</Link>}</div></div>}</Modal>
    <Modal open={!!review} title={review?`Pagar ${new Set(review.rows.map(row=>row.quinzena)).size>1?'as duas quinzenas':`${review.rows[0]?.quinzena}ª quinzena`} de ${monthName(review.competencia)}`:'Pagar quinzena'} size="lg" onClose={() => { if (!confirming) setReview(null) }}>
      {review && <form onSubmit={confirmBatch}>
        <div className="modal-body">
          <p>Registre aqui o que já foi pago. O sistema não faz a transferência. A data e a forma valem para todas as pessoas marcadas.</p>
          <strong aria-live="polite">{people(new Set(chosen.map(row => row.funcionario_id)).size)}, {brl(paymentTotal(chosen))}</strong>
          <div className="table-wrap payroll-review-table"><table className="data-table">
            <thead><tr><th>Pessoa</th><th className="number">Valor</th></tr></thead>
            <tbody>{review.rows.map(row => <tr key={paymentKey(row)}><td><label className="payroll-pick"><input type="checkbox" checked={!excluded.includes(paymentKey(row))} disabled={confirming} onChange={event => setExcluded(event.target.checked ? excluded.filter(key => key !== paymentKey(row)) : [...excluded, paymentKey(row)])}/><span>{row.funcionario_nome}{new Set(review.rows.map(item => item.quinzena)).size > 1 && <small>{row.quinzena}ª quinzena</small>}</span></label></td><td className="number">{brl(row.valor_centavos)}</td></tr>)}</tbody>
          </table></div>
          <div className="form-grid">
            <Field label="Data do pagamento" required><input type="date" required max={today()} value={paymentDate} disabled={confirming} onChange={event => setPaymentDate(event.target.value)}/></Field>
            <Field label="Forma de pagamento" required><select required value={paymentMethod} disabled={confirming} onChange={event => setPaymentMethod(event.target.value)}>
              <option value="">Selecione a forma</option>{paymentMethods.map(method => <option key={method}>{method}</option>)}
            </select></Field>
          </div>
          {review.competencia !== competencia && <p role="alert">A competência mudou. Feche esta janela e abra de novo.</p>}
        </div>
        <div className="form-actions">
          <Button variant="secondary" disabled={confirming} onClick={() => setReview(null)}>Cancelar</Button>
          <Button type="submit" disabled={confirming || !chosen.length || !paymentDate || !paymentMethod || review.competencia !== competencia}>{confirming ? 'Registrando pagamentos…' : 'Registrar pagamentos'}</Button>
        </div>
      </form>}
    </Modal>

    <Modal open={recalculateOpen} title="Recalcular folha paga" size="sm" onClose={() => { if (!generating) setRecalculateOpen(false) }}>
      <div className="modal-body"><p>A folha de {competenceLabel(competencia)} já está paga. Recalcular troca salários e benefícios de quem ainda não tem pagamento confirmado pelos valores de hoje do cadastro, e o total da conta pode mudar.</p></div>
      <div className="form-actions"><Button variant="secondary" disabled={generating} onClick={() => setRecalculateOpen(false)}>Cancelar</Button><Button disabled={generating} onClick={() => void generatePayroll(true)}>{generating ? 'Recalculando…' : 'Recalcular'}</Button></div>
    </Modal>

    <Modal open={modal} title={form.id?'Editar lançamento':'Lançar adicional ou desconto'} onClose={()=>setModal(false)}><form onSubmit={submit}><div className="modal-body form-grid"><Field label="Funcionário" wide><div className="readonly-person"><UserRound size={17}/>{selectedEmployee?.nome} · CPF {selectedEmployee?.cpf||'não informado'}</div></Field><Field label="Rubrica" required><select value={form.tipo} onChange={selectType}>{variables.map(item=><option value={item.tipo} key={item.tipo}>{item.descricao}</option>)}</select></Field><Field label="Natureza"><select value={form.natureza} onChange={event=>setForm({...form,natureza:event.target.value})}><option value="credito">Crédito</option><option value="desconto">Desconto</option></select></Field><Field label="Quinzena"><select value={form.quinzena} onChange={event=>setForm({...form,quinzena:Number(event.target.value)})}><option value="1">1ª quinzena</option><option value="2">2ª quinzena</option></select></Field><Field label="Valor" required><input required value={form.valor} onChange={event=>setForm({...form,valor:event.target.value})} placeholder="0,00"/></Field><Field label="Data"><input type="date" value={form.data||today()} onChange={event=>setForm({...form,data:event.target.value})}/></Field>{formError&&<p role="alert" className="field-wide" style={{color:"#a32636",margin:0}}>{formError}</p>}</div><FormActions onCancel={()=>setModal(false)} submitLabel="Salvar lançamento"/></form></Modal>
  </>
}
