import {teamAccess} from '../utils/teamAccess'
import { ArrowRight, BriefcaseBusiness, CalendarClock, ChevronRight, Coins, Edit3, HardHat, MapPin, NotebookPen, Plus, Trash2, Upload } from 'lucide-react'
import { FormEvent, ReactNode, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Confirm, Empty, Field, FormActions, Loading, Modal, PageHeader, Status } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { brDate, brl, toCents, today } from '../utils/format'
import { isWorkAreaAvailable } from '../utils/workAvailability'

const initial = { empresa_id: '', nome: '', codigo: '', cliente_id: '', endereco: '', responsavel: '', valor: '', get data_inicio() { return today() }, previsao_termino: '', status: 'planejada', observacoes: '' }
type QuickRegistryKind = 'empresa' | 'cliente'

const quickCompanyInitial = { razao_social: '', nome_fantasia: '', cnpj: '', telefone: '', email: '', endereco: '', observacoes: '' }
const quickClientInitial = { nome: '', documento: '', telefone: '', email: '', observacoes: '' }

export default function WorksPage() {
  const navigate = useNavigate()
  const works = useAsync(() => window.fluxoDre.obras.list(), [])
  const portfolio = useAsync<any>(() => window.fluxoDre.relatorios.dashboard({}).catch(() => null), [works.data])
  const companies = useAsync(() => window.fluxoDre.empresas.list(), [])
  const clients = useAsync(() => window.fluxoDre.clientes.list(), [])
  const storage = useAsync(() => window.fluxoDre.storage.state(), [])
  const moduleStates = useAsync(async () => {
    const [core, operation, planning, finance, rh] = await Promise.all([
      window.fluxoDre.storage.moduleState('core'),
      window.fluxoDre.storage.moduleState('operation'),
      window.fluxoDre.storage.moduleState('planning'),
      window.fluxoDre.storage.moduleState('finance'),
      window.fluxoDre.storage.moduleState('rh')
    ])
    return { core, operation, planning, finance, rh }
  }, [])
  const serverMode = storage.data?.mode === 'server'
  const moduleActive = (module: 'core'|'operation'|'planning'|'finance'|'rh') => !serverMode || moduleStates.data?.[module]?.state === 'central-active'
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState<any>(initial)
  const [selectedId, setSelectedId] = useState('')
  const [remove, setRemove] = useState<any>(null)
  const [importing, setImporting] = useState(false)
  const [notice, setNotice] = useState('')
  const [quickRegistry, setQuickRegistry] = useState<QuickRegistryKind | null>(null)
  const [quickForm, setQuickForm] = useState<any>(null)
  const [quickSaving, setQuickSaving] = useState(false)
  const [quickError, setQuickError] = useState('')
  const overview = useAsync(() => selectedId ? window.fluxoDre.obras.overview(Number(selectedId)) : Promise.resolve(null), [selectedId])
  const selectedWork = useMemo(() => works.data?.find((work: any) => String(work.id) === selectedId), [works.data, selectedId])

  useEffect(() => {
    if (!works.data?.length) return
    const stillExists = works.data.some((work: any) => String(work.id) === selectedId)
    if (!stillExists) setSelectedId(String(works.data[0].id))
  }, [works.data, selectedId])

  const open = (work?: any) => {
    setForm(work ? { ...work, valor: (work.valor_contratado_centavos / 100).toFixed(2).replace('.', ',') } : initial)
    setModal(true)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const saved = await window.fluxoDre.obras.save({ ...form, empresa_id: Number(form.empresa_id), cliente_id: form.cliente_id ? Number(form.cliente_id) : null, valor_contratado_centavos: toCents(form.valor) })
    setModal(false)
    setSelectedId(String(saved.id))
    works.reload()
    if (!form.id) navigate('/frentes?obra='+saved.id+'&novaEtapa=1')
  }

  const openQuickRegistry = (kind: QuickRegistryKind) => {
    setQuickRegistry(kind)
    setQuickForm(kind === 'empresa' ? { ...quickCompanyInitial } : { ...quickClientInitial })
    setQuickError('')
  }

  const closeQuickRegistry = () => {
    if (quickSaving) return
    setQuickRegistry(null)
    setQuickForm(null)
    setQuickError('')
  }

  const submitQuickRegistry = async (event: FormEvent) => {
    event.preventDefault()
    if (!quickRegistry || !quickForm) return
    setQuickSaving(true)
    setQuickError('')
    try {
      if (quickRegistry === 'empresa') {
        const saved = await window.fluxoDre.empresas.save({ ...quickForm, status: 'ativa' })
        companies.setData((previous: any) => [...(previous || []).filter((item: any) => item.id !== saved.id), saved])
        setForm((current: any) => ({ ...current, empresa_id: String(saved.id) }))
      } else {
        const saved = await window.fluxoDre.clientes.save({ ...quickForm, status: 'ativa' })
        clients.setData((previous: any) => [...(previous || []).filter((item: any) => item.id !== saved.id), saved])
        setForm((current: any) => ({ ...current, cliente_id: String(saved.id) }))
      }
      setQuickRegistry(null)
      setQuickForm(null)
    } catch (error) {
      setQuickError(error instanceof Error ? error.message : 'Não foi possível salvar o cadastro.')
    } finally {
      setQuickSaving(false)
    }
  }

  const importSpreadsheets = async () => {
    if (serverMode) return
    setImporting(true)
    setNotice('')
    try {
      const result = await window.fluxoDre.obras.importSpreadsheets()
      if (!result?.canceled) {
        setNotice('Importado: ' + (result.obra?.nome || 'obra') + ' com ' + (result.orcamento?.created || 0) + ' itens de orçamento e ' + (result.medicoes?.reduce((sum: number, item: any) => sum + (item.linhas || 0), 0) || 0) + ' linhas de medição.')
        if (result.obra?.id) setSelectedId(String(result.obra.id))
        works.reload()
      }
    } finally {
      setImporting(false)
    }
  }

  const companyName = (id: unknown) => { const company = companies.data?.find((item: any) => String(item.id) === String(id)); return company?.nome_fantasia || company?.razao_social || '' }
  // Em tela estreita o resumo fica abaixo da lista: leva a pessoa até ele.
  const choose = (id: unknown) => { setSelectedId(String(id)); if (window.matchMedia('(max-width:1180px)').matches) document.getElementById('resumo-obra')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const preparing = 'Esta área está sendo preparada para uso compartilhado. Finalize a configuração em Configurações.'
  const selectedOverview = overview.data
  const activeFronts = selectedOverview?.frentes?.filter((front: any) => front.status === 'ativa').length || 0
  const nextStage = selectedOverview?.cronograma?.find((stage: any) => !['concluida', 'concluido', 'cancelada'].includes(stage.status))
  // Totais de todas as obras; quem não tem acesso ao financeiro vê a tela sem a faixa.
  const totals = portfolio.data
  const measuredShare = Number(totals?.total_orcado) > 0 ? Number(totals.total_medido) / Number(totals.total_orcado) * 100 : null
  const frontCount = selectedOverview?.frentes?.length || 0
  const stageCount = selectedOverview?.cronograma?.length || 0
  const rdoCount = selectedOverview?.rdos?.length || 0
  const pendingCount = selectedOverview?.pendencias?.length || 0
  const totalContratado = selectedOverview?.frentes?.reduce((sum: number, item: any) => sum + Number(item.contratado_centavos || 0), 0) || 0
  const totalPago = selectedOverview?.frentes?.reduce((sum: number, item: any) => sum + Number(item.pago_centavos || 0), 0) || 0
  const overviewPartial = selectedOverview?.serverPartial === true
  const overviewAvailable = (area: 'operation'|'planning'|'finance'|'medicoes'|'contratos') => isWorkAreaAvailable(overviewPartial, selectedOverview?.availability, area)

  return <>
    <PageHeader title="Obras" description="Escolha uma obra para ver o resumo e abrir etapas, planejamento e diário." actions={<div className="row-actions">{!serverMode && (!teamAccess() ? <Button variant="secondary" icon={<Upload size={16}/>} onClick={importSpreadsheets} disabled={importing||serverMode}>Importar planilhas</Button> : null)}{!teamAccess() && <Button icon={<Plus size={16}/>} onClick={() => open()}>Nova obra</Button>}</div>}/>
    {works.loading ? <Card><Loading/></Card> : works.data?.length ? <>
      {totals && <Card className="works-totals"><dl>
        <div><dt>Obras em andamento</dt><dd>{totals.contratos_ativos}</dd></div>
        <div><dt>Volume contratado</dt><dd>{brl(totals.total_contratado)}</dd></div>
        <div><dt>Orçado</dt><dd>{brl(totals.total_orcado)}</dd></div>
        <div><dt>Execução medida</dt><dd>{brl(totals.total_medido)}{measuredShare !== null && <small> {measuredShare.toFixed(1).replace('.', ',')}% do orçado</small>}</dd></div>
        <div><dt>Saldo a medir</dt><dd>{brl(totals.saldo_medir)}</dd></div>
      </dl></Card>}
      <div className="works-layout">
        <Card>
          <div className="card-header"><h2>Todas as obras</h2><span>{works.data.length} {works.data.length === 1 ? 'obra' : 'obras'}</span></div>
          <div className="works-list">
            {works.data.map((work: any) => {
              const isSelected = String(work.id) === selectedId
              const progress = Math.max(0, Math.min(100, Number(work.percentual_fisico || 0)))
              return <div className={'works-row' + (isSelected ? ' is-selected' : '')} key={work.id}>
                <button type="button" className="works-row-main" aria-pressed={isSelected} onClick={() => choose(work.id)}>
                  <span className="works-row-title"><span className="works-row-name">{work.nome}</span><Status value={work.status}/></span>
                  <span className="works-row-sub">{[work.codigo, companyName(work.empresa_id)].filter(Boolean).join(' · ')}</span>
                  <span className="works-row-progress"><span className="progress"><div style={{ width: `${progress}%` }}/></span><span>{progress.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% executado</span></span>
                  <span className="works-row-facts"><span>Contratado <b>{brl(work.valor_contratado_centavos,work.id)}</b></span>{work.data_inicio && <span>Início <b>{brDate(work.data_inicio)}</b></span>}{work.previsao_termino && <span>Previsão <b>{brDate(work.previsao_termino)}</b></span>}</span>
                </button>
                <div className="row-actions">
                  {!teamAccess() && <button className="icon-button" onClick={() => open(work)} title="Editar" aria-label={'Editar ' + work.nome}><Edit3 size={16}/></button>}
                  {!teamAccess() && <button className="icon-button danger-icon" onClick={() => setRemove(work)} title="Excluir" aria-label={'Excluir ' + work.nome}><Trash2 size={16}/></button>}
                </div>
              </div>
            })}
          </div>
        </Card>
        <Card id="resumo-obra" style={{ scrollMarginTop: 72 }}>
          <div className="card-header"><div><h2>{selectedWork?.nome || 'Resumo da obra'}</h2><span>Resumo da obra</span></div>{selectedId && moduleActive('core') && <Button variant="secondary" icon={<ArrowRight size={15}/>} onClick={() => navigate(`/obras/${selectedId}`)}>Abrir 360</Button>}</div>
          {!selectedId ? <Empty title="Selecione uma obra" description="O resumo aparece aqui."/> : !moduleActive('core') ? <Empty title="Esta obra ainda está sendo preparada" description="Finalize a configuração do uso compartilhado em Configurações para liberar o resumo desta obra."/> : overview.loading ? <Loading/> : <>
            {selectedWork?.endereco && <p className="works-address"><MapPin size={15}/>{selectedWork.endereco}</p>}
            <dl className="works-facts">
              <div><dt>Orçado</dt><dd>{overviewAvailable('planning')?brl(selectedOverview?.orcado_centavos || 0):'—'}</dd></div>
              <div><dt>Contratado</dt><dd>{overviewAvailable('contratos')?brl(totalContratado):'—'}</dd></div>
              <div><dt>Pago</dt><dd>{overviewAvailable('finance')?brl(totalPago):'—'}</dd></div>
              <div><dt>Medido</dt><dd>{overviewAvailable('medicoes')?brl(selectedOverview?.medido_centavos || 0):'—'}</dd></div>
            </dl>
            {selectedWork?.observacoes && <p className="works-notes"><strong>Observações</strong>{selectedWork.observacoes}</p>}
          </>}
          <div className="works-shortcuts">
            <WorkShortcut icon={<BriefcaseBusiness size={18}/>} title="Etapas e subetapas" metric={`${frontCount} ${frontCount === 1 ? 'etapa' : 'etapas'}, ${activeFronts} ${activeFronts === 1 ? 'ativa' : 'ativas'}`} disabled={!selectedId||!moduleActive('operation')} disabledReason={serverMode&&!moduleActive('operation')?preparing:undefined} onClick={() => navigate(`/frentes?obra=${selectedId}`)}/>
            <WorkShortcut icon={<CalendarClock size={18}/>} title="Planejamento" metric={nextStage ? `Próxima: ${nextStage.nome}` : stageCount ? `${stageCount} no cronograma` : 'Sem cronograma'} disabled={!selectedId||!moduleActive('planning')} disabledReason={serverMode&&!moduleActive('planning')?preparing:undefined} onClick={() => navigate(`/planejamento?obra=${selectedId}`)}/>
            <WorkShortcut icon={<NotebookPen size={18}/>} title="Diário de obra" metric={`${rdoCount} ${rdoCount === 1 ? 'registro' : 'registros'}`} disabled={!selectedId||!moduleActive('operation')} disabledReason={serverMode&&!moduleActive('operation')?preparing:undefined} onClick={() => navigate(`/rdo?obra=${selectedId}`)}/>
            <WorkShortcut icon={<Coins size={18}/>} title="Custos por etapa" metric="Pago e a pagar" disabled={!selectedId||!moduleActive('finance')} disabledReason={serverMode&&!moduleActive('finance')?preparing:undefined} onClick={() => navigate(`/compras?obra=${selectedId}&foco=custos`)}/>
            <WorkShortcut icon={<HardHat size={18}/>} title="Pendências" metric={overviewAvailable('operation') ? (pendingCount ? `${pendingCount} em aberto` : 'Nenhuma') : '—'} disabled={!selectedId||!moduleActive('core')} disabledReason={serverMode&&!moduleActive('core')?preparing:undefined} onClick={() => navigate(`/tarefas?obra=${selectedId}`)}/>
          </div>
        </Card>
      </div>
    </> : <Card><Empty title="Nenhuma obra cadastrada" description="Cadastre a primeira obra para organizar orçamento, medições e resultado." action={(!teamAccess() ? <Button onClick={() => open()}>Cadastrar obra</Button> : null)}/></Card>}
    {notice && <div className="success-box" style={{ marginTop: 14 }}>{notice}</div>}
    <Modal open={modal} title={form.id ? 'Editar obra' : 'Nova obra'} onClose={() => setModal(false)} size="lg">
      <form onSubmit={submit}>
        <div className="modal-body form-grid form-grid-3">
          <Field label="Nome" required><input required value={form.nome} onChange={(event) => setForm({ ...form, nome: event.target.value })}/></Field>
          <Field label="Código"><input value={form.codigo || ''} onChange={(event) => setForm({ ...form, codigo: event.target.value })}/></Field>
          <Field label="Empresa" required>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 8 }}>
              <select required value={form.empresa_id} onChange={(event) => setForm({ ...form, empresa_id: event.target.value })}><option value="">Selecione</option>{companies.data?.map((item: any) => <option value={item.id} key={item.id}>{item.nome_fantasia || item.razao_social}</option>)}</select>
              {!teamAccess() && <button type="button" className="icon-button" onClick={() => openQuickRegistry('empresa')} title="Cadastrar nova empresa" aria-label="Cadastrar nova empresa"><Plus size={16}/></button>}
            </div>
          </Field>
          <Field label="Cliente">
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 8 }}>
              <select value={form.cliente_id || ''} onChange={(event) => setForm({ ...form, cliente_id: event.target.value })}><option value="">Sem cliente</option>{clients.data?.map((item: any) => <option value={item.id} key={item.id}>{item.nome}</option>)}</select>
              {!teamAccess() && <button type="button" className="icon-button" onClick={() => openQuickRegistry('cliente')} title="Cadastrar novo cliente" aria-label="Cadastrar novo cliente"><Plus size={16}/></button>}
            </div>
          </Field>
          <Field label="Responsável"><input value={form.responsavel || ''} onChange={(event) => setForm({ ...form, responsavel: event.target.value })}/></Field>
          <Field label="Valor contratado"><input value={form.valor} onChange={(event) => setForm({ ...form, valor: event.target.value })} placeholder="0,00"/></Field>
          <Field label="Data de início"><input type="date" value={form.data_inicio || ''} onChange={(event) => setForm({ ...form, data_inicio: event.target.value })}/></Field>
          <Field label="Previsão de término"><input type="date" value={form.previsao_termino || ''} onChange={(event) => setForm({ ...form, previsao_termino: event.target.value })}/></Field>
          <Field label="Status"><select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}><option value="planejada">Planejada</option><option value="ativa">Ativa</option><option value="pausada">Pausada</option><option value="concluida">Concluída</option></select></Field>
          <Field label="Endereço" wide><input value={form.endereco || ''} onChange={(event) => setForm({ ...form, endereco: event.target.value })}/></Field>
          <Field label="Observações" wide><textarea value={form.observacoes || ''} onChange={(event) => setForm({ ...form, observacoes: event.target.value })}/></Field>
        </div>
        <FormActions onCancel={() => setModal(false)}/>
      </form>
    </Modal>
    <Modal open={!!quickRegistry} title={quickRegistry === 'empresa' ? 'Nova empresa' : 'Novo cliente'} onClose={closeQuickRegistry}>
      <form onSubmit={submitQuickRegistry}>
        <div className="modal-body form-grid">
          {quickRegistry === 'empresa' ? <>
            <Field label="Razão social" required><input required value={quickForm?.razao_social || ''} onChange={(event) => setQuickForm({ ...quickForm, razao_social: event.target.value })}/></Field>
            <Field label="Nome fantasia"><input value={quickForm?.nome_fantasia || ''} onChange={(event) => setQuickForm({ ...quickForm, nome_fantasia: event.target.value })}/></Field>
            <Field label="CNPJ"><input value={quickForm?.cnpj || ''} onChange={(event) => setQuickForm({ ...quickForm, cnpj: event.target.value })}/></Field>
            <Field label="Telefone"><input value={quickForm?.telefone || ''} onChange={(event) => setQuickForm({ ...quickForm, telefone: event.target.value })}/></Field>
            <Field label="E-mail"><input type="email" value={quickForm?.email || ''} onChange={(event) => setQuickForm({ ...quickForm, email: event.target.value })}/></Field>
            <Field label="Endereço" wide><input value={quickForm?.endereco || ''} onChange={(event) => setQuickForm({ ...quickForm, endereco: event.target.value })}/></Field>
            <Field label="Observações" wide><textarea value={quickForm?.observacoes || ''} onChange={(event) => setQuickForm({ ...quickForm, observacoes: event.target.value })}/></Field>
          </> : <>
            <Field label="Nome" required><input required value={quickForm?.nome || ''} onChange={(event) => setQuickForm({ ...quickForm, nome: event.target.value })}/></Field>
            <Field label="CPF/CNPJ"><input value={quickForm?.documento || ''} onChange={(event) => setQuickForm({ ...quickForm, documento: event.target.value })}/></Field>
            <Field label="Telefone"><input value={quickForm?.telefone || ''} onChange={(event) => setQuickForm({ ...quickForm, telefone: event.target.value })}/></Field>
            <Field label="E-mail"><input type="email" value={quickForm?.email || ''} onChange={(event) => setQuickForm({ ...quickForm, email: event.target.value })}/></Field>
            <Field label="Observações" wide><textarea value={quickForm?.observacoes || ''} onChange={(event) => setQuickForm({ ...quickForm, observacoes: event.target.value })}/></Field>
          </>}
          {quickError && <p role="alert" className="field-wide" style={{ margin: 0, color: '#b42318', fontSize: 12 }}>{quickError}</p>}
        </div>
        <FormActions onCancel={closeQuickRegistry} submitLabel="Cadastrar" loading={quickSaving}/>
      </form>
    </Modal>
    <Confirm open={!!remove} title="Excluir obra" description="A obra será desativada. Os arquivos físicos não serão apagados." danger onCancel={() => setRemove(null)} onConfirm={async () => { await window.fluxoDre.obras.remove(remove.id); setRemove(null); works.reload(); overview.reload() }}/>
  </>
}

function WorkShortcut({ icon, title, metric, disabled, disabledReason, onClick }: { icon: ReactNode; title: string; metric: string; disabled: boolean; disabledReason?: string; onClick: () => void }) {
  return <button type="button" disabled={disabled} title={disabledReason} onClick={onClick}>{icon}<strong>{title}</strong><small>{metric}</small><ChevronRight size={16}/></button>
}
