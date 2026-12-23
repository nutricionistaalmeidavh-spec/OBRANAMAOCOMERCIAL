import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const { stockPage } = createRequire(import.meta.url)('../../../packages/domain-core/index.cjs')

describe('Saldo ao movimentar estoque', () => {
  it('pede uma página que o servidor aceita', () => {
    const source = readFileSync(new URL('../src/components/StockWorkspace.tsx', import.meta.url), 'utf8')
    const limits = [...source.matchAll(/limit:\s*(\d+)/g)].map(match => Number(match[1]))
    expect(limits.length).toBeGreaterThan(0)
    // Um limite recusado virava "saldo 0" e avisava falta de material que existia.
    for (const limit of limits) expect(() => stockPage({ prepare: () => { throw new Error('chegou ao banco') } }, { limit, offset: 0 })).toThrow('chegou ao banco')
    expect(() => stockPage({ prepare: () => { throw new Error('chegou ao banco') } }, { limit: 200, offset: 0 })).toThrow('Paginação inválida')
  })
})
