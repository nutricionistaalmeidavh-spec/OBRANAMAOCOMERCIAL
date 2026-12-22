'use strict'
/** Lado do Desktop: traduz IDs, envia só o que mudou, aplica o que veio da web e guarda conflitos. */
const core = require('./tenant-sync.cjs')
const { digest } = require('./tenant-sync-server.cjs')
const { TABLES, ORDER, SPLIT, POLYMORPHIC, TEXT_REFS, SIDE_COLUMNS, tableMeta, localTables, keyOf, getRow, sameContent, encodeRow, stateOf, withExactCopy, refExists, hasChildren, uniqueOwner, writeRow, syncMeta } = core
// Tabelas que ganham empresa_id na nuvem e não têm a coluna no Desktop.
const COMPANY_TABLES = new Set(['cargos', 'beneficios', 'epis', 'cargo_beneficios', 'funcionario_beneficios', 'funcionario_epis', 'funcionario_obras', 'folha_lancamentos', 'pagamentos_funcionario', 'pontos_mensais', 'ponto_marcacoes', 'folhas_pagamento', 'funcionarios'])
const MAX_ROWS = 300, MAX_BYTES = 3 * 1024 * 1024

class TenantSyncClient {
  constructor({ port, uuid }) { this.port = port; this.uuid = uuid }
  ensure() {
    core.ensureChangeTracking(this.port, this.uuid())
    this.port.run('CREATE TABLE IF NOT EXISTS tenant_sync_map (tbl TEXT NOT NULL, local_key TEXT NOT NULL, variant INTEGER NOT NULL DEFAULT 0, remote_key TEXT NOT NULL, remote_seq INTEGER NOT NULL DEFAULT 0, synced_seq INTEGER NOT NULL DEFAULT 0, sent_hash TEXT, PRIMARY KEY(tbl,local_key,variant), UNIQUE(tbl,remote_key))')
    this.port.run('CREATE TABLE IF NOT EXISTS tenant_sync_inbox (tbl TEXT NOT NULL, remote_key TEXT NOT NULL, seq INTEGER NOT NULL, row_json TEXT, reason TEXT, PRIMARY KEY(tbl,remote_key))')
    this.port.run('CREATE TABLE IF NOT EXISTS tenant_sync_force (tbl TEXT NOT NULL, local_key TEXT NOT NULL, PRIMARY KEY(tbl,local_key))')
    this.port.run('CREATE TABLE IF NOT EXISTS tenant_sync_conflicts (id INTEGER PRIMARY KEY AUTOINCREMENT, tbl TEXT NOT NULL, local_key TEXT NOT NULL, variant INTEGER NOT NULL DEFAULT 0, remote_key TEXT NOT NULL, remote_seq INTEGER NOT NULL, remote_row TEXT, kind TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(tbl,local_key,variant))')
  }
  get info() { return syncMeta(this.port)?.info || {} }
  setInfo(patch) { return core.setInfo(this.port, patch) }
  clientId() { return syncMeta(this.port).uid }
  /** Uma base restaurada de backup reutiliza números locais; passa a ser outra origem para a nuvem. */
  renewIdentity() { this.port.run('UPDATE tenant_sync_meta SET uid=? WHERE singleton=1', this.uuid()) }
  /** Esquece a correspondência com a nuvem (a nuvem foi recriada). */
  resetRemote() { this.port.transaction(() => { for (const table of ['map', 'inbox', 'conflicts']) this.port.run('DELETE FROM tenant_sync_' + table) ; this.port.run('UPDATE tenant_sync_meta SET uid=? WHERE singleton=1', this.uuid()) }) }

