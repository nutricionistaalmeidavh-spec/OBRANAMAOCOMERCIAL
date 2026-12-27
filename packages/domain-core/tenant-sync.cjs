'use strict'
/**
 * Sincronização incremental Desktop <-> Web premium (P4).
 *
 * As mesmas regras rodam nos dois lados sobre uma "porta" SQLite síncrona
 * ({rows, run, transaction}). Nenhuma função daqui faz I/O de rede ou arquivo.
 *
 * - Gatilhos registram, por registro, o número da última alteração (seq).
 * - A nuvem aceita uma escrita só se ninguém alterou o registro desde a última
 *   versão vista pelo Desktop. Caso contrário devolve conflito, sem sobrescrever.
 * - Os IDs podem divergir: o Desktop guarda a correspondência local <-> nuvem.
 */

// Ordem de dependência: um registro vem depois dos registros que ele referencia.
const TABLES = Object.freeze([
  'empresas', 'clientes', 'fornecedores', 'obras', 'locais_obra', 'frentes_obra', 'subfrentes_obra', 'etapas_obra',
  'categorias_financeiras', 'fontes_documentais', 'arquivos', 'cargos', 'beneficios', 'epis', 'funcionarios',
  'funcionario_obras', 'cargo_beneficios', 'funcionario_beneficios', 'funcionario_epis', 'cargo_epi_kits',
  'importacoes', 'importacao_linhas', 'itens_orcamentarios', 'cronograma_etapas', 'medicoes', 'contas',
  'solicitacoes_compra', 'cotacoes_compra', 'pedidos_compra', 'materiais_estoque', 'material_fornecedor_equivalencias',
  'pedido_compra_itens', 'contratos_obra', 'contrato_aditivos', 'medicao_itens', 'medicao_mapa_itens',
  'rdos', 'rdo_equipe', 'rdo_equipamentos', 'rdo_ocorrencias', 'checklist_frente_itens', 'tarefas_obra',
  'documentos', 'documentos_editaveis', 'modelos_documento_rh', 'empresa_documentos_admissionais',
  'rdo_anexos', 'medicao_anexos', 'contrato_anexos', 'pedido_compra_anexos',
  'folhas_pagamento', 'folha_lancamentos', 'pagamentos_funcionario', 'pontos_mensais', 'ponto_marcacoes',
  'recebimentos_materiais', 'movimentacoes_estoque', 'material_reclassificacoes', 'rdo_material_linhas', 'rdo_material_revisoes', 'rdo_material_requisicoes', 'rdo_material_efeitos',
  'notas_recebidas', 'nota_recebida_itens', 'nota_recebida_xml', 'nota_recebida_contas', 'nota_recebida_rateios',
  'nota_recebida_recebimentos', 'nota_recebida_estornos', 'nota_recebida_estorno_movimentos',
  'contas_bancarias', 'conta_previsao_bancaria', 'extrato_importacoes', 'transacoes_bancarias', 'reconciliacao_lotes', 'reconciliacao_alocacoes',
  'pagamentos_conta', 'pagamento_conta_estornos', 'finance_bank_manual_balances', 'finance_bank_period_closures', 'finance_bank_period_events', 'finance_bank_forecast_snapshots',
  'obra360_andamento', 'obra360_historico', 'field_inbox'
])
const ORDER = new Map(TABLES.map((name, index) => [name, index]))
// Gerais no Desktop e por empresa na nuvem: um registro local vira um por empresa.
const SPLIT = new Set(['cargos', 'beneficios', 'epis', 'cargo_beneficios'])
// Vínculos sem FOREIGN KEY declarada no banco.
const SOFT = Object.freeze({
  contas: { solicitacao_compra_id: 'solicitacoes_compra', pedido_compra_id: 'pedidos_compra', contrato_id: 'contratos_obra', medicao_id: 'medicoes' },
  folha_lancamentos: { importacao_linha_id: 'importacao_linhas' },
  empresa_documentos_admissionais: { modelo_id: 'modelos_documento_rh' },
  field_inbox: { work_id: 'obras' }
})
// Vínculos cujo destino depende de outra coluna do próprio registro.
const POLYMORPHIC = Object.freeze({
  contas: { type: 'origem_tipo', id: 'origem_id', targets: { nota_recebida: 'notas_recebidas', medicao: 'medicoes', folha: 'folhas_pagamento', folha_pagamento: 'folhas_pagamento', pedido_compra: 'pedidos_compra', contrato: 'contratos_obra', importacao_2026: 'importacoes', payroll_import_line: 'importacao_linhas', importacao_universal: 'importacoes' } },
  tarefas_obra: { type: 'origem_tipo', id: 'origem_id', targets: { rdo: 'rdos', rdo_ocorrencia: 'rdo_ocorrencias', medicao: 'medicoes' } },
  field_inbox: { type: 'local_table', id: 'local_id', targets: 'same' },
  importacao_linhas: { type: 'entidade_tipo', id: 'entidade_id', targets: 'same' }
})
// Vínculos guardados dentro de texto. `each(valor, troca)` devolve o texto com os IDs trocados.
const swap = (prefix, target) => ({ target, each: (value, change) => { const match = String(value).match(new RegExp('^' + prefix + '(\\d+)$')); return match ? prefix + change(Number(match[1])) : value } })
const json = (value, change) => { let data; try { data = JSON.parse(value) } catch { return value } return data && typeof data === 'object' ? JSON.stringify(change(data)) : value }
const TEXT_REFS = Object.freeze({
  // A baixa da folha guarda no texto o número do pagamento ou do crédito que a gerou. Sem ele, espera.
  pagamentos_conta: { observacoes: [
    { ...swap('RH pagamento funcionário #', 'pagamentos_funcionario'), required: true },
    { ...swap('RH crédito de benefício #', 'folha_lancamentos'), required: true }
  ] },
  // O estorno só guarda a referência: não espera por ela.
  pagamento_conta_estornos: {
    observacoes: [swap('RH pagamento funcionário #', 'pagamentos_funcionario'), swap('RH crédito de benefício #', 'folha_lancamentos')],
    conciliacoes_json: [{ target: 'reconciliacao_lotes', each: (value, change) => json(value, data => Array.isArray(data) ? data.map(item => ({ ...item, lote_id: change(Number(item.lote_id)) })) : data) }]
  },
  folha_lancamentos: { tipo: [swap('beneficio_', 'beneficios')] },
  obra360_andamento: { servico: [swap('etapa:', 'etapas_obra')] },
  obra360_historico: { servico: [swap('etapa:', 'etapas_obra')] },
  field_inbox: { payload_json: [
    { target: 'funcionarios', each: (value, change) => json(value, data => Number(data.funcionarioId) ? { ...data, funcionarioId: change(Number(data.funcionarioId)) } : data) },
    { target: 'locais_obra', each: (value, change) => json(value, data => Number(data.placeId) ? { ...data, placeId: change(Number(data.placeId)) } : data) }
  ] },
  empresas: { politica_recibos: [{ target: 'beneficios', self: true, each: (value, change) => String(value).trim().startsWith('{') ? json(value, data => Array.isArray(data.benefitIds) ? { ...data, benefitIds: data.benefitIds.map(change) } : data) : value }] },
  empresa_documentos_admissionais: { configuracao_json: [
    { target: 'cargos', each: (value, change) => json(value, data => data.modelos_por_cargo ? { ...data, modelos_por_cargo: Object.fromEntries(Object.entries(data.modelos_por_cargo).map(([role, model]) => [/^\d+$/.test(role) ? String(change(Number(role))) : role, model])) } : data) },
    { target: 'modelos_documento_rh', each: (value, change) => json(value, data => data.modelos_por_cargo ? { ...data, modelos_por_cargo: Object.fromEntries(Object.entries(data.modelos_por_cargo).map(([role, model]) => [role, /^\d+$/.test(String(model)) ? (typeof model === 'number' ? change(model) : String(change(Number(model)))) : model])) } : data) }
  ] }
})
// Caminho e nome físico pertencem a cada lado; não entram na comparação de conteúdo.
const SIDE_COLUMNS = Object.freeze({ arquivos: ['caminho', 'nome_armazenado'] })
const CLOCK_COLUMNS = new Set(['created_at', 'updated_at'])
const NAME = /^[a-zA-Z_][a-zA-Z_0-9]*$/
const q = name => { if (!NAME.test(name)) throw new Error('Identificador inválido.'); return '"' + name + '"' }

