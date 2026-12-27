import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, test } from 'vitest'

const require = createRequire(import.meta.url)
const { DatabaseService } = require('./database.cjs')
const { PayrollService } = require('./payroll-service.cjs')
const cleanup: Array<() => void> = []
afterEach(() => { for (const run of cleanup.splice(0)) run() })
const month = '2026-10'

// Mesmos casos de apps/lan-server/tests/payroll-read-only.test.mjs, no banco do computador.
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folha-leitura-'))
  const repository = new DatabaseService({ dataDir: dir, migrationsDir: path.resolve(import.meta.dirname, '../../database/migrations') })
  repository.open()
  cleanup.push(() => { repository.close(); fs.rmSync(dir, { recursive: true, force: true }) })
  const db = repository.db
  const company = repository.save('empresas', { razao_social: 'Empresa Fictícia' })
  const cargo = repository.save('cargos', { empresa_id: company.id, nome: 'Encanador fictício', salario_base_centavos: 250000, ativo: 1 })
  const benefit = repository.save('beneficios', { empresa_id: company.id, nome: 'Café fictício', tipo: 'alimentacao', valor_padrao_centavos: 18000, ativo: 1 })
  repository.save('cargo_beneficios', { empresa_id: company.id, cargo_id: cargo.id, beneficio_id: benefit.id, valor_centavos: 18000, quinzena: 1, natureza: 'credito', ativo: 1 })
  const person = (nome: string) => repository.save('funcionarios', { empresa_id: company.id, cargo_id: cargo.id, nome, status: 'ativo', salario_centavos: 250000 })
  const ana = person('Ana Fictícia'), bruno = person('Bruno Fictício')
  const payroll = new PayrollService({ db: repository })
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((row: any) => row.name)
  const dump = () => JSON.stringify(tables.map((name: string) => [name, db.prepare(`SELECT * FROM "${name}"`).all()]))
  const accounts = () => db.prepare("SELECT * FROM contas WHERE origem_tipo='folha_pagamento' AND deleted_at IS NULL ORDER BY id").all()
  /** Tudo o que a tela Folha e o Painel consultam ao abrir um mês. */
  const open = (competencia: string) => {
    const overview = payroll.overview({ competencia, empresa_id: company.id })
    payroll.overview({ competencia })
    payroll.pending(competencia)
    for (const item of [ana, bruno]) payroll.getEmployee({ funcionario_id: item.id, competencia })
    return overview
  }
  const readsOnly = (competencia: string) => {
    const before = dump(), changes = db.prepare('SELECT total_changes() n').get().n
    const overview = open(competencia)
    assert.equal(db.prepare('SELECT total_changes() n').get().n, changes, 'abrir gravou no banco')
    assert.equal(dump(), before)
    return overview
  }
  const payAccount = (account: any) => {
    repository.save('pagamentos_conta', { conta_id: account.id, valor_centavos: account.valor_centavos, data: '2026-11-05', forma_pagamento: 'PIX' })
    db.prepare("UPDATE contas SET status='pago',data_efetiva='2026-11-05' WHERE id=?").run(account.id)
  }
  return { repository, db, payroll, company, ana, bruno, accounts, open, readsOnly, payAccount }
}

test('abrir mês sem folha, inclusive futuro, só mostra a prévia', () => {
  const f = fixture()
  for (const competencia of ['2025-12', month, '2027-08']) {
    const overview = f.readsOnly(competencia)
    assert.equal(overview.totals.total_funcionarios_centavos, 536000)
    assert.equal(overview.employees[0].quinzenas[1].pendente_centavos, 268000)
    assert.equal(overview.folha.situacao, 'nao_gerada')
    assert.equal(overview.folha.valor_centavos, 536000)
  }
  const preview = f.payroll.getEmployee({ funcionario_id: f.ana.id, competencia: month })
  assert.equal(preview.sheet, null)
  assert.ok(preview.launches.every((row: any) => row.id < 0))
  assert.equal(new Set(preview.launches.map((row: any) => row.id)).size, preview.launches.length)
  assert.equal(f.accounts().length, 0)
})

