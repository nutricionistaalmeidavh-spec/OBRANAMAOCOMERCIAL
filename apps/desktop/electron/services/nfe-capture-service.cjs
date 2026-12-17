// Captura automática das NF-e emitidas contra o CNPJ da empresa.
// Consulta a SEFAZ por NSU, registra a Ciência da Operação para liberar o XML completo
// e guarda cada nota para importação pelo assistente de XML já existente.
const fs = require('node:fs')
const path = require('node:path')
const JSZip = require('jszip')
const dfe = require('./sefaz-dfe.cjs')
const { loadPfx } = require('./sefaz-certificate.cjs')

const HOUR_WAIT_MS = 61 * 60 * 1000
const SHORT_WAIT_MS = 60 * 1000
const MAX_CALLS_PER_SYNC = 20
const MAX_EVENTS_PER_SYNC = 20
const MAX_DOWNLOAD_TRIES = 6

class NfeCaptureService {
  constructor({ db, dataDir, safeStorage, transport, now = () => new Date(), certificateLoader = loadPfx }) {
    this.db = db
    this.dataDir = dataDir
    this.safeStorage = safeStorage
    this.transport = transport
    this.now = now
    this.certificateLoader = certificateLoader
    this.running = new Map()
  }

  sql() { return this.db.db || this.db }
  certificatePath(empresaId) { return path.join(this.dataDir, 'certificados', 'nfe-captura-' + Number(empresaId) + '.bin') }
  company(empresaId) {
    const id = Number(empresaId)
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('Escolha a empresa.')
    const row = this.sql().prepare('SELECT id, razao_social, cnpj FROM empresas WHERE id=?').get(id)
    if (!row) throw new Error('Empresa não encontrada.')
    return row
  }
  config(empresaId) { return this.sql().prepare('SELECT * FROM nfe_captura_config WHERE empresa_id=?').get(Number(empresaId)) || null }

  state(empresaId) {
    const company = this.company(empresaId)
    const cfg = this.config(company.id)
    const counts = this.sql().prepare("SELECT COUNT(*) total, SUM(CASE WHEN xml_completo IS NOT NULL THEN 1 ELSE 0 END) completas, SUM(CASE WHEN xml_completo IS NULL AND situacao='autorizada' THEN 1 ELSE 0 END) pendentes FROM nfe_captura_notas WHERE empresa_id=?").get(company.id)
    return {
      empresa_id: company.id, configurado: !!cfg && fs.existsSync(this.certificatePath(company.id)),
      cnpj: cfg?.cnpj || null, uf: cfg?.uf || null, ambiente: cfg?.ambiente || 1, ativo: !!cfg?.ativo,
      certificado_titular: cfg?.certificado_titular || null, certificado_validade: cfg?.certificado_validade || null,
      ultima_consulta_em: cfg?.ultima_consulta_em || null, proxima_consulta_em: cfg?.proxima_consulta_em || null,
      ultimo_cstat: cfg?.ultimo_cstat || null, ultimo_motivo: cfg?.ultimo_motivo || null,
      notas: Number(counts.total || 0), completas: Number(counts.completas || 0), pendentes: Number(counts.pendentes || 0),
      criptografia_disponivel: !!this.safeStorage?.isEncryptionAvailable?.()
    }
  }