const encode = value => {
  if (value === undefined || value === null) return null
  if (typeof value === 'bigint') { const n = Number(value); if (!Number.isSafeInteger(n)) throw new Error('Número fora do limite.'); return n }
  if (value instanceof ArrayBuffer) return { $b64: Buffer.from(value).toString('base64') }
  if (ArrayBuffer.isView(value)) return { $b64: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('base64') }
  return value
}
const decode = value => value && typeof value === 'object' && typeof value.$b64 === 'string' ? Buffer.from(value.$b64, 'base64') : value
const encodeRow = row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, encode(value)]))

const metaCache = new WeakMap()
/** Colunas, chave, vínculos e unicidades de uma tabela, lidos do próprio banco. */
function tableMeta(port, table) {
  let cache = metaCache.get(port)
  if (!cache) metaCache.set(port, cache = new Map())
  if (cache.has(table)) return cache.get(table)
  if (!ORDER.has(table)) throw new Error('Tabela não sincronizável: ' + table)
  const info = port.rows('PRAGMA table_info(' + q(table) + ')')
  if (!info.length) { cache.set(table, null); return null }
  const columns = info.map(row => row.name)
  const pk = info.filter(row => row.pk).sort((a, b) => a.pk - b.pk).map(row => row.name)
  const refs = {}
  for (const row of port.rows('PRAGMA foreign_key_list(' + q(table) + ')')) if (ORDER.has(row.table) && (row.to === null || row.to === 'id')) refs[row.from] = { table: row.table, onDelete: String(row.on_delete || '').toUpperCase() }
  for (const [column, target] of Object.entries(SOFT[table] || {})) if (columns.includes(column) && !refs[column]) refs[column] = { table: target, soft: true }
  const required = new Set(info.filter(row => row.notnull || row.pk).map(row => row.name))
  const unique = port.rows('PRAGMA index_list(' + q(table) + ')').filter(row => row.unique && row.origin !== 'pk' && !row.partial)
    .map(row => port.rows('PRAGMA index_info(' + q(row.name) + ')').map(item => item.name)).filter(list => list.every(Boolean))
  const meta = { table, columns, pk, byId: pk.length === 1 && pk[0] === 'id', refs, required, unique }
  cache.set(table, meta)
  return meta
}
const localTables = port => TABLES.filter(table => tableMeta(port, table))
const keyOf = (meta, row) => meta.byId ? String(row.id) : JSON.stringify(meta.pk.map(column => row[column]))
const keyValues = (meta, key) => meta.byId ? [Number(key)] : JSON.parse(key)
const whereKey = meta => meta.pk.map(column => q(column) + '=?').join(' AND ')
const getRow = (port, meta, key) => port.rows('SELECT * FROM ' + q(meta.table) + ' WHERE ' + whereKey(meta), ...keyValues(meta, key))[0] || null
const comparable = (table, row, columns) => {
  const ignored = new Set([...(SIDE_COLUMNS[table] || []), ...CLOCK_COLUMNS])
  return JSON.stringify([...columns].filter(column => !ignored.has(column)).sort().map(column => [column, encode(row[column])]))
}
const sameContent = (table, a, b) => {
  const columns = Object.keys(a).filter(column => Object.hasOwn(b, column))
  return comparable(table, a, columns) === comparable(table, b, columns)
}

