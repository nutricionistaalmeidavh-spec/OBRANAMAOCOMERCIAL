import HelpTip from './HelpTip'
import { useEffect, useRef, useState } from 'react'
import { Download, FileKey, RefreshCw } from 'lucide-react'
import { Button, Card, Empty, Field, Modal } from './ui'
import { brDate, brl, currentCompetence } from '../utils/format'

const UFS = ['AC','AL','AM','AP','BA','CE','DF','ES','GO','MA','MG','MS','MT','PA','PB','PE','PI','PR','RJ','RN','RO','RR','RS','SC','SE','SP','TO']
const message = (e: unknown, fallback: string) => e instanceof Error ? e.message : fallback
const when = (iso: string | null) => iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'

// Notas emitidas contra o CNPJ da empresa, encontradas automaticamente na SEFAZ.
export default function NfeCaptureSection({ companies, defaultCompanyId, onImport }: { companies: any[]; defaultCompanyId: number | null; onImport: (file: { name: string; base64: string }) => void }) {
  const [companyId, setCompanyId] = useState<number | null>(defaultCompanyId)
  const [state, setState] = useState<NfeCaptureState | null>(null)
  const [rows, setRows] = useState<NfeCaptureRow[]>([])
  const [total, setTotal] = useState(0)
  const [filter, setFilter] = useState<'todas' | 'nao_importadas' | 'pendentes'>('nao_importadas')
  const [month, setMonth] = useState(currentCompetence())
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [setup, setSetup] = useState<{ uf: string; senha: string; fileName: string; base64: string } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => { if (!companyId && defaultCompanyId) setCompanyId(defaultCompanyId) }, [defaultCompanyId])
  const load = async () => {
    if (!companyId) return
    try {
      const next = await window.fluxoDre.nfeCapture.state(companyId)
      setState(next)
      if (next.configurado) {
        const list = await window.fluxoDre.nfeCapture.list({ empresa_id: companyId, situacao: filter, limit: 200 })
        setRows(list.rows); setTotal(list.total)
      } else { setRows([]); setTotal(0) }
    } catch (e) { setError(message(e, 'Não foi possível carregar as notas.')) }
  }
  useEffect(() => { setError(''); void load() }, [companyId, filter])
  useEffect(() => window.fluxoDre.nfeCapture.onChanged(data => { if (data.empresa_id === companyId) void load() }), [companyId, filter])

  const run = async (fn: () => Promise<void>) => {
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try { await fn() } catch (e) { setError(message(e, 'Não foi possível concluir.')) } finally { setBusy(false) }
  }
  const sync = () => run(async () => {
    const result = await window.fluxoDre.nfeCapture.sync(companyId!)
    if (result.erro) setError(result.erro)
    else if (result.skipped) setNotice(result.aviso || 'A próxima busca já está agendada para ' + when(result.proxima_consulta_em) + '.')
    else setNotice(result.novas ? result.novas + ' nota(s) nova(s) encontrada(s).' : 'Nenhuma nota nova na SEFAZ agora. Próxima busca às ' + when(result.proxima_consulta_em) + '.')
    await load()
  })
  const chooseCertificate = async (file: File | undefined) => {
    if (!file || !setup) return
    if (!/\.(pfx|p12)$/i.test(file.name) || file.size > 64 * 1024) { setError('Selecione o arquivo .pfx ou .p12 do certificado A1.'); return }
    const bytes = new Uint8Array(await file.arrayBuffer())
    let raw = ''; for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
    setSetup({ ...setup, fileName: file.name, base64: btoa(raw) })
    if (fileInput.current) fileInput.current.value = ''
  }
  const saveSetup = (event: React.FormEvent) => {
    event.preventDefault()
    if (!setup || !companyId) return
    void run(async () => {
      await window.fluxoDre.nfeCapture.configure({ empresa_id: companyId, uf: setup.uf, certificado_base64: setup.base64, senha: setup.senha })
      setSetup(null)
      setNotice('Certificado configurado. A primeira busca traz as notas dos últimos 90 dias.')
      const result = await window.fluxoDre.nfeCapture.sync(companyId)
      if (result.erro) setError(result.erro)
      await load()
    })
  }
  const importRow = (row: NfeCaptureRow) => run(async () => {
    onImport(await window.fluxoDre.nfeCapture.xml(row.id))
    document.getElementById('importar-xml')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
  const exportMonth = () => run(async () => {
    const result = await window.fluxoDre.nfeCapture.exportMonth({ empresa_id: companyId!, competencia: month })
    if (result.saved) setNotice(result.notas + ' nota(s) exportada(s), ' + result.com_xml + ' com XML. Arquivo salvo em ' + result.path + '.')
  })

  const company = companies.find(c => c.id === companyId)
  return <Card style={{ marginTop: 14 }} id="notas-sefaz">
    <div className="card-header">
      <div>
        <div className="help-heading"><h2>Notas da SEFAZ</h2><HelpTip label="Sobre a busca de notas" text="O sistema consulta a SEFAZ com o certificado A1 da empresa e traz as NF-e de mercadoria emitidas no CNPJ, mesmo quando o fornecedor não envia. Cupom fiscal (NFC-e) e notas de serviço não entram nessa busca."/></div>
        <p>Notas de fornecedores emitidas no CNPJ da empresa. A busca é automática a cada hora enquanto o sistema estiver aberto.</p>
      </div>
      {state?.configurado && <Button variant="secondary" icon={<RefreshCw size={16} />} disabled={busy} onClick={sync}>{busy ? 'Buscando...' : 'Buscar agora'}</Button>}
    </div>
    <div className="card-body">
      <div className="filters">
        <Field label="Empresa"><select value={companyId ?? ''} onChange={e => setCompanyId(e.target.value ? Number(e.target.value) : null)}><option value="">Selecione</option>{companies.map(c => <option key={c.id} value={c.id}>{c.nome_fantasia || c.razao_social}</option>)}</select></Field>
        {state?.configurado && <Field label="Mostrar"><select value={filter} onChange={e => setFilter(e.target.value as any)}><option value="nao_importadas">Prontas para importar</option><option value="pendentes">Aguardando XML da SEFAZ</option><option value="todas">Todas</option></select></Field>}
        {state?.configurado && <Field label="Mês para a contabilidade"><input type="month" value={month} onChange={e => setMonth(e.target.value)} /></Field>}
        {state?.configurado && <div style={{ alignSelf: 'end' }}><Button variant="secondary" icon={<Download size={16} />} disabled={busy || !month} onClick={exportMonth}>Exportar mês (ZIP)</Button></div>}
      </div>
      {notice && <div className="success-box">{notice}</div>}
      {error && <div className="error-box" role="alert">{error}</div>}
      {!companyId && <p>Escolha a empresa para ver as notas da SEFAZ.</p>}
      {companyId && state && !state.configurado && <Empty title="Busca automática de notas desativada" description={'Configure o certificado digital A1 de ' + (company?.razao_social || 'empresa') + ' para o sistema buscar as notas na SEFAZ.'} action={<Button icon={<FileKey size={16} />} onClick={() => setSetup({ uf: state.uf || 'SP', senha: '', fileName: '', base64: '' })}>Configurar certificado</Button>} />}
      {state?.configurado && <>
        <p className="muted">Certificado: {state.certificado_titular || state.cnpj} · válido até {brDate(state.certificado_validade || '')} · última busca {when(state.ultima_consulta_em)} · próxima {when(state.proxima_consulta_em)} · {state.notas} nota(s), {state.pendentes} aguardando XML</p>
        {rows.length === 0 ? <p>{filter === 'nao_importadas' ? 'Nenhuma nota pronta para importar.' : 'Nenhuma nota nesta lista.'}</p> :
          <div className="table-wrap"><table>
            <thead><tr><th>Emissão</th><th>Fornecedor</th><th>Nº</th><th style={{ textAlign: 'right' }}>Valor</th><th>Situação</th><th></th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.id}>
              <td>{brDate(row.emissao || '')}</td>
              <td>{row.emitente_nome || '—'}<br /><small className="muted">{row.emitente_documento}</small></td>
              <td>{row.numero}</td>
              <td style={{ textAlign: 'right' }}>{row.valor_centavos == null ? '—' : brl(row.valor_centavos / 100)}</td>
              <td>{row.situacao === 'cancelada' ? 'Cancelada pelo fornecedor' : row.importada ? 'Importada' : row.completa ? 'Pronta' : row.ciencia_status === 'falhou' ? 'Ciência recusada: ' + (row.ciencia_erro || '') : 'Aguardando XML'}</td>
              <td>{row.completa && !row.importada && row.situacao === 'autorizada' && <Button variant="secondary" disabled={busy} onClick={() => importRow(row)}>Importar</Button>}</td>
            </tr>)}</tbody>
          </table>{total > rows.length && <p className="muted">Mostrando {rows.length} de {total}.</p>}</div>}
        <div className="row-actions" style={{ marginTop: 10 }}><Button variant="ghost" disabled={busy} onClick={() => setSetup({ uf: state.uf || 'SP', senha: '', fileName: '', base64: '' })}>Trocar certificado</Button></div>
      </>}
    </div>
    <input ref={fileInput} type="file" accept=".pfx,.p12,application/x-pkcs12" hidden onChange={e => void chooseCertificate(e.target.files?.[0])} />
    <Modal open={!!setup} title="Certificado digital A1" onClose={() => !busy && setSetup(null)}>
      <form onSubmit={saveSetup}><div className="modal-body form-grid">
        <p style={{ gridColumn: '1 / -1' }}>O certificado e a senha ficam guardados somente neste computador, protegidos pelo Windows. Ele é usado apenas para consultar a SEFAZ e registrar a ciência de cada nota, passo exigido para baixar o XML completo.</p>
        <Field label="Arquivo do certificado (.pfx ou .p12)" required wide><div className="row-actions"><Button type="button" variant="secondary" icon={<FileKey size={16} />} onClick={() => fileInput.current?.click()}>Selecionar arquivo</Button><span>{setup?.fileName || 'Nenhum arquivo'}</span></div></Field>
        <Field label="Senha do certificado" required><input type="password" autoComplete="off" required value={setup?.senha || ''} onChange={e => setup && setSetup({ ...setup, senha: e.target.value })} /></Field>
        <Field label="UF da empresa" required><select value={setup?.uf || 'SP'} onChange={e => setup && setSetup({ ...setup, uf: e.target.value })}>{UFS.map(uf => <option key={uf}>{uf}</option>)}</select></Field>
      </div>
      <div className="form-actions"><Button type="button" variant="secondary" disabled={busy} onClick={() => setSetup(null)}>Cancelar</Button><Button type="submit" disabled={busy || !setup?.base64 || !setup?.senha}>{busy ? 'Validando...' : 'Salvar e buscar notas'}</Button></div></form>
    </Modal>
  </Card>
}
