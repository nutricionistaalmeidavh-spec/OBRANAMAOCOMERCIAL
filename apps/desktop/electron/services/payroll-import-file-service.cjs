const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const ExcelJS = require('exceljs')
const { dialog } = require('electron')
const { assertSpreadsheetInput } = require('./spreadsheet-guard.cjs')
const { readWorkbook, sheetRows, rowsAsObjects } = require('./spreadsheet-reader.cjs')

const {createPayrollImportFileCore}=require('./payroll-import-file-core.mjs')
const {FIELDS,ALIASES,TEMPLATE_HEADERS,detectMapping,money,norm,findHeaderIndex,normalizePayrollFile}=createPayrollImportFileCore({sheetRows,rowsAsObjects})
class PayrollImportFileService {
  constructor(){this.pending=new Map()}

  async choose(){
    const picked=await dialog.showOpenDialog({
      title:'Importar folha e despesas da empresa',
      properties:['openFile'],
      filters:[{name:'Planilhas',extensions:['xlsx','xlsm','csv']}]
    })
    if(picked.canceled)return null
    return this.analyze(picked.filePaths[0])
  }

  async analyze(filePath){
    assertSpreadsheetInput(filePath)
    const workbook=await readWorkbook(filePath)
    const token=crypto.randomUUID()
    const sheets=workbook.worksheets.flatMap(worksheet=>{
      const rows=sheetRows(worksheet)
      if(!rows.some(row=>Array.isArray(row)&&row.some(value=>String(value??'').trim()!=='')))return []
      const headerIndex=findHeaderIndex(rows)
      const headers=(rows[headerIndex]||[]).map((item,index)=>String(item||('Coluna '+(index+1))).trim())
      if(!headers.length)return []
      const suggestedMapping=detectMapping(headers)
      return [{
        name:worksheet.name,headerIndex,headers,
        rows:rows.slice(headerIndex+1).filter(row=>Array.isArray(row)&&row.some(value=>String(value??'').trim()!=='')).length,
        templateScore:TEMPLATE_HEADERS.filter(header=>headers.some(item=>norm(item)===norm(header))).length,
        suggestedMapping
      }]
    })
    if(!sheets.length)throw new Error('A planilha não contém nenhuma aba com cabeçalhos preenchidos. Confira o arquivo e tente novamente.')
    const hash=crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
    this.pending.set(token,{filePath,hash,workbook,sheets})
    return {token,file:path.basename(filePath),hash,sheets}
  }

  payload(token,options={}){return normalizePayrollFile(this.pending.get(token),options)}
  async preview(token,options){return this.payload(token,options)}

  async saveTemplate(){
    const picked=await dialog.showSaveDialog({
      title:'Salvar modelo de folha — Obra na Mão',
      defaultPath:'Modelo-Folha-Obra-na-Mao.xlsx',
      filters:[{name:'Planilha Excel',extensions:['xlsx']}]
    })
    if(picked.canceled||!picked.filePath)return null
    const workbook=new ExcelJS.Workbook()
    const sheet=workbook.addWorksheet('Folha')
    sheet.addRow(TEMPLATE_HEADERS)
    sheet.addRow(['Funcionário','João da Silva','00000000000',2800,600,180,'',350,120,'',90,'',224,224,'','','',''])
    sheet.addRow(['Despesa empresa','Simples Nacional','','','','','','','','','','','','','','Impostos',4350,'20/10/2026'])
    sheet.getRow(1).font={bold:true}
    sheet.views=[{state:'frozen',ySplit:1,xSplit:2}]
    sheet.columns=TEMPLATE_HEADERS.map((header,index)=>({header,key:`c${index}`,width:index===1?28:18}))
    await workbook.xlsx.writeFile(picked.filePath)
    return {path:picked.filePath,file:path.basename(picked.filePath)}
  }

  release(token){this.pending.delete(token);return true}
}

module.exports={PayrollImportFileService,FIELDS,ALIASES,TEMPLATE_HEADERS,detectMapping,money,norm}
