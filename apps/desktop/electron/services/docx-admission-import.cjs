const fs = require('node:fs')
const path = require('node:path')
const JSZip = require('jszip')
const { SaxesParser } = require('saxes')
const LIMIT = 2 * 1024 * 1024
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const STRICT_WORD = 'http://purl.oclc.org/ooxml/wordprocessingml/main'

function documentXmlToHtml(xml,part=null) {
  const parser = new SaxesParser({ xmlns: true })
  let runIndex=0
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
      html += part===null?run:'<span data-obra-docx-run="'+part+'-'+runIndex+'">'+run+'</span>'; runIndex++; inRun = false
    }
    if (structures[key]) html += structures[key][1]
    if (html.length > LIMIT) throw new Error('Conteúdo do modelo excede o limite de 2 MB.')
  })
  parser.write(xml).close()
  if (!html.trim()) throw new Error('O DOCX não contém texto editável no corpo principal.')
  return html
}
const SOURCE=/<!--OBRA_DOCX_SOURCE:([A-Za-z0-9+/=]+)-->/
function hasNativeDocx(html){return SOURCE.test(String(html||''))}
function stripNativeDocx(html){return String(html||'').replace(SOURCE,'')}
async function boundedText(entry){
  const chunks=[];let total=0
  await new Promise((resolve,reject)=>{
    const stream=entry.nodeStream('nodebuffer')
    stream.on('error',reject)
    stream.on('data',chunk=>{
      total+=chunk.length
      if(total>LIMIT){
        stream.pause()
        reject(new Error('Conteúdo DOCX descompactado excede 2 MB.'))
        return
      }
      chunks.push(Buffer.from(chunk))
    })
    stream.on('end',resolve)
  })
  return Buffer.concat(chunks).toString('utf8')
}
async function loadSafeDocx(bytes){
  if(bytes.length>1024*1024)throw new Error('Selecione um modelo Word de até 1 MB.')
  const zip=await JSZip.loadAsync(bytes)
  const entries=Object.keys(zip.files)
  if(entries.length>400||entries.some(name=>/vbaProject|activeX|word\/embeddings\/|customUI\//i.test(name)))throw new Error('O modelo contém componentes ativos ou não suportados.')
  for(const name of entries.filter(name=>/\.rels$/i.test(name))){
    if(/TargetMode\s*=\s*["']External["']/i.test(await boundedText(zip.file(name))))throw new Error('Remova vínculos externos do modelo Word antes de importar.')
  }
  if(!zip.file('word/document.xml'))throw new Error('Arquivo DOCX inválido.')
  return zip
}
function documentParts(zip){
  const names=Object.keys(zip.files)
  return [...names.filter(name=>/^word\/header\d+\.xml$/.test(name)).sort(),'word/document.xml',...names.filter(name=>/^word\/footer\d+\.xml$/.test(name)).sort()]
}
async function importAdmissionDocx(filePath){
  const stat=fs.statSync(filePath)
  if(!stat.isFile()||stat.size>1024*1024)throw new Error('O modelo DOCX deve ter até 1 MB.')
  const bytes=fs.readFileSync(filePath),zip=await loadSafeDocx(bytes)
  const sections=[]
  for(const [index,name] of documentParts(zip).entries()){
    const xml=await boundedText(zip.file(name))
    sections.push(documentXmlToHtml(xml,index))
  }
  const html=sections.join('')
  if(html.length>512*1024)throw new Error('Conteúdo editável do modelo excede 512 KB.')
  return {nome:path.basename(filePath,path.extname(filePath)),conteudo_html:html+'<!--OBRA_DOCX_SOURCE:'+bytes.toString('base64')+'-->',arquivo_origem:filePath}
}
function decodeHtmlText(html){
  return html.replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]*>/g,'').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(match,entity)=>{
    const table={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:'\u00a0'}
    if(entity.startsWith('#')){const n=entity[1].toLowerCase()==='x'?parseInt(entity.slice(2),16):parseInt(entity.slice(1),10);return n>=0&&n<=0x10ffff?String.fromCodePoint(n):match}
    return table[entity.toLowerCase()]??match
  })
}
function mappedRuns(html){
  const result=new Map()
  for(const match of stripNativeDocx(html).matchAll(/<span\b[^>]*\bdata-obra-docx-run=["'](\d+-\d+)["'][^>]*>([\s\S]*?)<\/span>/gi)){
    if(result.has(match[1]))throw new Error('Campo Word duplicado no modelo.')
    result.set(match[1],decodeHtmlText(match[2]))
  }
  return result
}
function patchWordPart(xml,part,edited,resolve){
  const original=mappedRuns(documentXmlToHtml(xml,part))
  const namespace=xml.match(/xmlns:([A-Za-z_][\w.-]*)=["'](?:http:\/\/schemas\.openxmlformats\.org\/wordprocessingml\/2006\/main|http:\/\/purl\.oclc\.org\/ooxml\/wordprocessingml\/main)["']/)
  if(!namespace)throw new Error('Namespace Word não reconhecido.')
  const prefix=namespace[1].replaceAll('.','\\.')
  const runPattern=new RegExp('<'+prefix+':r(?=[\\s>])[^>]*>[\\s\\S]*?<\\/'+prefix+':r>','g')
  const textPattern=new RegExp('(<'+prefix+':t(?=[\\s>])[^>]*>)[\\s\\S]*?(<\\/'+prefix+':t>)','g')
  let count=0
  const patched=xml.replace(runPattern,run=>{
    const key=part+'-'+count++,initial=original.get(key)
    if(!edited.has(key)||initial===undefined)throw new Error('Estrutura Word alterada. Use a seleção visual ou importe novamente.')
    const text=resolve(edited.get(key))
    if(text===initial)return run
    if(/[\r\n\t]/.test(text)||new RegExp('<'+prefix+':(?:tab|br|cr)\\b').test(run))throw new Error('A alteração cruza uma quebra de linha Word. Selecione apenas o trecho de texto.')
    let replaced=false
    const output=run.replace(textPattern,(_match,start,end)=>{
      const value=replaced?'':esc(text);replaced=true
      return start.replace(/\s+xml:space=["'][^"']*["']/,'').replace(/>$/,' xml:space="preserve">')+value+end
    })
    if(!replaced&&text)throw new Error('O trecho Word não contém texto editável.')
    return output
  })
  if(count!==original.size)throw new Error('A estrutura de texto deste Word não é suportada para emissão nativa.')
  return patched
}
async function fillNativeDocx(html,resolve){
  const source=String(html||'').match(SOURCE)
  if(!source)return null
  const zip=await loadSafeDocx(Buffer.from(source[1],'base64')),edited=mappedRuns(html)
  for(const [index,name] of documentParts(zip).entries()){
    const xml=await boundedText(zip.file(name))
    zip.file(name,patchWordPart(xml,index,edited,resolve))
  }
  return zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'})
}
module.exports={importAdmissionDocx,documentXmlToHtml,hasNativeDocx,stripNativeDocx,fillNativeDocx}
