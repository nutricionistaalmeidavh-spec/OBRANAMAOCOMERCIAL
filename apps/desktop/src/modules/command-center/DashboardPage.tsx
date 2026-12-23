import { Link } from 'react-router-dom'
import { Area, AreaChart, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CheckCircle2, RefreshCw } from 'lucide-react'
import { Card, Empty, ErrorState, Loading } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { useWorkContext } from '../../hooks/useWorkContext'
import { ROUTES } from '../../routes/registry'
import { brDate, brl, monthName, payrollDue, today } from '../../utils/format'
import { financialMargin } from '../../utils/ux'
import './painel.css'

type Action = { key: string; title: string; detail: string; to: string; label: string; urgent?: boolean }
type CashDay = { date: string; projectedBalanceCents: number }
type Waiting = { quantidade: number; obras: number; obra_id: number | null; obra_nome: string | null }

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
const percent = (value: number | null) => value === null ? '—' : `${value.toFixed(1).replace('.', ',')}%`
const shortDate = (value: string) => brDate(value).slice(0, 5)
const place = (item: Waiting) => item.obras > 1 ? `${item.obra_nome} e mais ${plural(item.obras - 1, 'obra', 'obras')}` : item.obra_nome || ''
// Quem não tem acesso à área, ou usa uma versão sem ela, vê o Painel sem o item.
const optional = async <T,>(read: () => Promise<T> | undefined, fallback: T): Promise<T> => { try { return await read() ?? fallback } catch { return fallback } }

function Bar({ value, tone = '' }: { value: number | null; tone?: string }) {
  return <span className="painel-bar"><span className="painel-bar-track"><i className={tone} style={{ width: `${Math.max(0, Math.min(100, value || 0))}%` }}/></span><b>{value === null ? '—' : `${Math.round(value)}%`}</b></span>
}

function CashCard({ companyId, companyName, version }: { companyId: number; companyName: string; version: number }) {
  const cash = useAsync<any>(() => companyId ? window.fluxoDre.bancos.cashFlow({ empresaId: companyId, asOf: today(), horizonDays: 30 }) : Promise.resolve(null), [companyId, version])
  const data = cash.data?.hasBankBalance ? cash.data : null
  const points = data ? [{ date: data.asOf, projectedBalanceCents: data.realizedCents }, ...data.days as CashDay[]].map(day => ({ date: day.date, saldo: day.projectedBalanceCents / 100 })) : []
  const lowest = points.reduce<{ date: string; saldo: number } | null>((low, point) => !low || point.saldo < low.saldo ? point : low, null)
  const dips = lowest && lowest.date !== points[0].date
  return <Card className="painel-cash">
    <div className="card-header"><div><h2>Caixa nos próximos 30 dias</h2>{companyName && <span>{companyName}</span>}</div>{data && <Link to={ROUTES.cashFlow}>Abrir fluxo</Link>}</div>
    {cash.loading ? <Loading label="Consultando o caixa..."/> : !data ? <Empty title="Informe o saldo do banco para ver o caixa" description="Com uma conta bancária e um saldo de referência, o Painel mostra se vai faltar dinheiro nos próximos 30 dias." action={<Link className="button button-secondary" to={ROUTES.bankAccounts}>Cadastrar conta bancária</Link>}/> : <div className="painel-cash-body">
      <dl className="painel-figures">
        <div className="is-main"><dt>Em conta hoje</dt><dd>{brl(data.realizedCents)}</dd></div>
        <div><dt>A receber</dt><dd>{brl(data.projectedReceivablesCents)}</dd></div>
        <div><dt>A pagar</dt><dd>{brl(data.projectedPayablesCents)}</dd></div>
        <div><dt>Previsto em {shortDate(points[points.length - 1].date)}</dt><dd>{brl(data.projectedEndCents)}</dd></div>
      </dl>
      {dips && <p className={`painel-lowest ${lowest.saldo < 0 ? 'is-negative' : ''}`}><strong>{lowest.saldo < 0 ? 'Vai faltar' : 'Menor saldo:'} {brl(Math.abs(lowest.saldo) * 100)}</strong> em {shortDate(lowest.date)}</p>}
      <div className="painel-chart" role="img" aria-label={dips ? `Saldo previsto para 30 dias, com menor valor em ${brDate(lowest.date)}` : 'Saldo previsto para 30 dias'}>
        <ResponsiveContainer width="100%" height="100%"><AreaChart data={points} margin={{ top: 10, right: 20, left: 20, bottom: 0 }}>
          <XAxis dataKey="date" ticks={[points[0].date, points[15].date, points[points.length - 1].date]} tickFormatter={shortDate} tick={{ fontSize: 12, fill: '#5b6881' }} axisLine={{ stroke: '#cfd9e8' }} tickLine={false} interval={0}/>
          <YAxis hide domain={[(min: number) => Math.min(0, min), (max: number) => max * 1.05]}/>
          <Tooltip formatter={(value: any) => [brl(Number(value) * 100), 'Saldo previsto']} labelFormatter={(label: any) => brDate(String(label))} contentStyle={{ border: '1px solid #dfe5ef', borderRadius: 10, fontSize: 13 }}/>
          <Area type="linear" dataKey="saldo" stroke="#0b59f5" strokeWidth={2} fill="#e9f0ff" fillOpacity={1} isAnimationActive={false}/>
          {dips && <ReferenceDot x={lowest.date} y={lowest.saldo} r={5} fill={lowest.saldo < 0 ? '#a32636' : '#b45309'} stroke="#fff" strokeWidth={2}/>}
        </AreaChart></ResponsiveContainer>
      </div>
    </div>}
  </Card>
}

