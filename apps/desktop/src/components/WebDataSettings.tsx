import { MonitorUp } from 'lucide-react'
import { useEffect, useState } from 'react'
import { readWebPremiumCapability } from '../../../../packages/contracts/src/web-premium'
import { Button, Card, Confirm } from './ui'

type Issue = { table:string; key:string; reason:string; from:'web'|'desktop' }
type Conflict = { id:number; kind?:'edit'|'overlap'; table:string; title:string; localDeleted:boolean; remoteDeleted:boolean; local:Record<string,unknown>|null; remote:Record<string,unknown>|null }
export type WebDataState = {
  enabled:boolean; running:boolean; progress:{label:string;done:number|null;total:number|null}|null; lastError:string|null
  mode:'desktop'|'mirror'|'bidirectional'; pending:number; conflicts:Conflict[]; issues:Issue[]
  lastSyncAt?:string|null; backupPath?:string|null; verification?:{ok:boolean;at:string;records:number;tables:Array<{table:string;local:number;remote:number;missingRemote:string[];missingLocal:string[];different:string[]}>}|null
}
type Api = { state():Promise<WebDataState>; start():Promise<WebDataState>; run():Promise<WebDataState>; verify():Promise<WebDataState>; setMode(mode:string):Promise<WebDataState>; resolve(id:number,choice:string):Promise<unknown>; onStateChanged(listener:(state:any)=>void):()=>void }
const api = ():Api|undefined => (window.fluxoDre as any)?.webData

const LABELS:Record<string,string> = { pagamentos_funcionario:'Salário', contas:'Conta', pagamentos_conta:'Pagamento', pagamento_conta_estornos:'Estorno de baixa', funcionarios:'Funcionário', cargos:'Cargo', obras:'Obra', empresas:'Empresa', clientes:'Cliente', fornecedores:'Fornecedor', documentos:'Documento', arquivos:'Arquivo', rdos:'Diário de obra', medicoes:'Medição', folhas_pagamento:'Folha', folha_lancamentos:'Lançamento da folha', pontos_mensais:'Ficha de ponto', ponto_marcacoes:'Marcação de ponto', itens_orcamentarios:'Item do orçamento', tarefas_obra:'Tarefa', contratos_obra:'Contrato', pedidos_compra:'Pedido de compra', notas_recebidas:'Nota recebida', movimentacoes_estoque:'Movimento de estoque' }
const label = (table:string) => LABELS[table] || table.replaceAll('_', ' ')
const field = (name:string) => name.replace(/_centavos$/, '').replace(/_id$/, '').replaceAll('_', ' ')
const value = (name:string, content:unknown) => content === null || content === undefined || content === '' ? '—' : name.endsWith('_centavos') ? (Number(content) / 100).toLocaleString('pt-BR', { style:'currency', currency:'BRL' }) : String(content)
const when = (stamp?:string|null) => stamp ? new Date(stamp).toLocaleString('pt-BR') : 'ainda não'

