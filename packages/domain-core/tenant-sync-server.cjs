'use strict'
/** Lado da nuvem: recebe alterações do Desktop, entrega as da web e gera o inventário de conferência. */
const { createHash } = require('node:crypto')
const core = require('./tenant-sync.cjs')
const { TABLES, tableMeta, keyOf, getRow, sameContent, encodeRow, stateOf, markState, withExactCopy, refExists, hasChildren, uniqueOwner, writeRow, syncMeta } = core
const MAX_CHANGES = 500
const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value)
const has = (port, table) => port.rows("SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name=?", table).length > 0

function ensureServer(port, uuid) {
  core.ensureChangeTracking(port, uuid)
  // De qual registro do Desktop veio cada registro da nuvem: repetir um envio nunca duplica.
  port.run('CREATE TABLE IF NOT EXISTS tenant_sync_origin (client TEXT NOT NULL, tbl TEXT NOT NULL, local_key TEXT NOT NULL, variant INTEGER NOT NULL DEFAULT 0, key TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY(client,tbl,local_key,variant))')
}
const originOf = (port, client, change) => port.rows('SELECT key,seq FROM tenant_sync_origin WHERE client=? AND tbl=? AND local_key=? AND variant=?', client, change.table, change.localKey, change.variant)[0] || null
const saveOrigin = (port, client, change, key, seq) => port.run('INSERT INTO tenant_sync_origin(client,tbl,local_key,variant,key,seq) VALUES(?,?,?,?,?,?) ON CONFLICT(client,tbl,local_key,variant) DO UPDATE SET key=excluded.key,seq=excluded.seq', client, change.table, change.localKey, change.variant, key, seq)
function bumpRevision(port, table, key) {
  if (has(port, 'record_revisions')) port.run('UPDATE record_revisions SET revision=revision+1,updated_at=? WHERE resource_type=? AND resource_id=?', new Date().toISOString(), table, key)
}
function validateChange(change) {
  if (!isRecord(change) || !core.ORDER.has(change.table) || typeof change.localKey !== 'string' || !change.localKey || change.localKey.length > 500) throw new Error('Alteração inválida.')
  if (!['upsert', 'delete'].includes(change.op) || !Number.isSafeInteger(change.variant) || change.variant < 0) throw new Error('Alteração inválida.')
  if (change.key !== null && (typeof change.key !== 'string' || change.key.length > 500)) throw new Error('Chave inválida.')
  if (change.op === 'upsert' && !isRecord(change.row)) throw new Error('Registro inválido.')
}
function applyOne(port, client, change) {
  const meta = tableMeta(port, change.table)
  if (!meta) return { status: 'unsupported' }
  const origin = originOf(port, client, change)
  const key = change.key ?? origin?.key ?? null
  const state = key === null ? null : stateOf(port, change.table, key), seq = Number(state?.seq || 0)
  const unchanged = !!state && (seq === Number(change.base || 0) || seq === Number(origin?.seq || -1))
  const current = key === null ? null : getRow(port, meta, key)
  if (change.op === 'delete') {
    if (!current) return { status: 'ok', key, seq }
    if (!unchanged) return { status: 'conflict', key, seq, row: encodeRow(current) }
    if (hasChildren(port, meta, key)) return { status: 'blocked', key, seq }
    port.run('DELETE FROM "' + change.table + '" WHERE ' + meta.pk.map(column => '"' + column + '"=?').join(' AND '), ...core.keyValues(meta, key))
    const next = markState(port, change.table, key, true)
    if (has(port, 'record_revisions')) port.run('DELETE FROM record_revisions WHERE resource_type=? AND resource_id=?', change.table, key)
    saveOrigin(port, client, change, key, next)
    return { status: 'ok', key, seq: next }
  }
  const row = Object.fromEntries(Object.entries(change.row).filter(([column]) => meta.columns.includes(column)))
  for (const [column, ref] of Object.entries(meta.refs)) {
    if (row[column] === null || row[column] === undefined || ref.soft) continue
    if (!refExists(port, ref.table, row[column])) return { status: 'blocked', reason: 'missing_reference', column }
  }
  if (current) {
    if (sameContent(change.table, row, current)) {
      if (change.table === 'arquivos' && row.caminho && row.caminho !== current.caminho && unchanged) { writeRow(port, meta, key, row, true); const next = markState(port, change.table, key, false); saveOrigin(port, client, change, key, next); return { status: 'ok', key, seq: next } }
      saveOrigin(port, client, change, key, seq)
      return { status: 'ok', key, seq }
    }
    if (!unchanged) return { status: 'conflict', key, seq, row: encodeRow(current) }
    const owner = uniqueOwner(port, meta, row)
    if (owner && keyOf(meta, owner) !== key) return { status: 'duplicate', key: keyOf(meta, owner), seq: Number(stateOf(port, change.table, keyOf(meta, owner))?.seq || 0), row: encodeRow(owner) }
    writeRow(port, meta, key, row, true)
    bumpRevision(port, change.table, key)
    const next = markState(port, change.table, key, false)
    saveOrigin(port, client, change, key, next)
    return { status: 'ok', key, seq: next }
  }
  if (state?.deleted && !unchanged) return { status: 'conflict', key, seq, row: null }
  const owner = uniqueOwner(port, meta, row)
  if (owner) return { status: 'duplicate', key: keyOf(meta, owner), seq: Number(stateOf(port, change.table, keyOf(meta, owner))?.seq || 0), row: encodeRow(owner) }
  // Mantém o mesmo número do Desktop quando ele está livre e nunca foi usado na nuvem.
  let target = key
  if (target === null) {
    const wanted = meta.byId ? (typeof change.preferredKey === 'string' && /^[1-9]\d{0,14}$/.test(change.preferredKey) ? change.preferredKey : null) : JSON.stringify(meta.pk.map(column => row[column]))
    if (wanted !== null && getRow(port, meta, wanted)) {
      if (!meta.byId) { const existing = getRow(port, meta, wanted); return { status: 'duplicate', key: wanted, seq: Number(stateOf(port, change.table, wanted)?.seq || 0), row: encodeRow(existing) } }
    } else if (wanted !== null && !(meta.byId && stateOf(port, change.table, wanted))) target = wanted
    else if (!meta.byId) target = wanted
  }
  const saved = writeRow(port, meta, target, row, false)
  const next = markState(port, change.table, saved, false)
  saveOrigin(port, client, change, saved, next)
  return { status: 'ok', key: saved, seq: next }
}
function applyPush(port, { client, changes }) {
  if (typeof client !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(client)) throw new Error('Identidade do Desktop inválida.')
  if (!Array.isArray(changes) || !changes.length || changes.length > MAX_CHANGES) throw new Error('Lote inválido.')
  changes.forEach(validateChange)
  return withExactCopy(port, () => ({
    results: changes.map(change => {
      try { return applyOne(port, client, change) }
      // Falha de regra do banco isola a linha; as demais continuam.
      catch (error) { return { status: 'rejected', reason: String(error?.message || error).slice(0, 300) } }
    })
  }))
}
/** Alterações depois de `since`, em ordem. Uma linha por registro, sempre a versão atual. */
function pull(port, { since, limit = 200, maxBytes = 3 * 1024 * 1024 }) {
  if (!Number.isSafeInteger(since) || since < 0) throw new Error('Cursor inválido.')
  const size = Math.min(Math.max(Number(limit) || 200, 1), MAX_CHANGES)
  return port.transaction(() => {
    const states = port.rows('SELECT tbl,key,seq,deleted FROM tenant_sync_state WHERE seq>? ORDER BY seq,tbl,key LIMIT ?', since, size + 1)
    const changes = []
    let bytes = 0, cursor = since, more = false
    for (const state of states) {
      // Registros importados juntos dividem o mesmo seq: nunca cortar no meio dele.
      if (changes.length && (changes.length >= size || bytes > maxBytes) && state.seq !== changes.at(-1).seq) { more = true; break }
      const meta = tableMeta(port, state.tbl), row = state.deleted ? null : getRow(port, meta, state.key)
      const item = { table: state.tbl, key: state.key, seq: Number(state.seq), deleted: !row, row: row ? encodeRow(row) : null }
      bytes += JSON.stringify(item).length
      changes.push(item)
    }
    if (!more && states.length > size) {
      const last = changes.at(-1).seq
      const rest = port.rows('SELECT tbl,key,seq,deleted FROM tenant_sync_state WHERE seq=? ORDER BY tbl,key', last)
      for (const state of rest) if (!changes.some(item => item.table === state.tbl && item.key === state.key)) { const row = state.deleted ? null : getRow(port, tableMeta(port, state.tbl), state.key); changes.push({ table: state.tbl, key: state.key, seq: last, deleted: !row, row: row ? encodeRow(row) : null }) }
      more = port.rows('SELECT 1 AS ok FROM tenant_sync_state WHERE seq>? LIMIT 1', last).length > 0
    }
    if (changes.length) cursor = changes.at(-1).seq
    return { changes, cursor, more, head: syncMeta(port).seq }
  })
}
const digest = text => createHash('sha256').update(text).digest('hex')
/** Inventário de uma tabela para a conferência: chave e hash do conteúdo de cada registro. */
function manifest(port, { table, after = null, limit = 1000, columns }) {
  const meta = tableMeta(port, String(table))
  if (!meta) return { count: 0, items: [], next: null, columns: [] }
  if (!Array.isArray(columns) || columns.some(column => typeof column !== 'string')) throw new Error('Colunas inválidas.')
  const shared = columns.filter(column => meta.columns.includes(column) && column !== 'id')
  const size = Math.min(Math.max(Number(limit) || 1000, 1), 2000)
  const keys = port.rows('SELECT key FROM tenant_sync_state WHERE tbl=? AND deleted=0 AND key>? ORDER BY key LIMIT ?', meta.table, after === null ? '' : String(after), size)
  const items = []
  for (const { key } of keys) { const row = getRow(port, meta, key); if (row) items.push([key, digest(core.comparable(meta.table, row, shared))]) }
  return { count: Number(port.rows('SELECT COUNT(*) AS n FROM "' + meta.table + '"')[0].n), items, columns: shared, next: keys.length === size ? keys.at(-1).key : null }
}
module.exports = { ensureServer, applyPush, pull, manifest, digest, MAX_CHANGES, TABLES }
