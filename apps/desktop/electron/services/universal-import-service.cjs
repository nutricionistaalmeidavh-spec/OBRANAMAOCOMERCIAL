const { validateStockMovement } = require('./domain-core.cjs')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { dialog } = require('electron')
const { assertSpreadsheetInput } = require('./spreadsheet-guard.cjs')
const { readWorkbook, sheetRows, rowsAsObjects, parseExcelDate } = require('./spreadsheet-reader.cjs')

const {AREAS}=require('./universal-import-areas.mjs')

const {createUniversalImportCore}=require('./universal-import-core.mjs')
const {UniversalImportCore,mapping,detect,norm,money,parseQuantity,date,required}=createUniversalImportCore({validateStockMovement,sheetRows,rowsAsObjects,parseExcelDate})
class UniversalImportService extends UniversalImportCore {
  async preview(token,options){return this.previewSync(token,options)}
  async commit(token,options){return this.commitSync(token,options)}
  async saveTemplate(area = 'financeiro') {
    if (!AREAS[area]) throw new Error('Área de importação inválida.')
    const picked = await dialog.showSaveDialog({
      title: 'Salvar modelo para importação — Obra na Mão',
      defaultPath: `Modelo-Obra-na-Mao-${area}.xlsx`,
      filters: [{ name: 'Planilha Excel', extensions: ['xlsx'] }]
    })
    if (picked.canceled || !picked.filePath) return null
    const ExcelJS = require('exceljs')
    const workbook = new ExcelJS.Workbook()
    const tab = workbook.addWorksheet(AREAS[area].label, { views: [{ state: 'frozen', ySplit: 1 }] })
    const fields = AREAS[area].fields
    const mandatory = new Set(required(area))
    tab.addRow(fields)
    const header = tab.getRow(1)
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    header.height = 28
    header.eachCell((cell, index) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: mandatory.has(fields[index - 1]) ? 'FF116F6A' : 'FF17354C' } }
      cell.alignment = { vertical: 'middle' }
    })
    tab.columns = fields.map(field => ({ key: field, width: Math.max(17, Math.min(30, field.length + 7)) }))
    const guide = workbook.addWorksheet('INSTRUCOES')
    ;[
      ['Obra na Mão — modelo de importação'],
      [`Área: ${AREAS[area].label}`],
      ['Preencha uma linha por registro e mantenha a primeira linha da aba de dados.'],
      ['Cabeçalhos verdes identificam campos obrigatórios.'],
      ['Datas: DD/MM/AAAA. Valores: apenas números, sem R$.'],
      ['Abra Importar planilha > Importador universal; escolha a empresa e confira a prévia antes de confirmar.'],
      ['Dados só serão gravados após confirmação da prévia.']
    ].forEach(row => guide.addRow(row))
    guide.getColumn(1).width = 110
    await workbook.xlsx.writeFile(picked.filePath)
    return { path: picked.filePath, area }
  }

  async exportIssues(token, options) {
    const report = await this.preview(token, { ...options, allIssues: true })
    const problems = (report.issues || [])
    if (!report.invalid && !report.missing.length && !report.alreadyImported) throw new Error('Nenhuma divergência encontrada para exportar.')
    const picked = await dialog.showSaveDialog({
      title: 'Salvar relatório de erros da importação',
      defaultPath: 'Erros-importacao-Obra-na-Mao.csv',
      filters: [{ name: 'Arquivo CSV', extensions: ['csv'] }]
    })
    if (picked.canceled || !picked.filePath) return null
    const cell = (raw) => {
      let str = String(raw ?? '')
      if (/^[\s]*[=+@\-]/.test(str)) str = "'" + str // protege Excel contra CSV formula injection
      return '"' + str.replace(/"/g, '""') + '"'
    }
    const entries = [
      ['Aba', 'Linha', 'Problema'],
      ...report.missing.map(field => [options.sheet, 'Cabeçalho', `Campo obrigatório sem coluna: ${field}`]),
      ...(report.alreadyImported ? [[options.sheet, 'Arquivo', 'Esta aba deste arquivo já foi importada anteriormente.']] : []),
      ...problems.map(item => [options.sheet, String(item.line), item.errors.join('; ')])
    ]
    const csv = '\uFEFF' + entries.map(row => row.map(cell).join(';')).join('\r\n') + '\r\n'
    await fs.promises.writeFile(picked.filePath, csv, 'utf8')
    return { path: picked.filePath, count: entries.length - 1 }
  }

  async choose() {
    const picked = await dialog.showOpenDialog({ title: 'Selecionar planilha ou CSV', properties: ['openFile'], filters: [{ name: 'Planilhas', extensions: ['xlsx','xlsm','csv'] }] })
    if (picked.canceled) return null
    return this.analyze(picked.filePaths[0])
  }

  async analyze(filePath) {
    assertSpreadsheetInput(filePath)
    const workbook = await readWorkbook(filePath)
    const token = crypto.randomUUID()
    // ExcelJS exposes worksheets (not SheetNames, which belongs to a different library).
    const sheets = workbook.worksheets.flatMap((worksheet) => {
      const rows = sheetRows(worksheet)
      const candidates = rows.slice(0, 20).map((row, index) => ({
        index,
        score: Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== '')
          ? Object.values(detect(row)).reduce((sum, item) => sum + item, 0)
          : -1
      })).filter((item) => item.score >= 0)
      if (!candidates.length) return [] // Ignore empty tabs, including formatted-only tabs.
      const headerIndex = candidates.reduce((best, item) => item.score > best.score ? item : best, { index: 0, score: -1 }).index
      const headers = (rows[headerIndex] || []).map((item, index) => String(item || ('Coluna ' + (index + 1))).trim())
      const scores = detect(headers)
      const area = Object.entries(scores).sort((a, b) => b[1] - a[1])[0]?.[0] || ''
      const dataRows = rows.slice(headerIndex + 1).filter((row) =>
        Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== '')
      ).length
      return [{ name: worksheet.name, headers, headerIndex, rows: dataRows, scores, area }]
    })
    if (!sheets.length) {
      throw new Error('A planilha não contém nenhuma aba com cabeçalhos preenchidos. Confira o arquivo e tente novamente.')
    }
    const hash = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
    this.pending.set(token, { filePath, hash, workbook, sheets })
    return { token, file: path.basename(filePath), hash, sheets: sheets.map(({ name, headers, headerIndex, rows, scores, area }) => ({ name, headers, headerIndex, rows, scores, area })) }
  }

}

module.exports = { UniversalImportService, AREAS, mapping, detect, norm, money, parseQuantity, date }
