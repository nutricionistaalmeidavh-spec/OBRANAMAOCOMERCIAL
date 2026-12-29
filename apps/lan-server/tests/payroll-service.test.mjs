import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { LanRepository } from '../src/repository.mjs'
import { PayrollService } from '../src/payroll-service.mjs'
import { TimeService } from '../src/time-service.mjs'

const migrationsDir = path.resolve(import.meta.dirname, '../migrations')

function fixture() {
  const repository = new LanRepository({ filename: ':memory:' })
  repository.applyMigrations(migrationsDir)
  const company = repository.save('empresas', { razao_social: 'Empresa Folha' })
  const cargo = repository.save('cargos', { empresa_id: company.id, nome: 'Encanador', salario_base_centavos: 250000, ativo: 1 })
  const benefit = repository.save('beneficios', { empresa_id: company.id, nome: 'Café', tipo: 'alimentacao', valor_padrao_centavos: 18000, ativo: 1 })
  repository.save('cargo_beneficios', { empresa_id: company.id, cargo_id: cargo.id, beneficio_id: benefit.id, valor_centavos: 18000, quinzena: 1, natureza: 'credito', ativo: 1 })
  const employee = repository.save('funcionarios', { empresa_id: company.id, cargo_id: cargo.id, nome: 'Funcionário Central', status: 'ativo', salario_centavos: 250000 })
  return { repository, company, cargo, benefit, employee, payroll: new PayrollService({ repository }) }
}

test('folha central pré-cria salário/benefícios e aceita variável com paridade local', () => {
  const f = fixture()
  try {
    f.payroll.generate({ competencia: '2026-10' })
    const first = f.payroll.getEmployee({ funcionario_id: f.employee.id, competencia: '2026-10' })
    assert.equal(first.sheet.revision, 1)
    assert.ok(first.launches.some(item => item.tipo === 'salario' && !item.editavel))
    assert.ok(first.launches.some(item => item.descricao === 'Café' && !item.editavel))
    f.payroll.saveVariable({ funcionario_id: f.employee.id, competencia: '2026-10', tipo: 'diaria', descricao: 'Diária', natureza: 'credito', quinzena: 1, valor_centavos: 10000 })
    const updated = f.payroll.getEmployee({ funcionario_id: f.employee.id, competencia: '2026-10' })
    assert.equal(updated.launches.find(item => item.tipo === 'diaria').editavel, 1)
  } finally { f.repository.close() }
})

test('folha central confirma quinzena atomicamente e rejeita confirmação duplicada', () => {
  const f = fixture()
  try {
    f.payroll.generate({ competencia: '2026-10' })
    const initial = f.payroll.getEmployee({ funcionario_id: f.employee.id, competencia: '2026-10' })
    const payload = { funcionario_id: f.employee.id, competencia: '2026-10', quinzena: 1, data: '2026-10-15', forma_pagamento: 'PIX', expectedRevision: initial.sheet.revision }
    const reviewedAmount = f.payroll.pending(payload.competencia).find(row => row.funcionario_id === f.employee.id && row.quinzena === 1).valor_centavos
    assert.throws(() => f.payroll.confirm({ ...payload, expectedAmount: reviewedAmount + 1 }), /valor mudou/i)
    const payment = f.payroll.confirm({ ...payload, expectedAmount: reviewedAmount })
    assert.equal(payment.status, 'pago')
    assert.equal(payment.valor_centavos, 268000)
    assert.equal(payment.sheetRevision, initial.sheet.revision + 1)

    const current = f.payroll.getEmployee({ funcionario_id: f.employee.id, competencia: '2026-10' })
    assert.throws(() => f.payroll.confirm({ funcionario_id: f.employee.id, competencia: '2026-10', quinzena: 1, data: '2026-10-15', expectedRevision: current.sheet.revision }), /confirmada/i)
    const state = f.payroll.getEmployee({ funcionario_id: f.employee.id, competencia: '2026-10' })
    assert.ok(state.launches.filter(item => item.quinzena === 1).every(item => item.status === 'pago'))
  } finally { f.repository.close() }
})

