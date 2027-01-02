import {canAct} from '../utils/teamAccess'
import './account-payments.css'
import { FormEvent, useMemo, useState } from 'react'
import { Button, ErrorState, Field, FormActions, Loading, Modal, Segmented } from './ui'
import { useAsync } from '../hooks/useAsync'
import { accountOpenCents } from '../utils/ux'
import { brDate, brl, toCents, today } from '../utils/format'

const METHODS = [['PIX', 'PIX'], ['Boleto', 'Boleto'], ['Transferencia', 'Transferência'], ['Dinheiro', 'Dinheiro'], ['Cartao', 'Cartão']]
const methodLabel = (value?: string | null) => METHODS.find(([key]) => key === value)?.[1] || value || 'Sem forma'
const message = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback
const typedCents = (value: string) => { const cents = toCents(value.trim()); return Number.isSafeInteger(cents) && cents > 0 ? cents : 0 }
/** O banco guarda o momento do lançamento em UTC. */
const recordedAt = (value?: string | null) => {
  const date = value ? new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z') : null
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''
}
const MethodField = ({ value, onChange }: { value: string; onChange: (value: string) => void }) =>
  <Field label="Forma"><select value={value} onChange={event => onChange(event.target.value)}>{METHODS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
const Alert = ({ children }: { children: string }) => <p role="alert" className="payments-alert field-wide">{children}</p>

/** Baixa de uma conta. Começa no que falta pagar; valor maior exige dizer que é juros ou multa. */
export function PaymentDialog({ account, onClose, onDone }: { account: any; onClose: () => void; onDone: () => unknown }) {
  const open = accountOpenCents(account)
  const [value, setValue] = useState((open / 100).toFixed(2).replace('.', ',')), [date, setDate] = useState(today()), [method, setMethod] = useState(account.forma_pagamento || 'PIX')
  const [extra, setExtra] = useState(false), [saving, setSaving] = useState(false), [error, setError] = useState('')
  const cents = typedCents(value), excess = cents - open
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!cents) return setError('Informe um valor maior que zero.')
    if (excess > 0 && !extra) return setError(`O valor passa ${brl(excess)} do que falta. Corrija ou marque que é juros ou multa.`)
    setSaving(true); setError('')
    try { await window.fluxoDre.contas.payment(account.id, { valor_centavos: cents, data: date, forma_pagamento: method, ...(excess > 0 ? { acima_do_saldo: true } : {}) }); onClose(); await onDone() }
    catch (caught) { setError(message(caught, 'Não foi possível registrar a baixa.')) }
    finally { setSaving(false) }
  }
  return <Modal open title={account.tipo === 'receber' ? 'Registrar recebimento' : 'Registrar pagamento'} onClose={onClose} size="sm"><form onSubmit={submit}><div className="modal-body form-grid">
    <p className="payments-lead field-wide"><strong>{account.descricao}</strong><span>Falta {brl(open)}{open !== Number(account.valor_centavos) && ` de ${brl(account.valor_centavos)}`}</span></p>
    <Field label="Valor" required><input required inputMode="decimal" value={value} onChange={event => setValue(event.target.value)}/></Field>
    <Field label="Data" required><input required type="date" value={date} onChange={event => setDate(event.target.value)}/></Field>
    <MethodField value={method} onChange={setMethod}/>
    {excess > 0 && <label className="payments-check field-wide"><input type="checkbox" checked={extra} onChange={event => setExtra(event.target.checked)}/><span>Os {brl(excess)} a mais são juros ou multa</span></label>}
    {error && <Alert>{error}</Alert>}
  </div><FormActions loading={saving} onCancel={onClose} submitLabel="Confirmar baixa"/></form></Modal>
}

