const fs = require('node:fs')
const path = require('node:path')
const JSZip = require('jszip')
const { SaxesParser } = require('saxes')
const { createDocxTemplateCore } = require('./docx-template-core.mjs')
const core = createDocxTemplateCore({ JSZip, SaxesParser })
const { importDocxBytes, documentXmlToHtml, hasNativeDocx, stripNativeDocx } = core

async function importAdmissionDocx(filePath){
  const stat=fs.statSync(filePath)
  if(!stat.isFile()||stat.size>1024*1024)throw new Error('O modelo DOCX deve ter até 1 MB.')
  return {nome:path.basename(filePath,path.extname(filePath)),conteudo_html:await importDocxBytes(new Uint8Array(fs.readFileSync(filePath))),arquivo_origem:filePath}
}
async function fillNativeDocx(html,resolve){const bytes=await core.fillNativeDocx(html,resolve);return bytes?Buffer.from(bytes):null}
module.exports={importAdmissionDocx,documentXmlToHtml,hasNativeDocx,stripNativeDocx,fillNativeDocx}
