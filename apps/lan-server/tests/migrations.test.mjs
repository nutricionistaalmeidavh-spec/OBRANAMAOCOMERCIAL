import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { LanRepository } from '../src/repository.mjs'
import { applyLanMigrations } from '../src/migrations.mjs'

const migrationsDir = path.resolve(import.meta.dirname, '../migrations')
const migratedTables = [
  'locais_obra', 'frentes_obra', 'subfrentes_obra', 'checklist_frente_itens', 'tarefas_obra', 'rdos', 'rdo_equipe', 'rdo_equipamentos', 'rdo_ocorrencias', 'rdo_anexos',
  'etapas_obra', 'cronograma_etapas', 'itens_orcamentarios', 'medicoes', 'medicao_itens', 'medicao_mapa_itens',
  'fornecedores', 'categorias_financeiras', 'contas', 'pagamentos_conta', 'solicitacoes_compra', 'cotacoes_compra', 'pedidos_compra', 'pedido_compra_itens', 'recebimentos_materiais', 'movimentacoes_estoque', 'contratos_obra', 'contrato_aditivos',
  'funcionarios', 'funcionario_obras', 'cargos', 'beneficios', 'cargo_beneficios', 'funcionario_beneficios',
  'folhas_pagamento', 'folha_lancamentos', 'pagamentos_funcionario', 'pontos_mensais', 'ponto_marcacoes', 'epis', 'funcionario_epis',
  'module_migrations', 'module_migration_records', 'record_revisions',
  'fontes_documentais', 'arquivos', 'documentos', 'medicao_anexos', 'contrato_anexos', 'pedido_compra_anexos', 'documentos_editaveis', 'modelos_documento_rh', 'empresa_documentos_admissionais', 'cargo_epi_kits',
  'materiais_estoque','material_reclassificacoes','material_fornecedor_equivalencias','estoque_revisoes','estoque_revisao_identidade','notas_recebidas', 'nota_recebida_itens', 'nota_recebida_xml', 'nota_recebida_contas', 'nota_recebida_recebimentos', 'nota_recebida_estornos', 'nota_recebida_estorno_movimentos', 'importacoes', 'importacao_linhas', 'rdo_material_linhas', 'rdo_material_revisoes', 'rdo_material_requisicoes', 'rdo_material_efeitos',
  'contas_bancarias', 'extrato_importacoes', 'transacoes_bancarias', 'reconciliacao_lotes', 'reconciliacao_alocacoes', 'conta_previsao_bancaria', 'finance_bank_period_closures', 'finance_bank_period_events', 'finance_bank_forecast_snapshots','finance_bank_manual_balances'
]

test('upgrade 42 preserva notas recebidas e inclui classificação orçamentária por subetapa', () => {
  const repository=new LanRepository({filename:':memory:'})
  const db=repository.connection()
  try {
    for(const name of fs.readdirSync(migrationsDir).filter(name=>name.endsWith('.sql')&&Number(name.split('_')[0])<=27).sort()) db.exec(fs.readFileSync(path.join(migrationsDir,name),'utf8'))
    db.exec('PRAGMA user_version=27')
    db.prepare('INSERT INTO module_migrations(migration_id,module,source_fingerprint,expected_counts_json,status,created_at) VALUES(?,?,?,?,?,?)').run('rh-original','rh','source','{}','committed','2026-10-06')
    db.prepare('INSERT INTO module_migration_records(migration_id,source_table,source_id,target_table,target_id,created_at) VALUES(?,?,?,?,?,?)').run('rh-original','funcionarios','100','funcionarios',10,'2026-10-06')
    assert.deepEqual(applyLanMigrations(db,migrationsDir).applied,[28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52])
    assert.equal(db.prepare('SELECT status FROM module_migrations WHERE migration_id=?').get('rh-original').status,'committed')
    assert.equal(db.prepare('SELECT target_id FROM module_migration_records WHERE migration_id=?').get('rh-original').target_id,10)
    db.prepare('INSERT INTO module_migrations(migration_id,module,source_fingerprint,expected_counts_json,created_at) VALUES(?,?,?,?,?)').run('docs','documents','source','{}','2026-10-06')
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
  }finally{repository.close()}
})

