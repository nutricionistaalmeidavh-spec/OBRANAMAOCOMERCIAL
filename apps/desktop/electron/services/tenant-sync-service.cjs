const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')

const development = path.resolve(__dirname, '../../../../packages/domain-core/tenant-sync-client.cjs')
const packaged = path.join(process.resourcesPath || '', 'domain-core', 'tenant-sync-client.cjs')
const { TenantSyncClient, TABLES } = require(fs.existsSync(development) ? development : packaged)

const MAX_FILE = 25 * 1024 * 1024
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const safeName = value => String(value || 'arquivo').replace(/[<>:"/\\|?*\x00-\x1F]/g, '-').replace(/[. ]+$/g, '').slice(0, 100) || 'arquivo'

/** Porta SQLite sobre better-sqlite3, com a mesma interface usada na nuvem. */
function desktopPort(db) {
  const prepare = sql => db.prepare(sql)
  return {
    rows: (sql, ...args) => prepare(sql).all(...args),
    run: (sql, ...args) => { const statement = prepare(sql); if (statement.reader) statement.all(...args); else statement.run(...args) },
    transaction: callback => db.transaction(callback).immediate()
  }
}

/** Leva os dados do Desktop para a web e mantém os dois lados iguais, enviando só o que mudou. */
class TenantSyncService {
  constructor({ database, online, backup, product, source = () => 'local', documentsDir, onStateChanged = null }) {
    Object.assign(this, { database, online, backup, product, source, documentsDir, onStateChanged })
    this.running = null; this.timer = null; this.progress = null; this.lastError = null; this.stopped = false
  }
  get client() {
    if (this.clientDb !== this.database.db) {
      this.clientDb = this.database.db
      this.clientInstance = new TenantSyncClient({ port: desktopPort(this.clientDb), uuid: randomUUID })
      this.prepared = false
    }
    return this.clientInstance
  }
  enabled() {
    try { return !!this.database.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tenant_sync_map'").get() && this.client.info.enabled === true } catch { return false }
  }
  prepare() { if (!this.client || !this.prepared) { this.client.ensure(); this.prepared = true } return this.client }
  assertLocal() {
    if (this.source() !== 'local') throw new Error('A sincronização com a web parte do computador que guarda os dados. Esta base usa um servidor próprio.')
  }
  state() {
    const enabled = this.enabled()
    if (!enabled) return { enabled: false, running: !!this.running, progress: this.progress, lastError: this.lastError, mode: 'desktop', pending: 0, conflicts: [], issues: [] }
    const client = this.prepare(), info = client.info
    const waiting = this.database.db.prepare('SELECT tbl,remote_key,reason FROM tenant_sync_inbox LIMIT 50').all().map(row => ({ table: row.tbl, key: row.remote_key, reason: row.reason, from: 'web' }))
    return { enabled, running: !!this.running, progress: this.progress, lastError: this.lastError, mode: info.mode || 'mirror', lastSyncAt: info.lastSyncAt || null, verification: info.verification || null, backupPath: info.backupPath || null, pending: client.pendingCount(), conflicts: client.conflicts(), issues: [...(info.issues || []), ...waiting] }
  }
  notify() { try { this.onStateChanged?.(this.state()) } catch {} }
  step(label, done = null, total = null) { this.progress = label ? { label, done, total } : null; try { this.onStateChanged?.({ progressOnly: true, progress: this.progress, running: !!this.running }) } catch {} }
  call(op, payload = {}) { if (this.stopped) throw new Error('Sincronização interrompida.'); return this.online.tenantSync({ op, client: this.client.clientId(), ...payload }) }

  exclusive(task) {
    const previous = this.running
    this.stopped = false
    const run = (async () => {
      if (previous) await previous.catch(() => {})
      try { const result = await task(); this.lastError = null; return result }
      catch (error) { this.lastError = String(error?.message || error).slice(0, 300); throw error }
      finally { if (this.running === run) this.running = null; this.step(null); this.notify() }
    })()
    this.running = run
    return run
  }
  /** Primeira carga: cópia de segurança local, envio e conferência. Tudo igual: a web já abre com edição; havendo diferença, fica só para consulta. */
  start() {
    return this.exclusive(async () => {
      this.assertLocal()
      this.step('Conferindo autorização')
      const client = this.prepare(), hello = await this.hello()
      if (!client.info.backupPath) {
        this.step('Fazendo cópia de segurança neste computador')
        const saved = await this.backup.createSafetySnapshot({ reason: 'web-premium-first-sync' })
        const backupPath = typeof saved === 'string' ? saved : saved?.folder
        if (!backupPath) throw new Error('A cópia de segurança não foi confirmada. Nada foi enviado.')
        client.setInfo({ backupPath: String(backupPath) })
      }
      const edition = (await this.product.getEdition())?.edition || 'construtora'
      const started = await this.call('start', { edition })
      client.setInfo({ enabled: true, mode: started.mode, epoch: hello.epoch })
      await this.cycle()
      const report = await this.compare(), checked = this.state()
      if (report.ok && started.mode === 'mirror' && !checked.issues.length && !checked.conflicts.length) client.setInfo({ mode: (await this.call('mode', { mode: 'bidirectional' })).mode })
      this.schedule()
      return this.state()
    })
  }
  run() { if (this.running) return this.running; return this.exclusive(async () => { if (!this.enabled()) return this.state(); this.assertLocal(); this.prepare(); await this.hello(); await this.cycle(); return this.state() }) }
  verify() { return this.exclusive(async () => { if (!this.enabled()) throw new Error('Leve os dados para a web primeiro.'); this.assertLocal(); this.prepare(); await this.hello(); await this.cycle(); await this.compare(); return this.state() }) }
  setMode(mode) {
    return this.exclusive(async () => {
      if (!this.enabled()) throw new Error('Leve os dados para a web primeiro.')
      this.assertLocal(); const client = this.prepare()
      await this.hello()
      if (mode === 'bidirectional') {
        await this.cycle()
        const report = await this.compare()
        if (!report.ok) throw new Error('A conferência encontrou diferenças. Resolva antes de liberar a edição na web.')
      }
      const result = await this.call('mode', { mode })
      client.setInfo({ mode: result.mode })
      return this.state()
    })
  }
  resolve(id, choice) {
    if (this.running) throw new Error('Aguarde a sincronização atual terminar.')
    const result = this.prepare().resolve(id, choice)
    this.run().catch(() => {})
    return result
  }
  async hello() {
    const client = this.client, info = client.info
    const hello = await this.call('hello', info.replaces ? { replaces: info.replaces } : {})
    if (info.epoch && hello.epoch !== info.epoch) {
      if (hello.mode !== 'desktop') throw new Error('A web desta empresa foi recriada e já tem dados. Fale com o suporte antes de sincronizar.')
      client.resetRemote(); client.setInfo({ cursor: 0, epoch: hello.epoch, verification: null })
      await this.call('start', { edition: (await this.product.getEdition())?.edition || 'construtora' })
    } else if (info.replaces) {
      await this.call('start', { edition: (await this.product.getEdition())?.edition || 'construtora' })
      client.setInfo({ replaces: null })
    }
    if (hello.mode !== 'desktop') client.setInfo({ mode: hello.mode })
    this.remoteVersion = hello.schemaVersion || null
    return hello
  }
  /** Envia e recebe até não restar nada que possa avançar. */
  async cycle() {
    const client = this.client, issues = new Map(), layout = JSON.stringify(client.layout())
    for (const { table, columns } of client.gainedColumns()) {
      let after = null
      do { const page = await this.call('columns', { table, columns, after }); client.adoptColumns(table, page.items); after = page.next } while (after)
    }
    if (JSON.stringify(client.info.layout) !== layout) client.setInfo({ layout: JSON.parse(layout) })
    let refresh = !!client.info.remoteVersion && !!this.remoteVersion && client.info.remoteVersion !== this.remoteVersion
    for (let round = 0; round < 5; round++) {
      issues.clear()
      const sent = await this.push(issues), received = await this.pull(issues)
      if (sent || received) continue
      if (!refresh) break
      // A web foi atualizada: reenvia só os registros que ela ainda não tem completos.
      refresh = false
      for (const table of TABLES) { const result = await this.compareTable(table); if (result) client.requeue(table, result.different) }
    }
    if (this.remoteVersion && !refresh) client.setInfo({ remoteVersion: this.remoteVersion })
    client.setInfo({ issues: [...issues.values()].slice(0, 100), lastSyncAt: new Date().toISOString() })
  }
  async push(issues) {
    const client = this.client, skip = new Set()
    let sent = await this.pushFiles(issues, skip)
    const total = client.pendingCount()
    for (;;) {
      const batch = client.collect({ skip, files: this.uploaded || {} })
      if (!batch.changes.length) { for (const hold of batch.holds) if (!hold.partial) issues.set(hold.id, { table: hold.table, key: hold.localKey, reason: hold.reason, from: 'desktop' }); break }
      const { results } = await this.call('push', { since: client.since(), changes: batch.changes.map(TenantSyncClient.wire) })
      const outcome = client.acknowledge(batch.changes, results)
      sent += outcome.progress
      for (const item of outcome.stuck) { skip.add(item.id); issues.set(item.id, { table: item.table, key: item.localKey, reason: item.reason, from: 'desktop' }) }
      // Algo avançou: o que estava parado pode ter sido destravado por este lote.
      if (outcome.progress && skip.size) { for (const id of skip) issues.delete(id); skip.clear() }
      this.step('Enviando dados', Math.min(sent, total), total)
    }
    return sent
  }
  async pushFiles(issues, skip) {
    const client = this.client
    let sent = 0
    this.uploaded = {}
    for (;;) {
      const pending = client.pendingFiles(100000).filter(row => !skip.has('arquivos|' + row.id + '|0'))
      if (!pending.length) break
      const files = {}
      for (const row of pending.slice(0, 20)) {
        const id = 'arquivos|' + row.id + '|0'
        this.step('Enviando arquivos', sent, sent + pending.length)
        try { files[String(row.id)] = await this.uploadFile(row) }
        catch (error) { if (this.stopped || !error?.file) throw error; skip.add(id); issues.set(id, { table: 'arquivos', key: String(row.id), reason: error.message, from: 'desktop' }) }
      }
      if (!Object.keys(files).length) continue
      const batch = client.collect({ files, skip, tables: ['arquivos'] })
      if (!batch.changes.length) break
      const { results } = await this.call('push', { since: client.since(), changes: batch.changes.map(TenantSyncClient.wire) })
      const outcome = client.acknowledge(batch.changes, results)
      sent += outcome.progress
      for (const item of outcome.stuck) { skip.add(item.id); issues.set(item.id, { table: item.table, key: item.localKey, reason: item.reason, from: 'desktop' }) }
      for (const [key] of Object.entries(files)) if (!client.map('arquivos', key) && !outcome.stuck.some(item => item.localKey === key)) skip.add('arquivos|' + key + '|0')
    }
    return sent
  }
  async uploadFile(row) {
    const issue = message => Object.assign(new Error(message), { file: true })
    const source = String(row.caminho || '')
    // Registro sem o arquivo no computador continua existindo na web, marcado como ausente.
    if (!source || !fs.existsSync(source) || !fs.statSync(source).isFile()) return { caminho: 'missing://file/' + sha256(this.client.clientId() + ':' + row.id) }
    if (fs.statSync(source).size > MAX_FILE) throw issue(`O arquivo "${row.nome_original}" passa de 25 MB e não foi enviado.`)
    const bytes = fs.readFileSync(source)
    const stored = await this.call('file-put', { localKey: String(row.id), sha256: sha256(bytes), contentBase64: bytes.toString('base64') })
    return { caminho: stored.caminho, hash: stored.hash, tamanho: stored.tamanho }
  }
  async pull(issues) {
    const client = this.client
    let cursor = Number(client.info.cursor || 0), more = true
    while (more) {
      const page = await this.call('pull', { since: cursor })
      client.receive(page)
      if (page.changes.length) this.step('Recebendo dados da web', page.cursor, page.head)
      cursor = page.cursor; more = page.more
    }
    const files = {}
    for (const item of client.incomingFiles()) {
      if (item.mapped) continue
      try { files[item.key] = await this.downloadFile(item) }
      catch (error) { if (this.stopped) throw error; issues.set('web|arquivos|' + item.key, { table: 'arquivos', key: item.key, reason: String(error?.message || error).slice(0, 300), from: 'web' }) }
    }
    return client.applyInbox(files).applied
  }
  async downloadFile({ key, row }) {
    const extension = /^\.[a-zA-Z0-9]{1,18}$/.test(String(row.extensao || '')) ? row.extensao : ''
    const base = safeName(path.basename(String(row.nome_original || 'arquivo'), extension))
    if (String(row.caminho).startsWith('missing://file/')) return { caminho: row.caminho, nome_armazenado: row.nome_armazenado }
    const file = await this.call('file-get', { key }), bytes = Buffer.from(String(file.contentBase64 || ''), 'base64')
    if (sha256(bytes) !== row.hash) throw new Error('Arquivo recebido com conteúdo divergente.')
    const folder = path.join(this.documentsDir(), 'Recebidos da web')
    fs.mkdirSync(folder, { recursive: true })
    const name = `${key}-${base}${extension}`, target = path.join(folder, name)
    fs.writeFileSync(target + '.part', bytes); fs.renameSync(target + '.part', target)
    return { caminho: target, nome_armazenado: name }
  }
  async compareTable(table) {
    const client = this.client
    if (!this.database.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) return null
    const items = []
    let after = null, columns = []
    do { const page = await this.call('manifest', { table, after, columns: client.manifestColumns(table) }); items.push(...page.items); columns = page.columns; after = page.next } while (after)
    return client.compare(table, items, columns)
  }
  /** Conferência: compara cada registro dos dois lados pelo conteúdo. */
  async compare() {
    const client = this.client, tables = []
    let head = null, records = 0
    for (const [index, table] of TABLES.entries()) {
      this.step('Conferindo os dados', index, TABLES.length)
      const result = await this.compareTable(table)
      if (!result) continue
      records += result.local
      if (result.missingRemote.length || result.missingLocal.length || result.different.length) tables.push({ ...result, missingRemote: result.missingRemote.slice(0, 20), missingLocal: result.missingLocal.slice(0, 20), different: result.different.slice(0, 20) })
    }
    head = (await this.call('hello')).seq
    const ok = tables.length === 0 && client.conflicts().length === 0
    const report = { ok, at: new Date().toISOString(), records, tables }
    if (ok) await this.call('verified', { seq: head })
    client.setInfo({ verification: report })
    return report
  }
  schedule(intervalMs = 60000) {
    if (this.timer) return
    this.timer = setInterval(() => { if (this.enabled() && !this.running && this.online.state().linked) this.run().catch(() => {}) }, intervalMs)
    this.timer.unref?.()
  }
  async stop() { this.stopped = true; if (this.timer) clearInterval(this.timer); this.timer = null; await this.running?.catch(() => {}) }
  identity() { return this.enabled() ? this.client.clientId() : null }
  /** Depois de restaurar um backup: os números locais podem se repetir, então a origem muda. */
  afterRestore(previous) {
    if (!previous || !this.enabled()) return
    const client = this.prepare(); client.renewIdentity(); client.setInfo({ replaces: previous, verification: null })
  }
}
module.exports = { TenantSyncService, desktopPort }
