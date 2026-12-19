import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
const read=(name:string)=>readFileSync(new URL('../src/pages/'+name,import.meta.url),'utf8')
describe('RH admission usability',()=>{
  it('keeps the admission flow in the registration wizard only',()=>{
    expect(read('RhHubPage.tsx')).not.toContain('rh-admission-flow-title')
    expect(read('EmployeeRegistrationPage.tsx')).toContain('Conferência e conclusão')
  })
  it('names employee batch import consistently',()=>{
    expect(read('RhHubPage.tsx')).toContain('Importação de funcionários em lote')
    expect(read('EmployeeBatchDialog.tsx')).toContain('Importação de funcionários em lote')
  })
  it('allows choosing a company-specific template in policy',()=>{
    expect(read('HrTemplatesPage.tsx')).toContain('Modelo utilizado nesta empresa')
    expect(read('HrTemplatesPage.tsx')).toContain('Configurar regra')
  })
})
