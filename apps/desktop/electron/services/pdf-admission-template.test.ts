import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
const require=createRequire(import.meta.url)
const { importPdfTemplate, fillPdfTemplate, decodePdfTemplate }=require('./pdf-admission-template.cjs')
describe('modelos PDF admissionais',()=>{
  it('preenche um campo existente e mantém as páginas do modelo',async()=>{
    const doc=await PDFDocument.create();const page=doc.addPage([300,400])
    const field=doc.getForm().createTextField('Nome');field.addToPage(page,{x:10,y:20,width:200,height:25})
    const spec=await importPdfTemplate(await doc.save())
    expect(spec.fields).toContain('Nome')
    spec.mappings=[{field:'nome_funcionario',target:'Nome'}]
    const pdf=await PDFDocument.load(await fillPdfTemplate(spec,{nome_funcionario:'Ana Silva'}))
    expect(pdf.getPageCount()).toBe(1)
    expect(pdf.getForm().getFields()).toHaveLength(0)
  })
  it('rejeita mapeamento fora da página e campos não resolvidos',async()=>{
    const doc=await PDFDocument.create();doc.addPage([300,400])
    const spec=await importPdfTemplate(await doc.save())
    spec.mappings=[{field:'cpf',page:0,x:2,y:.5,size:12}]
    await expect(fillPdfTemplate(spec,{cpf:'123'})).rejects.toThrow()
    spec.mappings=[{field:'cpf',page:0,x:.2,y:.5,size:12}]
    await expect(fillPdfTemplate(spec,{})).rejects.toThrow()
  })
  it('não interpreta HTML comum como modelo PDF',()=>expect(decodePdfTemplate('<p>Contrato</p>')).toBeNull())
})
