const CORE_REMOTE_TABLES = new Set(['empresas', 'clientes', 'obras'])
const OPERATION_REMOTE_TABLES = new Set(['locais_obra', 'frentes_obra', 'subfrentes_obra', 'checklist_frente_itens', 'tarefas_obra', 'rdos', 'rdo_equipe', 'rdo_equipamentos', 'rdo_ocorrencias', 'rdo_anexos'])
const PLANNING_REMOTE_TABLES = new Set(['etapas_obra', 'cronograma_etapas', 'itens_orcamentarios', 'medicoes', 'medicao_itens', 'medicao_mapa_itens'])
const FINANCE_REMOTE_TABLES = new Set(['materiais_estoque','material_fornecedor_equivalencias','fornecedores', 'categorias_financeiras', 'contas', 'pagamentos_conta', 'solicitacoes_compra', 'cotacoes_compra', 'pedidos_compra', 'pedido_compra_itens', 'recebimentos_materiais', 'movimentacoes_estoque', 'contratos_obra', 'contrato_aditivos','notas_recebidas','nota_recebida_itens'])
const DOCUMENT_REMOTE_TABLES = new Set(['fontes_documentais','arquivos','documentos','medicao_anexos','contrato_anexos','pedido_compra_anexos','documentos_editaveis','modelos_documento_rh','empresa_documentos_admissionais'])
const RH_REMOTE_TABLES = new Set([
  'funcionarios', 'funcionario_obras', 'cargos', 'beneficios', 'cargo_beneficios', 'funcionario_beneficios',
  'folhas_pagamento', 'folha_lancamentos', 'pagamentos_funcionario', 'pontos_mensais', 'ponto_marcacoes',
  'epis', 'funcionario_epis', 'cargo_epi_kits'
])
const REMOTE_TABLES = new Set([...CORE_REMOTE_TABLES, ...OPERATION_REMOTE_TABLES, ...PLANNING_REMOTE_TABLES, ...FINANCE_REMOTE_TABLES, ...RH_REMOTE_TABLES, ...DOCUMENT_REMOTE_TABLES])

export class LanContractClient {
  assertTable(table) {
    if (!REMOTE_TABLES.has(table)) throw new Error('Entidade ainda não disponível no servidor da empresa.')
  }

  request(){throw new Error('Transporte operacional não configurado.')}
  requestBytes(){throw new Error('Transporte de arquivos não configurado.')}
  async uploadDocument(payload) {
    return this.request('POST', '/api/v1/documents/upload', { body: payload })
  }
  async pendingDocumentFiles() {
    return this.request('GET', '/api/v1/documents/pending-files')
  }
  async recoverDocumentFile(id, contentBase64) {
    return this.request('POST', `/api/v1/files/${Number(id)}/recover`, { body:{contentBase64} })
  }

  async downloadFile(id) {
    return this.requestBytes('GET', `/api/v1/files/${Number(id)}/content`)
  }

  async deleteDocument(id, { deletePhysical = false } = {}) {
    return this.request('DELETE', `/api/v1/documents/${Number(id)}`, { query:{ delete_physical:deletePhysical ? 1 : 0 } })
  }

  async syncSourceCapabilities() {
    return this.request('GET', '/api/v1/sync-source/capabilities')
  }

  async migrationStart(input) {
    return this.request('POST', '/api/v1/migrations/start', { body: input })
  }

  async migrationRecord(migrationId, record) {
    return this.request('POST', `/api/v1/migrations/${encodeURIComponent(String(migrationId))}/record`, { body: record })
  }

  async migrationStatus(migrationId) {
    return this.request('GET', `/api/v1/migrations/${encodeURIComponent(String(migrationId))}/status`)
  }

  async migrationValidate(migrationId) {
    return this.request('POST', `/api/v1/migrations/${encodeURIComponent(String(migrationId))}/validate`)
  }

  async migrationCommit(migrationId) {
    return this.request('POST', `/api/v1/migrations/${encodeURIComponent(String(migrationId))}/commit`)
  }

