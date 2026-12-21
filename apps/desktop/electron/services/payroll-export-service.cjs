const fs = require('node:fs')
const path = require('node:path')
const ExcelJS = require('exceljs')
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib')
const { PAYROLL_OVERVIEW_COLUMNS } = require('./domain-core.cjs')

const { createPayrollExportCore } = require('./payroll-export-core.mjs')
const layout = createPayrollExportCore({ ExcelJS, PDFDocument, StandardFonts, rgb, columns: PAYROLL_OVERVIEW_COLUMNS })
const { overviewValue, filterLine, safeBaseName } = layout
const cents = (value) => Number(value || 0)

class PayrollExportService {
  constructor({ payroll, dialog }) {
    if (!payroll?.overview) throw new Error('Fonte da folha indisponível para exportação.')
    if (!dialog?.showSaveDialog) throw new Error('Diálogo de exportação indisponível.')
    this.payroll = payroll
    this.dialog = dialog
  }

  async data(payload = {}) {
    const overview = await this.payroll.overview({
      competencia:payload.competencia,
      empresa_id:payload.empresa_id || null,
      obra_id:payload.obra_id || null
    })
    if (!overview) throw new Error('Não foi possível carregar a visão geral da folha.')
    return overview
  }

  defaultName(payload, extension) {
    return `visao-geral-folha-${safeBaseName(payload.competencia || 'competencia')}.${extension}`
  }

  async choosePath(payload, extension) {
    const result = await this.dialog.showSaveDialog({
      title: extension === 'xlsx' ? 'Exportar visão geral para Excel' : 'Exportar visão geral para PDF',
      defaultPath: this.defaultName(payload, extension),
      filters: extension === 'xlsx'
        ? [{ name:'Planilha Excel', extensions:['xlsx'] }]
        : [{ name:'Documento PDF', extensions:['pdf'] }]
    })
    if (result.canceled || !result.filePath) return null
    return result.filePath.toLowerCase().endsWith(`.${extension}`) ? result.filePath : `${result.filePath}.${extension}`
  }

  async export(payload = {}) {
    const format = String(payload.format || '').toLowerCase()
    if (!['xlsx','pdf'].includes(format)) throw new Error('Formato de exportação inválido.')
    const overview = await this.data(payload)
    if (format === 'xlsx') return this.exportExcel(payload, overview)
    return this.exportPdf(payload, overview)
  }

  async exportExcel(payload, overview) {
    const filePath = await this.choosePath(payload, 'xlsx')
    if (!filePath) return { canceled:true, format:'xlsx' }

    fs.writeFileSync(filePath, await layout.excel(payload, overview))

    return {
      canceled:false, format:'xlsx', path:filePath,
      employees:(overview.employees||[]).length,
      expenses:(overview.company_expenses||[]).length,
      total_centavos:cents(overview.totals?.custo_competencia_centavos)
    }
  }

  async exportPdf(payload, overview) {
    const filePath = await this.choosePath(payload, 'pdf')
    if (!filePath) return { canceled:true, format:'pdf' }

    fs.writeFileSync(filePath, await layout.pdf(payload, overview))
    return {
      canceled:false, format:'pdf', path:filePath,
      employees:(overview.employees||[]).length,
      expenses:(overview.company_expenses||[]).length,
      total_centavos:cents(overview.totals?.custo_competencia_centavos)
    }
  }
}

module.exports={ PayrollExportService, overviewValue, filterLine }
