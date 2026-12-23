import { admittedIn, beforeAdmission } from '../utils/admission'
import { ROUTES } from '../routes/registry'
import HelpTip from '../components/HelpTip'
import { Link } from 'react-router-dom'
import ReceiptPolicySelection from '../components/ReceiptPolicySelection'
import TimeMatrixPanel from '../components/TimeMatrixPanel'
import FieldInboxCard from '../components/FieldInboxCard'
import { useWorkContext } from '../hooks/useWorkContext'
import { FileDown, Printer, RotateCcw, Save, Sparkles, UsersRound, FileSpreadsheet } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Button, Card, Empty, Field, Loading, Modal, PageHeader, Status } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { brl, competenceLabel, today } from '../utils/format'

const failureDetail=(item:any)=>item.nome+': '+(item.error||'Motivo não informado')

type ReceiptCredit = { id: number; descricao: string; valor_centavos: number }
type ReceiptReview = { funcionario_id: number; nome: string; credits: ReceiptCredit[]; error?: string }
type Generation = { month: string; employeeId?: number; openForPrinting?: boolean; marks?: any[] }
const paymentMethods = ['PIX', 'Transferência', 'Dinheiro', 'Boleto', 'Cartão']
type DocumentResult = { point?: { localPath?:string; path?:string }; receipt?: { localPath?:string; path?:string }; unsignedFolder?:string; receiptWarning?:string }

const typeLabels:Record<string,string>={trabalho:'Trabalho',falta:'Falta',ferias:'Férias',feriado:'Feriado',folga:'Folga',afastado:'Afastado',sabado:'Sábado',domingo:'Domingo'}