/** Quita várias contas de uma vez, cada uma pelo que falta. */
export function SettleDialog({ accounts, onClose, onDone }: { accounts: any[]; onClose: () => void; onDone: () => unknown }) {
  const [mode, setMode] = useState('unica'), [date, setDate] = useState(today()), [method, setMethod] = useState('PIX')
  const [saving, setSaving] = useState(false), [error, setError] = useState('')
  const sum = (tipo: string) => accounts.filter(row => row.tipo === tipo).reduce((total, row) => total + accountOpenCents(row), 0)
  const pay = sum('pagar'), receive = sum('receber'), byDue = mode === 'vencimento'
  const future = byDue ? accounts.filter(row => row.vencimento > today()).length : 0
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError('')
    try {
      await window.fluxoDre.contas.settle({ contas: accounts.map(row => ({ id: row.id, saldo_centavos: accountOpenCents(row) })), forma_pagamento: method, ...(byDue ? { usar_vencimento: true } : { data: date }) })
      onClose(); await onDone()
    } catch (caught) { setError(message(caught, 'Não foi possível registrar as baixas.')) }
    finally { setSaving(false) }
  }
  return <Modal open title={`Dar baixa em ${accounts.length} ${accounts.length === 1 ? 'conta' : 'contas'}`} onClose={onClose}><form onSubmit={submit}><div className="modal-body form-grid">
    <p className="payments-lead field-wide">{pay > 0 && <span>A pagar: <strong>{brl(pay)}</strong></span>}{receive > 0 && <span>A receber: <strong>{brl(receive)}</strong></span>}</p>
    <div className="field field-wide"><span>Data da baixa</span><Segmented value={mode} onChange={setMode} options={[{ value: 'unica', label: 'A mesma para todas' }, { value: 'vencimento', label: 'No vencimento de cada uma' }]}/></div>
    {!byDue && <Field label="Data" required><input required type="date" value={date} onChange={event => setDate(event.target.value)}/></Field>}
    <MethodField value={method} onChange={setMethod}/>
    {future > 0 && <p className="notice field-wide">{future === 1 ? '1 conta vence' : `${future} contas vencem`} depois de hoje e {future === 1 ? 'ficaria' : 'ficariam'} com data futura.</p>}
    <ul className="payments-list field-wide" aria-label="Contas selecionadas">{accounts.map(row => <li key={row.id}><span><strong>{row.descricao}</strong><small>{byDue ? brDate(row.vencimento) : brDate(date)}</small></span><b>{brl(accountOpenCents(row))}</b></li>)}</ul>
    {error && <Alert>{error}</Alert>}
  </div><FormActions loading={saving} onCancel={onClose} submitLabel="Confirmar baixas"/></form></Modal>
}

