import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import path from 'node:path'
import test from 'node:test'
import { LanRepository } from '../src/repository.mjs'
import { FinanceService } from '../src/finance-service.mjs'
import bankModule from '../src/bank-finance.cjs'
import { createLanServer } from '../src/server.mjs'

const migrationsDir = path.resolve(import.meta.dirname, '../migrations')
function fixture() {
  const repository = new LanRepository({ filename: ':memory:' })
  repository.applyMigrations(migrationsDir)
  const db = repository.connection(), service = new FinanceService({ repository })
  const company = repository.save('empresas', { razao_social: 'Construtora Baixas' }).id
  const account = (descricao, valor, extra = {}) => repository.save('contas', { tipo: 'pagar', empresa_id: company, descricao, competencia: '2026-11', vencimento: '2026-12-05', valor_centavos: valor, status: 'pendente', ...extra }).id
  const get = id => { const row = repository.get('contas', id); return [row.status, row.data_efetiva] }
  return { repository, db, service, company, account, get }
}
const use = (name, run) => test(name, async () => { const f = fixture(); try { await run(f) } finally { f.repository.close() } })

use('baixa acima do que falta é recusada, e juros ou multa entram com pedido explícito', f => {
  const id = f.account('Aluguel', 10000)
  f.service.accountPayment(id, { valor_centavos: 10000, data: '2026-12-05' }, 'a-1')
  assert.throws(() => f.service.accountPayment(id, { valor_centavos: 10000, data: '2026-12-06' }, 'a-2'), /já está quitada/)
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM pagamentos_conta').get().n, 1)
  const late = f.account('Boleto', 10000)
  assert.throws(() => f.service.accountPayment(late, { valor_centavos: 10250, data: '2026-12-10' }, 'b-1'), /excede o que falta/)
  assert.equal(f.service.accountPayment(late, { valor_centavos: 10250, data: '2026-12-10', acima_do_saldo: true }, 'b-2').pago_centavos, 10250)
})

use('estorno tira a baixa das somas, guarda tudo com motivo e autor e recalcula a conta', f => {
  const id = f.account('Material', 10000)
  f.service.accountPayment(id, { valor_centavos: 4000, data: '2026-12-01', forma_pagamento: 'PIX' }, 'm-1')
  f.service.accountPayment(id, { valor_centavos: 6000, data: '2026-12-03', forma_pagamento: 'Boleto' }, 'm-2')
  const [first, second] = f.service.accountPayments(id).baixas
  const ask = extra => ({ requestId: 'e-1', baixas: [second.id], motivo: 'Paga na conta errada', ...extra })
  assert.throws(() => f.service.reversePayments(id, ask({ motivo: 'erro' }), 'ana'), /motivo/)
  assert.throws(() => f.service.reversePayments(id, ask(), ''), /quem está estornando/)
  assert.throws(() => f.service.reversePayments(id, ask({ baixas: [second.id, 9999] }), 'ana'), /não existe mais/)
  assert.throws(() => f.service.reversePayments(f.account('Outra', 1), ask(), 'ana'), /não existe mais/, 'baixa de outra conta')
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM pagamentos_conta').get().n, 2, 'recusa não grava nada')
  const after = f.service.reversePayments(id, ask(), 'ana@exemplo.com')
  assert.deepEqual(after.baixas.map(row => row.id), [first.id]); assert.equal(after.conta.pago_centavos, 4000)
  assert.deepEqual(f.get(id), ['parcialmente_pago', '2026-12-01'])
  const kept = after.estornos[0]
  assert.deepEqual([kept.valor_centavos, kept.data, kept.forma_pagamento, kept.motivo, kept.operador], [6000, '2026-12-03', 'Boleto', 'Paga na conta errada', 'ana@exemplo.com'])
  assert.equal(f.service.dre({ competencia: '2026-11' })[0].valor_realizado, 4000, 'o DRE deixa de contar a baixa')
  assert.deepEqual(f.service.reversePayments(id, ask(), 'ana@exemplo.com'), after, 'repetir o pedido não estorna de novo')
  f.service.reversePayments(id, { requestId: 'e-2', baixas: [first.id], motivo: 'Paga na conta errada' }, 'ana')
  assert.deepEqual(f.get(id), ['pendente', null])
})

