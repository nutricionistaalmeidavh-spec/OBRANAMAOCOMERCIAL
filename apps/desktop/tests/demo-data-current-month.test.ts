import { createRequire } from 'node:module'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { DatabaseService } = require('../electron/services/database.cjs')
const { DemoDataService } = require('../electron/services/demo-data-service.cjs')
const migrationsDir = resolve(import.meta.dirname, '../database/migrations')

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'obranamao-demo-'))
  const db = new DatabaseService({ dataDir: dir, migrationsDir })
  db.open()
  const demo = new DemoDataService({ db, product: { setEdition() {} } })
  return { db, demo, dir }
}

describe('dados de demonstração', () => {
  it('populam o mês atual, para o painel e o DRE abrirem com números', () => {
    const { db, demo, dir } = fixture()
    try {
      demo.seed(new Date(2027, 2, 18))
      const dash = db.dashboard({ competencia: '2027-03' })
      expect(dash.receitas).toBeGreaterThan(0)
      expect(dash.despesas).toBeGreaterThan(0)
      expect(dash.contratos_ativos).toBe(1)
      expect(dash.trend.length).toBeGreaterThanOrEqual(3)
      expect(dash.total_medido).toBeLessThanOrEqual(dash.total_orcado)
      const rdos = db.db.prepare("SELECT COUNT(*) n FROM rdos WHERE data LIKE '2027-03-%' AND deleted_at IS NULL").get()
      expect(rdos.n).toBeGreaterThan(0)
      const banco = db.db.prepare('SELECT COUNT(*) n FROM contas_bancarias WHERE deleted_at IS NULL').get()
      expect(banco.n).toBe(1)
    } finally { db.close(); rmSync(dir, { recursive: true, force: true }) }
  })

  it('não duplica registros quando a demo é carregada de novo', () => {
    const { db, demo, dir } = fixture()
    try {
      const now = new Date(2027, 2, 18)
      demo.seed(now)
      const count = () => db.db.prepare("SELECT (SELECT COUNT(*) FROM contas) c, (SELECT COUNT(*) FROM medicoes) m, (SELECT COUNT(*) FROM rdos) r, (SELECT COUNT(*) FROM contas_bancarias) b").get()
      const first = count()
      demo.seed(now)
      expect(count()).toEqual(first)
    } finally { db.close(); rmSync(dir, { recursive: true, force: true }) }
  })
})
