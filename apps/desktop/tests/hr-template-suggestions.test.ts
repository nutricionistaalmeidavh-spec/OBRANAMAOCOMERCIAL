import { describe, expect, it } from 'vitest'
import { suggestTextVariables } from '../src/utils/hr-template-suggestions'
describe('sugestões locais de variáveis',()=>{
  it('reconhece documentos e datas rotuladas sem confundir data genérica',()=>{
    const source='CPF: 123.456.789-09; CNPJ 12.345.678/0001-90; admissão: 10/12/2026; vencimento 20/12/2026'
    const items=suggestTextVariables(source)
    expect(items.map(item=>item.field)).toEqual(['cpf','cnpj','admissao'])
    for(const item of items)expect(source.slice(item.start,item.end)).toBe(item.value)
  })
  it('não interpreta placeholders ou nomes genéricos como valores',()=>{
    expect(suggestTextVariables('CPF: {{cpf}}; Nome: Empresa A; data 01/01/2026')).toEqual([])
  })
})