  map(table, key, variant = 0) { return this.port.rows('SELECT * FROM tenant_sync_map WHERE tbl=? AND local_key=? AND variant=?', table, String(key), variant)[0] || null }
  mapRemote(table, key) { return this.port.rows('SELECT * FROM tenant_sync_map WHERE tbl=? AND remote_key=?', table, String(key))[0] || null }
  link(table, localKey, variant, remoteKey, remoteSeq, syncedSeq, sentHash = null) {
    this.port.run('INSERT INTO tenant_sync_map(tbl,local_key,variant,remote_key,remote_seq,synced_seq,sent_hash) VALUES(?,?,?,?,?,?,?) ON CONFLICT(tbl,local_key,variant) DO UPDATE SET remote_key=excluded.remote_key,remote_seq=excluded.remote_seq,synced_seq=excluded.synced_seq,sent_hash=excluded.sent_hash', table, String(localKey), variant, String(remoteKey), Number(remoteSeq), Number(syncedSeq), sentHash)
  }
  companies() { return this.port.rows('SELECT id FROM empresas WHERE deleted_at IS NULL ORDER BY id').map(row => Number(row.id)) }
  /** Empresa de um registro de RH que no Desktop não guarda essa coluna. */
  companyOf(table, row, variant) {
    if (SPLIT.has(table)) return variant
    if (Number(row.empresa_id)) return Number(row.empresa_id)
    const one = (sql, ...args) => { const ids = [...new Set(this.port.rows(sql, ...args).map(item => Number(item.empresa_id)).filter(Boolean))]; return ids.length === 1 ? ids[0] : null }
    let found = null
    if (table === 'funcionarios') found = row.obra_atual_id ? one('SELECT empresa_id FROM obras WHERE id=?', row.obra_atual_id) : null
    else if (table === 'folhas_pagamento') found = one('SELECT f.empresa_id FROM folha_lancamentos l JOIN funcionarios f ON f.id=l.funcionario_id WHERE l.folha_id=? UNION SELECT f.empresa_id FROM pagamentos_funcionario p JOIN funcionarios f ON f.id=p.funcionario_id WHERE p.folha_id=?', row.id, row.id)
    else if (table === 'ponto_marcacoes') { const sheet = getRow(this.port, tableMeta(this.port, 'pontos_mensais'), String(row.ponto_mensal_id)); found = sheet ? this.companyOf('pontos_mensais', sheet, 0) : null }
    else if (row.funcionario_id) { const person = getRow(this.port, tableMeta(this.port, 'funcionarios'), String(row.funcionario_id)); found = person ? this.companyOf('funcionarios', person, 0) : null }
    if (found) return found
    const companies = this.companies()
    return companies.length === 1 ? companies[0] : null
  }
  variants(table) { return SPLIT.has(table) ? this.companies() : [0] }
  refVariant(target, company) { return SPLIT.has(target) ? company : 0 }