export default function WebDataSettings() {
  const [state, setState] = useState<WebDataState|null>(null)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<'start'|'open'|null>(null)
  const [busy, setBusy] = useState(false)
  const [license, setLicense] = useState<'checking'|'yes'|'no'|'offline'>('checking')
  useEffect(() => {
    let active = true
    Promise.resolve().then(() => window.fluxoDre.online.session()).then((session:any) => { const web = readWebPremiumCapability(session?.webPremium); if (active) setLicense(web.authorized && web.pilotEnabled ? 'yes' : 'no') }).catch(() => { if (active) setLicense('offline') })
    return () => { active = false }
  }, [])
  useEffect(() => {
    const service = api()
    if (!service) return
    let active = true
    service.state().then(next => { if (active) setState(next) }).catch(reason => { if (active) setError(reason.message) })
    const off = service.onStateChanged(next => { if (active) setState(old => next.progressOnly ? (old ? { ...old, running:next.running, progress:next.progress } : old) : next) })
    return () => { active = false; off() }
  }, [])
  if (!api() || !state) return error ? <Card className="setting-card web-data-card"><p role="alert" className="web-data-alert">{error}</p></Card> : null
  const run = async (task:() => Promise<unknown>) => {
    setBusy(true); setError('')
    try { await task(); setState(await api()!.state()) } catch (reason) { setError((reason as Error).message); setState(await api()!.state().catch(() => state)) } finally { setBusy(false) }
  }
  const working = busy || state.running, progress = state.progress, report = state.verification
  const badge = !state.enabled ? null : state.mode === 'bidirectional' ? 'Edição nos dois lados' : 'Web só para consulta'
  return <Card className="setting-card setting-card-full web-data-card">
    <div className="setting-card-title"><MonitorUp size={21}/><h3>Obra na Mão Web</h3>{badge && <span className="status status-success">{badge}</span>}</div>
    {!state.enabled && license !== 'yes' && <p>{license === 'checking' ? 'Verificando sua licença…' : license === 'offline' ? 'Vincule este computador e conecte-se à internet para verificar se a versão web está na sua licença.' : 'A versão web não está incluída na sua licença. Fale com o suporte para liberar.'}</p>}
    {state.enabled && license === 'no' && <p role="alert" className="web-data-alert">A versão web foi desativada na sua licença. Este computador continua funcionando e nada foi apagado.</p>}
    {!state.enabled && license === 'yes' && <>
      <div className="web-data-row"><p>Sua licença inclui a versão web. Leve os dados deste computador para usar o sistema pelo navegador. Antes de enviar, o sistema faz uma cópia de segurança aqui. Nada é apagado deste computador.</p>
      <Button disabled={working} onClick={() => setConfirm('start')}>Levar os dados para a web</Button></div>
    </>}
    {state.enabled && <>
      <p>Última sincronização: {when(state.lastSyncAt)}. {state.pending ? `${state.pending} alterações por enviar.` : 'Nada pendente para enviar.'}</p>
      <div className="web-data-actions">
        <Button disabled={working} onClick={() => run(() => api()!.run())}>Sincronizar agora</Button>
        <Button variant="secondary" disabled={working} onClick={() => run(() => api()!.verify())}>Conferir os dados</Button>
        {state.mode === 'mirror' && <Button variant="secondary" disabled={working || state.conflicts.length > 0} onClick={() => setConfirm('open')}>Liberar edição na web</Button>}
        {state.mode === 'bidirectional' && <Button variant="secondary" disabled={working} onClick={() => run(() => api()!.setMode('mirror'))}>Voltar a web para só consulta</Button>}
      </div>
    </>}
    {progress && <div className="web-data-progress"><p role="status">{progress.label}{progress.total ? `: ${progress.done} de ${progress.total}` : '…'}</p><progress aria-label={progress.label} max={progress.total || undefined} value={progress.total ? progress.done || 0 : undefined}/></div>}
    {(error || state.lastError) && <p role="alert" className="web-data-alert">{error || state.lastError}</p>}
    {report && (report.ok
      ? <p>Conferência de {when(report.at)}: {report.records} registros iguais nos dois lados.</p>
      : <div role="alert" className="web-data-alert"><p>Conferência de {when(report.at)}: há diferenças.</p><ul>{report.tables.map(item => <li key={item.table}>{label(item.table)}: {item.missingRemote.length} faltando na web, {item.missingLocal.length} faltando no Desktop, {item.different.length} com conteúdo diferente</li>)}</ul></div>)}
    {state.conflicts.length > 0 && <section className="web-data-conflicts"><h4>Alterados nos dois lados</h4><p>Escolha qual versão vale. Enquanto você não escolher, nada é substituído.</p>
      {state.conflicts.map(item => <div key={item.id} className="web-data-conflict">
        <strong>{label(item.table)}: {item.title}</strong>
        {item.kind === 'overlap' && <p>{item.table === 'movimentacoes_estoque' ? 'Saída lançada aqui e na web. Juntas, deixam o estoque negativo.' : 'Pagamento lançado aqui e na web. Pode ser o mesmo pagamento em dobro.'}</p>}
        {item.localDeleted && <p>Excluído neste computador e alterado na web.</p>}
        {item.remoteDeleted && <p>Excluído na web e alterado neste computador.</p>}
        {Object.keys(item.local || {}).length > 0 && <div className="web-data-table"><table><thead><tr><th>Campo</th><th>Desktop</th><th>Web</th></tr></thead><tbody>{Object.keys(item.local || {}).map(name => <tr key={name}><td>{field(name)}</td><td>{value(name, item.local?.[name])}</td><td>{value(name, item.remote?.[name])}</td></tr>)}</tbody></table></div>}
        <div className="web-data-actions">
          {!(item.kind === 'overlap' && item.table === 'pagamentos_funcionario') && <Button variant="secondary" disabled={working} onClick={() => run(() => api()!.resolve(item.id, 'local'))}>{item.kind === 'overlap' ? 'Manter os dois' : item.localDeleted ? 'Manter excluído' : 'Usar a do Desktop'}</Button>}
          <Button variant="secondary" disabled={working} onClick={() => run(() => api()!.resolve(item.id, 'remote'))}>{item.kind === 'overlap' ? 'Remover o deste computador' : item.remoteDeleted ? 'Excluir aqui também' : 'Usar a da web'}</Button>
        </div>
      </div>)}</section>}
    {state.issues.length > 0 && <details><summary>{state.issues.length} registros aguardando</summary><ul>{state.issues.map(item => <li key={item.from + item.table + item.key}>{label(item.table)} {item.key}: {item.reason}</li>)}</ul></details>}
    <Confirm open={confirm === 'start'} title="Levar os dados para a web" description="O sistema faz uma cópia de segurança neste computador, envia os dados e confere registro por registro. Se estiver tudo igual, você já pode editar pelos dois lados; se houver diferença, a web fica só para consulta até você revisar. Mantenha o computador ligado até terminar." onCancel={() => setConfirm(null)} onConfirm={() => { setConfirm(null); void run(() => api()!.start()) }}/>
    <Confirm open={confirm === 'open'} title="Liberar edição na web" description="Depois de uma nova conferência, a web também poderá criar, alterar e excluir dados. As mudanças chegam a este computador quando ele estiver ligado e com internet." onCancel={() => setConfirm(null)} onConfirm={() => { setConfirm(null); void run(() => api()!.setMode('bidirectional')) }}/>
  </Card>
}