export default function TimeSheetPage(){
  const { competencia } = useWorkContext()
  const [employee,setEmployee]=useState('')
  const [version,setVersion]=useState(0)
  const [marks,setMarks]=useState<any[]>([])
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [output,setOutput]=useState({ month:'', pdf:'', folder:'' })
  const [receiptReview,setReceiptReview]=useState<{ generation: Generation; groups: ReceiptReview[] } | null>(null)
  const [paymentDate,setPaymentDate]=useState(today)
  const [paymentMethod,setPaymentMethod]=useState('')
  const [paymentNotice,setPaymentNotice]=useState('')
  const latestBatch=useAsync(()=>window.fluxoDre.ponto.generateAll({competencia,latestBatch:true}),[competencia])
  const [batchOpen,setBatchOpen]=useState(false)
  const [matrixOpen,setMatrixOpen]=useState(false)
  const [marksOpen,setMarksOpen]=useState(true)
  const [policyReady,setPolicyReady]=useState(false)
  const [policySaving,setPolicySaving]=useState(false)
  const policyState=useCallback((ready:boolean,saving:boolean)=>{setPolicyReady(ready);setPolicySaving(saving)},[])
  const documentBusy=busy||!!receiptReview||policySaving||!policyReady
  const employees=useAsync(()=>window.fluxoDre.funcionarios.list().then((rows:any[])=>rows.filter(row=>!row.deleted_at && String(row.status||'').trim().toLowerCase()==='ativo')),[])
  const cargos=useAsync(()=>window.fluxoDre.cargos.list(),[])
  const point=useAsync(()=>employee?window.fluxoDre.ponto.get({funcionario_id:Number(employee),competencia}):Promise.resolve(null),[employee,competencia,version])
  useEffect(()=>setMarks(point.data?.marks||[]),[point.data])
  const selected=employees.data?.find((item:any)=>item.id===Number(employee))
  // Trocou para um mês anterior à admissão: a pessoa ainda não tem ficha.
  useEffect(()=>{if(selected&&!admittedIn(selected,competencia))setEmployee('')},[selected,competencia])
  const cargo=cargos.data?.find((item:any)=>item.id===selected?.cargo_id)
  const update=(id:number,key:string,value:string)=>setMarks((rows)=>rows.map((row)=>{if(row.id!==id)return row;const next={...row,[key]:value};if(key==='tipo'&&value!=='trabalho'){next.entrada='';next.intervalo_saida='';next.intervalo_entrada='';next.saida='';next.observacoes=next.observacoes||typeLabels[value]||''}return next}))
  const autoFill=async()=>{setBusy(true);try{const result=await window.fluxoDre.ponto.autoFill({funcionario_id:Number(employee),competencia});setMarks(result.marks);setMessage('Marcações preenchidas. Revise as exceções antes de gerar documentos.')}finally{setBusy(false)}}
  const save=async()=>{setBusy(true);try{await window.fluxoDre.ponto.save({funcionario_id:Number(employee),competencia,marks});setVersion((v)=>v+1);setMessage('Ficha de ponto salva.')}finally{setBusy(false)}}
  const openDocument=async(filePath:string)=>{
    try {
      const error=await window.fluxoDre.documentos.open(filePath)
      if(error) setMessage('Não foi possível abrir o destino. '+error)
    } catch(error) { setMessage(String(error)) }
  }

  const generatePdfs = async (job: Generation) => {
    setOutput({ month: '', pdf: '', folder: '' })
    try {
      if (job.employeeId !== undefined) {
        const scope = { funcionario_id: job.employeeId, competencia: job.month }
        if (job.marks?.length) await window.fluxoDre.ponto.save({ ...scope, marks: job.marks })
        const documents: DocumentResult = await window.fluxoDre.ponto.generate(scope)
        const generated = documents.receipt || documents.point
        const pdf = generated?.localPath || generated?.path || ''
        setOutput({ month: job.month, pdf, folder: generated ? documents.unsignedFolder || '' : '' })
        const count = Number(Boolean(documents.point)) + Number(Boolean(documents.receipt))
        setMessage(count + ' PDF(s) gerado(s). ' + (documents.receiptWarning || ''))
        return
      }
      const result = await window.fluxoDre.ponto.generateAll({ competencia: job.month, paymentDate: today(), preview: true })
      const pdf = result.batchPdfPath
      setOutput({ month: job.month, pdf, folder: pdf.replace(/[\\/][^\\/]+$/, '') })
      const warnings = result.results.flatMap(item => !item.ok ? [failureDetail(item)] : item.documents?.receiptWarning ? [item.nome + ' · ' + item.documents.receiptWarning] : [])
      setMessage(result.documents + ' PDF(s) gerado(s).' + (warnings.length ? ' ' + warnings.join(' · ') : ''))
      setBatchOpen(false)
      void latestBatch.reload()
      if (job.openForPrinting && pdf) await openDocument(pdf)
    } catch (error) {
      setMessage(String(error))
    }
  }

  const startGeneration = async (job: Generation) => {
    setBusy(true)
    setMessage('')
    setPaymentNotice('')
    try {
      let groups: ReceiptReview[] = []
      try {
        if (job.employeeId !== undefined) {
          const credits: ReceiptCredit[] = await window.fluxoDre.ponto.generate({
            funcionario_id: job.employeeId, competencia: job.month, previewCredits: true
          })
          groups = [{ funcionario_id: job.employeeId, nome: selected?.nome || 'Funcionário', credits }]
        } else {
          groups = await window.fluxoDre.ponto.generateAll({ competencia: job.month, previewCredits: true })
        }
        const errors = groups.filter(group => group.error).map(group => group.nome + ' · ' + group.error)
        if (errors.length) setPaymentNotice('Não foi possível conferir alguns créditos. ' + errors.join(' · '))
      } catch (error) {
        setPaymentNotice('Não foi possível conferir os créditos. ' + String(error))
      }
      const pending = groups.filter(group => group.credits.length)
      if (pending.length) {
        setPaymentDate(today())
        setPaymentMethod('')
        setReceiptReview({ generation: job, groups: pending })
      } else {
        await generatePdfs(job)
      }
    } finally {
      setBusy(false)
    }
  }

  const finishGeneration = async (confirmPayment: boolean) => {
    if (!receiptReview || busy) return
    if (confirmPayment && (!paymentDate || paymentDate > today() || !paymentMethods.includes(paymentMethod))) return
    const { generation, groups } = receiptReview
    setBusy(true)
    try {
      if (confirmPayment) {
        let confirmed = 0
        const failures: string[] = []
        for (const group of groups) {
          try {
            const result = await window.fluxoDre.folha.confirm({
              funcionario_id: group.funcionario_id,
              competencia: generation.month,
              data: paymentDate,
              forma_pagamento: paymentMethod,
              receiptCredits: group.credits.map(({ id, valor_centavos }) => ({ id, valor_centavos }))
            })
            confirmed += result.confirmed
          } catch (error) {
            failures.push(group.nome + ' · ' + String(error))
          }
        }
        const summary = confirmed + ' crédito(s) com baixa registrada.'
        const detail = failures.length ? ' Baixas que precisam de revisão: ' + failures.join(' · ') : ''
        setPaymentNotice(previous => [previous, summary + detail].filter(Boolean).join(' '))
      }
    } finally {
      setReceiptReview(null)
      try {
        await generatePdfs(generation)
      } finally {
        setBusy(false)
      }
    }
  }

  const generate = () => startGeneration({ month: competencia, employeeId: Number(employee), marks })
  const generateAll = (openForPrinting = false) => startGeneration({ month: competencia, openForPrinting })
  const savedBatch=latestBatch.data?.month===competencia?latestBatch.data:null
  const currentOutput=output.month===competencia?output:savedBatch
  return <>
    <PageHeader title="Folhas de ponto" help={<HelpTip label="Sobre folhas de ponto" text="Revise as marcações do mês e gere ou imprima fichas de ponto e recibos de benefícios."/>}
      actions={<Button variant="secondary" icon={<FileSpreadsheet size={16}/>} onClick={()=>setMatrixOpen(v=>!v)}>{matrixOpen?'Ocultar matriz':'Matriz mensal da equipe'}</Button>}/>
    <FieldInboxCard/>
    <Card className="time-filter"><Field label="Funcionário" wide><select value={employee} onChange={(event)=>setEmployee(event.target.value)}><option value="">Selecione um funcionário...</option>{employees.data?.filter((item:any)=>admittedIn(item,competencia)).map((item:any)=><option value={item.id} key={item.id}>{item.nome} · CPF {item.cpf||'não informado'} · {cargos.data?.find((role:any)=>role.id===item.cargo_id)?.nome||'Sem cargo'}</option>)}</select></Field><Field label="Competência"><div className="readonly-person">{competenceLabel(competencia)}</div></Field></Card>

    <Card style={{margin:'14px 0',padding:16}}>
      <div style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',gap:18,flexWrap:'wrap'}}>
        <div className="help-heading"><h2>Documentos da competência</h2><HelpTip label="Como gerar documentos do mês" text="Gere os documentos do funcionário selecionado ou abra o lote mensal para gerar, imprimir ou reimprimir os documentos da equipe."/></div>
        <div className="row-actions" style={{gap:8,flexWrap:'wrap'}}>
          <Button variant="secondary" icon={<UsersRound size={16}/>} onClick={()=>setBatchOpen((value)=>!value)} disabled={documentBusy}>Gerar e imprimir todos</Button>
          <Button icon={<FileDown size={15}/>} onClick={generate} disabled={documentBusy||!employee||point.loading}>Gerar deste funcionário</Button>
        </div>
      </div>
      <ReceiptPolicySelection disabled={busy||!!receiptReview} onState={policyState}/>
      {currentOutput?.folder&&<div style={{marginTop:14}}>
        <p>{currentOutput.folder}</p>
        <div className="row-actions">
          <Button variant="secondary" icon={<FileDown size={15}/>} onClick={()=>void openDocument(currentOutput.folder)}>Abrir pasta de destino</Button>
          {currentOutput.pdf&&<Button variant="secondary" icon={<FileDown size={15}/>} onClick={()=>void openDocument(currentOutput.pdf)}>Abrir PDF</Button>}
        </div>
      </div>}
      {message&&<div role="status" className="success-box" style={{marginTop:14}}>{message}</div>}
      {paymentNotice&&<p role="status">{paymentNotice}</p>}
      <Link to="/rh/folha">Conferir lançamentos e pagamentos na folha</Link>
    </Card>

    {batchOpen&&<Card className="print-batch-card" style={{marginBottom:14,maxWidth:760,marginLeft:'auto'}}>
      <div className="card-header" style={{alignItems:'flex-start'}}><div><h2>Documentos em lote</h2><p>Gerar e abrir para imprimir cria o lote e abre o PDF. Use o comando Imprimir no visualizador.</p></div></div>
      <p style={{margin:14}}>O lote usa a seleção salva de cada empresa acima, incluindo os benefícios marcados.</p>
      <div className="row-actions" style={{justifyContent:'flex-end',flexWrap:'wrap',padding:'0 14px 14px'}}><Button variant="secondary" onClick={()=>setBatchOpen(false)} disabled={busy}>Cancelar</Button><Button variant="secondary" icon={<FileDown size={15}/>} onClick={()=>void generateAll()} disabled={documentBusy}>Somente gerar</Button><Button variant="secondary" icon={<RotateCcw size={15}/>} onClick={()=>savedBatch?.pdf&&void openDocument(savedBatch.pdf)} disabled={busy||!savedBatch?.pdf}>Reimprimir último lote</Button><Button icon={<Printer size={15}/>} onClick={()=>void generateAll(true)} disabled={documentBusy}>Gerar e abrir para imprimir</Button></div>
    </Card>}

    {!employee?<Card><Empty title={employees.data&&!employees.data.length?"Nenhum funcionário ativo cadastrado":"Selecione um funcionário"} description={employees.data&&!employees.data.length?"Cadastre ou ative um funcionário em RH para gerar a ficha de ponto.":"Escolha um colaborador para revisar as marcações e gerar os documentos da competência."} action={employees.data&&!employees.data.length?<Link className="button button-secondary" to={ROUTES.rhEmployees}>Ir para Funcionários</Link>:undefined}/></Card>:point.loading?<Card><Loading label="Carregando ficha de ponto..."/></Card>:<>
      <div className="time-banner"><div><strong>{selected?.nome}</strong><span>CPF {selected?.cpf||'não informado'} · {cargo?.nome||'Sem cargo'} · {competenceLabel(competencia)}</span></div><div className="time-schedule"><span>Jornada prevista</span><b>{point.data?.point.jornada_inicio} - {point.data?.point.intervalo_inicio} / {point.data?.point.intervalo_fim} - {point.data?.point.jornada_fim}</b></div><Status value={point.data?.point.status||'rascunho'}/></div>
      <Card style={{marginTop:14}}>
        <div className="card-header" style={{cursor:'pointer'}} onClick={()=>setMarksOpen((value)=>!value)}>
          <div className="help-heading"><h2>Editar marcações do mês</h2><HelpTip label="Como editar as marcações" text="Use o preenchimento automático e confira as exceções. As quatro batidas diárias podem ser ajustadas manualmente."/></div>
          <Button variant="ghost" onClick={(event)=>{event.stopPropagation();setMarksOpen((value)=>!value)}}>{marksOpen?'Recolher':'Expandir'}</Button>
        </div>
        {marksOpen&&<>
          <div style={{display:'flex',justifyContent:'flex-end',gap:8,padding:'12px 16px 0',flexWrap:'wrap'}}><Button variant="secondary" icon={<Sparkles size={15}/>} onClick={autoFill} disabled={busy}>Preencher automaticamente</Button><Button variant="secondary" icon={<Save size={15}/>} onClick={save} disabled={busy||!marks.length}>Salvar</Button></div>
          {marks.length?<div className="table-wrap time-table" style={{marginTop:12}}><table><thead><tr><th>Dia</th><th>Tipo</th><th>Entrada</th><th>Saída almoço</th><th>Retorno almoço</th><th>Saída</th><th>Observações</th></tr></thead><tbody>{marks.filter((row:any)=>!beforeAdmission(selected,row.data)).map((row:any)=><tr key={row.data} className={row.tipo!=='trabalho'?'non-workday':''}><td><strong>{row.data.slice(-2)}</strong><small>{new Date(row.data+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'short'})}</small></td><td><select value={row.tipo} onChange={(event)=>update(row.id,'tipo',event.target.value)}>{Object.entries(typeLabels).map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></td>{['entrada','intervalo_saida','intervalo_entrada','saida'].map((key)=><td key={key}><input type="time" value={row[key]||''} disabled={row.tipo!=='trabalho'} onChange={(event)=>update(row.id,key,event.target.value)}/></td>)}<td><input value={row.observacoes||''} onChange={(event)=>update(row.id,'observacoes',event.target.value)} placeholder={row.tipo==='trabalho'?'Opcional':typeLabels[row.tipo]}/></td></tr>)}</tbody></table></div>:<Empty title="Ficha ainda não preenchida" description="Use o preenchimento automático para criar horários naturais em todos os dias úteis." action={<Button icon={<Sparkles size={16}/>} onClick={autoFill}>Preencher mês</Button>}/>} 
        </>}
      </Card>
    </>}
    {matrixOpen&&<TimeMatrixPanel competencia={competencia} refresh={()=>{setVersion(v=>v+1);employees.reload()}}/>}
    <Modal open={!!receiptReview} title="Créditos de benefícios pendentes" onClose={()=>{if(!busy)setReceiptReview(null)}}>
      {receiptReview && <form onSubmit={event=>{event.preventDefault();void finishGeneration(true)}}>
        <div className="modal-body">
          <p>Confirme a baixa dos créditos abaixo somente se já foram pagos. Você também pode gerar os PDFs e deixar os créditos pendentes.</p>
          <p><strong>{competenceLabel(receiptReview.generation.month)} · {brl(receiptReview.groups.flatMap(group=>group.credits).reduce((sum,credit)=>sum+credit.valor_centavos,0))}</strong></p>
          <div style={{maxHeight:"42vh",overflow:"auto"}}>
            {receiptReview.groups.map(group=><section key={group.funcionario_id}>
              <strong>{group.nome}</strong>
              <ul>{group.credits.map(credit=><li key={credit.id}>{credit.descricao} · {brl(credit.valor_centavos)}</li>)}</ul>
            </section>)}
          </div>
          <div className="form-grid">
            <Field label="Data do pagamento" required><input type="date" required value={paymentDate} max={today()} disabled={busy} onChange={event=>setPaymentDate(event.target.value)}/></Field>
            <Field label="Forma de pagamento" required><select required value={paymentMethod} disabled={busy} onChange={event=>setPaymentMethod(event.target.value)}>
              <option value="">Selecione</option>{paymentMethods.map(method=><option key={method}>{method}</option>)}
            </select></Field>
          </div>
        </div>
        <div className="form-actions">
          <Button type="button" variant="secondary" disabled={busy} onClick={()=>void finishGeneration(false)}>Gerar sem dar baixa</Button>
          <Button type="submit" disabled={busy||!paymentDate||paymentDate>today()||!paymentMethod}>Dar baixa e gerar PDFs</Button>
        </div>
      </form>}
    </Modal>
  </>
}