  /** Linha local -> linha da nuvem. `partial` indica vínculo opcional ainda não enviado. */
  toRemote(table, row, variant, files = {}) {
    const meta = tableMeta(this.port, table), out = {}
    let partial = false, waiting = false
    const company = COMPANY_TABLES.has(table) ? this.companyOf(table, row, variant) : Number(row.empresa_id) || null
    if (COMPANY_TABLES.has(table) && !company) return { hold: 'Defina a empresa deste cadastro no Desktop.' }
    for (const column of meta.columns) {
      if (meta.byId && column === 'id') continue
      const ref = meta.refs[column], value = row[column]
      // Vínculo textual sem número (ex.: "padrao:recibo_epi") não aponta para registro.
      if (!ref || value === null || value === undefined || (ref.soft && !/^\d+$/.test(String(value)))) { out[column] = core.encode(value); continue }
      const target = this.map(ref.table, value, this.refVariant(ref.table, company))
      if (target) { out[column] = typeof value === 'string' ? target.remote_key : Number(target.remote_key); continue }
      const vanished = !refExists(this.port, ref.table, value)
      if (meta.required.has(column)) return { hold: vanished ? 'Vínculo local ausente em ' + column + '.' : 'Aguardando o envio de ' + ref.table + '.' }
      out[column] = null
      if (!vanished) partial = true
    }
    const poly = POLYMORPHIC[table]
    if (poly && row[poly.id] !== null && row[poly.id] !== undefined) {
      const target = poly.targets === 'same' ? row[poly.type] : poly.targets[row[poly.type]]
      if (target && ORDER.has(target) && tableMeta(this.port, target)) {
        const linked = this.map(target, row[poly.id], this.refVariant(target, company))
        out[poly.id] = linked ? Number(linked.remote_key) : null
        if (!linked && refExists(this.port, target, row[poly.id])) partial = true
      }
    }
    for (const [column, rules] of Object.entries(TEXT_REFS[table] || {})) for (const rule of rules) if (out[column] !== null && out[column] !== undefined) out[column] = rule.each(out[column], id => {
      const linked = this.map(rule.target, id, this.refVariant(rule.target, rule.self ? Number(row.id) : company))
      if (linked) return Number(linked.remote_key)
      if (tableMeta(this.port, rule.target) && refExists(this.port, rule.target, id)) { partial = true; if (rule.required) waiting = true }
      return id
    })
    if (waiting) return { hold: 'Aguardando o pagamento que originou esta baixa.' }
    if (COMPANY_TABLES.has(table)) { const mapped = this.map('empresas', company); if (!mapped) return { hold: 'Aguardando o envio da empresa.' }; out.empresa_id = Number(mapped.remote_key) }
    if (table === 'arquivos') { const file = files[String(row.id)]; if (!file) return { hold: 'Aguardando o envio do arquivo.' }; out.caminho = file.caminho; out.hash = file.hash ?? out.hash; out.tamanho = file.tamanho ?? out.tamanho }
    return { row: out, partial }
  }
  /** Linha da nuvem -> linha local. */
  toLocal(table, row) {
    const meta = tableMeta(this.port, table), out = {}
    let variant = 0
    if (SPLIT.has(table)) { const company = this.mapRemote('empresas', row.empresa_id); if (!company) return { hold: 'empresa' }; variant = Number(company.local_key) }
    for (const [column, value] of Object.entries(row)) {
      if (!meta.columns.includes(column) || (meta.byId && column === 'id')) continue
      const ref = meta.refs[column]
      if (!ref || value === null || (ref.soft && !/^\d+$/.test(String(value)))) { out[column] = value; continue }
      const target = this.mapRemote(ref.table, value)
      if (target) out[column] = typeof value === 'string' ? target.local_key : Number(target.local_key)
      else if (ref.soft) out[column] = null
      else return { hold: ref.table }
    }
    const poly = POLYMORPHIC[table]
    if (poly && row[poly.id] !== null && row[poly.id] !== undefined) {
      const target = poly.targets === 'same' ? row[poly.type] : poly.targets[row[poly.type]]
      if (target && ORDER.has(target)) out[poly.id] = Number(this.mapRemote(target, row[poly.id])?.local_key) || null
    }
    for (const [column, rules] of Object.entries(TEXT_REFS[table] || {})) for (const rule of rules) if (out[column] !== null && out[column] !== undefined) out[column] = rule.each(out[column], id => Number(this.mapRemote(rule.target, id)?.local_key) || id)
    return { row: out, variant }
  }