use('baixa conciliada só é estornada depois de desfazer a conciliação, que continua no histórico', f => {
  const id = f.account('Fornecedor', 5000), bank = new bankModule.BankFinanceService({ db: f.db })
  f.service.accountPayment(id, { valor_centavos: 5000, data: '2026-12-01' }, 'c-1')
  const box = bank.saveAccount({ empresaId: f.company, nome: 'Principal', bancoNome: 'Banco', saldoReferenciaData: '2026-11-01', saldoInicialCentavos: 0, requestId: 'conta-estorno' })
  const upload = { empresaId: f.company, contaBancariaId: box.id, fileName: 'e.csv', format: 'csv', contentBase64: Buffer.from('Data;Descricao;Valor;FITID\n01/12/2026;Pix;-50,00;X1\n').toString('base64') }
  bank.confirmImport({ ...upload, previewHash: bank.previewImport(upload).previewHash })
  const query = { empresaId: f.company, contaBancariaId: box.id }, [move] = bank.listTransactions(query), [row] = f.service.accountPayments(id).baixas
  const match = bank.confirmReconciliation({ ...query, transacaoId: move.id, requestId: 'concilia-estorno', actorId: 'ana', allocations: [{ pagamentoId: row.id, valorCentavos: 5000 }] })
  const reverse = () => f.service.reversePayments(id, { requestId: 'e-1', baixas: [row.id], motivo: 'Lançada em dobro' }, 'ana')
  assert.match(f.service.accountPayments(id).baixas[0].impedimento, /conciliação/); assert.throws(reverse, /Desfaça a conciliação/)
  bank.reverseReconciliation({ empresaId: f.company, loteId: match.id, reason: 'Conciliada errada', actorId: 'ana' })
  assert.equal(reverse().baixas.length, 0)
  const [history] = bank.listReconciliations(query)
  assert.deepEqual([history.status, history.allocatedCents, history.allocations[0].descricao], ['reversed', 5000, 'Fornecedor'])
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), [])
})

use('baixa que veio da Folha só é estornada até o que foi pago a mais', f => {
  const id = f.account('Folha 2026-11', 10000)
  const put = (valor, nota) => Number(f.db.prepare('INSERT INTO pagamentos_conta(conta_id,valor_centavos,data,observacoes) VALUES(?,?,?,?)').run(id, valor, '2026-12-05', nota).lastInsertRowid)
  const salary = put(10000, 'RH pagamento funcionário #7')
  const reverse = (key, baixas) => f.service.reversePayments(id, { requestId: key, baixas, motivo: 'Paga a mais na folha' }, 'ana')
  assert.throws(() => reverse('f-1', [salary]), /Folha/)
  const food = [put(700, 'RH crédito de benefício #1'), put(700, 'RH crédito de benefício #2')], direct = put(500, null)
  assert.equal(f.service.accountPayments(id).conta.excedente_centavos, 1900)
  assert.throws(() => reverse('f-2', [salary]), /Folha/)
  assert.throws(() => reverse('f-3', [...food, direct, salary]), /Folha/)
  const after = reverse('f-4', [...food, direct])
  assert.deepEqual([after.conta.excedente_centavos, after.conta.status, after.baixas.length], [0, 'pago', 1])
})

