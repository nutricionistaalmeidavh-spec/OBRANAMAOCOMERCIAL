import { describe, expect, it } from 'vitest'
import { brl, brDate, competenceLabel, localDate, toCents } from './format'

describe('formatação financeira e datas', () => {
  it('converte entradas brasileiras para centavos sem ponto flutuante', () => {
    expect(toCents('1.234,56')).toBe(123456)
    expect(toCents('0,01')).toBe(1)
  })

  it('formata centavos como real brasileiro', () => {
    expect(brl(123456)).toContain('1.234,56')
  })

  it('formata datas e competências ISO', () => {
    expect(brDate('2026-08-04')).toBe('04/08/2026')
    expect(competenceLabel('2026-08').toLowerCase()).toContain('2026')
  })
})

describe('data de hoje', () => {
  it('à noite no Brasil continua sendo o mesmo dia, e não o dia seguinte do UTC', () => {
    const zone = process.env.TZ
    process.env.TZ = 'America/Sao_Paulo'
    try {
      expect(localDate(new Date('2026-12-23T00:42:00Z'))).toBe('2026-12-22')
      expect(localDate(new Date('2027-01-01T01:00:00Z')).slice(0, 7)).toBe('2026-12')
      expect(localDate(new Date('2026-12-22T15:00:00Z'))).toBe('2026-12-22')
    } finally { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone }
  })
})
