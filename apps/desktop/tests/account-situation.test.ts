import { describe, expect, it } from 'vitest'
import { accountOpenCents, accountSituation } from '../src/utils/ux'

const row = (extra = {}) => ({ status: 'pendente', valor_centavos: 10000, pago_centavos: 0, vencimento: '2026-12-10', ...extra })
describe('situação da conta na tela', () => {
  it('fica vencida quando a data passa, sem ninguém marcar', () => {
    expect(accountSituation(row(), '2026-12-11')).toBe('vencido')
    expect(accountSituation(row(), '2026-12-10')).toBe('pendente')
    expect(accountSituation(row({ status: 'parcialmente_pago', pago_centavos: 4000 }), '2026-12-11')).toBe('vencido')
  })
  it('paga, cancelada e folha não viram vencidas', () => {
    expect(accountSituation(row({ status: 'pago' }), '2026-12-11')).toBe('pago')
    expect(accountSituation(row({ status: 'cancelado' }), '2026-12-11')).toBe('cancelado')
    expect(accountSituation(row({ origem_tipo: 'folha_pagamento' }), '2026-12-11')).toBe('pendente')
  })
  it('em aberto é só o que falta', () => {
    expect(accountOpenCents(row({ status: 'parcialmente_pago', pago_centavos: 4000 }))).toBe(6000)
    expect(accountOpenCents(row({ status: 'pago' }))).toBe(0)
  })
})