  async migrationRollback(migrationId) {
    return this.request('POST', `/api/v1/migrations/${encodeURIComponent(String(migrationId))}/rollback`)
  }

  async saveDailyReport(payload) {
    return this.request('POST', '/api/v1/field/rdo', { body: payload })
  }

  async planningOverview(obraId) {
    return this.request('GET', '/api/v1/planning/overview', { query: { obra_id: Number(obraId) } })
  }

  async saveMeasurement(payload) {
    return this.request('POST', '/api/v1/measurements/save', { body: payload })
  }

  async receivedNotesList(obraId) {
    return this.request('GET','/api/v1/received-notes',{query:{obra_id:Number(obraId)}})
  }
  async receivedNotesGet(id) {
    return this.request('GET','/api/v1/received-notes/'+Number(id))
  }
  async receivedNotesSummary(obraId) {
    return this.request('GET','/api/v1/received-notes/summary',{query:{obra_id:Number(obraId)}})
  }
  async receivedNotesReport(filters) {
    return this.request('GET','/api/v1/received-notes/report',{query:filters})
  }
  async workCosts(filters) {
    return this.request('GET','/api/v1/received-notes/costs',{query:filters})
  }
  async unclassifiedAccounts(filters) {
    return this.request('GET','/api/v1/received-notes/unclassified',{query:filters})
  }
  async classifyAccounts(payload) {
    return this.request('POST','/api/v1/received-notes/classify',{body:payload})
  }
  async receivedNotesUpdate(id,payload) {
    return this.request('PUT','/api/v1/received-notes/'+Number(id),{body:payload})
  }
  async receivedNotesHistory(id) {
    return this.request('GET','/api/v1/received-notes/'+Number(id)+'/history')
  }
  async receivedNotesCreate(payload) {
    return this.request('POST','/api/v1/received-notes',{body:payload})
  }
  async receivedNotesAttach(id,documentId) {
    return this.request('POST','/api/v1/received-notes/'+Number(id)+'/attach',{body:{documento_id:Number(documentId)}})
  }

  async reclassificationPreview(payload){return this.request('POST','/api/v1/procurement/material-reclassification/preview',{body:payload})}
  async reclassificationConfirm(payload){return this.request('POST','/api/v1/procurement/material-reclassification/confirm',{body:payload})}
  async procurementStockRevision(filters){return this.request('GET','/api/v1/procurement/stock-revision',{query:filters})}
  async nfeCommit(payload){return this.request('POST','/api/v1/procurement/nfe-commit',{body:payload})}
  async nfeDetails(payload){return this.request('POST','/api/v1/procurement/nfe-details',{body:payload})}
  async nfeReceive(payload){return this.request('POST','/api/v1/procurement/nfe-receive',{body:payload})}
  async nfeReverse(payload){return this.request('POST','/api/v1/procurement/nfe-reverse',{body:payload})}
  async nfeRecognize(payload){return this.request('POST','/api/v1/procurement/nfe-recognize',{body:payload})}
  async catalogPage(filters){return this.request('GET','/api/v1/procurement/materials',{query:filters})}
  async catalogAliases(filters){return this.request('GET','/api/v1/procurement/material-aliases',{query:filters})}
  async catalogSave(payload){return this.request('POST','/api/v1/procurement/materials',{body:payload})}
  async catalogConfirm(payload){return this.request('POST','/api/v1/procurement/material-aliases',{body:payload})}
  async procurementStockExport(filters){return this.request('GET','/api/v1/procurement/stock-export',{query:filters})}
  async procurementStockPage(filters) { return this.request('GET','/api/v1/procurement/stock-page',{query:filters}) }

  async procurementSummary(obraId) {
    return this.request('GET', '/api/v1/procurement/summary', { query: { obra_id: Number(obraId) } })
  }

  async procurementCreateOrder(payload) {
    return this.request('POST', '/api/v1/procurement/order', { body: payload })
  }

  async procurementReceiveMaterial(payload) {
    return this.request('POST', '/api/v1/procurement/receive', { body: payload })
  }

