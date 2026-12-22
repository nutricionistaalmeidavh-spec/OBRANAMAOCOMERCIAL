import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { nodeSqlitePort } from './sqlite-port.mjs'
import { LanRepository } from '../../apps/lan-server/src/repository.mjs'
import server from './tenant-sync-server.cjs'
import clientModule from './tenant-sync-client.cjs'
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
      const out = client.acknowledge(batch.changes, server.applyPush(cp, { client: client.clientId(), changes: batch.changes.map(TenantSyncClient.wire) }).results)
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