  configure({ empresa_id, uf, ambiente = 1, certificado_base64, senha }) {
    const company = this.company(empresa_id)
    if (!this.safeStorage?.isEncryptionAvailable?.()) throw new Error('Este computador não oferece armazenamento protegido para o certificado. A captura não foi ativada.')
    const pfx = Buffer.from(String(certificado_base64 || ''), 'base64')
    const cert = this.certificateLoader(pfx, senha, this.now())
    const companyCnpj = String(company.cnpj || '').toUpperCase().replace(/[^0-9A-Z]/g, '')
    if (cert.cnpj && companyCnpj && cert.cnpj.slice(0, 8) !== companyCnpj.slice(0, 8)) throw new Error('O certificado é de outro CNPJ (' + cert.cnpj + ') e não da empresa ' + company.razao_social + '.')
    const cnpj = dfe.onlyCnpj(companyCnpj || cert.cnpj)
    if (!dfe.UF_CODES[String(uf || '').toUpperCase()]) throw new Error('Escolha a UF da empresa.')
    const file = this.certificatePath(company.id)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const sealed = this.safeStorage.encryptString(JSON.stringify({ pfx: pfx.toString('base64'), senha: String(senha ?? '') }))
    fs.writeFileSync(file + '.tmp', sealed); fs.renameSync(file + '.tmp', file)
    const existing = this.config(company.id)
    if (existing) this.sql().prepare("UPDATE nfe_captura_config SET cnpj=?, uf=?, ambiente=?, certificado_titular=?, certificado_validade=?, ativo=1, proxima_consulta_em=NULL, updated_at=CURRENT_TIMESTAMP WHERE empresa_id=?").run(cnpj, String(uf).toUpperCase(), Number(ambiente) === 2 ? 2 : 1, cert.titular, cert.validade, company.id)
    else this.sql().prepare('INSERT INTO nfe_captura_config(empresa_id,cnpj,uf,ambiente,certificado_titular,certificado_validade) VALUES (?,?,?,?,?,?)').run(company.id, cnpj, String(uf).toUpperCase(), Number(ambiente) === 2 ? 2 : 1, cert.titular, cert.validade)
    return this.state(company.id)
  }

  removeCertificate(empresaId) {
    const company = this.company(empresaId)
    fs.rmSync(this.certificatePath(company.id), { force: true })
    this.sql().prepare('UPDATE nfe_captura_config SET ativo=0, updated_at=CURRENT_TIMESTAMP WHERE empresa_id=?').run(company.id)
    return this.state(company.id)
  }

  loadCertificate(empresaId) {
    const file = this.certificatePath(empresaId)
    if (!fs.existsSync(file)) throw new Error('Configure o certificado A1 da empresa para buscar as notas.')
    const { pfx, senha } = JSON.parse(this.safeStorage.decryptString(fs.readFileSync(file)))
    return this.certificateLoader(Buffer.from(pfx, 'base64'), senha, this.now())
  }

  configuredCompanies() { return this.sql().prepare('SELECT empresa_id FROM nfe_captura_config WHERE ativo=1').all().map(r => r.empresa_id) }

  async sync({ empresa_id, force = false } = {}) {
    const id = Number(empresa_id)
    if (this.running.has(id)) return this.running.get(id)
    const job = this.runSync(id, force).finally(() => this.running.delete(id))
    this.running.set(id, job)
    return job
  }

