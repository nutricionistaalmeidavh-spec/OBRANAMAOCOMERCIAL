import {canAct,teamAccess} from '../../utils/teamAccess'
import { useSearchParams } from 'react-router-dom'
import { accountOpenCents, accountSituation, matchesAccountStatus } from '../../utils/ux'
import { useWorkContext } from '../../hooks/useWorkContext'
import { CheckCircle2, Edit3, FileSpreadsheet, History, Plus, Trash2 } from 'lucide-react'
import { PaymentDialog, PaymentsDialog, SelectAllCell, SelectCell, SelectionBar, SettleDialog, useAccountSelection } from '../../components/AccountPayments'
import { AccountsSheet } from '../../components/AccountsSheet'
import { FormEvent, useEffect, useMemo, useState } from 'react'
import { Button, Card, Confirm, Empty, Field, FormActions, ErrorState, Loading, Modal, SearchInput, Segmented, Status } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { brDate, brl, currentCompetence, toCents, today } from '../../utils/format'

const emptyForm = { tipo:'pagar', empresa_id:'', obra_id:'', frente_id:'', subfrente_id:'', categoria_id:'', descricao:'', get competencia() { return currentCompetence() }, get emissao() { return today() }, get vencimento() { return today() }, valor:'', forma_pagamento:'PIX', status:'pendente', observacoes:'' }

