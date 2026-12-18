import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
const require=createRequire(import.meta.url)
const {documentXmlToHtml, importAdmissionDocx, fillNativeDocx}=require('./docx-admission-import.cjs')
const wrap=(body:string)=>'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'</w:body></w:document>'
describe('importação de conteúdo DOCX',()=>{
  it('mantém parágrafos, formatação básica e tabelas, escapando texto',()=>{
    const result=documentXmlToHtml(wrap('<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Ana &amp; João</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>CPF: 123</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'))
    expect(result).toContain('<p><strong>Ana &amp; João</strong></p>')
    expect(result).toContain('<table')
    expect(result).toContain('CPF: 123')
  })
  it('rejeita declaração de tipo de documento',()=>{
    expect(()=>documentXmlToHtml('<!DOCTYPE foo [<!ENTITY x "teste">]>'+wrap('<w:p/>'))).toThrow()
  })
})

it('preserva estrutura, estilos e partes originais ao substituir conteúdo de DOCX',async()=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'obra-docx-'))
  try{
    const zip=new JSZip()
    zip.file('word/document.xml',wrap('<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Nome de exemplo</w:t></w:r></w:p>'))
    zip.file('word/styles.xml','<styles>original</styles>')
    const source=path.join(folder,'modelo.docx')
    fs.writeFileSync(source,await zip.generateAsync({type:'nodebuffer'}))
    const imported=await importAdmissionDocx(source)
    const filled=await fillNativeDocx(imported.conteudo_html.replace('Nome de exemplo','{{nome_funcionario}}'),value=>value.replace('{{nome_funcionario}}','Ana & João'))
    const result=await JSZip.loadAsync(filled)
    const xml=await result.file('word/document.xml')!.async('string')
    expect(xml).toContain('<w:rPr><w:b/></w:rPr>')
    expect(xml).toContain('Ana &amp; João')
    expect(await result.file('word/styles.xml')!.async('string')).toBe('<styles>original</styles>')
  }finally{fs.rmSync(folder,{recursive:true,force:true})}
})