/** Baixas de uma conta, com estorno de uma ou mais e o histórico do que já foi estornado. */
export function PaymentsDialog({ account, onClose, onChanged }: { account: any; onClose: () => void; onChanged: () => unknown }) {
  const detail = useAsync(() => window.fluxoDre.contas.payments(account.id), [account.id])
  const [selected, setSelected] = useState<number[]>([]), [reason, setReason] = useState(''), [saving, setSaving] = useState(false), [error, setError] = useState('')
  const data = detail.data
  const total = useMemo(() => (data?.baixas || []).filter(row => selected.includes(row.id)).reduce((sum, row) => sum + row.valor_centavos, 0), [data, selected])
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (reason.trim().length < 8) return setError('Escreva o motivo com pelo menos 8 letras.')
    setSaving(true); setError('')
    try { detail.setData(await window.fluxoDre.contas.reversePayments(account.id, { baixas: selected, motivo: reason.trim() })); setSelected([]); setReason(''); await onChanged() }
    catch (caught) { setError(message(caught, 'Não foi possível estornar.')) }
    finally { setSaving(false) }
  }
  const line = (row: AccountPaymentRow) => [methodLabel(row.forma_pagamento), row.origem === 'folha' ? 'veio da Folha' : '', recordedAt(row.created_at) && `lançada em ${recordedAt(row.created_at)}`].filter(Boolean).join(' · ')
  return <Modal open title="Baixas da conta" onClose={onClose}>
    {detail.loading && !data ? <div className="modal-body"><Loading/></div> : detail.error ? <div className="modal-body"><ErrorState error={detail.error} retry={detail.reload}/></div> : data && <form onSubmit={submit}><div className="modal-body form-grid">
      <p className="payments-lead field-wide"><strong>{data.conta.descricao}</strong><span>Valor {brl(data.conta.valor_centavos)} · baixado {brl(data.conta.pago_centavos)}</span></p>
      {data.conta.excedente_centavos > 0 && <p className="notice field-wide">As baixas passam {brl(data.conta.excedente_centavos)} do valor da conta.</p>}
      {data.baixas.length ? <ul className="payments-list field-wide" aria-label="Baixas">{data.baixas.map(row => <li key={row.id}><label>
        {canAct("finance","approve",account.obra_id) && <input type="checkbox" aria-label={`Estornar baixa de ${brl(row.valor_centavos)} em ${brDate(row.data)}`} disabled={!!row.impedimento || saving} checked={selected.includes(row.id)} onChange={event => setSelected(event.target.checked ? [...selected, row.id] : selected.filter(id => id !== row.id))}/>}
        <span><strong>{brDate(row.data)}</strong><small>{line(row)}</small>{row.observacoes && row.origem !== 'folha' && <small>{row.observacoes}</small>}{row.impedimento && <small>{row.impedimento}</small>}</span></label><b>{brl(row.valor_centavos)}</b></li>)}</ul>
        : <p className="payments-empty field-wide">Esta conta não tem baixas.</p>}
      {selected.length > 0 && <Field label="Motivo do estorno" required wide><textarea required maxLength={500} value={reason} onChange={event => setReason(event.target.value)} placeholder="Ex.: baixa lançada duas vezes"/></Field>}
      {error && <Alert>{error}</Alert>}
      {data.estornos.length > 0 && <><h3 className="payments-title field-wide">Estornadas</h3><ul className="payments-list field-wide" aria-label="Baixas estornadas">{data.estornos.map(row => <li key={row.id}><span><strong>{brDate(row.data)}</strong><small>{row.motivo}</small><small>{row.operador} · {recordedAt(row.created_at)}</small></span><b><s>{brl(row.valor_centavos)}</s></b></li>)}</ul></>}
    </div><div className="form-actions"><Button type="button" variant="secondary" onClick={onClose}>Fechar</Button>{data.baixas.length > 0 && canAct("finance","approve",account.obra_id) && <Button type="submit" variant="danger" disabled={!selected.length || saving}>{selected.length ? `Estornar ${brl(total)}` : 'Selecione o que estornar'}</Button>}</div></form>}
  </Modal>
}

/** Seleção de contas em aberto na lista. Contas que saíram do filtro deixam de contar. */
export function useAccountSelection(rows: any[]) {
  const [ids, setIds] = useState<number[]>([])
  const open = useMemo(() => rows.filter(row => accountOpenCents(row) > 0), [rows])
  const selected = useMemo(() => open.filter(row => ids.includes(row.id)), [open, ids])
  return {
    open, selected, clear: () => setIds([]),
    has: (row: any) => ids.includes(row.id),
    toggle: (row: any) => setIds(current => current.includes(row.id) ? current.filter(id => id !== row.id) : [...current, row.id]),
    toggleAll: () => setIds(open.length > 0 && selected.length === open.length ? [] : open.map(row => row.id))
  }
}
type Selection = ReturnType<typeof useAccountSelection>
export const SelectAllCell = ({ selection }: { selection: Selection }) => <th className="payments-select"><input type="checkbox" aria-label="Selecionar todas as contas em aberto" disabled={!selection.open.length} checked={selection.open.length > 0 && selection.selected.length === selection.open.length} onChange={selection.toggleAll}/></th>
export const SelectCell = ({ selection, row }: { selection: Selection; row: any }) => <td className="payments-select">{accountOpenCents(row) > 0 && <input type="checkbox" aria-label={`Selecionar ${row.descricao}`} checked={selection.has(row)} onChange={() => selection.toggle(row)}/>}</td>
export function SelectionBar({ selection, onSettle }: { selection: Selection; onSettle: () => void }) {
  if (!selection.selected.length) return null
  const count = selection.selected.length
  return <div className="payments-bar" role="status"><span><strong>{count} {count === 1 ? 'conta selecionada' : 'contas selecionadas'}</strong> {brl(selection.selected.reduce((sum, row) => sum + accountOpenCents(row), 0))}</span><div className="row-actions"><Button type="button" variant="secondary" onClick={selection.clear}>Limpar</Button><Button type="button" onClick={onSettle}>Dar baixa</Button></div></div>
}