test('falha após inserir pagamento reverte toda confirmação da folha', () => {
  const f = fixture()
  try {
    f.payroll.generate({ competencia: '2026-10' })
    const state = f.payroll.getEmployee({ funcionario_id: f.employee.id, competencia: '2026-10' })
    assert.ok(state.launches.length > 0)
    f.repository.connection().exec(`
      CREATE TRIGGER fail_payroll_launch_update BEFORE UPDATE OF status ON folha_lancamentos
      WHEN NEW.status='pago' BEGIN SELECT RAISE(ABORT, 'falha injetada folha'); END;
    `)
    assert.throws(() => f.payroll.confirm({ funcionario_id: f.employee.id, competencia: '2026-10', quinzena: 1, data: '2026-10-15', expectedRevision: state.sheet.revision }), /falha injetada/i)
    assert.equal(f.repository.connection().prepare('SELECT COUNT(*) AS n FROM pagamentos_funcionario').get().n, 0)
    assert.equal(f.repository.connection().prepare("SELECT COUNT(*) AS n FROM folha_lancamentos WHERE status='pago'").get().n, 0)
    assert.equal(f.payroll.getEmployee({ funcionario_id: f.employee.id, competencia: '2026-10' }).sheet.revision, state.sheet.revision)
  } finally { f.repository.close() }
})

test('pending central preserva a regra local: segunda quinzena só existe quando há lançamento e apenas funcionário ativo entra', () => {
  const f = fixture()
  try {
    const inactive = f.repository.save('funcionarios', { empresa_id: f.company.id, cargo_id: f.cargo.id, nome: 'Funcionário Inativo', status: 'inativo', salario_centavos: 250000 })
    const pending1 = f.payroll.pending('2026-10')
    assert.ok(pending1.some(item => item.funcionario_id === f.employee.id && item.quinzena === 1))
    assert.equal(pending1.some(item => item.funcionario_id === inactive.id), false)

    f.payroll.saveVariable({ funcionario_id: f.employee.id, competencia: '2026-10', tipo: 'diaria_2q', descricao: 'Diária 2ª quinzena', natureza: 'credito', quinzena: 2, valor_centavos: 10000 })
    const beforeConfirm = f.payroll.getEmployee({ funcionario_id: f.employee.id, competencia: '2026-10' })
    f.payroll.confirm({ funcionario_id: f.employee.id, competencia: '2026-10', quinzena: 1, data: '2026-10-15', expectedRevision: beforeConfirm.sheet.revision })
    const pending2 = f.payroll.pending('2026-10')
    assert.ok(pending2.some(item => item.funcionario_id === f.employee.id && item.quinzena === 2 && item.valor_centavos === 10000))
    assert.equal(pending2.some(item => item.funcionario_id === inactive.id), false)
  } finally { f.repository.close() }
})


test('visão geral central consolida folha e contas da competência com o mesmo contrato', () => {
  const f = fixture()
  try {
    f.payroll.getEmployee({ funcionario_id: f.employee.id, competencia: '2026-10' })
    f.payroll.saveVariable({ funcionario_id: f.employee.id, competencia: '2026-10', tipo: 'vale_salario', descricao: 'Vale / adiantamento', natureza: 'credito', quinzena: 2, valor_centavos: 50000 })
    const category = f.repository.save('categorias_financeiras', { empresa_id:f.company.id, nome:'Impostos overview', natureza:'despesa', grupo_dre:'operacional', ativa:1 })
    f.repository.save('contas', { empresa_id:f.company.id, tipo:'pagar', categoria_id:category.id, descricao:'DAS Simples Nacional', competencia:'2026-10', vencimento:'2026-10-20', valor_bruto_centavos:435000, valor_centavos:435000, status:'pendente' })
    f.repository.save('contas', { empresa_id:f.company.id, tipo:'pagar', categoria_id:category.id, descricao:'Folha Funcionário Central', competencia:'2026-10', vencimento:'2026-10-05', valor_bruto_centavos:318000, valor_centavos:318000, status:'pendente', origem_tipo:'folha_pagamento' })

    const overview = f.payroll.overview({ competencia:'2026-10', empresa_id:f.company.id })
    assert.equal(overview.contract_version, 1)
    assert.equal(overview.employees.length, 1)
    assert.equal(overview.employees[0].remuneracao.salario_centavos, 250000)
    assert.equal(overview.employees[0].remuneracao.vale_adiantamento_centavos, 50000)
    assert.equal(overview.employees[0].beneficios.alimentacao_centavos, 18000)
    assert.deepEqual(overview.company_expenses.map(item => item.descricao), ['DAS Simples Nacional'])
    assert.equal(overview.totals.custo_competencia_centavos, 753000)
  } finally { f.repository.close() }
})