test('aplica schema LAN atual de forma idempotente e preserva core ao reabrir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obra-lan-migrations-'))
  const filename = path.join(dir, 'central.sqlite')
  let repository = new LanRepository({ filename })
  const company = repository.save('empresas', { razao_social: 'Empresa preservada' })

  const first = applyLanMigrations(repository.connection(), migrationsDir)
  const second = applyLanMigrations(repository.connection(), migrationsDir)

  assert.equal(first.version, 52)
  assert.equal(second.version, first.version)
  assert.deepEqual(first.applied, [2, 3, 4, 5, 6, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52])
  assert.deepEqual(second.applied, [])
  assert.equal(repository.connection().prepare('PRAGMA user_version').get().user_version, 52)
  for (const table of migratedTables) {
    assert.equal(repository.connection().prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name=?").get(table).n, 1)
  }
  assert.equal(repository.connection().prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='index' AND name='idx_rdos_obra_frente_data'").get().n, 1)
  assert.equal(repository.connection().prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='index' AND name='idx_cronograma_obra_frente'").get().n, 1)
  assert.equal(repository.connection().prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='index' AND name='idx_contas_empresa_obra'").get().n, 1)
  assert.equal(repository.connection().prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='index' AND name='idx_rh_funcionarios_empresa_status'").get().n, 1)
  assert.equal(repository.connection().prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='index' AND name='idx_record_revisions_updated_at'").get().n, 1)
  repository.close()

  repository = new LanRepository({ filename })
  const reopened = applyLanMigrations(repository.connection(), migrationsDir)
  assert.equal(reopened.version, first.version)
  assert.deepEqual(reopened.applied, [])
  assert.equal(repository.get('empresas', company.id).razao_social, 'Empresa preservada')
  repository.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

test('migration 052 cria o tipo atestado preservando as marcações existentes', () => {
  const repository = new LanRepository({ filename: ':memory:' })
  const db = repository.connection()
  try {
    db.exec('PRAGMA foreign_keys=OFF')
    for (const name of fs.readdirSync(migrationsDir).filter(name => name.endsWith('.sql') && Number(name.split('_')[0]) <= 51).sort()) db.exec(fs.readFileSync(path.join(migrationsDir, name), 'utf8'))
    db.exec('PRAGMA foreign_keys=ON; PRAGMA user_version=51')
    db.exec(`INSERT INTO empresas(id,razao_social) VALUES(1,'Empresa');
      INSERT INTO funcionarios(id,empresa_id,nome) VALUES(1,1,'Pessoa');
      INSERT INTO pontos_mensais(id,empresa_id,funcionario_id,competencia) VALUES(7,1,1,'2026-10');
      INSERT INTO ponto_marcacoes(id,empresa_id,ponto_mensal_id,data,tipo,observacoes) VALUES(33,1,7,'2026-10-01','falta','obs')`)
    const insert = tipo => db.prepare('INSERT INTO ponto_marcacoes(empresa_id,ponto_mensal_id,data,tipo) VALUES(1,7,?,?)').run('2026-10-02', tipo)
    const before = db.prepare('SELECT * FROM ponto_marcacoes').all()
    assert.throws(() => insert('atestado'), /CHECK/)
    assert.deepEqual(applyLanMigrations(db, migrationsDir).applied, [52])
    assert.deepEqual(db.prepare('SELECT * FROM ponto_marcacoes').all(), before)
    insert('atestado')
    assert.throws(() => db.prepare("UPDATE ponto_marcacoes SET tipo='inexistente'").run(), /CHECK/)
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1)
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  } finally { repository.close() }
})