test('gerar a pedido grava a folha e uma única conta, mesmo repetindo', () => {
  const f = fixture()
  assert.equal(f.payroll.generate({ competencia: month, empresa_id: f.company.id }).folha.situacao, 'gerada')
  f.payroll.generate({ competencia: month })
  f.payroll.generate({ competencia: month, empresa_id: f.company.id })
  assert.equal(f.accounts().length, 1)
  assert.equal(f.accounts()[0].valor_centavos, 536000)
  assert.equal(f.accounts()[0].vencimento, '2026-11-05')
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM folha_lancamentos').get().n, 4)
  assert.equal(f.readsOnly(month).folha.situacao, 'gerada')
})

test('folha pendente: mudança no cadastro aparece na tela e só é gravada a pedido', () => {
  const f = fixture()
  f.payroll.generate({ competencia: month })
  f.repository.save('funcionarios', { id: f.ana.id, salario_centavos: 300000 })
  const overview = f.readsOnly(month)
  assert.equal(overview.totals.total_funcionarios_centavos, 586000)
  assert.deepEqual([overview.folha.situacao, overview.folha.conta_centavos, overview.folha.valor_centavos], ['desatualizada', 536000, 586000])
  assert.equal(f.accounts()[0].valor_centavos, 536000)
  f.payroll.generate({ competencia: month })
  assert.equal(f.accounts().length, 1)
  assert.equal(f.accounts()[0].valor_centavos, 586000)
  assert.equal(f.readsOnly(month).folha.situacao, 'gerada')
})

test('folha paga não é recalculada ao abrir, nem ao gerar, nem por lançamento de outra pessoa', () => {
  const f = fixture()
  f.payroll.generate({ competencia: month })
  f.payAccount(f.accounts()[0])
  // Mesma situação relatada: a data de admissão entrou depois e deixa o salário do mês proporcional.
  f.repository.save('funcionarios', { id: f.ana.id, admissao: '2026-10-07' })
  const overview = f.readsOnly(month)
  assert.equal(overview.folha.situacao, 'paga')
  assert.equal(overview.totals.total_funcionarios_centavos, 536000)
  f.payroll.generate({ competencia: month })
  assert.equal(f.accounts()[0].valor_centavos, 536000)
  assert.equal(f.accounts()[0].status, 'pago')

  f.payroll.saveVariable({ funcionario_id: f.bruno.id, competencia: month, tipo: 'diaria', descricao: 'Diária', natureza: 'credito', quinzena: 1, valor_centavos: 10000 })
  assert.equal(f.accounts()[0].valor_centavos, 546000)
  assert.equal(f.payroll.getEmployee({ funcionario_id: f.ana.id, competencia: month }).launches.find((row: any) => row.tipo === 'salario').valor_centavos, 250000)
})

test('folha paga só é recalculada com pedido explícito', () => {
  const f = fixture()
  f.payroll.generate({ competencia: month })
  f.payAccount(f.accounts()[0])
  f.repository.save('funcionarios', { id: f.ana.id, admissao: '2026-10-07' })
  f.payroll.generate({ competencia: month, recalcular: true })
  assert.equal(f.accounts().length, 1)
  assert.equal(f.accounts()[0].valor_centavos, 486000)
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM pagamentos_conta').get().n, 1)
})

