import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { nodeSqlitePort } from './sqlite-port.mjs'
import { LanRepository } from '../../apps/lan-server/src/repository.mjs'
import server from './tenant-sync-server.cjs'
import clientModule from './tenant-sync-client.cjs'
import domain from './index.cjs'
const { TenantSyncClient } = clientModule
let ids = 0
const uuid = () => 'uid-0000-' + String(++ids).padStart(4, '0')
function migrated(folder) {
  const db = new DatabaseSync(':memory:'), root = fileURLToPath(new URL(folder, import.meta.url))
  db.exec('PRAGMA foreign_keys=OFF')
  for (const file of readdirSync(root).filter(name => /^\d+.*\.sql$/.test(name)).sort()) db.exec(readFileSync(root + '/' + file, 'utf8'))
  db.exec('PRAGMA foreign_keys=ON')
  return db
}
function central() {
  // Mesmo motor de migração que gera o banco da web premium.
  const repo = new LanRepository({ filename: ':memory:' })
  repo.applyMigrations(fileURLToPath(new URL('../../apps/lan-server/migrations', import.meta.url)))
  return repo.connection()
}
function pair() {
  const local = migrated('../../apps/desktop/database/migrations'), cloud = central()
  const lp = nodeSqlitePort(local), cp = nodeSqlitePort(cloud)
  server.ensureServer(cp, uuid())
  const client = new TenantSyncClient({ port: lp, uuid }); client.ensure()
  const sync = () => {
    const skip = new Set(); let stuck = []
    for (let i = 0; i < 400; i++) {
      const files = Object.fromEntries(client.pendingFiles(1000).map(f => [String(f.id), { caminho: 'premium/x/' + f.id, hash: f.hash }]))
      const batch = client.collect({ files, skip })
      if (!batch.changes.length) { stuck = [...stuck, ...batch.holds.filter(h => !h.partial)]; break }
      const out = client.acknowledge(batch.changes, server.applyPush(cp, { client: client.clientId(), since: client.since(), changes: batch.changes.map(TenantSyncClient.wire) }).results)
      for (const s of out.stuck) { skip.add(s.id); stuck.push(s) }
      if (out.progress && out.stuck.length === 0) skip.clear()
    }
    let cursor = client.info.cursor || 0, more = true
    while (more) { const page = server.pull(cp, { since: cursor }); client.receive(page); cursor = page.cursor; more = page.more }
    const files = Object.fromEntries(client.incomingFiles().map(f => [f.key, { caminho: '/local/' + f.key, nome_armazenado: 'web-' + f.key }]))
    const inbox = client.applyInbox(files)
    return { stuck, inbox }
  }
  const verify = () => {
    const bad = []
    for (const table of clientModule.TABLES) {
      let after = null, columns; const items = []
      do { const page = server.manifest(cp, { table, after, columns: client.manifestColumns(table) }); items.push(...page.items); columns = page.columns; after = page.next } while (after)
      const r = client.compare(table, items, columns)
      if (r.missingLocal.length || r.missingRemote.length || r.different.length) bad.push(r)
    }
    return bad
  }
  return { local, cloud, client, sync, verify }
}
const run = (db, sql, ...args) => Number(db.prepare(sql).run(...args).lastInsertRowid)
const one = (db, sql, ...args) => db.prepare(sql).get(...args)
function seed(db) {
  const company = run(db, "INSERT INTO empresas(razao_social) VALUES('Construtora A')")
  const work = run(db, 'INSERT INTO obras(empresa_id,nome,tipo_obra) VALUES(?,?,?)', company, 'Porto Real', 'predio')
  const role = run(db, "INSERT INTO cargos(nome,salario_base_centavos) VALUES('Pedreiro A',300000)")
  const person = run(db, 'INSERT INTO funcionarios(empresa_id,obra_atual_id,cargo_id,nome,cpf) VALUES(?,?,?,?,?)', company, work, role, 'Maria', '11122233344')
  const bill = run(db, "INSERT INTO contas(tipo,empresa_id,obra_id,descricao,competencia,vencimento,valor_centavos) VALUES('pagar',?,?,'Cimento','2026-12','2026-12-20',10000)", company, work)
  const pay = run(db, "INSERT INTO pagamentos_conta(conta_id,valor_centavos,data) VALUES(?,4000,'2026-12-21')", bill)
  return { company, work, role, person, bill, pay }
}
test('carga inicial leva tudo, preserva IDs e é reexecutável', () => {
  const p = pair(), s = seed(p.local)
  const first = p.sync()
  assert.deepEqual(first.stuck, []); assert.deepEqual(p.verify(), [])
  assert.equal(p.client.pendingCount(), 0)
  assert.equal(one(p.cloud, 'SELECT descricao d FROM contas WHERE id=?', s.bill).d, 'Cimento')
  assert.equal(one(p.cloud, 'SELECT f.empresa_id e, c.empresa_id ce, c.nome n FROM funcionarios f JOIN cargos c ON c.id=f.cargo_id').ce, s.company)
  const before = one(p.cloud, 'SELECT COUNT(*) n FROM contas').n
  p.sync(); assert.equal(one(p.cloud, 'SELECT COUNT(*) n FROM contas').n, before)
})
test('só o que mudou é enviado e o que mudou na web volta', () => {
  const p = pair(), s = seed(p.local); p.sync()
  p.local.prepare('UPDATE contas SET descricao=? WHERE id=?').run('Cimento CP2', s.bill)
  const batch = p.client.collect()
  assert.equal(batch.changes.length, 1); assert.equal(batch.changes[0].table, 'contas')
  p.sync(); assert.equal(one(p.cloud, 'SELECT descricao d FROM contas WHERE id=?', s.bill).d, 'Cimento CP2')
  p.cloud.prepare('UPDATE obras SET nome=? WHERE id=?').run('Porto Real II', s.work)
  p.sync()
  assert.equal(one(p.local, 'SELECT nome n FROM obras WHERE id=?', s.work).n, 'Porto Real II')
  assert.equal(one(p.local, 'SELECT tipo_obra t FROM obras WHERE id=?', s.work).t, 'predio', 'coluna só do Desktop é preservada')
  assert.equal(p.client.pendingCount(), 0, 'o que veio da web não volta como alteração'); assert.deepEqual(p.verify(), [])
})
test('registros criados nos dois lados com o mesmo número não se misturam', () => {
  const p = pair(), s = seed(p.local); p.sync()
  const sql = "INSERT INTO contas(tipo,empresa_id,obra_id,descricao,competencia,vencimento,valor_centavos) VALUES('pagar',?,?,?,'2026-12','2026-12-30',500)"
  const a = run(p.local, sql, s.company, s.work, 'Do Desktop'), b = run(p.cloud, sql, s.company, s.work, 'Da web')
  assert.equal(a, b)
  run(p.local, "INSERT INTO pagamentos_conta(conta_id,valor_centavos,data) VALUES(?,100,'2026-12-22')", a)
  run(p.cloud, "INSERT INTO pagamentos_conta(conta_id,valor_centavos,data) VALUES(?,200,'2026-12-22')", b)
  p.sync(); p.sync()
  for (const db of [p.local, p.cloud]) {
    assert.equal(one(db, "SELECT SUM(p.valor_centavos) v FROM pagamentos_conta p JOIN contas c ON c.id=p.conta_id WHERE c.descricao='Do Desktop'").v, 100)
    assert.equal(one(db, "SELECT SUM(p.valor_centavos) v FROM pagamentos_conta p JOIN contas c ON c.id=p.conta_id WHERE c.descricao='Da web'").v, 200)
  }
  assert.deepEqual(p.verify(), [])
})
for (const choice of ['local', 'remote']) test('edição dos dois lados vira conflito e respeita a escolha: ' + choice, () => {
  const p = pair(), s = seed(p.local); p.sync()
  p.local.prepare('UPDATE contas SET valor_centavos=11000 WHERE id=?').run(s.bill)
  p.cloud.prepare('UPDATE contas SET valor_centavos=12000 WHERE id=?').run(s.bill)
  p.sync()
  assert.equal(one(p.local, 'SELECT valor_centavos v FROM contas WHERE id=?', s.bill).v, 11000)
  assert.equal(one(p.cloud, 'SELECT valor_centavos v FROM contas WHERE id=?', s.bill).v, 12000)
  const [c] = p.client.conflicts(); assert.deepEqual([c.local.valor_centavos, c.remote.valor_centavos], [11000, 12000])
  p.client.resolve(c.id, choice); p.sync()
  for (const db of [p.local, p.cloud]) assert.equal(one(db, 'SELECT valor_centavos v FROM contas WHERE id=?', s.bill).v, choice === 'local' ? 11000 : 12000)
  assert.equal(p.client.conflicts().length, 0); assert.deepEqual(p.verify(), [])
})
test('exclusão física nos dois sentidos e exclusão contra edição', () => {
  const p = pair(), s = seed(p.local); p.sync()
  p.local.prepare('DELETE FROM pagamentos_conta WHERE id=?').run(s.pay); p.sync()
  assert.equal(one(p.cloud, 'SELECT COUNT(*) n FROM pagamentos_conta').n, 0)
  const pay = run(p.cloud, "INSERT INTO pagamentos_conta(conta_id,valor_centavos,data) VALUES(?,700,'2026-12-23')", s.bill); p.sync()
  assert.equal(one(p.local, 'SELECT COUNT(*) n FROM pagamentos_conta').n, 1)
  p.cloud.prepare('DELETE FROM pagamentos_conta WHERE id=?').run(pay)
  p.local.prepare("UPDATE pagamentos_conta SET valor_centavos=701").run(); p.sync()
  const [c] = p.client.conflicts(); assert.equal(c.remoteDeleted, true)
  p.client.resolve(c.id, 'local'); p.sync()
  assert.equal(one(p.cloud, 'SELECT valor_centavos v FROM pagamentos_conta').v, 701); assert.deepEqual(p.verify(), [])
})
test('resposta perdida e reenvio não duplicam', () => {
  const p = pair(); seed(p.local); p.sync()
  run(p.local, "INSERT INTO fornecedores(nome) VALUES('Areia SA')")
  const [change] = p.client.collect().changes
  const push = () => server.applyPush(nodeSqlitePort(p.cloud), { client: p.client.clientId(), changes: [TenantSyncClient.wire(change)] })
  push(); push(); p.local.prepare("UPDATE fornecedores SET telefone='16' WHERE nome='Areia SA'").run(); p.sync()
  assert.equal(one(p.cloud, "SELECT COUNT(*) n FROM fornecedores WHERE nome='Areia SA'").n, 1)
  assert.equal(one(p.cloud, "SELECT telefone t FROM fornecedores WHERE nome='Areia SA'").t, '16'); assert.equal(p.client.conflicts().length, 0)
})
test('duas empresas compartilham o cargo do Desktop, cada uma com sua cópia na web', () => {
  const p = pair(), s = seed(p.local), b = run(p.local, "INSERT INTO empresas(razao_social) VALUES('Construtora B')")
  run(p.local, 'INSERT INTO funcionarios(empresa_id,cargo_id,nome,cpf) VALUES(?,?,?,?)', b, s.role, 'João', '99988877766')
  assert.deepEqual(p.sync().stuck, []); assert.deepEqual(p.verify(), [])
  assert.equal(one(p.cloud, "SELECT COUNT(*) n FROM cargos WHERE nome='Pedreiro A'").n, 2)
  assert.equal(one(p.cloud, "SELECT COUNT(*) n FROM funcionarios f JOIN cargos c ON c.id=f.cargo_id WHERE f.empresa_id<>c.empresa_id").n, 0)
  p.cloud.prepare("UPDATE cargos SET salario_base_centavos=350000 WHERE nome='Pedreiro A' AND empresa_id=?").run(b)
  p.sync(); p.sync()
  assert.equal(one(p.local, "SELECT salario_base_centavos v FROM cargos WHERE nome='Pedreiro A'").v, 350000)
  assert.equal(one(p.cloud, "SELECT COUNT(*) n FROM cargos WHERE nome='Pedreiro A' AND salario_base_centavos=350000").n, 2); assert.deepEqual(p.verify(), [])
})
test('vínculos guardados em texto acompanham a troca de números', () => {
  const p = pair(), s = seed(p.local), b = run(p.local, "INSERT INTO empresas(razao_social) VALUES('Construtora B')")
  const other = run(p.local, 'INSERT INTO funcionarios(empresa_id,cargo_id,nome,cpf) VALUES(?,?,?,?)', b, s.role, 'João Lima', '99988877766')
  const benefit = run(p.local, "INSERT INTO beneficios(nome,tipo) VALUES('Cesta básica','alimentacao')")
  p.local.prepare('UPDATE empresas SET politica_recibos=? WHERE id=?').run(JSON.stringify({ version: 1, benefitIds: [benefit], point: true, receipts: true }), b)
  const sheet = run(p.local, "INSERT INTO folhas_pagamento(empresa_id,competencia) VALUES(?,'2026-12')", b)
  run(p.local, "INSERT INTO folha_lancamentos(folha_id,funcionario_id,tipo,descricao,natureza,valor_centavos) VALUES(?,?,?,'Cesta','credito',100)", sheet, other, 'beneficio_' + benefit)
  run(p.local, "INSERT INTO empresa_documentos_admissionais(empresa_id,documento_key,modelo_id,configuracao_json) VALUES(?,'ficha','padrao:ficha',?)", b, JSON.stringify({ modelos_por_cargo: { [s.role]: 'padrao:ficha' } }))
  const front = run(p.local, "INSERT INTO etapas_obra(obra_id,nome) VALUES(?,'Alvenaria')", s.work)
  run(p.local, "INSERT INTO obra360_andamento(obra_id,nivel,servico,updated_at) VALUES(?,1,?,'2026-12-21')", s.work, 'etapa:' + front)
  assert.deepEqual(p.sync().stuck, [])
  const cloudBenefit = one(p.cloud, "SELECT id FROM beneficios WHERE nome='Cesta básica' AND empresa_id=?", b).id
  assert.notEqual(cloudBenefit, benefit)
  assert.equal(one(p.cloud, 'SELECT tipo t FROM folha_lancamentos').t, 'beneficio_' + cloudBenefit)
  assert.deepEqual(JSON.parse(one(p.cloud, 'SELECT politica_recibos v FROM empresas WHERE id=?', b).v).benefitIds, [cloudBenefit])
  const profile = one(p.cloud, 'SELECT modelo_id m,configuracao_json c FROM empresa_documentos_admissionais'), role = one(p.cloud, "SELECT id FROM cargos WHERE nome='Pedreiro A' AND empresa_id=?", b).id
  assert.equal(profile.m, 'padrao:ficha'); assert.deepEqual(JSON.parse(profile.c).modelos_por_cargo, { [role]: 'padrao:ficha' })
  assert.deepEqual(p.verify(), []); p.cloud.prepare("UPDATE folha_lancamentos SET valor_centavos=150").run(); p.sync()
  assert.equal(one(p.local, 'SELECT tipo t FROM folha_lancamentos').t, 'beneficio_' + benefit); assert.deepEqual(p.verify(), [])
})
test('registro do celular conferido na web volta conferido para o Desktop', () => {
  const p = pair(), s = seed(p.local), b = run(p.local, "INSERT INTO empresas(razao_social) VALUES('Construtora B')")
  run(p.cloud, "INSERT INTO empresas(id,razao_social) VALUES(900,'Só na web')")
  run(p.cloud, "INSERT INTO funcionarios(empresa_id,nome,cpf) VALUES(900,'Outro','11122233344')")
  const person = run(p.local, 'INSERT INTO funcionarios(empresa_id,cargo_id,nome,cpf) VALUES(?,?,?,?)', b, s.role, 'João', '99988877766')
  run(p.local, "INSERT INTO field_inbox(remote_project_id,work_id,kind,remote_key,payload_json,payload_hash) VALUES('r',?,'attendance','2026-12-21:x',?,'h')", s.work, JSON.stringify({ date: '2026-12-21', status: 'present', funcionarioId: person }))
  assert.deepEqual(p.sync().stuck, [])
  const cloud = one(p.cloud, 'SELECT * FROM field_inbox'), cloudPerson = one(p.cloud, "SELECT id FROM funcionarios WHERE nome='João'").id
  assert.equal(JSON.parse(cloud.payload_json).funcionarioId, cloudPerson); assert.notEqual(cloudPerson, person)
  p.cloud.prepare("UPDATE field_inbox SET status='applied',local_table='ponto_marcacoes'").run(); p.sync()
  const local = one(p.local, 'SELECT * FROM field_inbox')
  assert.equal(local.status, 'applied'); assert.equal(JSON.parse(local.payload_json).funcionarioId, person)
})
const pays = (db, bill, value, date) => { run(db, 'INSERT INTO pagamentos_conta(conta_id,valor_centavos,data) VALUES(?,?,?)', bill, value, date); const t = one(db, 'SELECT SUM(valor_centavos) v FROM pagamentos_conta WHERE conta_id=?', bill).v, total = one(db, 'SELECT valor_centavos v FROM contas WHERE id=?', bill).v; db.prepare('UPDATE contas SET status=?,data_efetiva=? WHERE id=?').run(t < total ? 'parcialmente_pago' : 'pago', date, bill) }
const paid = db => one(db, 'SELECT COALESCE(SUM(valor_centavos),0) v FROM pagamentos_conta').v
test('toda referência entre tabelas sincronizadas tem destino sincronizado', () => {
  const p = pair(), known = new Set(clientModule.TABLES)
  for (const db of [p.local, p.cloud]) for (const table of known) for (const ref of db.prepare(`PRAGMA foreign_key_list("${table}")`).all()) assert.ok(known.has(ref.table), table + '.' + ref.from + ' -> ' + ref.table)
})
test('consumo de material do diário de obra migra', () => {
  const p = pair(), s = seed(p.local), rdo = run(p.local, "INSERT INTO rdos(obra_id,data) VALUES(?,'2026-12-01')", s.work)
  const move = run(p.local, "INSERT INTO movimentacoes_estoque(obra_id,tipo,descricao,unidade,quantidade,data) VALUES(?,'entrada','Cimento','sc',2,'2026-12-01')", s.work)
  run(p.local, "INSERT INTO rdo_material_requisicoes(request_id,rdo_id,revisao,payload_hash) VALUES('r1',?,1,'h')", rdo)
  run(p.local, "INSERT INTO rdo_material_efeitos(rdo_id,request_id,movimentacao_id,descricao,unidade,delta_quantidade) VALUES(?,'r1',?,'Cimento','sc',2)", rdo, move)
  assert.deepEqual(p.sync().stuck, []); assert.deepEqual(p.verify(), [])
  assert.equal(one(p.cloud, 'SELECT COUNT(*) n FROM rdo_material_efeitos').n, 1)
})
for (const choice of ['remote', 'local']) test('mesma conta paga nos dois lados pergunta antes de somar: ' + choice, () => {
  const p = pair(), s = seed(p.local); p.sync()
  pays(p.local, s.bill, 6000, '2026-12-22'); pays(p.cloud, s.bill, 6000, '2026-12-23'); p.sync()
  assert.equal(paid(p.cloud), 10000)
  const list = p.client.conflicts(); assert.deepEqual(list.map(c => [c.kind, c.table, c.title]), [['overlap', 'pagamentos_conta', 'Cimento']])
  p.client.resolve(list[0].id, choice); p.sync(); p.sync()
  assert.deepEqual([paid(p.local), paid(p.cloud)], choice === 'remote' ? [10000, 10000] : [16000, 16000])
  assert.equal(p.client.conflicts().length, 0); assert.deepEqual(p.verify(), [])
  assert.equal(one(p.local, 'SELECT status v FROM contas').v, 'pago')
})
test('baixas parciais diferentes nos dois lados se somam e quitam a conta sozinhas', () => {
  const p = pair(), s = seed(p.local); p.sync()
  pays(p.local, s.bill, 2000, '2026-12-22'); pays(p.cloud, s.bill, 4000, '2026-12-23')
  assert.equal(one(p.local, 'SELECT status v FROM contas').v, 'parcialmente_pago'); p.sync(); p.sync()
  assert.equal(p.client.conflicts().length, 0); assert.deepEqual([paid(p.local), paid(p.cloud)], [10000, 10000])
  for (const db of [p.local, p.cloud]) assert.deepEqual({ ...one(db, 'SELECT status,data_efetiva FROM contas') }, { status: 'pago', data_efetiva: '2026-12-23' })
  assert.deepEqual(p.verify(), [])
})
test('pagar a mais só no Desktop não vira pergunta', () => {
  const p = pair(), s = seed(p.local); p.sync(); pays(p.local, s.bill, 9000, '2026-12-22'); p.sync()
  assert.equal(p.client.conflicts().length, 0); assert.equal(paid(p.cloud), 13000)
})
test('salário pago nos dois lados: desfazer o do Desktop desfaz também a baixa da folha', () => {
  const p = pair(), s = seed(p.local)
  const sheet = run(p.local, "INSERT INTO folhas_pagamento(empresa_id,competencia) VALUES(?,'2026-12')", s.company)
  const bill = run(p.local, "INSERT INTO contas(tipo,empresa_id,descricao,competencia,vencimento,valor_centavos) VALUES('pagar',?,'Folha 2026-12','2026-12','2026-12-05',600000)", s.company); p.sync()
  const salary = (db, date) => {
    const has = db.prepare('PRAGMA table_info(pagamentos_funcionario)').all().some(c => c.name === 'empresa_id')
    const id = run(db, `INSERT INTO pagamentos_funcionario(${has ? 'empresa_id,' : ''}folha_id,funcionario_id,competencia,quinzena,valor_centavos,data,status) VALUES(${has ? s.company + ',' : ''}?,?,'2026-12',1,300000,?,'pago')`, sheet, s.person, date)
    run(db, 'INSERT INTO pagamentos_conta(conta_id,valor_centavos,data,observacoes) VALUES(?,300000,?,?)', bill, date, 'RH pagamento funcionário #' + id)
  }
  salary(p.local, '2026-12-22'); salary(p.cloud, '2026-12-23'); p.sync(); p.sync()
  assert.equal(one(p.cloud, 'SELECT COUNT(*) n FROM pagamentos_funcionario').n, 1)
  const [c] = p.client.conflicts(); assert.deepEqual([c.table, c.title], ['pagamentos_funcionario', 'Maria'])
  p.client.resolve(c.id, 'remote'); p.sync(); p.sync()
  for (const db of [p.local, p.cloud]) { assert.equal(one(db, 'SELECT COUNT(*) n FROM pagamentos_funcionario').n, 1); assert.equal(one(db, 'SELECT SUM(valor_centavos) v FROM pagamentos_conta WHERE conta_id=?', bill).v, 300000) }
  assert.deepEqual(p.verify(), [])
})
test('saídas de estoque nos dois lados não deixam saldo negativo sem avisar', () => {
  const p = pair(), s = seed(p.local), move = (db, tipo, qty) => run(db, "INSERT INTO movimentacoes_estoque(obra_id,tipo,descricao,unidade,quantidade,data) VALUES(?,?,'Cimento','sc',?,'2026-12-02')", s.work, tipo, qty)
  move(p.local, 'entrada', 10); p.sync(); move(p.local, 'saida', 8); move(p.cloud, 'saida', 8); p.sync()
  const [c] = p.client.conflicts(); assert.deepEqual([c.kind, c.table], ['overlap', 'movimentacoes_estoque'])
  p.client.resolve(c.id, 'remote'); p.sync(); assert.deepEqual(p.verify(), [])
  assert.equal(one(p.cloud, "SELECT SUM(CASE tipo WHEN 'entrada' THEN quantidade ELSE -quantidade END) v FROM movimentacoes_estoque").v, 2)
  move(p.local, 'saida', 1); move(p.cloud, 'saida', 1); p.sync(); assert.equal(p.client.conflicts().length, 0)
})
test('regras do banco continuam ativas depois de sincronizar', () => {
  const p = pair(); seed(p.local); p.sync()
  const names = db => db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger' AND name NOT LIKE 'tenant_sync_%'").get().n
  const fresh = pair()
  assert.equal(names(p.cloud), names(fresh.cloud)); assert.equal(names(p.local), names(fresh.local))
})
test('conferência acusa diferença gravada por fora', () => {
  const p = pair(), s = seed(p.local); p.sync()
  p.cloud.exec('UPDATE tenant_sync_meta SET applying=1'); p.cloud.prepare('UPDATE contas SET valor_centavos=1 WHERE id=?').run(s.bill); p.cloud.exec('UPDATE tenant_sync_meta SET applying=0')
  assert.deepEqual(p.verify().map(r => [r.table, r.different]), [['contas', [String(s.bill)]]])
})
test('colunas novas: a web atualizada recebe os valores e o Desktop atualizado não apaga os da web', () => {
  const p = pair(), s = seed(p.local); p.client.setInfo({ layout: p.client.layout() }); p.sync()
  p.cloud.exec("ALTER TABLE obras ADD COLUMN regiao TEXT; UPDATE obras SET regiao='Sul'"); p.sync()
  p.local.exec('ALTER TABLE obras ADD COLUMN regiao TEXT')
  const cp = nodeSqlitePort(p.cloud), client = new TenantSyncClient({ port: nodeSqlitePort(p.local), uuid })
  assert.deepEqual(client.gainedColumns(), [{ table: 'obras', columns: ['regiao'] }])
  client.adoptColumns('obras', server.columnValues(cp, { table: 'obras', columns: ['regiao'] }).items)
  assert.equal(one(p.local, 'SELECT regiao r FROM obras WHERE id=?', s.work).r, 'Sul')
  assert.equal(client.pendingCount(), 0)
  client.requeue('obras', [s.work]); assert.equal(client.collect().changes.length, 1)
})
test('etapa, subetapa e histórico de nota chegam ao outro lado mesmo com números diferentes', () => {
  const p = pair(), s = seed(p.local); p.sync()
  // Um cadastro só na web desloca os números das etapas criadas depois.
  run(p.cloud, "INSERT INTO frentes_obra(obra_id,nome) VALUES(?,'Só da web')", s.work)
  const stage = run(p.local, "INSERT INTO frentes_obra(obra_id,nome) VALUES(?,'Hidráulica')", s.work), sub = run(p.local, "INSERT INTO subfrentes_obra(obra_id,frente_id,nome) VALUES(?,?,'Prumadas')", s.work, stage)
  p.local.prepare('UPDATE contas SET frente_id=?,subfrente_id=? WHERE id=?').run(stage, sub, s.bill)
  const supplier = run(p.local, "INSERT INTO fornecedores(empresa_id,nome) VALUES(?,'Fornecedor')", s.company)
  const service = db => domain.createReceivedNotesService(db)
  const note = service(p.local).create({ empresa_id: s.company, obra_id: s.work, fornecedor_id: supplier, numero: '7', emissao: '2026-12-10', itens: [{ descricao: 'Tubo', quantidade: 1, valor_unitario_centavos: 1000, frente_id: stage, subfrente_id: sub }] })
  p.sync(); p.sync()
  const remote = one(p.cloud, "SELECT f.id,f.nome etapa,x.nome subetapa FROM contas c JOIN frentes_obra f ON f.id=c.frente_id JOIN subfrentes_obra x ON x.id=c.subfrente_id")
  assert.deepEqual([remote.etapa, remote.subetapa], ['Hidráulica', 'Prumadas']); assert.notEqual(remote.id, stage)
  const [copy] = service(p.cloud).list(s.work), open = service(p.cloud).read(copy.id)
  service(p.cloud).update(copy.id, { ...open, itens: open.itens.map(item => ({ ...item, valor_unitario_centavos: 1500 })), valor_total_centavos: undefined })
  p.sync(); p.sync()
  const back = service(p.local).read(note.id)
  assert.deepEqual([back.valor_total_centavos, back.revision, back.itens[0].frente_id, service(p.local).history(note.id)[0].valor_total_centavos], [1500, 2, stage, 1000])
  assert.deepEqual(service(p.local).costs({ obra_id: s.work }).totais, service(p.cloud).costs({ obra_id: s.work }).totais)
  assert.deepEqual(p.verify(), [])
})
test('estorno de baixa feito num lado chega ao outro com o histórico, e a conta volta a ficar em aberto', () => {
  const p = pair(), s = seed(p.local)
  // Números diferentes nos dois lados: o vínculo com a conciliação desfeita precisa acompanhar a troca.
  const remote = run(p.cloud, "INSERT INTO empresas(razao_social) VALUES('Só na web')")
  run(p.cloud, "INSERT INTO contas(tipo,empresa_id,descricao,competencia,vencimento,valor_centavos) VALUES('pagar',?,'Outra','2026-12','2026-12-20',500)", remote)
  const bank = run(p.local, "INSERT INTO contas_bancarias(empresa_id,nome,banco_nome,saldo_referencia_data,saldo_inicial_centavos,request_id) VALUES(?,'Principal','Banco','2026-12-01',0,'banco-estorno')", s.company)
  const file = run(p.local, "INSERT INTO extrato_importacoes(empresa_id,conta_bancaria_id,nome_arquivo,formato,arquivo_sha256) VALUES(?,?,'e.csv','csv','h')", s.company, bank)
  const move = run(p.local, "INSERT INTO transacoes_bancarias(empresa_id,conta_bancaria_id,importacao_id,chave_transacao,data,descricao,valor_centavos) VALUES(?,?,?,'fp','2026-12-21','Pix',-4000)", s.company, bank, file)
  const lot = run(p.local, "INSERT INTO reconciliacao_lotes(empresa_id,conta_bancaria_id,transacao_bancaria_id,request_id,payload_hash,status,created_by) VALUES(?,?,?,'lote-estorno','ph','reversed','admin')", s.company, bank, move)
  run(p.local, 'INSERT INTO reconciliacao_alocacoes(lote_id,pagamento_id,valor_centavos) VALUES(?,?,4000)', lot, s.pay)
  p.local.exec("UPDATE contas SET status='parcialmente_pago',data_efetiva='2026-12-21'")
  assert.deepEqual(p.sync().stuck, [])
  const bill = one(p.cloud, "SELECT id FROM contas WHERE descricao='Cimento'").id
  const paid = one(p.cloud, 'SELECT id FROM pagamentos_conta WHERE conta_id=?', bill).id
  domain.reverseAccountPayments(p.cloud, bill, { baixas: [paid], motivo: 'Lançada em dobro', requestId: 'estorno-web' }, 'ana@exemplo.com')
  assert.deepEqual(p.sync().stuck, []); assert.deepEqual(p.verify(), [])
  assert.equal(one(p.local, 'SELECT COUNT(*) n FROM pagamentos_conta').n, 0)
  assert.deepEqual({ ...one(p.local, 'SELECT status,data_efetiva FROM contas') }, { status: 'pendente', data_efetiva: null })
  const kept = one(p.local, 'SELECT * FROM pagamento_conta_estornos')
  assert.deepEqual([kept.conta_id, kept.valor_centavos, kept.motivo, kept.operador, JSON.parse(kept.conciliacoes_json)], [s.bill, 4000, 'Lançada em dobro', 'ana@exemplo.com', [{ lote_id: lot, valor_centavos: 4000 }]])
  // No sentido contrário: baixa em lote e estorno no Desktop.
  domain.settleAccounts(p.local, { contas: [{ id: s.bill, saldo_centavos: 10000 }], data: '2026-12-22' }); p.sync()
  assert.equal(one(p.cloud, 'SELECT status FROM contas WHERE id=?', bill).status, 'pago')
  domain.reverseAccountPayments(p.local, s.bill, { baixas: [one(p.local, 'SELECT id FROM pagamentos_conta').id], motivo: 'Conta errada' }, 'operador-local')
  assert.deepEqual(p.sync().stuck, []); assert.deepEqual(p.verify(), [])
  assert.equal(one(p.cloud, 'SELECT status FROM contas WHERE id=?', bill).status, 'pendente')
  assert.equal(one(p.cloud, 'SELECT COUNT(*) n FROM pagamento_conta_estornos').n, 2)
})