/** Cria (uma vez) as tabelas de controle e os gatilhos que registram cada alteração. */
function ensureChangeTracking(port, uuid) {
  port.transaction(() => {
    port.run('CREATE TABLE IF NOT EXISTS tenant_sync_meta (singleton INTEGER PRIMARY KEY CHECK(singleton=1), uid TEXT NOT NULL, seq INTEGER NOT NULL DEFAULT 0, applying INTEGER NOT NULL DEFAULT 0, tracked INTEGER NOT NULL DEFAULT 0, info TEXT NOT NULL DEFAULT \'{}\')')
    port.run('INSERT INTO tenant_sync_meta(singleton,uid) VALUES(1,?) ON CONFLICT(singleton) DO NOTHING', uuid)
    port.run('CREATE TABLE IF NOT EXISTS tenant_sync_state (tbl TEXT NOT NULL, key TEXT NOT NULL, seq INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(tbl,key))')
    port.run('CREATE INDEX IF NOT EXISTS tenant_sync_state_seq ON tenant_sync_state(seq)')
    const present = new Set(port.rows("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'tenant_sync_%'").map(row => row.name))
    for (const table of localTables(port)) {
      const meta = tableMeta(port, table)
      const key = alias => meta.byId ? 'CAST(' + alias + '.id AS TEXT)' : 'json_array(' + meta.pk.map(column => alias + '.' + q(column)).join(',') + ')'
      const mark = (alias, deleted) => "INSERT INTO tenant_sync_state(tbl,key,seq,deleted) VALUES('" + table + "'," + key(alias) + ',(SELECT seq FROM tenant_sync_meta WHERE singleton=1),' + deleted + ') ON CONFLICT(tbl,key) DO UPDATE SET seq=excluded.seq,deleted=excluded.deleted;'
      const body = { insert: mark('NEW', 0), update: mark('NEW', 0), delete: mark('OLD', 1) }
      for (const event of ['insert', 'update', 'delete']) {
        const name = 'tenant_sync_' + table + '_' + event
        if (present.has(name)) continue
        port.run('CREATE TRIGGER ' + q(name) + ' AFTER ' + event.toUpperCase() + ' ON ' + q(table) + ' WHEN (SELECT applying FROM tenant_sync_meta WHERE singleton=1)=0 BEGIN UPDATE tenant_sync_meta SET seq=seq+1 WHERE singleton=1; ' + body[event] + ' END')
      }
      // Registros que já existiam antes dos gatilhos entram como alteração pendente.
      if (!present.has('tenant_sync_' + table + '_insert')) {
        const stored = meta.byId ? 'CAST(id AS TEXT)' : 'json_array(' + meta.pk.map(q).join(',') + ')'
        port.run('UPDATE tenant_sync_meta SET seq=seq+1 WHERE singleton=1')
        port.run("INSERT INTO tenant_sync_state(tbl,key,seq,deleted) SELECT '" + table + "'," + stored + ',(SELECT seq FROM tenant_sync_meta WHERE singleton=1),0 FROM ' + q(table) + ' WHERE true ON CONFLICT(tbl,key) DO NOTHING')
      }
    }
    port.run('UPDATE tenant_sync_meta SET tracked=1 WHERE singleton=1')
  })
}
const syncMeta = port => {
  if (!port.rows("SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='tenant_sync_meta'").length) return null
  const row = port.rows('SELECT * FROM tenant_sync_meta WHERE singleton=1')[0]
  return row ? { uid: row.uid, seq: Number(row.seq), info: JSON.parse(row.info || '{}') } : null
}
const setInfo = (port, patch) => { const info = { ...(syncMeta(port)?.info || {}), ...patch }; port.run('UPDATE tenant_sync_meta SET info=? WHERE singleton=1', JSON.stringify(info)); return info }
const stateOf = (port, table, key) => port.rows('SELECT seq,deleted FROM tenant_sync_state WHERE tbl=? AND key=?', table, key)[0] || null
const nextSeq = port => { port.run('UPDATE tenant_sync_meta SET seq=seq+1 WHERE singleton=1'); return Number(port.rows('SELECT seq FROM tenant_sync_meta WHERE singleton=1')[0].seq) }
const markState = (port, table, key, deleted) => { const seq = nextSeq(port); port.run('INSERT INTO tenant_sync_state(tbl,key,seq,deleted) VALUES(?,?,?,?) ON CONFLICT(tbl,key) DO UPDATE SET seq=excluded.seq,deleted=excluded.deleted', table, key, seq, deleted ? 1 : 0); return seq }

