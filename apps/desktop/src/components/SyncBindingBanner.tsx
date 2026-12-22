import { useEffect, useState } from 'react'
import { Button, Card, Field } from './ui'
import type { DesktopSyncState } from '../../../../packages/contracts/src/desktop-sync'

/**
 * Só aparece quando a obra que já está no celular tem dados e nenhum nome igual aqui.
 * Nos outros casos a ligação é automática; juntar obras erradas misturaria os dados.
 */
export default function SyncBindingBanner({ embedded = false }: { embedded?: boolean } = {}) {
  const [state, setState] = useState<DesktopSyncState | null>(null)
  const [remote, setRemote] = useState<{ company: string; project: string } | null>(null)
  const [companies, setCompanies] = useState<any[]>([])
  const [works, setWorks] = useState<any[]>([])
  const [workId, setWorkId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  useEffect(() => {
    const online = window.fluxoDre?.online
    if (typeof online?.syncState !== 'function') return
    let active = true
    const apply = (value: DesktopSyncState) => { if (active) setState(value) }
    online.syncState().then(apply).catch(() => undefined)
    const unsubscribe = typeof online.onSyncStateChanged === 'function' ? online.onSyncStateChanged(apply) : () => undefined
    return () => { active = false; unsubscribe() }
  }, [])
  const needsBinding = !!state && !state.configured && state.source !== 'lan-client' && !!state.pauseReason?.startsWith('Falta dizer') && !done
  useEffect(() => {
    if (!needsBinding || remote) return
    let active = true
    Promise.all([window.fluxoDre.online.session(), window.fluxoDre.empresas.list(), window.fluxoDre.obras.list()]).then(([session, companyRows, workRows]) => {
      if (!active || !session?.authorized || !session.company?.id || !session.project?.id) return
      setRemote({ company: session.company.name || String(session.company.id), project: session.project.name || String(session.project.id) })
      const liveCompanies = (companyRows || []).filter((row: any) => !row.deleted_at)
      const liveWorks = (workRows || []).filter((row: any) => !row.deleted_at)
      setCompanies(liveCompanies); setWorks(liveWorks)
    }).catch(() => undefined)
    return () => { active = false }
  }, [needsBinding, remote])
  if (!needsBinding || !remote || !works.length) return null
  const apply = async (action: () => Promise<unknown>) => {
    setBusy(true); setError('')
    try { await action(); setDone(true) } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setBusy(false) }
  }
  const confirm = () => {
    if (workId === 'none') return apply(() => window.fluxoDre.online.separateSync())
    const work = works.find(item => String(item.id) === workId)
    return apply(() => window.fluxoDre.online.configureSync({ companyId: Number(work.empresa_id), workId: Number(workId) }))
  }
  const content = <div className={embedded ? 'sync-question' : 'card-body'} role="region" aria-label="Identificar a obra do celular">
    <h2 style={{ marginTop: 0 }}>“{remote.project}”, que já está no celular, é qual obra daqui?</h2>
    <p>Pergunto só desta vez, para não misturar os dados de obras diferentes. As outras obras vão sozinhas. Nada é apagado.</p>
    <div className="setting-form-row">
      <Field label="Obra deste computador"><select value={workId} disabled={busy} onChange={event => setWorkId(event.target.value)}><option value="">Selecione…</option>{works.map(item => <option key={item.id} value={item.id}>{item.nome}{companies.length > 1 ? ` (${companies.find(company => company.id === item.empresa_id)?.nome_fantasia || companies.find(company => company.id === item.empresa_id)?.razao_social || ''})` : ''}</option>)}<option value="none">Nenhuma: é outra obra</option></select></Field>
      <Button disabled={busy || !workId} onClick={() => void confirm()}>{busy ? 'Salvando…' : 'Confirmar'}</Button>
    </div>
    {error && <p role="alert" className="error-box">{error}</p>}
  </div>
  return embedded ? content : <Card className="sync-binding-banner" style={{ marginBottom: 14 }}>{content}</Card>
}