  async procurementMoveStock(payload) {
    return this.request('POST', '/api/v1/procurement/stock', { body: payload })
  }

  async contractCreate(payload) {
    return this.request('POST', '/api/v1/contracts/create', { body: payload })
  }

  async contractAddendum(payload) {
    return this.request('POST', '/api/v1/contracts/addendum', { body: payload })
  }

  async accountPayment(id, payment, requestId) {
    return this.request('POST', `/api/v1/finance/accounts/${Number(id)}/payment`, { body: { requestId, payment } })
  }

  async accountPayments(id) { return this.request('GET', `/api/v1/finance/accounts/${Number(id)}/payments`) }
  async reversePayments(id, input, requestId) {
    return this.request('POST', `/api/v1/finance/accounts/${Number(id)}/payments/reverse`, { body: { requestId, baixas: input?.baixas, motivo: input?.motivo } })
  }
  async settleAccounts(input, requestId) {
    return this.request('POST', '/api/v1/finance/accounts/settle', { body: { ...input, requestId } })
  }

  async bankList(payload) { return this.request('GET', '/api/v1/finance/bank-accounts', { query: payload }) }
  async bankManualBalances(payload) { return this.request('GET', '/api/v1/finance/bank-balances', { query: payload }) }
  async bankRecordBalance(payload) { return this.request('POST', '/api/v1/finance/bank-balances', { body: payload }) }
  async bankSave(payload) {
    return payload?.id
      ? this.request('PATCH', '/api/v1/finance/bank-accounts/' + Number(payload.id), { body: payload })
      : this.request('POST', '/api/v1/finance/bank-accounts', { body: payload })
  }
  async bankPreview(payload) { return this.request('POST', '/api/v1/finance/bank-imports/preview', { body: payload }) }
  async bankConfirm(payload) { return this.request('POST', '/api/v1/finance/bank-imports/confirm', { body: payload }) }
  async bankImports(payload) { return this.request('GET', '/api/v1/finance/bank-imports', { query: payload }) }
  async bankTransactions(payload) { return this.request('GET', '/api/v1/finance/bank-transactions', { query: payload }) }

  async bankSuggestions(payload) { return this.request('GET', '/api/v1/finance/bank-reconciliation/suggestions', { query: payload }) }
  async bankReconcile(payload) { return this.request('POST', '/api/v1/finance/bank-reconciliation/confirm', { body: payload }) }
  async bankReverse(payload) { return this.request('POST', '/api/v1/finance/bank-reconciliation/reverse', { body: payload }) }
  async bankReconciliations(payload) { return this.request('GET', '/api/v1/finance/bank-reconciliation', { query: payload }) }
  async bankCashFlow(payload) { return this.request('GET', '/api/v1/finance/cash-flow', { query: payload }) }

  async bankWorks(payload) { return this.request('GET', '/api/v1/finance/works', { query: payload }) }
  async bankPlannedAccounts(payload) { return this.request('GET', '/api/v1/finance/planned-banks', { query: payload }) }
  async bankPlanAssignment(payload) { return this.request('POST', '/api/v1/finance/planned-banks', { body: payload }) }

  async bankAudit(payload) { return this.request('GET', '/api/v1/finance/bank-period/audit', {query:payload}) }
  async bankPeriodStatus(payload) { return this.request('GET', '/api/v1/finance/bank-period/status', {query:payload}) }
  async bankPeriodEvents(payload) { return this.request('GET', '/api/v1/finance/bank-period/events', {query:payload}) }
  async bankPeriodClose(payload) { return this.request('POST', '/api/v1/finance/bank-period/close', {body:payload}) }
  async bankPeriodReopen(payload) { return this.request('POST', '/api/v1/finance/bank-period/reopen', {body:payload}) }
  async bankSimulateCash(payload) { return this.request('POST', '/api/v1/finance/cash-simulate', {body:payload}) }
  async bankCashReport(payload) { return this.request('GET', '/api/v1/finance/cash-report', {query:payload}) }
  async bankCaptureForecast(payload) { return this.request('POST', '/api/v1/finance/forecast-snapshots', {body:payload}) }
  async bankListForecasts(payload) { return this.request('GET', '/api/v1/finance/forecast-snapshots', {query:payload}) }