test('importação central da folha mantém conflito, auditoria e undo equivalentes', () => {
  const f = fixture()
  try {
    const payload={
      competencia:'2026-10',empresa_id:f.company.id,
      file:{name:'folha-central.xlsx',hash:'hash-payroll-central',sheet:'Folha'},
      mode:'template',
      rows:[
        {id:'row-2',row_number:2,cell:'Folha!2',kind:'employee',funcionario:'Funcionário Central',values:{salario_centavos:260000,diarias_centavos:12000}},
        {id:'row-3',row_number:3,cell:'Folha!3',kind:'expense',descricao:'Contabilidade',categoria:'Serviços terceiros',valor_centavos:85000,vencimento:'2026-10-20'}
      ]
    }
    const preview=f.payroll.importPreview(payload)
    const conflict=preview.conflicts.find(item=>item.field==='salario_centavos')
    assert.equal(conflict.type,'value_conflict')
    const result=f.payroll.importCommit({...payload,resolutions:{[conflict.id]:'use_import'}})
    assert.equal(result.imported_values,2)
    assert.equal(result.imported_expenses,1)
    const overview=f.payroll.overview({competencia:'2026-10',empresa_id:f.company.id})
    assert.equal(overview.employees[0].remuneracao.salario_centavos,260000)
    assert.equal(overview.employees[0].remuneracao.diarias_centavos,12000)
    assert.ok(overview.company_expenses.some(item=>item.descricao==='Contabilidade'))
    assert.equal(f.payroll.importHistory().find(item=>item.id===result.importacao_id).can_undo,true)

    const undone=f.payroll.importUndo(result.importacao_id)
    assert.equal(undone.status,'desfeita')
    const restored=f.payroll.overview({competencia:'2026-10',empresa_id:f.company.id})
    assert.equal(restored.employees[0].remuneracao.salario_centavos,250000)
    assert.equal(restored.employees[0].remuneracao.diarias_centavos,0)
    assert.equal(restored.company_expenses.some(item=>item.descricao==='Contabilidade'),false)
  } finally { f.repository.close() }
})

test('importação central rejeita duplicidade por hash, aba e competência', () => {
  const f=fixture()
  try{
    const payload={
      competencia:'2026-12',empresa_id:f.company.id,file:{name:'x.xlsx',hash:'same-central',sheet:'Folha'},
      rows:[{id:'row-2',row_number:2,cell:'Folha!2',kind:'employee',funcionario:'Funcionário Central',values:{diarias_centavos:12000}}]
    }
    f.payroll.importCommit(payload)
    const duplicate=f.payroll.importPreview(payload)
    assert.equal(duplicate.canCommit,false)
    assert.ok(duplicate.blockers.some(item=>item.kind==='duplicate_import'))
  }finally{f.repository.close()}
})


test('folha central cria conta canônica e baixa financeira com o pagamento confirmado', () => {
  const f=fixture()
  try{
    f.payroll.generate({competencia:'2026-10'})
    const state=f.payroll.getEmployee({funcionario_id:f.employee.id,competencia:'2026-10'})
    const sheet=f.repository.get('folhas_pagamento',state.sheet.id)
    assert.ok(sheet.conta_id)
    const account=f.repository.get('contas',sheet.conta_id)
    assert.equal(account.origem_tipo,'folha_pagamento')
    assert.equal(account.origem_id,sheet.id)
    assert.equal(account.valor_centavos,268000)

    f.payroll.confirm({funcionario_id:f.employee.id,competencia:'2026-10',quinzena:1,data:'2026-10-15',forma_pagamento:'PIX',expectedRevision:state.sheet.revision})
    const payments=f.repository.connection().prepare('SELECT * FROM pagamentos_conta WHERE conta_id=?').all(sheet.conta_id)
    assert.equal(payments.length,1)
    assert.equal(payments[0].valor_centavos,268000)
    assert.equal(f.repository.get('contas',sheet.conta_id).status,'pago')
  }finally{f.repository.close()}
})

