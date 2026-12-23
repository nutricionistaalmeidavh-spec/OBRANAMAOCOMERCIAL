import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { statusLabel } from '../src/utils/ux'

describe('Campos do resumo da obra', () => {
  it('lê pendências com o nome gravado, sem acento', () => {
    for (const page of ['WorksPage', 'WorkDetailPage']) expect(readFileSync(new URL('../src/pages/' + page + '.tsx', import.meta.url), 'utf8')).not.toMatch(/\.pendências/)
  })
  it('mostra a situação com acento e uma só maiúscula', () => {
    expect(['em_andamento', 'concluida', 'mao_de_obra', ''].map(statusLabel)).toEqual(['Em andamento', 'Concluída', 'Mão de obra', '—'])
  })
})