  async runSync(empresaId, force) {
    const cfg = this.config(empresaId)
    if (!cfg || !cfg.ativo) throw new Error('A captura de notas não está ativada para esta empresa.')
    const now = this.now()
    if (!force && cfg.proxima_consulta_em && Date.parse(cfg.proxima_consulta_em) > now.getTime()) return { skipped: true, proxima_consulta_em: cfg.proxima_consulta_em, novas: 0 }
    if (force && cfg.proxima_consulta_em && Date.parse(cfg.proxima_consulta_em) > now.getTime() && cfg.ultimo_cstat && dfe.WAIT_CSTAT.has(cfg.ultimo_cstat)) {
      return { skipped: true, proxima_consulta_em: cfg.proxima_consulta_em, novas: 0, aviso: 'A SEFAZ pede uma hora entre consultas quando não há notas novas. A próxima busca já está agendada.' }
    }
    const cert = this.loadCertificate(empresaId)
    let ult = cfg.ult_nsu, max = cfg.max_nsu, calls = 0, novas = 0, wait = SHORT_WAIT_MS, last = null
    while (calls < MAX_CALLS_PER_SYNC) {
      const body = dfe.buildDistribuicao({ cnpj: cfg.cnpj, uf: cfg.uf, tpAmb: cfg.ambiente, ultNSU: ult })
      const res = dfe.parseDistribuicao(await this.transport.distribuicao(cfg.ambiente, body, cert))
      calls++; last = res
      if (res.cStat === '138') {
        novas += this.storeDocuments(empresaId, res.docs)
        ult = res.ultNSU; max = res.maxNSU
        if (ult >= max) { wait = HOUR_WAIT_MS; break }
        continue
      }
      if (res.wait) { if (res.cStat === '137') { ult = res.ultNSU > ult ? res.ultNSU : ult; max = res.maxNSU || max } wait = HOUR_WAIT_MS; break }
      wait = HOUR_WAIT_MS; break
    }
    const proxima = new Date(this.now().getTime() + wait).toISOString()
    this.sql().prepare('UPDATE nfe_captura_config SET ult_nsu=?, max_nsu=?, ultima_consulta_em=?, proxima_consulta_em=?, ultimo_cstat=?, ultimo_motivo=?, updated_at=CURRENT_TIMESTAMP WHERE empresa_id=?')
      .run(ult, max, now.toISOString(), proxima, last?.cStat || null, last?.xMotivo || null, empresaId)
    const completed = await this.completePending(empresaId, cfg, cert)
    const ok = !last || last.cStat === '138' || last.cStat === '137'
    return { skipped: false, novas, completadas: completed, cStat: last?.cStat, motivo: last?.xMotivo, proxima_consulta_em: proxima, erro: ok ? null : 'A SEFAZ respondeu: ' + (last?.xMotivo || last?.cStat) }
  }

  storeDocuments(empresaId, docs) {
    const db = this.sql()
    let novas = 0
    const insertDoc = db.prepare('INSERT OR IGNORE INTO nfe_captura_documentos(empresa_id,nsu,schema,tipo,chave,tipo_evento,xml) VALUES (?,?,?,?,?,?,?)')
    db.transaction(() => {
      for (const raw of docs) {
        const doc = dfe.summarizeDocument(raw)
        const inserted = insertDoc.run(empresaId, doc.nsu, doc.schema, doc.tipo, doc.chave || null, doc.tipo_evento || null, doc.xml).changes
        if (!inserted || !doc.chave || !dfe.validKey(doc.chave)) continue
        if (doc.tipo === 'evento') {
          if (doc.tipo_evento === '110111') db.prepare("UPDATE nfe_captura_notas SET situacao='cancelada', updated_at=CURRENT_TIMESTAMP WHERE empresa_id=? AND chave=?").run(empresaId, doc.chave)
          continue
        }
        if (doc.tipo !== 'resumo' && doc.tipo !== 'completa') continue
        const current = db.prepare('SELECT id, xml_completo FROM nfe_captura_notas WHERE empresa_id=? AND chave=?').get(empresaId, doc.chave)
        const xml = doc.tipo === 'completa' ? doc.xml : null
        if (!current) {
          db.prepare('INSERT INTO nfe_captura_notas(empresa_id,chave,emitente_documento,emitente_nome,emissao,valor_centavos,situacao,xml_completo,ciencia_status) VALUES (?,?,?,?,?,?,?,?,?)')
            .run(empresaId, doc.chave, doc.emitente_documento || null, doc.emitente_nome || null, doc.emissao || null, doc.valor_centavos, doc.situacao || 'autorizada', xml, xml ? 'registrada' : 'pendente')
          novas++
        } else if (xml && !current.xml_completo) {
          db.prepare("UPDATE nfe_captura_notas SET xml_completo=?, emitente_documento=COALESCE(?,emitente_documento), emitente_nome=COALESCE(?,emitente_nome), emissao=COALESCE(?,emissao), valor_centavos=COALESCE(?,valor_centavos), ciencia_status='registrada', updated_at=CURRENT_TIMESTAMP WHERE id=?")
            .run(xml, doc.emitente_documento || null, doc.emitente_nome || null, doc.emissao || null, doc.valor_centavos, current.id)
        }
      }
    })()
    return novas
  }

