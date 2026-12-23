import { ROUTES } from '../routes/registry'
import { RhMigrationNotice } from "../components/RhMigrationNotice"
import { Link } from 'react-router-dom'
import { useWorkContext } from '../hooks/useWorkContext'
import { CheckCircle2, Clock3, Download, Edit3, FileText, Info, Plus, Trash2, UploadCloud, UserRound } from 'lucide-react'
import { FormEvent, useState } from 'react'
import { brDate, brl, competenceLabel, toCents, today } from '../utils/format'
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
  const [tab,setTab]=useState('overview')
  const [pendingCompany, setPendingCompany] = useState('')
  const [pendingPeriod, setPendingPeriod] = useState('')
  const [selection, setSelection] = useState<{ scope: string; keys: string[] }>({ scope: '', keys: [] })
  const [review, setReview] = useState<{ competencia: string; rows: PendingPayment[] } | null>(null)
  const [paymentDate, setPaymentDate] = useState(today)
  const [paymentMethod, setPaymentMethod] = useState('')
  const [confirming, setConfirming] = useState(false)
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
  const overview=useAsync(()=>['overview','empresa'].includes(tab)?window.fluxoDre.folha.overview({competencia,empresa_id:empresaId?Number(empresaId):null,obra_id:obraId?Number(obraId):null}):Promise.resolve(null),[tab,competencia,empresaId,obraId,version])
  const pending=useAsync(()=>tab==='pendentes'?window.fluxoDre.folha.pending(competencia):Promise.resolve([]),[tab,competencia,version])
  const pendingRows: PendingPayment[] = (pending.data || []).filter(row => row.competencia === competencia)
  const pendingScope = `${competencia}:${pendingCompany}:${pendingPeriod}`
  const companyByEmployee = new Map<number, string>((employees.data || []).map(item => [Number(item.id), String(item.empresa_id || '')]))
  const visiblePending = pendingRows.filter(row =>
    (!pendingPeriod || String(row.quinzena) === pendingPeriod) &&
    (!pendingCompany || companyByEmployee.get(row.funcionario_id) === pendingCompany)
  )
  const selectablePending = visiblePending.filter(row => row.valor_centavos > 0)
  const selectedKeys = selection.scope === pendingScope ? selection.keys : []
  const selectedPending = selectablePending.filter(row => selectedKeys.includes(paymentKey(row)))
  const allPendingSelected = selectablePending.length > 0 && selectedPending.length === selectablePending.length
  const selectPending = (keys: string[]) => setSelection({ scope: pendingScope, keys })

  const openPaymentReview = () => {
    setPaymentDate(today())
    setPaymentMethod('')
    setReview({ competencia, rows: selectedPending })
  }

  const confirmBatch = async (event: FormEvent) => {
    event.preventDefault()
    if (!review || review.competencia !== competencia || confirming || !paymentDate || paymentDate > today() || !paymentMethods.includes(paymentMethod)) return
    setConfirming(true)
    const confirmed: string[] = []
    const failures: string[] = []
    try {
      const latest = await window.fluxoDre.folha.pending(review.competencia)
      for (const row of review.rows) {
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
      failures.push(`Falha ao consultar as pendências. ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setBatchResult({ competencia: review.competencia, confirmed, failures })
      setSelection({ scope: '', keys: [] })
      setReview(null)
      setVersion(value => value + 1)
      setConfirming(false)
    }
  }

  const payroll=useAsync(()=>tab==='funcionarios'&&employee?window.fluxoDre.folha.employee({funcionario_id:Number(employee),competencia}):Promise.resolve(null),[tab,employee,competencia,version])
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
    setForm({...variable,valor:'',data:today()})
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

  const openVariable=(row?:any,quinzena=1)=>{setForm(row?{...row,valor:(row.valor_centavos/100).toFixed(2).replace('.',',')}:{tipo:quinzena===2?'vale_salario':'diaria',descricao:quinzena===2?'Vale / adiantamento':'Diária',natureza:'credito',quinzena,valor:''});setModal(true)}
  const submit=async(event:FormEvent)=>{event.preventDefault();await window.fluxoDre.folha.saveVariable({...form,funcionario_id:Number(employee),competencia,valor_centavos:toCents(form.valor)});setModal(false);setVersion(v=>v+1);setMessage('Lançamento salvo.')}
  const selectType=(event:React.ChangeEvent<HTMLSelectElement>)=>{const item=variables.find(x=>x.tipo===event.target.value)!;setForm({...form,...item,quinzena:item.quinzena||form.quinzena})}
  const confirm=async(quinzena:number)=>{setMessage('');try{const result:any=await window.fluxoDre.folha.confirm({funcionario_id:Number(employee),competencia,quinzena,data:today(),forma_pagamento:'PIX',expectedRevision:payroll.data?.sheet?.revision,expectedAmount:amountPending(quinzena===1?first:second)});setVersion(v=>v+1);if(quinzena===1)setMessage(result?.documentError?'Pagamento confirmado, mas os documentos mensais não foram gerados: '+result.documentError:typeof window.fluxoDre?.ponto?.generate!=='function'?'Pagamento confirmado. Emita os documentos no módulo de ponto.':'Pagamento confirmado. A ficha de ponto e os recibos mensais foram gerados juntos na pasta do mês.');else setMessage(`${quinzena}ª quinzena confirmada e registrada.`)}catch(error:any){setMessage(error?.message||String(error))}}
  const VariableRows=({items}:{items:any[]})=><div className="variable-list">{items.filter(row=>row.editavel).map((row:any)=><div className="variable-row" key={row.id}><div><strong>{row.descricao}</strong><small>{row.natureza==='desconto'?'Desconto variável':'Crédito variável'}{row.status==='pago'?' · Pago':''}</small></div><span className={row.natureza==='desconto'?'amount-negative':'amount-positive'}>{brl(row.valor_centavos)}</span>{row.status!=='pago'&&<div className="row-actions"><button className="icon-button" onClick={()=>{openVariable(row);setModal(true)}}><Edit3 size={14}/></button><button className="icon-button danger-icon" onClick={async()=>{await window.fluxoDre.folha.removeVariable(row.id);setVersion(v=>v+1)}}><Trash2 size={14}/></button></div>}</div>)}</div>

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
    return <Card className="company-expenses-card payroll-review-card">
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

  const pendingPayments = () => {
    const lookupError = pending.error || (pendingCompany && (employees.error || companies.error))
    const loading = pending.loading || (pendingCompany && (employees.loading || companies.loading))
    const result = batchResult?.competencia === competencia ? batchResult : null
    return <Card className="pending-card payroll-review-card">
      <div className="section-heading">
        <div><h2>Pagamentos pendentes</h2><p>Quinzenas aguardando confirmação em {competenceLabel(competencia)}.</p></div>
      </div>
      {result && <div className="payroll-batch-result" role="status">
        <strong>{result.confirmed.length} baixa(s) registrada(s){result.failures.length > 0 && ` · ${result.failures.length} ocorrência(s) para revisar`}</strong>
        {result.confirmed.length > 0 && <details><summary>Ver pagamentos confirmados</summary><ul>{result.confirmed.map(label => <li key={label}>{label}</li>)}</ul></details>}
        {result.failures.length > 0 && <ul>{result.failures.map((text, index) => <li key={index}>{text}</li>)}</ul>}
      </div>}
      {loading ? <Loading label="Carregando pagamentos..."/> : lookupError ? <Empty title="Não foi possível carregar os pagamentos" description={lookupError.message}
        action={<Button variant="secondary" onClick={() => { void pending.reload(); if (employees.error) void employees.reload(); if (companies.error) void companies.reload() }}>Tentar novamente</Button>}/>
      : visiblePending.length > 0 ? <>
        <div className="payroll-batch-actions">
          <strong>{selectedPending.length} selecionado(s) · {brl(paymentTotal(selectedPending))}</strong>
          <Button disabled={!selectedPending.length || confirming} onClick={openPaymentReview}>Revisar baixa</Button>
        </div>
        <div className="table-wrap"><table className="data-table payroll-pending-table">
          <thead><tr><th><input type="checkbox" aria-label="Selecionar todos os pagamentos com valor positivo visíveis"
            checked={allPendingSelected} disabled={!selectablePending.length || confirming}
            onChange={event => selectPending(event.target.checked ? selectablePending.map(paymentKey) : [])}/></th>
            <th>Funcionário</th><th>Cargo</th><th>Quinzena</th><th>Valor previsto</th><th>Status</th><th>Ações</th></tr></thead>
          <tbody>{visiblePending.map(row => {
            const key = paymentKey(row)
            return <tr key={key}><td><input type="checkbox" aria-label={`Selecionar ${row.funcionario_nome}, ${row.quinzena}ª quinzena`}
              checked={selectedKeys.includes(key)} disabled={row.valor_centavos <= 0 || confirming}
              onChange={event => selectPending(event.target.checked ? [...selectedKeys, key] : selectedKeys.filter(item => item !== key))}/></td>
              <td><strong>{row.funcionario_nome}</strong></td><td>{row.cargo_nome || 'Sem cargo'}</td><td>{row.quinzena}ª quinzena</td>
              <td className="money-cell">{brl(row.valor_centavos)}</td><td><Status value="pendente"/></td>
              <td><Button variant="secondary" disabled={confirming} onClick={() => openEmployeePayroll(row)}>Revisar</Button></td>
            </tr>
          })}</tbody>
        </table></div>
      </> : pendingRows.length > 0 ? <Empty title="Nenhum pagamento para estes filtros" description="Altere a empresa ou a quinzena para consultar outros pagamentos."
        action={<Button variant="secondary" onClick={() => { setPendingCompany(''); setPendingPeriod(''); selectPending([]) }}>Limpar filtros</Button>}/>
      : <div className="state payroll-review-success"><CheckCircle2/><strong>Tudo confirmado</strong><p>Não há pagamentos pendentes em {competenceLabel(competencia)}.</p></div>}
    </Card>
  }

  const OverviewMatrix=()=>{
    if(overview.loading)return <Card><Loading label="Consolidando folha e despesas da competência..."/></Card>
    const data=overview.data
    if(!data)return <Card><Empty title="Não foi possível carregar a visão geral" description="Revise a competência e tente novamente."/></Card>
    if(!data.employees?.length&&!data.company_expenses?.length)return <Card><Empty title="Sem dados nesta competência" description="A visão geral será preenchida a partir da folha e das contas a pagar."/></Card>
    return <Card className="payroll-overview-card">
      <div className="payroll-overview-intro"><div><h2>Visão geral da competência</h2><p>Clique em um valor para ver sua origem e editar variáveis pendentes. Células vazias das rubricas variáveis permitem novos lançamentos; salário, benefícios e encargos permanecem protegidos.</p></div><span>{competenceLabel(competencia)}</span></div>
      <div className="payroll-overview-wrap"><table className="payroll-overview-table" style={{zoom:tableZoom/100}}>
        <thead>
          <tr><th rowSpan={2} className="payroll-overview-sticky">Funcionário / despesa</th>{overviewGroups.map(group=><th key={group.key} colSpan={group.columns.length} className={'overview-group '+group.key}>{group.label}</th>)}<th rowSpan={2} className="overview-total-head">Total funcionário</th><th rowSpan={2} className="overview-cost-head">Custo empresa</th></tr>
          <tr>{overviewGroups.flatMap(group=>group.columns.map(column=><th key={column.key} className={'overview-subhead '+group.key}>{column.label}</th>))}</tr>
        </thead>
        <tbody>
          {data.employees.map((row:any)=><tr key={row.funcionario_id}><th className="payroll-overview-sticky payroll-overview-person"><button type="button" className="payroll-overview-person-link" title="Abrir folha do funcionário" onClick={()=>openEmployeePayroll(row)}><strong>{row.funcionario_nome}</strong><small>{row.cargo_nome||'Sem cargo'}</small></button></th>{overviewColumns.map(column=><SmartCell key={column.key} row={row} column={column}/>)}<td className="payroll-overview-total-cell">{brl(row.total_funcionario_centavos)}</td><td className="payroll-overview-cost-cell">{brl(row.custo_empresa_centavos)}</td></tr>)}
          <tr className="payroll-overview-section-row"><th colSpan={overviewColumns.length+3}>Despesas da empresa</th></tr>
          {data.company_expenses.map((row:any)=><tr key={'expense-'+row.id}><th className="payroll-overview-sticky payroll-overview-person"><strong>{row.descricao}</strong><small>{row.categoria_nome||'Outras despesas'}</small></th><td colSpan={overviewColumns.length} className="payroll-overview-company-space">Conta a pagar da competência</td><td className="payroll-overview-empty">—</td><td><button className="payroll-overview-cell payroll-overview-company-cell" onClick={()=>openCompanyExpenseDetail(row)} title="Ver origem do valor">{brl(row.valor_centavos)}</button></td></tr>)}
          <tr className="payroll-overview-total"><th className="payroll-overview-sticky">TOTAL DA COMPETÊNCIA</th>{overviewColumns.map(column=><td key={column.key}>{overviewMoney(Number(data.totals?.by_column_centavos?.[column.key]||0),column.group)}</td>)}<td>{brl(data.totals?.total_funcionarios_centavos||0)}</td><td>{brl(data.totals?.custo_competencia_centavos||0)}</td></tr>
        </tbody>
      </table></div>
    </Card>
  }

  return <>
    <RhMigrationNotice/>
    <PageHeader title="Controle de pagamento" description="Folha, benefícios, descontos, encargos e despesas da empresa por competência." actions={tab==='overview'?<div className="header-actions payroll-overview-actions"><Button variant="secondary" icon={<Download size={15}/>} disabled={!!exporting} onClick={()=>exportOverview('xlsx')}>{exporting==='xlsx'?'Exportando...':'Excel'}</Button><Button variant="secondary" icon={<FileText size={15}/>} disabled={!!exporting} onClick={()=>exportOverview('pdf')}>{exporting==='pdf'?'Exportando...':'PDF'}</Button><Button icon={<UploadCloud size={16}/>} onClick={()=>setImportModal(true)}>Importar planilha</Button></div>:tab==='funcionarios'&&employee?<Button icon={<Plus size={16}/>} onClick={()=>{openVariable();setModal(true)}}>Novo variável</Button>:null}/>
    <div className="toolbar payroll-tabs"><Segmented value={tab} onChange={setTab} options={[{value:'overview',label:'Visão geral'},{value:'funcionarios',label:'Funcionários'},{value:'empresa',label:'Encargos da empresa'},{value:'pendentes',label:'Pendentes'}]}/>{tab==='overview'&&<label className="payroll-zoom-control">Planilha <select aria-label="Tamanho da planilha" value={tableZoom} onChange={event=>setTableZoom(Number(event.target.value))}>{[100,125,150,175,200].map(value=><option key={value} value={value}>{value}%</option>)}</select></label>}</div>
    {['overview','empresa'].includes(tab)?<Card className="payroll-overview-filter"><Field label="Competência"><input type="month" value={competencia} onChange={event=>setCompetencia(event.target.value)}/></Field><Field label="Empresa"><select value={empresaId} onChange={event=>update({empresaId:event.target.value})}><option value="">Todas</option>{companies.data?.map((item:any)=><option key={item.id} value={item.id}>{item.nome_fantasia||item.razao_social}</option>)}</select></Field><Field label="Obra"><select value={obraId} onChange={event=>update({obraId:event.target.value})}><option value="">Todas as obras</option>{works.data?.map((item:any)=><option key={item.id} value={item.id}>{item.nome}</option>)}</select></Field></Card>:tab==='pendentes'?<Card className="payroll-pending-filter payroll-review-filters">
      <Field label="Competência"><input type="month" value={competencia} disabled={confirming} onChange={event => { selectPending([]); setCompetencia(event.target.value) }}/></Field>
      <Field label="Empresa"><select value={pendingCompany} disabled={confirming || !!companies.error} onChange={event => { selectPending([]); setPendingCompany(event.target.value) }}>
        <option value="">Todas</option>{companies.data?.map(item => <option key={item.id} value={item.id}>{item.nome_fantasia || item.razao_social}</option>)}
      </select></Field>
      <Field label="Quinzena"><select value={pendingPeriod} disabled={confirming} onChange={event => { selectPending([]); setPendingPeriod(event.target.value) }}>
        <option value="">Todas</option><option value="1">1ª quinzena</option><option value="2">2ª quinzena</option>
      </select></Field>
    </Card>:<Card className="payroll-filter"><Field label="Funcionário" wide><select value={employee} onChange={event=>setEmployee(event.target.value)}><option value="">Selecione um funcionário...</option>{employees.data?.map((item:any)=><option key={item.id} value={item.id}>{item.nome} · CPF {item.cpf||'não informado'} · {cargos.data?.find((cargo:any)=>cargo.id===item.cargo_id)?.nome||'Sem cargo'}</option>)}</select></Field><Field label="Competência"><input type="month" value={competencia} onChange={event=>setCompetencia(event.target.value)}/></Field></Card>}

    {tab==='overview'?<OverviewMatrix/>:tab==='empresa'?companyExpenses():tab==='pendentes'?pendingPayments():!employee?<Card><Empty title={employees.data&&!employees.data.length?"Nenhum funcionário ativo cadastrado":"Selecione um funcionário"} description={employees.data&&!employees.data.length?"Cadastre ou ative um funcionário em RH para que ele apareça aqui.":"Os valores fixos do cargo serão preparados automaticamente para a competência escolhida."} action={employees.data&&!employees.data.length?<Link className="button button-secondary" to={ROUTES.rhEmployees}>Ir para Funcionários</Link>:undefined}/></Card>:payroll.loading?<Card><Loading label="Preparando valores fixos e pagamentos..."/></Card>:payroll.data&&<>
      <div className="employee-payroll-banner"><span className="employee-banner-avatar">{selectedEmployee?.nome?.slice(0,1).toUpperCase()}</span><div><strong>{selectedEmployee?.nome}</strong><span>{selectedCargo?.nome||'Sem cargo'} · {competenceLabel(competencia)}</span></div><div className="banner-total"><small>Total previsto</small><b>{brl(totalAll.credito-totalAll.desconto)}</b></div></div>
      <div className="payroll-summary-grid"><Card><span>Proventos</span><strong className="amount-positive">{brl(totalAll.credito)}</strong></Card><Card><span>Descontos</span><strong className="amount-negative">{brl(totalAll.desconto)}</strong></Card><Card><span>Líquido</span><strong>{brl(totalAll.credito-totalAll.desconto)}</strong></Card></div>

      <Card className="payroll-period-card">
        <div className="payroll-period-header"><div><h2>1ª Quinzena — Pagamento mensal</h2><p>Salário e benefícios fixos vinculados ao cargo.</p></div>{(payment(1)||hasPaidOnly(first))?<Status value="pago"/>:<span className="status status-warning"><Clock3 size={12}/> Pendente</span>}</div>
        <div className="payroll-period-body"><h3>Valores fixos</h3><div className="fixed-values-grid">{first.filter((row:any)=>!row.editavel).map((row:any)=><label key={row.id}><span>{row.descricao}</span><div className="locked-value">{brl(row.valor_centavos)}<small>{row.status==='pago'?'Pago':'Vinculado ao cargo'}</small></div></label>)}</div>
        <div className="variable-heading"><h3>Variáveis da competência</h3>{!payment(1)&&<Button variant="secondary" icon={<Plus size={14}/>} onClick={()=>{openVariable(undefined,1);setModal(true)}}>Adicionar</Button>}</div><VariableRows items={first}/></div>
        <div className="payroll-total-bar"><div><span>Total bruto</span><strong className="amount-positive">{brl(firstTotals.credito)}</strong></div><div><span>Descontos</span><strong className="amount-negative">{brl(firstTotals.desconto)}</strong></div><div className="payroll-payable"><span>A pagar</span><strong>{brl(amountPending(first))}</strong></div><div className="payroll-actions">{payment(1)?<span className="paid-confirmation"><CheckCircle2 size={17}/> Pago em {payment(1).data}</span>:hasPaidOnly(first)?<span className="paid-confirmation">Créditos baixados</span>:<><span className="payroll-save-state">Lançamentos já salvos · pagamento pendente</span><Button icon={<CheckCircle2 size={16}/>} onClick={()=>confirm(1)}>Confirmar pagamento</Button></>}</div></div>
      </Card>

      <Card className="payroll-period-card second-period">
        <div className="payroll-period-header"><div><h2>2ª Quinzena — Vale / adiantamento</h2><p>Este valor pode ser alterado e será considerado no fechamento.</p></div>{(payment(2)||hasPaidOnly(second))?<Status value="pago"/>:<span className="status status-warning"><Clock3 size={12}/> Pendente</span>}</div>
        <div className="payroll-period-body"><VariableRows items={second}/>{!second.length&&!payment(2)&&<Empty title="Nenhum adiantamento lançado" description="Adicione somente quando houver vale, permuta ou outro valor variável." action={<Button variant="secondary" icon={<Plus size={14}/>} onClick={()=>{openVariable(undefined,2);setModal(true)}}>Adicionar vale</Button>}/>}</div>
        <div className="payroll-total-bar compact"><div className="payroll-payable"><span>A pagar</span><strong>{brl(amountPending(second))}</strong></div><div className="payroll-actions">{payment(2)?<span className="paid-confirmation"><CheckCircle2 size={17}/> Pago em {payment(2).data}</span>:hasPaidOnly(second)?<span className="paid-confirmation">Créditos baixados</span>:<Button icon={<CheckCircle2 size={16}/>} disabled={!second.length} onClick={()=>confirm(2)}>Confirmar pagamento</Button>}</div></div>
      </Card>
    </>}
    {message&&<div className="success-box" style={{marginTop:14}}>{message}</div>}
    <PayrollImportModal open={importModal} onClose={()=>setImportModal(false)} competencia={competencia} empresaId={importCompanyId} obraId={obraId} onImported={()=>setVersion(value=>value+1)}/>
    <Modal open={!!cellDetail} title="Origem do valor" onClose={()=>setCellDetail(null)} size="sm">{cellDetail&&<div className="modal-body payroll-source-detail"><div className="payroll-source-heading"><span className="payroll-source-icon"><Info size={18}/></span><div><strong>{cellDetail.title}</strong><small>{cellDetail.subtitle}</small></div><b>{brl(cellDetail.group==='descontos'?-Math.abs(cellDetail.value):cellDetail.value)}</b></div><div className="payroll-source-list">{cellDetail.sources?.length?cellDetail.sources.map((source:any,index:number)=><div className="payroll-source-row" key={(source.kind||'source')+'-'+(source.id||index)}><div><strong>{source.kind==='conta'?'Conta a pagar':'Lançamento da folha'} #{source.id||'—'}</strong><small>{source.origem?('Origem: '+source.origem):'Origem registrada no lançamento'}{source.importacao_linha_id?(' · linha importada #'+source.importacao_linha_id):''}</small></div>{source.kind==='folha_lancamento'&&source.origem==='variavel'&&<Button variant="secondary" onClick={()=>void editMatrixSource(source)}>Editar variável</Button>}</div>):<div className="notice">Nenhuma referência de origem foi encontrada para este valor.</div>}</div><div className="payroll-source-actions">{cellDetail.kind==='employee'?<Button variant="secondary" onClick={()=>{setEmployee(String(cellDetail.employeeId));setTab('funcionarios');setCellDetail(null)}}>Abrir funcionário</Button>:<Link className="button button-secondary" to={'/financeiro?' + new URLSearchParams({ tipo: 'pagar', competencia, empresa: empresaId, obra: obraId })} onClick={()=>setCellDetail(null)}>Abrir contas a pagar</Link>}</div></div>}</Modal>
    <Modal open={!!review} title="Revisar baixa em lote" size="lg" onClose={() => { if (!confirming) setReview(null) }}>
      {review && <form onSubmit={confirmBatch}>
        <div className="modal-body">
          <p>Confirme os pagamentos já realizados em {competenceLabel(review.competencia)}. A data e a forma serão aplicadas a todas as linhas.</p>
          <strong>{review.rows.length} pagamento(s) · {brl(paymentTotal(review.rows))}</strong>
          <div className="table-wrap payroll-review-table"><table className="data-table">
            <thead><tr><th>Funcionário</th><th>Quinzena</th><th className="number">Valor</th></tr></thead>
            <tbody>{review.rows.map(row => <tr key={paymentKey(row)}><td>{row.funcionario_nome}</td><td>{row.quinzena}ª quinzena</td><td className="number">{brl(row.valor_centavos)}</td></tr>)}</tbody>
          </table></div>
          <div className="form-grid">
            <Field label="Data do pagamento" required><input type="date" required max={today()} value={paymentDate} disabled={confirming} onChange={event => setPaymentDate(event.target.value)}/></Field>
            <Field label="Forma de pagamento" required><select required value={paymentMethod} disabled={confirming} onChange={event => setPaymentMethod(event.target.value)}>
              <option value="">Selecione a forma</option>{paymentMethods.map(method => <option key={method}>{method}</option>)}
            </select></Field>
          </div>
          {review.competencia !== competencia && <p role="alert">A competência mudou. Feche esta revisão e selecione os pagamentos novamente.</p>}
        </div>
        <div className="modal-footer">
          <Button variant="secondary" disabled={confirming} onClick={() => setReview(null)}>Cancelar</Button>
          <Button type="submit" disabled={confirming || !paymentDate || !paymentMethod || review.competencia !== competencia}>{confirming ? 'Registrando baixas…' : 'Confirmar pagamentos realizados'}</Button>
        </div>
      </form>}
    </Modal>

    <Modal open={modal} title={form.id?'Editar lançamento variável':'Novo lançamento variável'} onClose={()=>setModal(false)}><form onSubmit={submit}><div className="modal-body form-grid"><Field label="Funcionário" wide><div className="readonly-person"><UserRound size={17}/>{selectedEmployee?.nome} · CPF {selectedEmployee?.cpf||'não informado'}</div></Field><Field label="Rubrica" required><select value={form.tipo} onChange={selectType}>{variables.map(item=><option value={item.tipo} key={item.tipo}>{item.descricao}</option>)}</select></Field><Field label="Natureza"><select value={form.natureza} onChange={event=>setForm({...form,natureza:event.target.value})}><option value="credito">Crédito</option><option value="desconto">Desconto</option></select></Field><Field label="Quinzena"><select value={form.quinzena} onChange={event=>setForm({...form,quinzena:Number(event.target.value)})}><option value="1">1ª quinzena</option><option value="2">2ª quinzena</option></select></Field><Field label="Valor" required><input required value={form.valor} onChange={event=>setForm({...form,valor:event.target.value})} placeholder="0,00"/></Field><Field label="Data"><input type="date" value={form.data||today()} onChange={event=>setForm({...form,data:event.target.value})}/></Field></div><FormActions onCancel={()=>setModal(false)} submitLabel="Salvar lançamento"/></form></Modal>
  </>
}