test('pagar ou lançar direto da prévia grava a folha e a conta uma vez só', () => {
  const f = fixture()
  const reviewed = f.payroll.pending(month).find((row: any) => row.funcionario_id === f.ana.id).valor_centavos
  const payment = f.payroll.confirm({ funcionario_id: f.ana.id, competencia: month, quinzena: 1, data: '2026-10-20', expectedAmount: reviewed })
  assert.equal(payment.valor_centavos, 268000)
  assert.equal(f.accounts().length, 1)
  assert.deepEqual([f.accounts()[0].valor_centavos, f.accounts()[0].status], [536000, 'parcialmente_pago'])
  f.payroll.confirm({ funcionario_id: f.bruno.id, competencia: month, quinzena: 1, data: '2026-10-20' })
  assert.equal(f.accounts()[0].status, 'pago')
  assert.equal(f.readsOnly(month).folha.situacao, 'gerada')

  // Quem entra depois de todos receberem ainda aparece a pagar; quem já recebeu não muda.
  f.repository.save('funcionarios', { id: f.ana.id, salario_centavos: 999900 })
  f.repository.save('funcionarios', { empresa_id: f.company.id, cargo_id: f.ana.cargo_id, nome: 'Caio Fictício', status: 'ativo', admissao: '2026-10-16', salario_centavos: 200000 })
  const late = f.readsOnly(month)
  assert.equal(late.folha.situacao, 'desatualizada')
  assert.equal(late.totals.total_funcionarios_centavos, 536000 + 118000)

  f.payroll.saveVariable({ funcionario_id: f.ana.id, competencia: '2026-11', tipo: 'vale_salario', descricao: 'Vale', natureza: 'credito', quinzena: 2, valor_centavos: 50000 })
  assert.equal(f.accounts().length, 2)
  assert.equal(f.accounts()[1].valor_centavos, 1017900 + 268000 + 50000 + 218000)
})

test('conta excluída não volta ao abrir nem ao lançar; volta quando alguém gera a folha', () => {
  const f = fixture()
  f.payroll.generate({ competencia: month })
  f.repository.remove('contas', f.accounts()[0].id)
  assert.equal(f.readsOnly(month).folha.situacao, 'nao_gerada')
  f.payroll.saveVariable({ funcionario_id: f.ana.id, competencia: month, tipo: 'diaria', descricao: 'Diária', natureza: 'credito', quinzena: 1, valor_centavos: 10000 })
  assert.equal(f.accounts().length, 0)
  f.payroll.generate({ competencia: month })
  assert.equal(f.accounts().length, 1)
  assert.equal(f.accounts()[0].valor_centavos, 546000)
})

test('avisa quando o mês já tem conta de folha lançada por fora', () => {
  const f = fixture()
  const category = f.db.prepare("SELECT id FROM categorias_financeiras WHERE lower(nome)='folha de pagamento'").get()
    || f.repository.save('categorias_financeiras', { nome: 'Folha de pagamento', natureza: 'despesa', grupo_dre: 'pessoal', ativa: 1 })
  f.repository.save('contas', { empresa_id: f.company.id, tipo: 'pagar', categoria_id: category.id, descricao: 'Folha líquida fictícia', competencia: month, vencimento: '2026-11-05', valor_bruto_centavos: 500000, valor_centavos: 500000, status: 'pago' })
  const { folha } = f.readsOnly(month)
  assert.equal(folha.situacao, 'nao_gerada')
  assert.deepEqual(folha.outras_contas.map((row: any) => [row.descricao, row.valor_centavos]), [['Folha líquida fictícia', 500000]])
})

test('desfazer importação mexe só na folha do mês importado', () => {
  const f = fixture()
  f.payroll.generate({ competencia: '2026-08' })
  f.repository.save('contas', { id: f.accounts()[0].id, valor_centavos: 530000 })
  const imported = f.payroll.importCommit({ competencia: month, file: { name: 'ficticia.xlsx', hash: 'h1', sheet: 'Folha' }, rows: [{ id: 'row-2', row_number: 2, cell: 'Folha!2', kind: 'employee', funcionario: 'Ana Fictícia', values: { diarias_centavos: 12000 } }] })
  assert.equal(f.accounts().find((row: any) => row.competencia === month).valor_centavos, 548000)
  f.payroll.importUndo(imported.importacao_id)
  assert.equal(f.accounts().find((row: any) => row.competencia === month).valor_centavos, 536000)
  assert.equal(f.accounts().find((row: any) => row.competencia === '2026-08').valor_centavos, 530000)
})