  /** Arquivos locais ainda não ligados à nuvem ou alterados. */
  pendingFiles(limit = 50) {
    return this.port.rows("SELECT a.* FROM arquivos a JOIN tenant_sync_state s ON s.tbl='arquivos' AND s.key=CAST(a.id AS TEXT) LEFT JOIN tenant_sync_map m ON m.tbl='arquivos' AND m.local_key=s.key AND m.variant=0 WHERE m.local_key IS NULL OR s.seq>m.synced_seq ORDER BY a.id LIMIT ?", limit)
  }
  /** Próximo lote de alterações locais. `skip` evita repetir, na mesma rodada, o que não avançou. */
  collect({ files = {}, skip = new Set(), tables = null } = {}) {
    const deletes = [], upserts = [], holds = []
    let bytes = 0
    const conflicts = new Set(this.port.rows('SELECT tbl,local_key,variant FROM tenant_sync_conflicts').map(row => row.tbl + '|' + row.local_key + '|' + row.variant))
    for (const table of localTables(this.port)) {
      if (tables && !tables.includes(table)) continue
      const meta = tableMeta(this.port, table)
      for (const variant of this.variants(table)) {
        const rows = this.port.rows('SELECT s.key,s.seq,s.deleted,m.remote_key,m.remote_seq,m.synced_seq,m.sent_hash FROM tenant_sync_state s LEFT JOIN tenant_sync_map m ON m.tbl=s.tbl AND m.local_key=s.key AND m.variant=? WHERE s.tbl=? AND (m.local_key IS NULL OR s.seq>m.synced_seq) ORDER BY ' + (meta.byId ? 'CAST(s.key AS INTEGER)' : 's.key'), variant, table)
        for (const item of rows) {
          const id = table + '|' + item.key + '|' + variant
          if (skip.has(id) || conflicts.has(id)) continue
          const base = { id, table, localKey: item.key, variant, key: item.remote_key ?? null, base: Number(item.remote_seq || 0), capturedSeq: Number(item.seq) }
          const row = item.deleted ? null : getRow(this.port, meta, item.key)
          if (!row) { if (item.remote_key !== null && item.remote_key !== undefined) deletes.push({ ...base, op: 'delete' }); continue }
          const translated = this.toRemote(table, row, variant, files)
          if (translated.hold) { holds.push({ id, table, localKey: item.key, reason: translated.hold }); continue }
          const hash = digest(JSON.stringify(translated.row))
          if (translated.partial && item.sent_hash === hash) { holds.push({ id, table, localKey: item.key, reason: 'Vínculo ainda não enviado.', partial: true }); continue }
          const force = this.port.rows('SELECT 1 AS ok FROM tenant_sync_force WHERE tbl=? AND local_key=?', table, item.key).length > 0
          const change = { ...base, op: 'upsert', ...(force ? { force } : {}), preferredKey: meta.byId ? item.key : null, row: translated.row, partial: translated.partial, hash }
          bytes += JSON.stringify(change.row).length
          upserts.push(change)
          if (upserts.length >= MAX_ROWS || bytes >= MAX_BYTES) return { changes: upserts, deletes, holds, full: true }
        }
      }
      // Uma tabela por vez: a próxima pode depender dos IDs que a nuvem devolver.
      if (upserts.length) return { changes: upserts, deletes, holds, full: true }
    }
    deletes.sort((a, b) => ORDER.get(b.table) - ORDER.get(a.table))
    return { changes: deletes.slice(0, MAX_ROWS), deletes: [], holds, full: false }
  }
  static wire(change) { return { table: change.table, localKey: change.localKey, variant: change.variant, key: change.key, base: change.base, op: change.op, ...(change.op === 'upsert' ? { row: change.row, preferredKey: change.preferredKey, ...(change.force ? { force: true } : {}) } : {}) } }
  /** Registra a resposta da nuvem. Devolve quantas linhas avançaram e as que ficaram paradas. */
  acknowledge(changes, results) {
    const stuck = []
    let progress = 0
    this.port.transaction(() => changes.forEach((change, index) => {
      const result = results[index] || { status: 'rejected', reason: 'Sem resposta.' }
      if (result.status === 'ok') {
        progress++
        if (change.force) this.port.run('DELETE FROM tenant_sync_force WHERE tbl=? AND local_key=?', change.table, change.localKey)
        if (change.op === 'delete') this.port.run('DELETE FROM tenant_sync_map WHERE tbl=? AND local_key=? AND variant=?', change.table, change.localKey, change.variant)
        // Envio parcial continua pendente até o vínculo opcional existir na nuvem.
        else this.link(change.table, change.localKey, change.variant, result.key, result.seq, change.partial ? change.capturedSeq - 1 : change.capturedSeq, change.hash)
      } else if (result.status === 'duplicate' && !this.mapRemote(change.table, result.key)) {
        progress++
        this.link(change.table, change.localKey, change.variant, result.key, result.seq, change.capturedSeq - 1)
        if (!sameContent(change.table, change.row, result.row)) this.conflict(change.table, change.localKey, change.variant, result.key, result.seq, result.row)
      } else if (result.status === 'overlap') {
        progress++
        this.conflict(change.table, change.localKey, change.variant, result.key, result.seq, result.row, 'overlap')
      } else if (result.status === 'conflict') {
        progress++
        this.conflict(change.table, change.localKey, change.variant, result.key, result.seq, result.row)
      } else stuck.push({ id: change.id, table: change.table, localKey: change.localKey, reason: result.reason || (result.status === 'duplicate' ? 'Já existe outro registro igual na web.' : result.status === 'blocked' ? 'Aguardando registro relacionado.' : 'Recusado pela web.') })
    }))
    return { progress, stuck }
  }
  conflict(table, localKey, variant, remoteKey, seq, row, kind = 'edit') {
    this.port.run('INSERT INTO tenant_sync_conflicts(tbl,local_key,variant,remote_key,remote_seq,remote_row,kind) VALUES(?,?,?,?,?,?,?) ON CONFLICT(tbl,local_key,variant) DO UPDATE SET kind=excluded.kind, remote_key=excluded.remote_key,remote_seq=excluded.remote_seq,remote_row=excluded.remote_row', table, String(localKey), variant, String(remoteKey), Number(seq), row ? JSON.stringify(row) : null, kind)
  }

