const fs = require('node:fs/promises')
const path = require('node:path')
const ExcelJS = require('exceljs')
const JSZip = require('jszip')
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib')
const { z } = require('zod')

const {createEmployeeReportCore}=require('./employee-report-core.mjs')
const {fields,formats,buildReport,render}=createEmployeeReportCore({ExcelJS,JSZip,PDFDocument,StandardFonts,rgb})
const request = z.object({
  ids: z.array(z.number().int().positive()).nonempty(),
  empresaId: z.number().int().positive().nullable(),
  campos: z.array(z.enum(Object.keys(fields))).nonempty(),
  formato: z.enum(Object.keys(formats)),
  competencia: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
})
async function exportEmployeeReport({ dataAccess, dialog, window }, payload) {
  const parsed = request.safeParse(payload)
  if (!parsed.success) throw new Error('Confira os funcionários, campos, competência e formato do relatório.')
  const { formato, competencia } = parsed.data
  const report = await buildReport(dataAccess, parsed.data)
  const result = await dialog.showSaveDialog(window, {
    title: 'Salvar relatório de funcionários',
    defaultPath: `funcionarios-${competencia}.${formato}`,
    filters: [{ name: formats[formato], extensions: [formato] }]
  })
  if (result.canceled || !result.filePath) return null
  if (path.extname(result.filePath).toLowerCase() !== '.' + formato) {
    throw new Error(`Use a extensão .${formato} para salvar neste formato.`)
  }
  await fs.writeFile(result.filePath, await render[formato](report))
  return path.basename(result.filePath)
}

module.exports = { exportEmployeeReport }
