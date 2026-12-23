const test = require('node:test')
const assert = require('node:assert/strict')
const { admissionDate, admittedIn, admissionSalary } = require('./index.cjs')

test('salário da competência respeita a data de admissão, no mês de 30 dias', () => {
  const person = admissao => ({ admissao })
  assert.deepEqual(admissionSalary(person('2026-12-10'), '2026-12', 300000), { valor: 210000, descricao: 'Salário base (21 de 30 dias)' })
  assert.deepEqual(admissionSalary(person('2026-12-01'), '2026-12', 300000), { valor: 300000, descricao: 'Salário base' })
  assert.equal(admissionSalary(person('2026-12-31'), '2026-12', 300000).valor, 10000)
  assert.equal(admissionSalary(person('2027-02-28'), '2027-02', 300000).valor, 30000)
  assert.equal(admissionSalary(person('2026-12-10'), '2027-01', 300000).valor, 300000)
  assert.equal(admissionSalary(person(null), '2026-12', 300000).valor, 300000)
})

test('admissão define a primeira competência; cadastro sem data continua como antes', () => {
  assert.equal(admittedIn({ admissao: '2026-12-31' }, '2026-12'), true)
  assert.equal(admittedIn({ admissao: '2026-12-01' }, '2026-11'), false)
  assert.equal(admittedIn({ admissao: '' }, '2026-11'), true)
  assert.equal(admissionDate({ admissao: '2026-12-10T00:00:00' }), '2026-12-10')
})
