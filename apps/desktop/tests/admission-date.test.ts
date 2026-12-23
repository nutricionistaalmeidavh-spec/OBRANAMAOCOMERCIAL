import { describe, expect, it } from 'vitest'
import { admittedIn, beforeAdmission, trialEnd, withAdmission } from '../src/utils/admission'

describe('data de admissão', () => {
  it('leva junto o fim da experiência e a opção do FGTS', () => {
    const fresh = withAdmission({ experiencia_dias: 45, fgts_opcao_em: '' }, '2026-12-23')
    expect(fresh).toMatchObject({ admissao: '2026-12-23', experiencia_fim: '2027-02-05', fgts_opcao_em: '2026-12-23' })
    expect(withAdmission(fresh, '2026-12-10')).toMatchObject({ admissao: '2026-12-10', experiencia_fim: '2027-01-23', fgts_opcao_em: '2026-12-10' })
  })
  it('mantém a data do FGTS escolhida à mão', () => {
    expect(withAdmission({ admissao: '2026-12-23', experiencia_dias: 45, fgts_opcao_em: '2026-01-05' }, '2026-12-10').fgts_opcao_em).toBe('2026-01-05')
  })
  it('define quem e quais dias entram no mês', () => {
    const person = { admissao: '2026-12-10' }
    expect([admittedIn(person, '2026-11'), admittedIn(person, '2026-12'), admittedIn({}, '2026-11')]).toEqual([false, true, true])
    expect([beforeAdmission(person, '2026-12-09'), beforeAdmission(person, '2026-12-10')]).toEqual([true, false])
    expect(trialEnd('', 45)).toBe('')
  })
})
