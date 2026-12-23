import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'

const read = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
const months = (source: string) => (source.match(/type="month"/g) || []).length

describe('Competência e datas dos formulários', () => {
  it('Contas e DRE usam só o período do topo da página', () => {
    // Em Contas resta apenas o campo do próprio lançamento.
    expect(months(read('modules/command-center/FinancePage.tsx'))).toBe(1)
    expect(months(read('modules/command-center/DrePage.tsx'))).toBe(0)
  })
  it('a Folha tem a competência nos próprios filtros, e o topo não repete', () => {
    expect(read('components/WorkContextBar.tsx')).not.toContain('ROUTES.rhPayroll')
    expect(months(read('pages/PayrollPage.tsx'))).toBe(3)
  })
  it('nenhuma tela calcula hoje em UTC nem guarda a data de quando o programa abriu', () => {
    for (const folder of ['pages', 'components', 'modules/command-center']) for (const file of readdirSync(new URL('../src/' + folder + '/', import.meta.url)).filter(name => name.endsWith('.tsx'))) {
      const source = read(folder + '/' + file)
      expect(source, file).not.toMatch(/new Date\(\)\.toISOString\(\)\.slice/)
      expect(source, file).not.toMatch(/^const \w+ = \{.*: ?(today|currentCompetence)\(\)/m)
    }
  })
})
