import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
const require=createRequire(import.meta.url)
const { extractFields, validCpf, recognizeLocal }=require('./admission-intake.cjs')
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

it('executa OCR real em imagem sintética com idioma português local',async()=>{
  const text=await recognizeLocal(['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAmwAAACMAQAAAADpNcgjAAAE60lEQVR42u2YvY7bRhCAv6UIawMcQiKVqxMN5AGuDJCDxbjKY1yAPEDSuXCsVXKAr8wjOC9iUxcVKfMGJg8uXAWrwMXqsNpJQVI/Z/GkAA4QJNzmNEvetzOzM7ucUcJHHIuIjzp6XI/rcT3u/4MTLRlTs9ISL1UMcMMiX7DKocoXGVdUEbUsivmCKxZmfp92Yl7iQzv3BgBfAqWFZyCmlm/JgXMwrzpxHm55tztd3nmtqP+443znxh6Aid/7kvIN3gpAwN6DC2CLV4Q1qjBYcBawJRIgauSKAshQTO7TTpGRkX+o1vr5kXEQgUDJ9nVrChzYxlGheWTXjhNKwXThUohISZwBlgZOwIAywNM5nDWargEpEQ/3axfDvoX2bwlNLJn4y25jdcEcbdbbJZQ8htIDGHyzXOnr+ANNHNrQ6UwyPW1/fVY/yYFzDV+DpLWcXbXvfN6pXbyJ2ake1qqM9hpJumwj6fAR8LL930cWYH4KrMBdFhJntazJgRjtn5RduKh2WrwdVGmzfpbuJNmQ8mDcqY00cYDHocG08UYJppEtQPQmdR15Fu1J7NxAgW4UUxHKFtTypy1l2u272rAoXm+IIYZFCqQZEsEJjVyPP3ZMuovznOM2m+XwUEq7TIltstA0FEVmO86qCPak/t1cj+zfuCsCAYvStIfaK7Bh5ArQOb+KQ0Et1+M9lTzrzNmMbNsXqhazuH3DgNvIgJFon0mbu4KSvVvfJEl7SpSSHjY2Jc2fNPLSNG737YVh8ODxUPL2tomkYp13+7TTs9qSaUx9+AF5sx2aHB7X8kpnoFKIyTpxmgcfHId3XJN1zHfcFeZiMzVHG3BGWQBJOQWp5bOBAXjEFcn+O6+vyXpcj+txPa7H9bge9+/ESYxKV0oDKkblTIEqZ5aLMjBLQS9VDJVmemh5EcuEgWcoIgw8SWAsYhIhcYxEGIgMHQMRo8QouW/YGH5n51vSBUowQ8HVH7hhXYrLMcYWvkzeMHZA4hl7f2qR4TMSeO4geU1gKJcwLM0w3I+L4acJrL+gVTHnmxQeXoT028H0E/jurH32xcNjtDvBbAr4iOBwBAJZHuPBYHz9Qt5RYu/2oOACvf0ZbPJ15ZkDmiWgmyLkoHatoVf/VBj7O7v45zGb2vpqq0JYbP2Oyp2mWm3DMj1Su1kK8A5u2hl7BXPAmbet1jnvj8I5A09rMwtMAaVV36f1hlt+o7bBQTgK15R34+cQ62b6Iqv3c6uYNKPXh3LWj0VQfiwiIjORoTsdSBgaIZGQiMhMRi/EjUWkFCnvz9lo14UjRMc3OWr5s4yeElLgWtoIrDYdkfuNPVnvX0gjDJgsZOf4DLisC7wq5ZrteO/GJZvS2GdqClzkPj/F5SA65E1z5PJw4EkYiSTS+M6KnYi8EJHKTSopRcSPPEyslElIRNzkGN9tht12TgW1wcDIhvSYJNvtAVTbwjXg8jaSfHYETm16Y2C5bg6Dm9ZZ1gzkhVEN2B3U7v1Wt7Liskn3guJG9I661tzxxV7cD6v2gBJTrDSrkC5NfhmXxW3K0jxpWkfwC+SHG255vPbJ9EcWEXEGMx1Vl1QxrJRpAkpUPvvqIO5sq/1wsj6DU7U3ZB8cvisGrT+UOQMGykBxQXHGdvui7jIeuH36TkWP63E9rsf1uB7X43pcj+txPe6/jfsLJC5fidGKY64AAAAASUVORK5CYII='])
  expect(text).toContain('ANA MARIA SILVA')
  expect(extractFields('RG',text).cpf).toBe('52998224725')
},60000)

it('reconhece rótulos sem acentos e datas separadas por pontos',()=>{
  expect(extractFields('CNH','NOME COMPLETO: ANA MARIA SILVA\nDATA DE NASCIMENTO: 15.04.1995\nORGAO EXPEDIDOR: SSP MG\nNUMERO DE REGISTRO: 12345678901')).toMatchObject({nome:'ANA MARIA SILVA',data_nascimento:'1995-04-15',rg_orgao:'SSP MG',cnh:'12345678901'})
})
