import {describe,expect,it} from 'vitest'
import {PDFDocument} from 'pdf-lib'
import {extractAdmissionFields,isoDate,validCpf} from './premium-admission-intake'
import {customValues,decodePdfTemplate,encodePdfTemplate,fillPdfTemplate,renderCustomTemplate,sanitizeTemplateHtml} from './premium-admission-template'

describe('admissão Web local',()=>{
 it('valida CPF e datas antes de sugerir dados do OCR',()=>{
  expect(validCpf('529.982.247-25')).toBe(true)
  expect(validCpf('111.111.111-11')).toBe(false)
  expect(isoDate('31/02/2026')).toBe('')
  expect(extractAdmissionFields('RG','NOME: Maria da Silva\nCPF: 529.982.247-25\nNASCIMENTO: 17/08/1990')).toMatchObject({nome:'Maria da Silva',cpf:'52998224725',data_nascimento:'1990-08-17'})
 })
 it('extrai endereço sem aceitar campos fora do tipo de documento',()=>{
  expect(extractAdmissionFields('Comprovante de residência','ENDEREÇO: Rua Central, 42\nBAIRRO: Centro\nCIDADE: Uberaba\nUF: MG\nCEP: 38000-000')).toEqual({cep:'38000000',endereco_logradouro:'Rua Central',endereco_numero:'42',endereco_bairro:'Centro',endereco_cidade:'Uberaba',endereco_uf:'MG'})
  expect(extractAdmissionFields('Outro','CPF: 529.982.247-25')).toEqual({})
 })
 it('preserva o contrato de modelo PDF e remove conteúdo ativo do HTML',()=>{
  const spec={version:1 as const,pdf:'AA==',pages:[{width:10,height:10,rotation:0}],fields:[],mappings:[]}
  expect(decodePdfTemplate(encodePdfTemplate(spec))).toEqual(spec)
  expect(sanitizeTemplateHtml('<p onclick="bad()">ok</p><script>bad()</script>')).toBe('<p>ok</p>')
 })
 it('preenche e achata um campo de PDF sem executar ações do arquivo',async()=>{
  const source=await PDFDocument.create(),page=source.addPage([300,200]),field=source.getForm().createTextField('nome');field.addToPage(page,{x:20,y:120,width:200,height:20})
  const bytes=await source.save(),pdf=Array.from(bytes,value=>String.fromCharCode(value)).join(''),result=await fillPdfTemplate({version:1,pdf:btoa(pdf),pages:[{width:300,height:200,rotation:0}],fields:['nome'],mappings:[{field:'nome_funcionario',target:'nome'}]},{nome_funcionario:'Maria da Silva'})
  const loaded=await PDFDocument.load(result)
  expect(loaded.getPageCount()).toBe(1)
  expect(loaded.getForm().getFields()).toHaveLength(0)
 })
 it('preenche modelo HTML e mantém campo manual visível',()=>{
  const html=renderCustomTemplate('<p>{{nome_funcionario}} · {{manual:responsável}}</p>',{nome:'Maria'},{razao_social:'Obra Ltda'},'Ficha')
  expect(html).toContain('Maria')
  expect(html).toContain('PREENCHER: responsável')
  expect(customValues({nome:'Maria'},{razao_social:'Obra Ltda'}).empresa).toBe('Obra Ltda')
 })
})