  async financeDre(filters = {}) {
    return this.request('GET', '/api/v1/finance/dre', { query: filters })
  }

  async financeDashboard(filters = {}) {
    return this.request('GET', '/api/v1/finance/dashboard', { query: filters })
  }

  async saveCompensationPolicy(payload) {
    return this.request('POST', '/api/v1/rh/catalog/compensation-policy', { body: payload })
  }

  async payrollImportPreview(payload) {
    return this.request('POST', '/api/v1/rh/payroll/import/preview', { body: payload })
  }

  async payrollImportCommit(payload) {
    return this.request('POST', '/api/v1/rh/payroll/import/commit', { body: payload })
  }

  async payrollImportHistory(limit = 12) {
    return this.request('GET', '/api/v1/rh/payroll/import/history', { query: { limit } })
  }

  async payrollImportUndo(importacaoId) {
    return this.request('POST', '/api/v1/rh/payroll/import/undo', { body: { importacao_id: Number(importacaoId) } })
  }

  async payrollOverview(payload) {
    return this.request('POST', '/api/v1/rh/payroll/overview', { body: payload })
  }

  async payrollEmployee(payload) {
    return this.request('POST', '/api/v1/rh/payroll/employee', { body: payload })
  }

  async payrollGenerate(payload) {
    return this.request('POST', '/api/v1/rh/payroll/generate', { body: payload })
  }

  async payrollSaveVariable(payload) {
    return this.request('POST', '/api/v1/rh/payroll/save-variable', { body: payload })
  }

  async payrollRemoveVariable(id) {
    return this.request('POST', '/api/v1/rh/payroll/remove-variable', { body: { id: Number(id) } })
  }

  async payrollConfirmReceiptCredits(payload) {
    return this.request('POST', '/api/v1/rh/payroll/confirm-receipt-credits', { body: payload })
  }

  async payrollConfirm(payload) {
    return this.request('POST', '/api/v1/rh/payroll/confirm', { body: payload })
  }

  async payrollPending(competencia) {
    return this.request('POST', '/api/v1/rh/payroll/pending', { body: { competencia } })
  }

  async timeGet(payload) {
    return this.request('POST', '/api/v1/rh/time/get', { body: payload })
  }

  async timeAutoFill(payload) {
    return this.request('POST', '/api/v1/rh/time/auto-fill', { body: payload })
  }

  async timeSave(payload) {
    return this.request('POST', '/api/v1/rh/time/save', { body: payload })
  }

  async timeDocumentContext(payload) {
    return this.request('POST', '/api/v1/rh/time/document-context', { body: payload })
  }

  async list(table, filters = {}) {
    this.assertTable(table)
    return this.request('GET', `/api/v1/${table}`, { query: filters })
  }

  async get(table, id) {
    this.assertTable(table)
    return this.request('GET', `/api/v1/${table}/${Number(id)}`)
  }

  async save(table, data) {
    this.assertTable(table)
    const id = data?.id ? Number(data.id) : null
    const body = { ...(data || {}) }
    delete body.id
    if (!id) {
      delete body.revision
      return this.request('POST', `/api/v1/${table}`, { body })
    }
    const expectedRevision = data?.revision
    delete body.revision
    return this.request('PUT', `/api/v1/${table}/${id}`, { body: { expectedRevision, data: body } })
  }

  async remove(table, id, expectedRevision) {
    this.assertTable(table)
    await this.request('DELETE', `/api/v1/${table}/${Number(id)}`, { query: { expectedRevision } })
    return true
  }
}
export {REMOTE_TABLES, CORE_REMOTE_TABLES, OPERATION_REMOTE_TABLES, PLANNING_REMOTE_TABLES, FINANCE_REMOTE_TABLES, RH_REMOTE_TABLES, DOCUMENT_REMOTE_TABLES}