test('folha central mantém uma única conta e atualiza o valor quando variável muda antes do pagamento', () => {
  const f=fixture()
  try{
    f.payroll.generate({competencia:'2026-11'})
    const state=f.payroll.getEmployee({funcionario_id:f.employee.id,competencia:'2026-11'})
    const accountId=f.repository.get('folhas_pagamento',state.sheet.id).conta_id
    f.payroll.saveVariable({funcionario_id:f.employee.id,competencia:'2026-11',tipo:'diaria',descricao:'Diária',natureza:'credito',quinzena:1,valor_centavos:10000,expectedRevision:state.sheet.revision})
    assert.equal(f.repository.get('contas',accountId).valor_centavos,278000)
    assert.equal(f.repository.connection().prepare("SELECT COUNT(*) n FROM contas WHERE origem_tipo='folha_pagamento' AND origem_id=?").get(state.sheet.id).n,1)
  }finally{f.repository.close()}
})

test('conta da folha vence no dia 5 do mês seguinte e a atualização corrige as antigas', async () => {
  const { createRequire } = await import('node:module')
  const { readFileSync } = await import('node:fs')
  const { DatabaseSync } = await import('node:sqlite')
  const { payrollDueDate } = createRequire(import.meta.url)('../src/domain-core.cjs')
  assert.equal(payrollDueDate('2026-11'), '2026-12-05')
  assert.equal(payrollDueDate('2026-12'), '2027-01-05')
  const db = new DatabaseSync(':memory:')
  db.exec("CREATE TABLE contas(id INTEGER,origem_tipo TEXT,descricao TEXT,competencia TEXT,vencimento TEXT,updated_at TEXT);INSERT INTO contas VALUES(1,'folha_pagamento','Folha','2026-12','2026-12-05',''),(2,'folha_pagamento','Folha','2026-12','2026-12-20',''),(3,NULL,'Folha avulsa','2026-12','2026-12-05','')")
  const sql = readFileSync(new URL('../migrations/055_vencimento_folha.sql', import.meta.url), 'utf8')
  db.exec(sql); db.exec(sql)
  assert.deepEqual(db.prepare('SELECT vencimento v FROM contas ORDER BY id').all().map(row => row.v), ['2027-01-05', '2026-12-20', '2026-12-05'])
  db.close()
})

test('folha e ponto só contam a partir da data de admissão', () => {
  const f = fixture()
  try {
    const id = f.employee.id
    const read = competencia => f.payroll.getEmployee({ funcionario_id: id, competencia }).launches
    assert.equal(read('2026-11').length, 2)
    f.repository.save('funcionarios', { id, admissao: '2026-12-10', expectedRevision: f.repository.get('funcionarios', id).revision })

    assert.deepEqual(read('2026-11'), [])
    assert.equal(f.payroll.overview({ competencia: '2026-11' }).employees?.length ?? 0, 0)
    assert.equal(f.payroll.pending('2026-11').length, 0)
    assert.throws(() => f.payroll.saveVariable({ funcionario_id: id, competencia: '2026-11', tipo: 'diaria', descricao: 'Diária', natureza: 'credito', quinzena: 1, valor_centavos: 100 }), /admitido em 10\/12\/2026/)

    const salary = read('2026-12').find(item => item.tipo === 'salario')
    assert.equal(salary.valor_centavos, 175000)
    assert.equal(salary.descricao, 'Salário base (21 de 30 dias)')
    assert.equal(read('2026-12').find(item => item.descricao === 'Café').valor_centavos, 18000)
    assert.equal(read('2027-01').find(item => item.tipo === 'salario').valor_centavos, 250000)

    const time = new TimeService({ repository: f.repository })
    const marks = time.autoFill({ funcionario_id: id, competencia: '2026-12' }).marks
    assert.equal(marks[0].data, '2026-12-10')
    assert.equal(marks.length, 22)
    assert.equal(time.autoFill({ funcionario_id: id, competencia: '2026-11' }).marks.length, 0)
  } finally { f.repository.close() }
})