export default function DashboardPage() {
  const { competencia, empresaId } = useWorkContext()
  const panel = useAsync(async () => ({ data: await window.fluxoDre.relatorios.dashboard({ competencia, empresa_id: empresaId || undefined }), at: Date.now() }), [competencia, empresaId])
  const companies = useAsync<any[]>(() => window.fluxoDre.empresas.list(), [])
  const payroll = useAsync<any>(() => optional(() => window.fluxoDre.folha?.overview?.({ competencia, empresa_id: empresaId ? Number(empresaId) : null, obra_id: null }), null), [competencia, empresaId])
  const inbox = useAsync<any>(() => optional(() => window.fluxoDre.online?.fieldInbox?.() as Promise<any> | undefined, null), [])

  const companyId = Number(empresaId || companies.data?.[0]?.id || 0)
  const company = companies.data?.find(item => Number(item.id) === companyId)
  const data = panel.data?.data
  const activeWorks: any[] = data?.obras_atencao || []
  const reload = () => { void panel.reload(); void payroll.reload(); void inbox.reload() }
  const financeLink = (tipo: string, status = '') => `${ROUTES.finance}?${new URLSearchParams({ tipo, status, competencia, empresa: empresaId, obra: '' })}`

  const actions: Action[] = []
  const overdue = (kind: 'pagar' | 'receber', title: (count: number) => string, label: string) => {
    const item = data?.vencidas?.[kind]
    if (item?.quantidade) actions.push({ key: kind, urgent: kind === 'pagar', title: title(item.quantidade), detail: `${brl(item.total_centavos)}, desde ${brDate(item.desde)}`, to: financeLink(kind, 'vencido'), label })
  }
  overdue('pagar', count => plural(count, 'conta vencida', 'contas vencidas'), 'Pagar')
  overdue('receber', count => plural(count, 'recebimento atrasado', 'recebimentos atrasados'), 'Cobrar')
  for (const quinzena of [1, 2]) {
    const people = (payroll.data?.employees || []).filter((row: any) => row.quinzenas?.[quinzena]?.pendente_centavos > 0)
    if (people.length) actions.push({ key: `folha-${quinzena}`, title: `${quinzena}ª quinzena da folha de ${monthName(competencia)}`, detail: `${plural(people.length, 'pessoa', 'pessoas')}, ${brl(people.reduce((sum: number, row: any) => sum + row.quinzenas[quinzena].pendente_centavos, 0))}, até ${shortDate(payrollDue(competencia))}`, to: ROUTES.rhPayroll, label: 'Revisar' })
  }
  const phone = (inbox.data?.items || []).filter((item: any) => item.kind !== 'issue').length
  if (phone) actions.push({ key: 'celular', title: plural(phone, 'presença do celular', 'presenças do celular'), detail: 'Aguardando conferência no ponto', to: ROUTES.rhTime, label: 'Conferir' })
  if (data?.tarefas_atrasadas?.quantidade) actions.push({ key: 'tarefas', title: plural(data.tarefas_atrasadas.quantidade, 'tarefa atrasada', 'tarefas atrasadas'), detail: place(data.tarefas_atrasadas), to: `${ROUTES.tasks}?obra=${data.tarefas_atrasadas.obra_id}`, label: 'Ver' })
  if (data?.medicoes_a_faturar?.quantidade) actions.push({ key: 'medicoes', title: plural(data.medicoes_a_faturar.quantidade, 'medição aprovada a faturar', 'medições aprovadas a faturar'), detail: place(data.medicoes_a_faturar), to: `${ROUTES.measurements}?obra=${data.medicoes_a_faturar.obra_id}`, label: 'Abrir' })

  const margin = data ? financialMargin(data.resultado, data.receitas) : null
  const previous = data?.trend?.filter((row: any) => row.competencia < competencia).at(-1)
  const previousMargin = previous ? financialMargin(previous.receitas - previous.despesas, previous.receitas) : null

  return <div className="painel">
    <header className="command-header">
      <div><h1>Painel</h1><p>{new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()).replace(/^./, letter => letter.toUpperCase())}</p></div>
      <div className="command-header-actions"><button className="icon-button command-refresh" onClick={reload} title="Atualizar dados" aria-label="Atualizar dados"><RefreshCw size={16}/></button></div>
    </header>

    {panel.loading && !data ? <Card><Loading/></Card> : panel.error ? <Card><ErrorState error={panel.error} retry={reload}/></Card> : data && <>
      <div className="painel-top">
        <Card className="painel-actions">
          <div className="card-header"><div><h2>Precisa de você</h2></div>{actions.length > 0 && <span className="painel-count">{plural(actions.length, 'item', 'itens')}</span>}</div>
          {actions.length ? <ul>{actions.map(item => <li key={item.key} className={item.urgent ? 'is-urgent' : ''}>
            <div><strong>{item.title}</strong><span>{item.detail}</span></div><Link to={item.to} aria-label={`${item.label}: ${item.title}`}>{item.label}</Link>
          </li>)}</ul> : payroll.loading || inbox.loading ? <Loading label="Conferindo pendências..."/> : <div className="state painel-clear"><CheckCircle2/><strong>Nada pendente agora</strong><p>Contas vencidas, folha a pagar, tarefas atrasadas e medições a faturar aparecem aqui.</p></div>}
        </Card>
        <CashCard companyId={companyId} companyName={!empresaId && (companies.data?.length || 0) > 1 ? company?.nome_fantasia || company?.razao_social || '' : ''} version={panel.data?.at || 0}/>
      </div>

      <Card className="painel-result">
        <div><h2>Resultado de {monthName(competencia)}</h2><Link to={ROUTES.dre}>Ver DRE</Link></div>
        <dl className="painel-figures">
          <div><dt>Receitas</dt><dd><Link to={financeLink('receber')}>{brl(data.receitas)}</Link></dd></div>
          <div><dt>Despesas</dt><dd><Link to={financeLink('pagar')}>{brl(data.despesas)}</Link></dd></div>
          <div><dt>{data.resultado < 0 ? 'Prejuízo' : 'Sobra'}</dt><dd className={data.resultado < 0 ? 'is-negative' : 'is-positive'}>{brl(data.resultado)}</dd></div>
          <div><dt>A receber no mês</dt><dd><Link to={financeLink('receber', 'pendente')}>{brl(data.receber)}</Link></dd></div>
          <div><dt>A pagar no mês</dt><dd><Link to={financeLink('pagar', 'pendente')}>{brl(data.pagar)}</Link></dd></div>
          <div><dt>Margem</dt><dd>{percent(margin)}</dd></div>
          {previousMargin !== null && <div><dt>Margem em {monthName(previous.competencia)}</dt><dd>{percent(previousMargin)}</dd></div>}
        </dl>
      </Card>

      <Card className="painel-works">
        <div className="card-header"><div><h2>Obras em andamento</h2></div><Link to={ROUTES.works}>{data.contratos_ativos > activeWorks.length ? `Ver as ${data.contratos_ativos} obras` : 'Todas as obras'}</Link></div>
        {activeWorks.length ? <table data-own-cards="">
          <thead><tr><th>Obra</th><th>Executado</th><th>Gasto do orçamento</th><th>Término</th><th>Situação</th></tr></thead>
          <tbody>{activeWorks.map((work: any) => {
            const ahead = /gasto à frente|custo acima/.test(work.motivo)
            return <tr key={work.id}>
              <th scope="row"><Link to={`/obras/${work.id}`}>{work.nome}</Link></th>
              <td data-label="Executado"><Bar value={Number(work.percentual_fisico) || 0}/></td>
              <td data-label="Gasto">{work.percentual_gasto == null ? <span className="painel-muted">Sem orçamento</span> : <Bar value={work.percentual_gasto} tone={ahead ? 'is-ahead' : 'is-cost'}/>}</td>
              <td data-label="Término">{work.previsao_termino ? brDate(work.previsao_termino) : <span className="painel-muted">Sem data</span>}</td>
              <td data-label="Situação" className={`painel-level is-${work.nivel}`}>{work.motivo ? work.motivo.split(' | ').map((reason: string, index: number) => index ? reason : reason.replace(/^./, letter => letter.toUpperCase())).join(', ') : 'Sem alertas'}</td>
            </tr>
          })}</tbody>
        </table> : <Empty title="Nenhuma obra em andamento" description="Cadastre uma obra para acompanhar execução e gasto." action={<Link className="button button-secondary" to={ROUTES.works}>Abrir obras</Link>}/>}
      </Card>
    </>}
  </div>
}
