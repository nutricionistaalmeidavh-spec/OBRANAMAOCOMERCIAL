import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
const require=createRequire(import.meta.url)
const { extractFields, validCpf }=require('./admission-intake.cjs')
describe('extração de documentos pessoais',()=>{
  it('extrai somente CPF válido e data de nascimento explicitamente rotulada',()=>{
    expect(extractFields('RG','NOME: ANA MARIA SILVA\nCPF: 529.982.247-25\nNASCIMENTO: 15/04/1995\nEMISSÃO: 12/03/2020')).toMatchObject({nome:'ANA MARIA SILVA',cpf:'52998224725',data_nascimento:'1995-04-15'})
    expect(validCpf('11111111111')).toBe(false)
    expect(extractFields('CNH','CPF: 123.456.789-00\nVALIDADE: 01/01/2030')).not.toHaveProperty('cpf')
  })
  it('não atribui CPF do titular da conta ao funcionário e extrai CEP',()=>{
    expect(extractFields('Comprovante de residência','CPF: 529.982.247-25\nCEP: 14000-000\nENDEREÇO: RUA DAS FLORES, 42')).toEqual({cep:'14000000',endereco_logradouro:'RUA DAS FLORES',endereco_numero:'42'})
  })
  it('não aceita data impossível',()=>{
    expect(extractFields('RG','NASCIMENTO: 31/02/1995')).not.toHaveProperty('data_nascimento')
  })
})
