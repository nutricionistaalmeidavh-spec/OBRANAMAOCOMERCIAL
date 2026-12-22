import { useEffect, useState } from 'react'
import { Button } from './ui'
import type { DesktopSyncState } from '../../../../packages/contracts/src/desktop-sync'
import type { WebDataState } from './WebDataSettings'

/** Falhas e conflitos da web e do celular aparecem em qualquer aba das configurações. */
export function settingsAlertText(sync: DesktopSyncState | null, web: WebDataState | null) {
  const conflicts = (sync?.conflicts?.length || 0) + (sync?.projects || []).reduce((total, project) => total + (project.conflicts?.length || 0), 0) + (web?.conflicts?.length || 0)
  if (conflicts) return conflicts === 1 ? 'Um registro foi alterado em dois lugares. Escolha qual versão vale.' : `${conflicts} registros foram alterados em dois lugares. Escolha qual versão vale.`
  if (web?.enabled && web.lastError) return `A última sincronização com a web falhou: ${web.lastError}`
  if (sync?.configured && sync.lastError) return `A última sincronização com o celular falhou: ${sync.lastError}`
  return ''
}
export default function SettingsAlerts({ hidden, onOpen }: { hidden: boolean; onOpen: () => void }) {
  const [sync, setSync] = useState<DesktopSyncState | null>(null)
  const [web, setWeb] = useState<WebDataState | null>(null)
  useEffect(() => {
    let active = true
    const online = window.fluxoDre.online, webData = (window.fluxoDre as any).webData
    const applySync = (value: DesktopSyncState) => { if (active) setSync(value) }
    online.syncState().then(applySync).catch(() => undefined)
    const offSync = online.onSyncStateChanged(applySync)
    webData?.state?.().then((value: WebDataState) => { if (active) setWeb(value) }).catch(() => undefined)
    const offWeb = webData?.onStateChanged?.((value: any) => { if (active && !value.progressOnly) setWeb(value) })
    return () => { active = false; offSync?.(); offWeb?.() }
  }, [])
  const text = settingsAlertText(sync, web)
  if (hidden || !text) return null
  return <div className="settings-alert" role="alert"><span>{text}</span><Button variant="secondary" onClick={onOpen}>Resolver</Button></div>
}