export default function FinancePage() {
  const [params, setParams] = useSearchParams()
  const type = ['pagar','receber','todos'].includes(params.get('tipo') || '') ? params.get('tipo')! : 'pagar'
  const statusFilter = ['pendente','vencido'].includes(params.get('status') || '') ? params.get('status')! : ''
  const setType = (tipo: string) => setParams(previous => { const next = new URLSearchParams(previous); next.set('tipo', tipo); return next })
  const [search, setSearch] = useState('')
  const { competencia, empresaId, obraId, update } = useWorkContext()
  useEffect(() => {
    const patch: Record<string,string> = {}
    if (params.has('competencia')) patch.competencia = params.get('competencia') || ''
    if (params.has('empresa')) patch.empresaId = params.get('empresa') || ''
    if (params.has('obra')) patch.obraId = params.get('obra') || ''
    if (Object.keys(patch).length) {
      update(patch)
      setParams(previous => { const next = new URLSearchParams(previous); ['competencia','empresa','obra'].forEach(key => next.delete(key)); return next }, {replace:true})
    }
  }, [params])
  const [form, setForm] = useState<any>(emptyForm)
  const [modal, setModal] = useState(false)
  const [payment, setPayment] = useState<any>(null)
  const [history, setHistory] = useState<any>(null)
  const [settling, setSettling] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [remove, setRemove] = useState<any>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const accounts = useAsync(() => window.fluxoDre.contas.list({...(type === 'todos' ? {} : {tipo:type}), ...(statusFilter === 'vencido' ? {} : {competencia}), ...(empresaId ? {empresa_id:Number(empresaId)} : {}), ...(obraId ? {obra_id:Number(obraId)} : {})}), [type, competencia, empresaId, obraId, statusFilter === 'vencido'])
  const companies = useAsync(() => window.fluxoDre.empresas.list(), [])
  const categories = useAsync(() => window.fluxoDre.categorias.list(type === 'todos' ? {} : {natureza:type === 'pagar' ? 'despesa' : 'receita'}), [type])
  const works = useAsync(() => window.fluxoDre.obras.list(), [])
  const stages = useAsync(() => window.fluxoDre.frentes.list(obraId ? {obra_id:Number(obraId)} : {}), [obraId])
  const formStages = useAsync(() => modal && form.obra_id ? window.fluxoDre.frentes.list({obra_id:Number(form.obra_id)}) : Promise.resolve([]), [modal, form.obra_id])
  const formSubstages = useAsync(() => modal && form.obra_id ? window.fluxoDre.subfrentes.list({obra_id:Number(form.obra_id)}) : Promise.resolve([]), [modal, form.obra_id])
  const rows = useMemo(() => accounts.data?.filter((row:any) => String(row.descricao || '').toLowerCase().includes(search.toLowerCase()) && matchesAccountStatus(accountSituation(row, today()), statusFilter)) || [], [accounts.data, search, statusFilter])
  const selection = useAccountSelection(rows)
  const total = rows.reduce((sum:any, row:any) => sum + Number(row.valor_centavos||0), 0)
  const paidTotal = rows.reduce((sum:number,row:any)=>{const full=['pago','recebido','recebida','quitado'].includes(row.status);return sum+Math.min(Number(row.valor_centavos||0),Number(row.pago_centavos??(full?row.valor_centavos:0)))},0)
  const openTotal = rows.reduce((sum:number,row:any)=>sum+accountOpenCents(row),0)
  const pending = rows.filter((row:any) => /pendente|vencido|parcial/.test(row.status)).length
  const withPayment = rows.filter((row:any) => Number(row.pago_centavos||0)>0 || ['pago','recebido','recebida','quitado'].includes(row.status)).length
  const overdue = rows.filter((row:any) => accountSituation(row, today()) === 'vencido')
  const overdueTotal = overdue.reduce((sum:number, row:any) => sum + accountOpenCents(row), 0)

  const openForm = (row?:any) => { setForm(row ? {...row, status:row.status === 'vencido' ? 'pendente' : row.status, valor:(row.valor_centavos / 100).toFixed(2).replace('.', ',')} : {...emptyForm, tipo:type === 'todos' ? 'pagar' : type, competencia, empresa_id:empresaId, obra_id:obraId}); setFormError(''); setModal(true) }
  const submit = async (event:FormEvent) => { event.preventDefault(); setSaving(true); setFormError(''); try { await window.fluxoDre.contas.save({...form, empresa_id:Number(form.empresa_id), obra_id:form.obra_id ? Number(form.obra_id) : null, frente_id:form.frente_id ? Number(form.frente_id) : null, subfrente_id:form.subfrente_id ? Number(form.subfrente_id) : null, categoria_id:form.categoria_id ? Number(form.categoria_id) : null, valor_centavos:toCents(form.valor), valor_bruto_centavos:toCents(form.valor)}); setModal(false); await accounts.reload() } catch (error) { setFormError(error instanceof Error ? error.message : 'Não foi possível salvar a conta.') } finally { setSaving(false) } }

  return <>
    <header className="command-header"><div><h1>Contas</h1><p>Contas a pagar e receber com competência, vencimento e baixas parciais.</p></div><div className="command-header-actions">{canAct('finance','edit') && <Button variant="secondary" icon={<FileSpreadsheet size={16}/>} aria-expanded={sheetOpen} onClick={() => setSheetOpen(value => !value)}>{sheetOpen ? 'Ocultar planilha' : 'Editar em planilha'}</Button>}{canAct('finance','create') && <Button icon={<Plus size={16}/>} onClick={() => openForm()}>Nova conta</Button>}</div></header>
    <div className="command-filter-band command-finance-toolbar"><div className="toolbar-left"><Segmented value={type} onChange={setType} options={[{value:'pagar',label:'A pagar'},{value:'receber',label:'A receber'},{value:'todos',label:'Todas'}]}/><SearchInput value={search} onChange={setSearch} placeholder="Buscar descrição..."/></div><Field label="Situação"><select value={statusFilter} onChange={event => setParams(previous => { const next = new URLSearchParams(previous); next.set('status', event.target.value); return next })}><option value="">Todas</option><option value="pendente">Pendentes, incluindo parciais</option><option value="vencido">Vencidas, de todos os meses</option></select></Field></div>
    <Card className="command-panel finance-command-panel"><div className="command-summary-strip"><div className={type === 'pagar' ? 'negative' : 'positive'}><span>{statusFilter === 'vencido' ? 'Total das contas vencidas' : 'Total previsto na competência'}</span><strong>{brl(total)}</strong></div><div className="positive"><span>{type==='receber'?'Recebido':type==='pagar'?'Pago':'Realizado'}</span><strong>{brl(paidTotal)}</strong><small>{withPayment} conta(s) com baixa</small></div><div><span>Em aberto</span><strong>{brl(openTotal)}</strong><small>{pending} pendente(s)</small></div><div className={overdue.length ? 'warning' : ''}><span>Exposição vencida</span><strong>{brl(overdueTotal)}</strong><small>{overdue.length} registro(s)</small></div></div>
      {accounts.loading ? <Loading/> : accounts.error ? <ErrorState error={accounts.error} retry={accounts.reload}/> : rows.length ? <div className="table-wrap command-table-wrap"><table className="data-table command-data-table"><thead><tr>{canAct("finance","approve") ? <SelectAllCell selection={selection}/> : <th/>}<th>Detalhamento do lançamento</th><th>Categoria</th><th>Vencimento</th><th>Status</th><th className="number">Valor</th><th aria-label="Ações"></th></tr></thead><tbody>{rows.map((row:any) => <tr className={accountSituation(row, today()) === 'vencido' ? 'row-overdue' : ''} key={row.id}>{canAct("finance","approve",row.obra_id) ? <SelectCell selection={selection} row={row}/> : <td/>}<td><strong>{row.descricao}</strong><small>Competência {row.competencia} · {row.tipo === 'pagar' ? 'A pagar' : 'A receber'}{row.frente_id ? ` · ${stages.data?.find((stage:any) => stage.id === row.frente_id)?.nome || 'Com etapa'}` : ''}</small></td><td>{categories.data?.find((category:any) => category.id === row.categoria_id)?.nome || '-'}</td><td>{brDate(row.vencimento)}</td><td><Status value={accountSituation(row, today())}/></td><td className={`number ${row.tipo === 'pagar' ? 'amount-negative' : 'amount-positive'}`}>{brl(row.valor_centavos,row.obra_id)}</td><td><div className="row-actions">{/pendente|vencido|parcial/.test(row.status) && (canAct('finance','approve',row.obra_id) ? <button className="icon-button" title="Registrar baixa" onClick={() => setPayment(row)}><CheckCircle2 size={16}/></button> : null)}<button className="icon-button" title="Ver baixas" onClick={() => setHistory(row)}><History size={16}/></button>{canChangeAccount(row,'edit') && <button className="icon-button" onClick={() => openForm(row)} title="Editar"><Edit3 size={16}/></button>}{canChangeAccount(row,'delete') && <button className="icon-button danger-icon" onClick={() => setRemove(row)} title="Excluir"><Trash2 size={16}/></button>}</div></td></tr>)}</tbody></table></div> : (statusFilter === 'vencido' ? <Empty title="Nenhuma conta vencida" description="Tudo o que já venceu está pago."/> : <Empty title="Sem contas nesta competência" description="Registre uma conta ou importe uma planilha."/>)}
      {!accounts.loading && rows.some((row:any)=>canAct("finance","approve",row.obra_id)) && <SelectionBar selection={selection} onSettle={() => setSettling(true)}/>}
    </Card>
    {sheetOpen && <AccountsSheet type={type} period={statusFilter === 'vencido' ? 'vencidas' : competencia} accounts={rows} companies={companies.data || []} works={works.data || []} categories={categories.data || []} onSaved={accounts.reload} onOpen={openForm}/>}

    <Modal open={modal} title={form.id ? 'Editar conta' : 'Nova conta'} onClose={() => setModal(false)} size="lg"><form onSubmit={submit}><div className="modal-body form-grid form-grid-3"><Field label="Descrição" required wide><input required value={form.descricao} onChange={(event) => setForm({...form, descricao:event.target.value})}/></Field><Field label="Empresa" required><select required value={form.empresa_id} onChange={(event) => setForm({...form, empresa_id:event.target.value})}><option value="">Selecione</option>{companies.data?.map((company:any) => <option key={company.id} value={company.id}>{company.nome_fantasia || company.razao_social}</option>)}</select></Field><Field label="Obra"><select value={form.obra_id || ''} onChange={(event) => setForm({...form, obra_id:event.target.value, frente_id:'', subfrente_id:''})}><option value="">Sem obra</option>{works.data?.map((work:any) => <option key={work.id} value={work.id}>{work.nome}</option>)}</select></Field><Field label="Etapa"><select disabled={!form.obra_id} value={form.frente_id || ''} onChange={(event) => setForm({...form, frente_id:event.target.value, subfrente_id:''})}><option value="">Sem etapa</option>{formStages.data?.map((stage:any) => <option key={stage.id} value={stage.id}>{stage.nome}</option>)}</select></Field><Field label="Subetapa"><select disabled={!form.frente_id} value={form.subfrente_id || ''} onChange={(event) => setForm({...form, subfrente_id:event.target.value})}><option value="">Sem subetapa</option>{formSubstages.data?.filter((item:any) => String(item.frente_id) === String(form.frente_id)).map((item:any) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select></Field><Field label="Categoria"><select value={form.categoria_id || ''} onChange={(event) => setForm({...form, categoria_id:event.target.value})}><option value="">Sem categoria</option>{categories.data?.map((category:any) => <option key={category.id} value={category.id}>{category.nome}</option>)}</select></Field><Field label="Competência" required><input required type="month" value={form.competencia} onChange={(event) => setForm({...form, competencia:event.target.value})}/></Field><Field label="Emissão"><input type="date" value={form.emissao || ''} onChange={(event) => setForm({...form, emissao:event.target.value})}/></Field><Field label="Vencimento" required><input required type="date" value={form.vencimento} onChange={(event) => setForm({...form, vencimento:event.target.value})}/></Field><Field label="Valor" required><input required inputMode="decimal" value={form.valor} onChange={(event) => setForm({...form, valor:event.target.value})} placeholder="0,00"/></Field><Field label="Forma de pagamento"><select value={form.forma_pagamento || ''} onChange={(event) => setForm({...form, forma_pagamento:event.target.value})}><option>PIX</option><option>Boleto</option><option value="Transferencia">Transferência</option><option>Dinheiro</option><option value="Cartao">Cartão</option></select></Field><Field label="Status"><select value={form.status} onChange={(event) => setForm({...form, status:event.target.value})}><option value="pendente">Pendente</option>{canAct("finance","approve",form.obra_id) && <option value="cancelado">Cancelado</option>}</select></Field><Field label="Observações" wide><textarea value={form.observacoes || ''} onChange={(event) => setForm({...form, observacoes:event.target.value})}/></Field>{formError && <p role="alert" className="field-wide" style={{color:'#b42318'}}>{formError}</p>}</div><FormActions loading={saving} onCancel={() => setModal(false)}/></form></Modal>
    {payment && <PaymentDialog account={payment} onClose={() => setPayment(null)} onDone={accounts.reload}/>}
    {history && <PaymentsDialog account={history} onClose={() => setHistory(null)} onChanged={accounts.reload}/>}
    {settling && <SettleDialog accounts={selection.selected} onClose={() => setSettling(false)} onDone={() => { selection.clear(); return accounts.reload() }}/>}
    <Confirm open={!!remove} title="Excluir conta" description="O lançamento será removido logicamente e deixará de aparecer nos relatórios." danger onCancel={() => setRemove(null)} onConfirm={async () => { await window.fluxoDre.contas.remove(remove.id); setRemove(null); accounts.reload() }}/>
  </>
}


function canChangeAccount(row:any,action:'edit'|'delete'){
  if(!teamAccess())return true
  const open=['pendente','vencido'].includes(row.status)&&!row.data_efetiva&&!Number(row.pago_centavos)
  return canAct('finance',action,row.obra_id)&&(open||canAct('finance','approve',row.obra_id))
}