  async completePending(empresaId, cfg, cert) {
    const db = this.sql()
    let completed = 0
    const pendentes = db.prepare("SELECT * FROM nfe_captura_notas WHERE empresa_id=? AND situacao='autorizada' AND xml_completo IS NULL AND ciencia_status='pendente' ORDER BY id LIMIT ?").all(empresaId, MAX_EVENTS_PER_SYNC)
    for (const nota of pendentes) {
      try {
        const body = dfe.buildCiencia({ cnpj: cfg.cnpj, chave: nota.chave, tpAmb: cfg.ambiente, when: this.now(), lote: this.now().getTime(), signer: cert })
        const res = dfe.parseEvento(await this.transport.evento(cfg.ambiente, body, cert))
        if (res.ok) db.prepare("UPDATE nfe_captura_notas SET ciencia_status='registrada', ciencia_em=?, ciencia_erro=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?").run(this.now().toISOString(), nota.id)
        else db.prepare("UPDATE nfe_captura_notas SET ciencia_status='falhou', ciencia_erro=?, updated_at=CURRENT_TIMESTAMP WHERE id=?").run(res.cStat + ' - ' + res.xMotivo, nota.id)
      } catch (error) {
        db.prepare('UPDATE nfe_captura_notas SET ciencia_erro=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(String(error.message || error), nota.id)
        break
      }
    }
    const aguardando = db.prepare("SELECT * FROM nfe_captura_notas WHERE empresa_id=? AND situacao='autorizada' AND xml_completo IS NULL AND ciencia_status='registrada' AND tentativas_download<? ORDER BY id LIMIT ?").all(empresaId, MAX_DOWNLOAD_TRIES, MAX_EVENTS_PER_SYNC)
    for (const nota of aguardando) {
      try {
        const body = dfe.buildDistribuicao({ cnpj: cfg.cnpj, uf: cfg.uf, tpAmb: cfg.ambiente, chNFe: nota.chave })
        const res = dfe.parseDistribuicao(await this.transport.distribuicao(cfg.ambiente, body, cert))
        db.prepare('UPDATE nfe_captura_notas SET tentativas_download=tentativas_download+1 WHERE id=?').run(nota.id)
        if (res.cStat === '138') {
          const before = db.prepare('SELECT xml_completo FROM nfe_captura_notas WHERE id=?').get(nota.id).xml_completo
          this.storeDocuments(empresaId, res.docs)
          if (!before && db.prepare('SELECT xml_completo FROM nfe_captura_notas WHERE id=?').get(nota.id).xml_completo) completed++
        }
        if (res.wait) break
      } catch { break }
    }
    return completed
  }

  list({ empresa_id, competencia, situacao, busca, limit = 100, offset = 0 } = {}) {
    const company = this.company(empresa_id)
    const where = ['n.empresa_id=?'], args = [company.id]
    if (competencia) { if (!/^\d{4}-\d{2}$/.test(competencia)) throw new Error('Competência inválida.'); where.push('substr(n.emissao,1,7)=?'); args.push(competencia) }
    if (situacao === 'pendentes') where.push("n.xml_completo IS NULL AND n.situacao='autorizada'")
    if (situacao === 'nao_importadas') where.push("n.xml_completo IS NOT NULL AND n.situacao='autorizada' AND nr.id IS NULL")
    if (busca) { where.push('(n.emitente_nome LIKE ? OR n.emitente_documento LIKE ? OR n.chave LIKE ?)'); const q = '%' + String(busca).trim() + '%'; args.push(q, q, q) }
    const lim = Math.min(Math.max(Number(limit) || 100, 1), 500), off = Math.max(Number(offset) || 0, 0)
    const base = 'FROM nfe_captura_notas n LEFT JOIN notas_recebidas nr ON nr.empresa_id=n.empresa_id AND nr.chave_acesso=n.chave AND nr.deleted_at IS NULL WHERE ' + where.join(' AND ')
    const rows = this.sql().prepare('SELECT n.id, n.chave, n.emitente_documento, n.emitente_nome, n.emissao, n.valor_centavos, n.situacao, n.ciencia_status, n.ciencia_erro, n.xml_completo IS NOT NULL AS completa, nr.id AS nota_recebida_id ' + base + ' ORDER BY n.emissao DESC, n.id DESC LIMIT ? OFFSET ?').all(...args, lim, off)
    const total = this.sql().prepare('SELECT COUNT(*) total ' + base).get(...args).total
    return { total, rows: rows.map(r => ({ ...r, completa: !!r.completa, importada: !!r.nota_recebida_id, numero: r.chave.slice(25, 34).replace(/^0+/, ''), serie: r.chave.slice(22, 25).replace(/^0+/, '') || '0' })) }
  }

  xml(id) {
    const row = this.sql().prepare('SELECT chave, xml_completo FROM nfe_captura_notas WHERE id=?').get(Number(id))
    if (!row) throw new Error('Nota não encontrada.')
    if (!row.xml_completo) throw new Error('O XML completo desta nota ainda não foi liberado pela SEFAZ. A busca tenta de novo automaticamente.')
    return { name: row.chave + '-nfe.xml', base64: Buffer.from(row.xml_completo, 'utf8').toString('base64') }
  }

  async exportMonth({ empresa_id, competencia }) {
    const company = this.company(empresa_id)
    if (!/^\d{4}-\d{2}$/.test(String(competencia || ''))) throw new Error('Escolha o mês.')
    const rows = this.sql().prepare('SELECT n.*, nr.id nota_recebida_id FROM nfe_captura_notas n LEFT JOIN notas_recebidas nr ON nr.empresa_id=n.empresa_id AND nr.chave_acesso=n.chave AND nr.deleted_at IS NULL WHERE n.empresa_id=? AND substr(n.emissao,1,7)=? ORDER BY n.emissao, n.id').all(company.id, competencia)
    if (!rows.length) throw new Error('Nenhuma nota encontrada em ' + competencia.slice(5) + '/' + competencia.slice(0, 4) + '.')
    const zip = new JSZip()
    const csvCell = v => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }
    const money = c => c == null ? '' : (c / 100).toFixed(2).replace('.', ',')
    const lines = [['Emissão', 'Fornecedor', 'CNPJ/CPF', 'Número', 'Série', 'Valor (R$)', 'Situação', 'XML', 'Importada no Obra na Mão', 'Chave de acesso'].join(';')]
    let comXml = 0
    for (const r of rows) {
      if (r.xml_completo && r.situacao !== 'cancelada') { zip.file('XML/' + r.chave + '-nfe.xml', r.xml_completo); comXml++ }
      lines.push([String(r.emissao || '').slice(0, 10).split('-').reverse().join('/'), r.emitente_nome, r.emitente_documento, r.chave.slice(25, 34).replace(/^0+/, ''), r.chave.slice(22, 25).replace(/^0+/, '') || '0', money(r.valor_centavos), r.situacao, r.xml_completo ? 'Incluído' : 'Pendente na SEFAZ', r.nota_recebida_id ? 'Sim' : 'Não', r.chave].map(csvCell).join(';'))
    }
    zip.file('resumo-notas-' + competencia + '.csv', '\ufeff' + lines.join('\r\n') + '\r\n')
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
    return { fileName: 'notas-' + competencia + '-' + (company.cnpj || company.id).replace(/\D/g, '') + '.zip', base64: buffer.toString('base64'), notas: rows.length, com_xml: comXml }
  }
}

module.exports = { NfeCaptureService, HOUR_WAIT_MS }