/**
 * Grava cópias exatas: as regras de negócio já rodaram no lado de origem.
 * Gatilhos de validação e de efeito são suspensos dentro da transação e
 * recriados antes do commit; se algo falhar, a transação inteira volta.
 */
function withExactCopy(port, callback) {
  return port.transaction(() => {
    const triggers = port.rows("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND sql IS NOT NULL AND name NOT LIKE 'tenant_sync_%' AND name NOT LIKE 'estoque_rev_%'")
    port.run('PRAGMA defer_foreign_keys=ON')
    port.run('UPDATE tenant_sync_meta SET applying=1 WHERE singleton=1')
    for (const trigger of triggers) port.run('DROP TRIGGER ' + q(trigger.name))
    const result = callback()
    for (const trigger of triggers) port.run(trigger.sql)
    port.run('UPDATE tenant_sync_meta SET applying=0 WHERE singleton=1')
    return result
  })
}
const refExists = (port, table, value) => port.rows('SELECT 1 AS ok FROM ' + q(table) + ' WHERE id=?', value).length > 0
const childrenCache = new WeakMap()
function childrenOf(port, table) {
  let map = childrenCache.get(port)
  if (!map) {
    map = new Map()
    for (const name of localTables(port)) for (const [column, ref] of Object.entries(tableMeta(port, name).refs)) if (!ref.soft) map.set(ref.table, [...(map.get(ref.table) || []), { table: name, column, onDelete: ref.onDelete }])
    childrenCache.set(port, map)
  }
  return map.get(table) || []
}
const hasChildren = (port, meta, key) => meta.byId && childrenOf(port, meta.table).some(child => child.onDelete !== 'SET NULL' && port.rows('SELECT 1 AS ok FROM ' + q(child.table) + ' WHERE ' + q(child.column) + '=? LIMIT 1', Number(key)).length > 0)
/** Registro que já ocupa uma chave única da linha recebida. */
function uniqueOwner(port, meta, row) {
  for (const columns of meta.unique) {
    if (columns.some(column => !Object.hasOwn(row, column) || row[column] === null || row[column] === undefined)) continue
    const found = port.rows('SELECT * FROM ' + q(meta.table) + ' WHERE ' + columns.map(column => q(column) + '=?').join(' AND ') + ' LIMIT 1', ...columns.map(column => decode(row[column])))[0]
    if (found) return found
  }
  return null
}
function writeRow(port, meta, key, row, exists) {
  const data = Object.fromEntries(Object.entries(row).filter(([column]) => meta.columns.includes(column) && !meta.pk.includes(column)).map(([column, value]) => [column, decode(value)]))
  const columns = Object.keys(data)
  if (exists) {
    if (columns.length) port.run('UPDATE ' + q(meta.table) + ' SET ' + columns.map(column => q(column) + '=?').join(',') + ' WHERE ' + whereKey(meta), ...columns.map(column => data[column]), ...keyValues(meta, key))
    return key
  }
  const keys = key === null ? [] : meta.pk, all = [...keys, ...columns]
  port.run('INSERT INTO ' + q(meta.table) + '(' + all.map(q).join(',') + ') VALUES(' + all.map(() => '?').join(',') + ')', ...(key === null ? [] : keyValues(meta, key)), ...columns.map(column => data[column]))
  return key === null ? String(port.rows('SELECT last_insert_rowid() AS id')[0].id) : key
}

module.exports = { TABLES, ORDER, SPLIT, POLYMORPHIC, TEXT_REFS, SIDE_COLUMNS, tableMeta, localTables, keyOf, keyValues, getRow, sameContent, comparable, encodeRow, encode, decode, ensureChangeTracking, syncMeta, setInfo, stateOf, markState, withExactCopy, refExists, hasChildren, uniqueOwner, writeRow }