use('baixa em lote quita cada conta pelo que falta, na data única ou no vencimento, tudo ou nada', f => {
  const a = f.account('A', 10000), b = f.account('B', 5000, { vencimento: '2026-12-15' }), c = f.account('C', 3000, { tipo: 'receber' })
  f.service.accountPayment(a, { valor_centavos: 4000, data: '2026-12-01' }, 'p-1')
  const items = [{ id: a, saldo_centavos: 6000 }, { id: b, saldo_centavos: 5000 }, { id: c, saldo_centavos: 3000 }]
  const count = () => f.db.prepare('SELECT COUNT(*) n FROM pagamentos_conta').get().n
  const refuse = (input, reason) => { assert.throws(() => f.service.settleAccounts({ requestId: 'l-1', data: '2026-12-20', contas: items, ...input }), reason); assert.equal(count(), 1) }
  refuse({ contas: [items[1], { id: a, saldo_centavos: 10000 }] }, /mudou para R\$ 60,00/)
  refuse({ contas: [items[1], items[1]] }, /mais de uma vez/); refuse({ contas: [] }, /ao menos uma/); refuse({ data: '' }, /data/)
  refuse({ contas: [items[1], { id: f.account('D', 100, { status: 'cancelado' }), saldo_centavos: 100 }] }, /cancelada/)
  const input = { requestId: 'l-1', usar_vencimento: true, contas: items, forma_pagamento: 'Boleto' }, done = f.service.settleAccounts(input)
  assert.deepEqual([done.contas, done.total_centavos], [3, 14000])
  assert.deepEqual([a, b, c].map(f.get), [['pago', '2026-12-05'], ['pago', '2026-12-15'], ['recebido', '2026-12-05']])
  assert.deepEqual(f.service.settleAccounts(input), done, 'repetir o pedido não baixa de novo'); assert.equal(count(), 4)
  assert.throws(() => f.service.settleAccounts({ ...input, requestId: 'l-2' }), /já está quitada/); assert.equal(count(), 4)
})

test('rotas do servidor local: ver exige consulta; estornar e baixar em lote exigem aprovação; o autor vem do acesso', async () => {
  const f = fixture(), id = f.account('Rota', 1000)
  const member = { token: 'aprova', permissions: { finance: ['view', 'approve'] } }, viewer = { token: 'consulta', permissions: { finance: ['view'] } }
  const people = Object.fromEntries([member, viewer].map(item => [createHash('sha256').update(item.token).digest('hex'), item]))
  const server = createLanServer({ repository: f.repository, serverVersion: 'test', services: { finance: f.service }, finance: f.service, security: {
    serverState: () => ({ claimed: true, companyId: 'tenant-test' }), touchDevice() {},
    deviceByTokenHash: hash => people[hash] ? { id: 'd-' + people[hash].token, memberId: people[hash].token, status: 'active' } : null,
    member: key => { const item = Object.values(people).find(row => row.token === key); return item && { memberId: key, email: key + '@exemplo.com', role: 'employee', modules: ['finance'], channels: ['desktop'], permissions: item.permissions, status: 'active' } }
  } })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  const call = async (token, method, route, body) => { const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/finance/accounts/${route}`, { method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return [response.status, await response.json()] }
  try {
    const batch = { requestId: 'rota-lote', data: '2026-12-05', contas: [{ id, saldo_centavos: 1000 }] }
    assert.equal((await call('consulta', 'POST', 'settle', batch))[0], 403)
    assert.equal((await call('aprova', 'POST', 'settle', batch))[0], 200)
    const [status, detail] = await call('consulta', 'GET', `${id}/payments`)
    assert.equal(status, 200); assert.equal(detail.baixas.length, 1)
    const undo = { requestId: 'rota-estorno', baixas: [detail.baixas[0].id], motivo: 'Teste de estorno', operador: 'outra pessoa' }
    assert.equal((await call('consulta', 'POST', `${id}/payments/reverse`, undo))[0], 403)
    const [ok, after] = await call('aprova', 'POST', `${id}/payments/reverse`, undo)
    assert.equal(ok, 200); assert.equal(after.estornos[0].operador, 'aprova@exemplo.com')
    assert.equal((await call('aprova', 'GET', `${id}/payments/reverse`))[0], 405)
  } finally { server.close(); await once(server, 'close'); f.repository.close() }
})
