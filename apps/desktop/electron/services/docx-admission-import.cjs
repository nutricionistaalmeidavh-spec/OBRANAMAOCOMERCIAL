const fs = require('node:fs')
const path = require('node:path')
const JSZip = require('jszip')
const { SaxesParser } = require('saxes')
const LIMIT = 2 * 1024 * 1024
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const STRICT_WORD = 'http://purl.oclc.org/ooxml/wordprocessingml/main'

function documentXmlToHtml(xml) {
  const parser = new SaxesParser({ xmlns: true })
  let html = '', inText = false, inRun = false, run = '', bold = false, italic = false, underline = false
  const word = tag => tag.uri === WORD || tag.uri === STRICT_WORD
  const structures = { p: ['<p>', '</p>'], tbl: ['<table style="border-collapse:collapse;width:100%">', '</table>'], tr: ['<tr>', '</tr>'], tc: ['<td style="border:1px solid #999;padding:4px">', '</td>'] }
  parser.on('doctype', () => { throw new Error('DTD não permitido no modelo.') })
  parser.on('error', error => { throw error })
  parser.on('opentag', tag => {
    if (!word(tag)) return
    const key = tag.local
    if (structures[key]) html += structures[key][0]
    if (key === 'r') { inRun = true; run = ''; bold = italic = underline = false }
    if (key === 't') inText = true
    const value = Object.values(tag.attributes).find(attr => attr.local === 'val')?.value
    const enabled = !['0','false','off','none'].includes(value)
    if (inRun && key === 'b') bold = enabled
    if (inRun && key === 'i') italic = enabled
    if (inRun && key === 'u') underline = enabled
    if (inRun && key === 'tab') run += '&nbsp;&nbsp;&nbsp;&nbsp;'
    if (inRun && (key === 'br' || key === 'cr')) run += '<br>'
  })
  parser.on('text', value => { if (inText && inRun) run += esc(value) })
  parser.on('closetag', tag => {
    if (!word(tag)) return
    const key = tag.local
    if (key === 't') inText = false
    if (key === 'r') {
      if (bold) run = '<strong>' + run + '</strong>'
      if (italic) run = '<em>' + run + '</em>'
      if (underline) run = '<u>' + run + '</u>'
      html += run; inRun = false
    }
    if (structures[key]) html += structures[key][1]
    if (html.length > LIMIT) throw new Error('Conteúdo do modelo excede o limite de 2 MB.')
  })
  parser.write(xml).close()
  if (!html.trim()) throw new Error('O DOCX não contém texto editável no corpo principal.')
  return html
}
async function importAdmissionDocx(filePath) {
  const stat = fs.statSync(filePath)
  if (!stat.isFile() || stat.size > LIMIT) throw new Error('O modelo DOCX deve ter até 2 MB.')
  const zip = await JSZip.loadAsync(fs.readFileSync(filePath))
  const document = zip.file('word/document.xml')
  if (!document) throw new Error('Arquivo DOCX inválido.')
  const buffers = []
  let total = 0
  for await (const chunk of document.nodeStream('nodebuffer')) {
    total += chunk.length
    if (total > LIMIT) throw new Error('Conteúdo descompactado excede o limite de 2 MB.')
    buffers.push(chunk)
  }
  return { nome: path.basename(filePath, '.docx'), conteudo_html: documentXmlToHtml(Buffer.concat(buffers).toString('utf8')), arquivo_origem: filePath }
}
module.exports = { importAdmissionDocx, documentXmlToHtml }
