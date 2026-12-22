import { useEffect, useState } from 'react'
import { Card } from './ui'

type Listing = Awaited<ReturnType<typeof window.fluxoDre.online.syncProjects>>

/** Toda obra vai sozinha para o celular. Só há algo a mostrar quando a licença não comporta todas. */
export function pendingWorksText(data: Listing | null) {
  if (!data?.configured) return ''
  const waiting = data.localWorks.filter(work => !work.bound)
  const full = !!data.limits && data.limits.used >= data.limits.maxProjects
  if (!waiting.length || !full) return ''
  return `Sua licença permite ${data.limits!.maxProjects} obra(s) no celular. Ainda fora: ${waiting.map(work => work.nome).join(', ')}. Fale com o suporte para ampliar.`
}
export default function SyncProjectsCard({ compact = false, refreshKey }: { compact?: boolean; refreshKey?: unknown }) {
  const [data, setData] = useState<Listing | null>(null)
  useEffect(() => {
    if (typeof window.fluxoDre?.online?.syncProjects !== 'function') return
    let active = true
    window.fluxoDre.online.syncProjects().then(value => { if (active) setData(value) }).catch(() => { if (active) setData(null) })
    return () => { active = false }
  }, [refreshKey])
  const text = pendingWorksText(data)
  if (compact) return text ? <Card style={{ marginBottom: 14 }}><div className="card-body" role="region" aria-label="Obras no celular"><h2 style={{ marginTop: 0 }}>Nem todas as obras cabem no celular</h2><p>{text}</p></div></Card> : null
  if (!data?.configured) return null
  const onPhone = data.localWorks.filter(work => work.bound), waiting = data.localWorks.length - onPhone.length
  return <div role="region" aria-label="Obras no celular">
    {onPhone.length > 0 && <p><strong>{onPhone.length === 1 ? '1 obra no celular:' : `${onPhone.length} obras no celular:`}</strong> {onPhone.map(work => work.nome).join(', ')}.</p>}
    {text ? <p role="alert" className="error-box">{text}</p> : waiting > 0 && <p>{waiting === 1 ? '1 obra está sendo enviada.' : `${waiting} obras estão sendo enviadas.`}</p>}
  </div>
}
