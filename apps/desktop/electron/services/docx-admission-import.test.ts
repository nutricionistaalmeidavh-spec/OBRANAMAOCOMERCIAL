import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
const require=createRequire(import.meta.url)
const {documentXmlToHtml}=require('./docx-admission-import.cjs')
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