  /** Guarda o que veio da web e avança o cursor na mesma transação. */
  receive({ changes, cursor }) {
    this.port.transaction(() => {
      for (const change of changes) {
        if (!ORDER.has(change.table) || !tableMeta(this.port, change.table)) continue
        const mapped = this.mapRemote(change.table, change.key)
        if (mapped && Number(mapped.remote_seq) >= change.seq) continue
        this.port.run('INSERT INTO tenant_sync_inbox(tbl,remote_key,seq,row_json,reason) VALUES(?,?,?,?,NULL) ON CONFLICT(tbl,remote_key) DO UPDATE SET seq=excluded.seq,row_json=excluded.row_json,reason=NULL', change.table, change.key, change.seq, change.deleted ? null : JSON.stringify(change.row))
      }
      // `seen` só avança quando não há lançamento local por enviar: é o ponto até onde a pessoa já conhecia a web.
      this.setInfo(this.pendingGuarded() ? { cursor } : { cursor, seen: cursor })
    })
  }
  pendingGuarded() { return this.port.rows("SELECT 1 AS ok FROM tenant_sync_state s LEFT JOIN tenant_sync_map m ON m.tbl=s.tbl AND m.local_key=s.key WHERE s.tbl IN ('pagamentos_conta','pagamentos_funcionario','movimentacoes_estoque') AND s.deleted=0 AND m.local_key IS NULL LIMIT 1").length > 0 }
  since() { return Number(this.info.seen || 0) }
  incomingFiles() { return this.port.rows("SELECT remote_key,row_json FROM tenant_sync_inbox WHERE tbl='arquivos' AND row_json IS NOT NULL").map(item => ({ key: item.remote_key, row: JSON.parse(item.row_json), mapped: this.mapRemote('arquivos', item.remote_key) })) }
  /** Aplica a caixa de entrada até não haver mais progresso. `files`: remote_key -> {caminho, nome_armazenado}. */
  applyInbox(files = {}) {
    if (!this.port.rows('SELECT 1 AS ok FROM tenant_sync_inbox LIMIT 1').length) return { applied: 0, waiting: 0 }
    return withExactCopy(this.port, () => {
      let applied = 0, moved = true
      while (moved) {
        moved = false
        const items = this.port.rows('SELECT * FROM tenant_sync_inbox')
        const order = item => item.row_json === null ? -1 - ORDER.get(item.tbl) : ORDER.get(item.tbl) + 1
        items.sort((a, b) => (a.row_json === null) === (b.row_json === null) ? (a.row_json === null ? order(a) - order(b) : order(a) - order(b) || Number(a.remote_key) - Number(b.remote_key)) : a.row_json === null ? -1 : 1)
        for (const item of items) {
          let outcome
          try { outcome = this.applyIncoming(item, files) } catch (error) { outcome = String(error?.message || error).slice(0, 300) }
          if (outcome === true) { this.port.run('DELETE FROM tenant_sync_inbox WHERE tbl=? AND remote_key=?', item.tbl, item.remote_key); applied++; moved = true }
          else this.port.run('UPDATE tenant_sync_inbox SET reason=? WHERE tbl=? AND remote_key=?', outcome, item.tbl, item.remote_key)
        }
      }
      return { applied, waiting: this.port.rows('SELECT COUNT(*) AS n FROM tenant_sync_inbox')[0].n }
    })
  }
  applyIncoming(item, files) {
    const table = item.tbl, meta = tableMeta(this.port, table), mapped = this.mapRemote(table, item.remote_key), seq = Number(item.seq)
    if (mapped && Number(mapped.remote_seq) >= seq) return true
    const localState = mapped ? stateOf(this.port, table, mapped.local_key) : null
    const dirty = !!mapped && Number(localState?.seq || 0) > Number(mapped.synced_seq)
    if (item.row_json === null) {
      if (!mapped) return true
      const current = getRow(this.port, meta, mapped.local_key)
      if (current && dirty) { this.conflict(table, mapped.local_key, mapped.variant, item.remote_key, seq, null); return true }
      if (current) {
        if (hasChildren(this.port, meta, mapped.local_key)) return 'Aguardando a exclusão dos registros vinculados.'
        this.port.run('DELETE FROM "' + table + '" WHERE ' + meta.pk.map(column => '"' + column + '"=?').join(' AND '), ...core.keyValues(meta, mapped.local_key))
      }
      this.port.run('DELETE FROM tenant_sync_map WHERE tbl=? AND remote_key=?', table, item.remote_key)
      // Cadastro geral: as cópias das outras empresas também precisam ser excluídas.
      if (SPLIT.has(table) && this.port.rows('SELECT 1 AS ok FROM tenant_sync_map WHERE tbl=? AND local_key=? LIMIT 1', table, mapped.local_key).length) core.markState(this.port, table, mapped.local_key, true)
      else this.port.run('DELETE FROM tenant_sync_state WHERE tbl=? AND key=?', table, mapped.local_key)
      return true
    }
    const remote = JSON.parse(item.row_json), translated = this.toLocal(table, remote)
    if (translated.hold) return 'Aguardando ' + translated.hold + '.'
    const { row, variant } = translated
    if (table === 'arquivos') {
      if (mapped) for (const column of SIDE_COLUMNS.arquivos) delete row[column]
      else { const file = files[item.remote_key]; if (!file) return 'Aguardando o download do arquivo.'; Object.assign(row, file) }
    }
    if (mapped) {
      const current = getRow(this.port, meta, mapped.local_key)
      if (current && sameContent(table, row, current)) { this.port.run('UPDATE tenant_sync_map SET remote_seq=? WHERE tbl=? AND remote_key=?', seq, table, item.remote_key); return true }
      if (dirty || !current) { this.conflict(table, mapped.local_key, mapped.variant, item.remote_key, seq, remote); return true }
      writeRow(this.port, meta, mapped.local_key, row, true)
      this.port.run('UPDATE tenant_sync_map SET remote_seq=?,sent_hash=NULL WHERE tbl=? AND remote_key=?', seq, table, item.remote_key)
      // Cadastro geral no Desktop: as cópias das outras empresas precisam receber a mudança.
      if (SPLIT.has(table)) { const next = core.markState(this.port, table, mapped.local_key, false); this.port.run('UPDATE tenant_sync_map SET synced_seq=? WHERE tbl=? AND remote_key=?', next, table, item.remote_key) }
      return true
    }
    let key = meta.byId ? null : JSON.stringify(meta.pk.map(column => row[column]))
    const owner = uniqueOwner(this.port, meta, row) || (key === null ? null : getRow(this.port, meta, key))
    if (owner) {
      const localKey = keyOf(meta, owner)
      if (this.map(table, localKey, variant)) return 'Já existe outro registro igual no Desktop.'
      const same = sameContent(table, row, owner), current = Number(stateOf(this.port, table, localKey)?.seq || 0)
      this.link(table, localKey, variant, item.remote_key, seq, same ? current : current - 1)
      if (!same) this.conflict(table, localKey, variant, item.remote_key, seq, remote)
      return true
    }
    if (key === null && /^[1-9]\d{0,14}$/.test(item.remote_key) && !getRow(this.port, meta, item.remote_key) && !stateOf(this.port, table, item.remote_key)) key = item.remote_key
    const saved = writeRow(this.port, meta, key, row, false), next = core.markState(this.port, table, saved, false)
    this.link(table, saved, variant, item.remote_key, seq, next)
    return true
  }
  /** Decisão da pessoa: `local` mantém o Desktop; `remote` usa a versão da web. */
  resolve(id, choice) {
    const item = this.port.rows('SELECT * FROM tenant_sync_conflicts WHERE id=?', Number(id))[0]
    if (!item) throw new Error('Conflito não encontrado.')
    if (!['local', 'remote'].includes(choice)) throw new Error('Escolha inválida.')
    const meta = tableMeta(this.port, item.tbl)
    if (item.kind === 'overlap') return this.resolveOverlap(item, meta, choice)
    return withExactCopy(this.port, () => {
      const current = getRow(this.port, meta, item.local_key), local = Number(stateOf(this.port, item.tbl, item.local_key)?.seq || 0)
      if (choice === 'local') {
        // A versão da web foi vista e recusada: o próximo envio parte dela.
        this.link(item.tbl, item.local_key, item.variant, item.remote_key, item.remote_seq, local - 1)
      } else if (!item.remote_row) {
        if (current) { if (hasChildren(this.port, meta, item.local_key)) throw new Error('Este registro ainda tem itens vinculados no Desktop.'); this.port.run('DELETE FROM "' + item.tbl + '" WHERE ' + meta.pk.map(column => '"' + column + '"=?').join(' AND '), ...core.keyValues(meta, item.local_key)) }
        this.port.run('DELETE FROM tenant_sync_map WHERE tbl=? AND local_key=? AND variant=?', item.tbl, item.local_key, item.variant)
        this.port.run('DELETE FROM tenant_sync_state WHERE tbl=? AND key=?', item.tbl, item.local_key)
      } else {
        const translated = this.toLocal(item.tbl, JSON.parse(item.remote_row))
        if (translated.hold) throw new Error('Sincronize novamente antes de usar a versão da web.')
        for (const column of SIDE_COLUMNS[item.tbl] || []) delete translated.row[column]
        const key = writeRow(this.port, meta, item.local_key, translated.row, !!current), next = core.markState(this.port, item.tbl, key, false)
        this.link(item.tbl, key, item.variant, item.remote_key, item.remote_seq, next)
      }
      this.port.run('DELETE FROM tenant_sync_conflicts WHERE id=?', item.id)
      return { ok: true }
    })
  }
  /** `local` mantém os dois lançamentos; `remote` desfaz o deste computador. */
  resolveOverlap(item, meta, choice) {
    return withExactCopy(this.port, () => {
      if (choice === 'local' && item.tbl === 'pagamentos_funcionario') throw new Error('A mesma quinzena não pode ser paga duas vezes. Remova o pagamento deste computador ou exclua o da web.')
      if (choice === 'local') this.port.run('INSERT INTO tenant_sync_force(tbl,local_key) VALUES(?,?) ON CONFLICT(tbl,local_key) DO NOTHING', item.tbl, item.local_key)
      else {
        const drop = (table, key) => { this.port.run('DELETE FROM "' + table + '" WHERE id=?', Number(key)); this.port.run('DELETE FROM tenant_sync_state WHERE tbl=? AND key=?', table, String(key)); this.port.run('DELETE FROM tenant_sync_conflicts WHERE tbl=? AND local_key=?', table, String(key)) }
        if (hasChildren(this.port, meta, item.local_key)) throw new Error('Este lançamento veio do diário de obra. Mantenha os dois e corrija a quantidade no diário.')
        // O pagamento de salário também gerou uma baixa na conta da folha.
        if (item.tbl === 'pagamentos_funcionario') for (const row of this.port.rows('SELECT id FROM pagamentos_conta WHERE observacoes=?', 'RH pagamento funcionário #' + item.local_key)) drop('pagamentos_conta', row.id)
        drop(item.tbl, item.local_key)
      }
      this.port.run('DELETE FROM tenant_sync_conflicts WHERE id=?', item.id)
      return { ok: true }
    })
  }
  conflicts(limit = 100) {
    return this.port.rows('SELECT * FROM tenant_sync_conflicts ORDER BY id LIMIT ?', limit).map(item => {
      const meta = tableMeta(this.port, item.tbl), local = getRow(this.port, meta, item.local_key), remote = item.remote_row ? JSON.parse(item.remote_row) : null
      const translated = remote ? this.toLocal(item.tbl, remote).row || remote : null
      const fields = local && translated ? Object.keys(translated).filter(column => meta.columns.includes(column) && !['created_at', 'updated_at', ...(SIDE_COLUMNS[item.tbl] || [])].includes(column) && JSON.stringify(core.encode(local[column])) !== JSON.stringify(translated[column])) : []
      if (item.kind === 'overlap') {
        const shown = ['valor_centavos', 'quantidade', 'unidade', 'data', 'forma_pagamento', 'competencia', 'quinzena', 'observacoes'], view = row => row ? Object.fromEntries(shown.filter(column => row[column] !== null && row[column] !== undefined).map(column => [column, core.encode(row[column])])) : null
        const parent = item.tbl === 'pagamentos_conta' ? ['contas', 'conta_id', 'descricao'] : item.tbl === 'pagamentos_funcionario' ? ['funcionarios', 'funcionario_id', 'nome'] : null
        const owner = parent && local ? getRow(this.port, tableMeta(this.port, parent[0]), String(local[parent[1]])) : null
        return { id: item.id, kind: 'overlap', table: item.tbl, title: String(owner?.[parent[2]] || local?.descricao || item.tbl), localDeleted: false, remoteDeleted: false, local: view(local), remote: view(translated), createdAt: item.created_at }
      }
      const pick = row => row ? Object.fromEntries(fields.map(column => [column, core.encode(row[column])])) : null
      const source = local || translated || {}
      return { id: item.id, kind: 'edit', table: item.tbl, title: String(source.descricao || source.nome || source.razao_social || source.titulo || source.numero || item.tbl + ' ' + item.local_key), localDeleted: !local, remoteDeleted: !remote, local: pick(local), remote: pick(translated), createdAt: item.created_at }
    })
  }
  layout() { return Object.fromEntries(localTables(this.port).map(table => [table, tableMeta(this.port, table).columns])) }
  /** Colunas que esta versão do Desktop ganhou desde a última sincronização. */
  gainedColumns() {
    const before = this.info.layout
    if (!before) return []
    return Object.entries(this.layout()).filter(([table]) => before[table]).map(([table, columns]) => ({ table, columns: columns.filter(column => !before[table].includes(column)) })).filter(item => item.columns.length)
  }
  /** A web pode já ter essas colunas preenchidas: traz o valor antes que um envio o apague. */
  adoptColumns(table, items) {
    const meta = tableMeta(this.port, table)
    return withExactCopy(this.port, () => {
      for (const [key, values] of items) {
        const mapped = this.mapRemote(table, key), current = mapped && getRow(this.port, meta, mapped.local_key)
        if (!current || Number(stateOf(this.port, table, mapped.local_key)?.seq || 0) > Number(mapped.synced_seq)) continue
        const translated = this.toLocal(table, { ...(SPLIT.has(table) ? { empresa_id: Number(this.map('empresas', mapped.variant)?.remote_key) } : {}), ...values })
        if (translated.hold) continue
        const row = Object.fromEntries(Object.entries(translated.row).filter(([column]) => Object.hasOwn(values, column)))
        if (!sameContent(table, row, current)) writeRow(this.port, meta, mapped.local_key, row, true)
      }
    })
  }
  /** A web ganhou colunas: os registros que diferem voltam para a fila de envio. */
  requeue(table, keys) {
    this.port.transaction(() => { for (const key of keys) this.port.run('UPDATE tenant_sync_map SET synced_seq=(SELECT seq FROM tenant_sync_state s WHERE s.tbl=tenant_sync_map.tbl AND s.key=tenant_sync_map.local_key)-1,sent_hash=NULL WHERE tbl=? AND local_key=?', table, String(key)) })
  }
  pendingCount() {
    let total = 0
    for (const table of localTables(this.port)) for (const variant of this.variants(table)) total += Number(this.port.rows('SELECT COUNT(*) AS n FROM tenant_sync_state s LEFT JOIN tenant_sync_map m ON m.tbl=s.tbl AND m.local_key=s.key AND m.variant=? WHERE s.tbl=? AND ((m.local_key IS NULL AND s.deleted=0) OR s.seq>m.synced_seq)', variant, table)[0].n)
    return total
  }
  /** Compara uma tabela com o inventário da nuvem, registro a registro. */
  compare(table, remote, columns = this.manifestColumns(table)) {
    const meta = tableMeta(this.port, table), expected = new Map(), local = this.port.rows('SELECT * FROM "' + table + '"')
    const result = { table, local: 0, remote: remote.length, missingRemote: [], missingLocal: [], different: [] }
    for (const row of local) for (const variant of this.variants(table)) {
      result.local++
      const key = keyOf(meta, row), mapped = this.map(table, key, variant)
      if (!mapped) { result.missingRemote.push(key); continue }
      const translated = this.toRemote(table, row, variant, table === 'arquivos' ? { [key]: { caminho: '' } } : {})
      expected.set(mapped.remote_key, { key, hash: translated.row ? digest(core.comparable(table, translated.row, columns)) : null })
    }
    for (const [key, hash] of remote) { const item = expected.get(key); if (!item) result.missingLocal.push(key); else { if (item.hash !== hash) result.different.push(item.key); expected.delete(key) } }
    for (const item of expected.values()) result.missingRemote.push(item.key)
    return result
  }
  manifestColumns(table) { const meta = tableMeta(this.port, table); return [...new Set([...meta.columns.filter(column => column !== 'id'), ...(COMPANY_TABLES.has(table) ? ['empresa_id'] : [])])] }
}
module.exports = { TenantSyncClient, TABLES, encodeRow }
