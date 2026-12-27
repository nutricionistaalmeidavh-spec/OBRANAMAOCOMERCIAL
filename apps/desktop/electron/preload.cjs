const { contextBridge, ipcRenderer, webUtils } = require('electron')

const revisionConflictListeners = new Set()

function notifyRevisionConflict(details) {
  for (const listener of revisionConflictListeners) {
    try { listener(details) } catch {}
  }
}

async function call(channel, payload) {
  const response = await ipcRenderer.invoke(channel, payload)
  if (!response?.ok) {
    const error = new Error(response?.error?.message || 'Não foi possível concluir a operação.')
    error.details = response?.error?.details
    error.code = response?.error?.code
    error.status = response?.error?.status
    error.resourceType = response?.error?.resourceType
    error.resourceId = response?.error?.resourceId
    error.expectedRevision = response?.error?.expectedRevision
    error.currentRevision = response?.error?.currentRevision
    error.current = response?.error?.current
    if (response?.error?.code === 'revision_conflict') {
      notifyRevisionConflict({
        resourceType: error.resourceType,
        resourceId: error.resourceId,
        expectedRevision: error.expectedRevision,
        currentRevision: error.currentRevision,
        current: error.current
      })
    }
    throw error
  }
  return response.data
}
const entity = (table) => ({ list: (filters) => call('entity:list', { table, filters }), get: (id) => call('entity:get', { table, id }), save: (data) => call('entity:save', { table, data }), remove: (id, revision) => call('entity:remove', { table, id, revision }) })

contextBridge.exposeInMainWorld('fluxoDre', {
  app: { bootstrap: () => call('app:bootstrap'), retryDatabase: () => call('app:retry-database'), getLayout: () => call('app:get-layout'), setLayout: (layout) => call('app:set-layout', { layout }) }, product: { getEdition: () => call('product:get-edition'), setEdition: (edition) => call('product:set-edition', { edition }) }, demo: { seed: () => call('demo:seed') },
  storage: {
    state: () => call('storage:state'),
    configure: (input) => call('storage:configure', input),
    testConnection: () => call('storage:test-connection'),
    discoverServers: () => call('storage:discover-servers'),
    probeAddress: (address, operationalMode = 'lan-client') => call('storage:probe-address', { address, operationalMode }),
    connectAddress: (address, operationalMode = 'lan-client') => call('storage:connect-address', { address, operationalMode }),
    moduleState: (module) => call('storage:module-state', { module }),
    refreshModuleCapabilities: () => call('storage:refresh-module-capabilities'),
    migrationPreflight: (module) => call('storage:migration-preflight', { module }),
    migrationStatus: (module) => call('storage:migration-status', { module }),
    migrateModule: (module) => call('storage:migrate-module', { module }),
    rollbackModuleMigration: (module) => call('storage:rollback-module-migration', { module })
  },
  lan: {
    hostState: () => call('lan:host-state'),
    startHost: () => call('lan:host-start'),
    stopHost: () => call('lan:host-stop'),
    status: () => call('lan:status'),
    reconnect: () => call('lan:reconnect'),
    operationsStatus: () => call('lan:operations-status'),
    listBackups: () => call('lan:list-backups'),
    createBackup: (reason = 'manual') => call('lan:create-backup', { reason }),
    testBackup: (backupId) => call('lan:test-backup', { backupId }),
    preUpgradeBackup: () => call('lan:pre-upgrade-backup'),
    restoreBackup: (backupId) => call('lan:restore-backup', { backupId }),
    claimHost: (setupCode) => call('lan:claim-host', { setupCode }),
    pair: (code) => call('lan:pair', { code }),
    disconnect: () => call('lan:disconnect'),
    adminStatus: () => call('lan:admin-status'),
    createPairing: (memberId) => call('lan:create-pairing', { memberId }),
    listDevices: () => call('lan:list-devices'),
    setDeviceStatus: (deviceId, status) => call('lan:set-device-status', { deviceId, status }),
    refreshIdentity: () => call('lan:refresh-identity'),
    startAtLoginState: () => call('lan:start-at-login-state'),
    setStartAtLogin: (enabled) => call('lan:set-start-at-login', { enabled })
  },
  conflicts: {
    onRevisionConflict: (listener) => {
      revisionConflictListeners.add(listener)
      return () => revisionConflictListeners.delete(listener)
    }
  },
  empresas: entity('empresas'), clientes: entity('clientes'), fornecedores: entity('fornecedores'), obras: { ...entity('obras'), importSpreadsheets: () => call('works:import-spreadsheets'), overview: (obra_id) => call('works:overview', { obra_id }), timeline: (obra_id) => call('works:timeline', { obra_id }) }, etapas: entity('etapas_obra'), locais: { ...entity('locais_obra'), counts: (workId) => call('locais:counts', { obra_id: workId }), batch: (workId, spec, dryRun) => call('locais:batch', { obra_id: workId, spec, dryRun }), exportPdf: (workId, heat) => call('locais:export-pdf', { obra_id: workId, heat }) }, orcamentos: entity('itens_orcamentarios'), cronograma: entity('cronograma_etapas'), rdos: entity('rdos'), rdoEquipe: entity('rdo_equipe'), rdoEquipamentos: entity('rdo_equipamentos'), rdoOcorrencias: entity('rdo_ocorrencias'), rdoAnexos: entity('rdo_anexos'),
  medicoes: { ...entity('medicoes'), saveWithItems: (data) => call('measurements:save', data), anexos: entity('medicao_anexos'), itensMedidos: entity('medicao_itens'), importAttachment: (data) => call('files:import-measurement', data), mapa: entity('medicao_mapa_itens') }, contas: { ...entity('contas'), payment: (id, payment) => call('accounts:payment', { id, payment }), payments: (id) => call('accounts:payments', { id }), reversePayments: (id, input) => call('accounts:payments-reverse', { id, input }), settle: (input) => call('accounts:settle', input) },
  bancos: { list: (empresaId) => call('bank:list', { empresaId }), manualBalances: (payload) => call('bank:manual-balances', payload), recordBalance: (payload) => call('bank:record-balance', payload), save: (payload) => call('bank:save', payload), preview: (payload) => call('bank:preview', payload), confirm: (payload) => call('bank:confirm', payload), imports: (payload) => call('bank:imports', payload), transactions: (payload) => call('bank:transactions', payload), suggestions: (payload) => call('bank:suggestions', payload), reconcile: (payload) => call('bank:reconcile', payload), reverse: (payload) => call('bank:reverse', payload), reconciliations: (payload) => call('bank:reconciliations', payload), cashFlow: (payload) => call('bank:cash-flow', payload), works: (payload) => call('bank:works', payload), planned: (payload) => call('bank:planned', payload), assignPlan: (payload) => call('bank:assign-plan', payload), audit: (payload) => call('bank:audit', payload), periodStatus: (payload) => call('bank:period-status', payload), periodEvents: (payload) => call('bank:period-events', payload), closePeriod: (payload) => call('bank:period-close', payload), reopenPeriod: (payload) => call('bank:period-reopen', payload), simulateCash: (payload) => call('bank:simulate-cash', payload), cashReport: (payload) => call('bank:cash-report', payload), captureForecast: (payload) => call('bank:forecast-capture', payload), forecasts: (payload) => call('bank:forecasts', payload) },
  categorias: entity('categorias_financeiras'), cargos: entity('cargos'), funcionarios: { ...entity('funcionarios'), exportReport: (selection) => call('employees:export-report', selection), downloadAdmissionTemplate: () => call('employees:admission-template'), previewAdmissionBatch: (companyId) => call('employees:admission-preview', { companyId }), commitAdmissionBatch: (token) => call('employees:admission-commit', { token }) }, folhas: entity('folhas_pagamento'), lancamentosFolha: entity('folha_lancamentos'), pagamentosFuncionario: entity('pagamentos_funcionario'), beneficios: entity('beneficios'),
  epis: entity('epis'), funcionarioEpis: entity('funcionario_epis'), arquivos: entity('arquivos'), fontes: entity('fontes_documentais'), pastas: entity('pastas_vinculadas'),
  admission: { recognize: data => call('admission:recognize',data), choose: data => call('admission:choose',data), attach: data => call('admission:attach',data), discard: data => call('admission:discard',data), saveDraft: data => call('admission:draft-save',data), readDraft: data => call('admission:draft-read',data), clearDraft: data => call('admission:draft-clear',data) },
  documentos: { ...entity('documentos'), pendingFiles: () => call('documents:pending-files'), recoverBackup: () => call('documents:recover-backup'), generate: (data) => call('documents:generate', data), templates: () => call('documents:templates'), previewTemplate: data => call('documents:preview-template',data), saveTemplate: (data) => call('documents:save-template', data), chooseLocalTemplate: () => call('documents:choose-local-template'), setDefaultTemplate: (data) => call('documents:set-default-template', data), importForEmployee: (data) => call('files:import-employee', data), importForWork: (data) => call('files:import-work-document', data), uploadForWork: (data, file) => call('files:upload-work-document', { ...data, source: webUtils.getPathForFile(file) }), open: (path) => call('files:open', { path }), reveal: (path) => call('files:reveal', { path }), copyPath: (path) => call('files:copy-path', { path }), openFolder: () => call('files:open-folder'), chooseRoot: () => call('files:choose-root'), getRoot: () => call('files:get-root'), rootStatus: () => call('files:root-status'), retryRoot: () => call('files:retry-root'), delete: (data) => call('documents:delete', data) },
  explorador: {
    list: (rootId, relativePath = '') => call('explorer:list', { rootId, relativePath }),
    preview: (rootId, relativePath) => call('explorer:preview', { rootId, relativePath }),
    open: (rootId, relativePath = '') => call('explorer:open', { rootId, relativePath }),
    createFolder: (rootId, parentRelativePath, name) => call('explorer:create-folder', { rootId, parentRelativePath, name }),
    rename: (rootId, relativePath, newName) => call('explorer:rename', { rootId, relativePath, newName }),
    move: (rootId, relativePath, destinationRelativePath) => call('explorer:move', { rootId, relativePath, destinationRelativePath }),
    remove: (rootId, relativePath, recursive = false) => call('explorer:remove', { rootId, relativePath, recursive }),
    pickImport: (rootId, destinationRelativePath = '') => call('explorer:pick-import', { rootId, destinationRelativePath }),
    importFiles: (rootId, destinationRelativePath, sourcePaths) => call('explorer:import', { rootId, destinationRelativePath, sourcePaths }),
    pathForFile: (file) => webUtils.getPathForFile(file),
    context: (rootId, relativePath) => call('explorer:context', { rootId, relativePath }),
    index: (rootId) => call('explorer:index', { rootId }),
    moveToSigned: (rootId, relativePath) => call('explorer:move-to-signed', { rootId, relativePath })
  },
  webData: {
    state: () => call('web-data:state'),
    start: () => call('web-data:start'),
    run: () => call('web-data:run'),
    verify: () => call('web-data:verify'),
    setMode: (mode) => call('web-data:mode', { mode }),
    resolve: (id, choice) => call('web-data:resolve', { id, choice }),
    onStateChanged: (listener) => {
      const handler = (_event, state) => listener(state)
      ipcRenderer.on('web-data:state-changed', handler)
      return () => ipcRenderer.removeListener('web-data:state-changed', handler)
    }
  },
  scanner: {
    capabilities: () => call('scanner:capabilities'),
    start: (data) => call('scanner:start', data),
    addPage: (data) => call('scanner:add-page', data),
    redoPage: (data) => call('scanner:redo-page', data),
    discard: (data) => call('scanner:discard', data),
    saveSigned: (data) => call('scanner:save-signed', data)
  },
  planejamento: { overview: (obra_id) => call('planning:overview', { obra_id }) }, campo: { materials:(rdoId,update)=>call('field:rdo-materials',{rdoId,update}), saveRdo: (data) => call('field:save-rdo', data) }, tarefas: entity('tarefas_obra'), compras: { ...entity('solicitacoes_compra'), notas: {
    list: obra_id => call('received-notes:list', { obra_id }),
    get: id => call('received-notes:get', { id }),
    summary: obra_id => call('received-notes:summary', { obra_id }),
    report: filters => call('received-notes:report', filters),
    costs: filters => call('received-notes:costs', filters),
    unclassified: filters => call('received-notes:unclassified', filters),
    classify: data => call('received-notes:classify', data),
    update: (id, payload) => call('received-notes:update', { id, payload }),
    history: id => call('received-notes:history', { id }),
    create: data => call('received-notes:create', data),
    attach: (id, documento_id) => call('received-notes:attach', { id, documento_id })
  }, cotacoes: entity('cotacoes_compra'), pedidos: entity('pedidos_compra'), itens: entity('pedido_compra_itens'), recebimentos: entity('recebimentos_materiais'), estoque: entity('movimentacoes_estoque'), reclassificationPreview:payload=>call('procurement:reclassification-preview',payload),reclassificationConfirm:payload=>call('procurement:reclassification-confirm',payload),stockRevision:filters=>call('procurement:stock-revision',filters),nfeCommit:payload=>call('procurement:nfe-commit',payload),nfeDetails:payload=>call('procurement:nfe-details',payload),nfeReceive:payload=>call('procurement:nfe-receive',payload),nfeReverse:payload=>call('procurement:nfe-reverse',payload),nfeRecognize:payload=>call('procurement:nfe-recognize',payload),catalogPage:filters=>call('procurement:catalog-page',filters),catalogAliases:filters=>call('procurement:catalog-aliases',filters),catalogSave:payload=>call('procurement:catalog-save',payload),catalogConfirm:payload=>call('procurement:catalog-confirm',payload),onStockChanged:listener=>{const handler=(_event,payload)=>listener(payload);ipcRenderer.on('procurement:stock-changed',handler);return ()=>ipcRenderer.removeListener('procurement:stock-changed',handler)},stockPage: filters => call('procurement:stock-page',filters), stockExport: payload => call('procurement:stock-export',payload), summary: (obra_id) => call('procurement:summary', { obra_id }), createOrder: (data) => call('procurement:create-order', data), receiveMaterial: (data) => call('procurement:receive-material', data), receiveMany: (data) => call('procurement:receive-many', data), moveStock: (data) => call('procurement:move-stock', data) }, contratos: { ...entity('contratos_obra'), aditivos: entity('contrato_aditivos'), create: (data) => call('contracts:create', data), addendum: (data) => call('contracts:addendum', data) }, frentes: entity('frentes_obra'), subfrentes: entity('subfrentes_obra'), checklistFrente: entity('checklist_frente_itens'),
  folha: { overview: (data) => call('payroll:overview', data), exportOverview: (data) => call('payroll:export-overview', data), employee: (data) => call('payroll:employee', data), generate: (data) => call('payroll:generate', data), saveVariable: (data) => call('payroll:save-variable', data), removeVariable: (id) => call('payroll:remove-variable', { id }), confirm: (data) => call('payroll:confirm', data), pending: (competencia) => call('payroll:pending', { competencia }) },
  operationalSheet: { commit: (data) => call('operational-sheet:commit', data), exportFile: (data) => call('operational-sheet:export', data), loadNoteItems: () => call('operational-sheet:load-note-items'), p1Commit: data => call('operational-sheet:p1-commit', data), p1Measurements: data => call('operational-sheet:p1-measurements', data), p1TimeMatrix: data => call('operational-sheet:p1-time-matrix', data), p1TimeCommit: data => call('operational-sheet:p1-time-commit', data) },
  importacaoFolha: { choose: () => call('payroll-import:choose'), filePreview: (token, options) => call('payroll-import:file-preview', { token, options }), template: () => call('payroll-import:template'), release: (token) => call('payroll-import:release', { token }), preview: (data) => call('payroll-import:preview', data), commit: (data) => call('payroll-import:commit', data), history: (limit=12) => call('payroll-import:history', { limit }), undo: (id) => call('payroll-import:undo', { id }) },
  ponto: { receiptPolicy: () => call('time:receipt-policy'), saveReceiptPolicy: (data) => call('time:save-receipt-policy', data), get: (data) => call('time:get', data), autoFill: (data) => call('time:auto-fill', data), save: (data) => call('time:save', data), generate: (data) => call('time:generate', data), generateAll: (data) => call('time:generate-all', data) },
  catalogo: { list: () => call('catalog:list'), saveCargo: (data) => call('catalog:save-cargo', data), saveCompensationPolicy: (data) => call('catalog:save-compensation-policy', data), saveBenefit: (data) => call('catalog:save-benefit', data), saveLink: (data) => call('catalog:save-link', data), deactivate: (type,id) => call('catalog:deactivate', { type,id }) },
  importacoes: { ...entity('importacoes'), preview: () => call('imports:preview'), commit: (token) => call('imports:commit', { token }) },
  importadorUniversal: {
    choose: () => call('universal-import:choose'),
    dropped: (file) => {
      const filePath = webUtils.getPathForFile(file)
      if (!filePath) throw new Error('Selecione um arquivo local válido.')
      return call('universal-import:dropped', { filePath })
    },
    template: (area) => call('universal-import:template', { area }),
    exportIssues: (token, options) => call('universal-import:export-issues', { token, options }),
    saveMapping: (options) => call('universal-import:save-mapping', options),
    preview: (token, options) => call('universal-import:preview', { token, options }),
    commit: (token, options) => call('universal-import:commit', { token, options })
  },
  relatorios: { dashboard: (filters) => call('dashboard:get', filters), dre: (filters) => call('dre:get', filters) },
  accounts: { list: () => call('accounts:list'), add: (email) => call('accounts:add', { email }), switch: (id) => call('accounts:switch', { id }) },
  online: {
    passwordAuth: (input) => call('online:password-auth', input),
    passwordSetup: (input) => call('online:password-setup', input),
    syncState: () => call('online:sync-state'),
    onSyncStateChanged: (listener) => {
      const handler = (_event, state) => listener(state)
      ipcRenderer.on('online:sync-state-changed', handler)
      return () => ipcRenderer.removeListener('online:sync-state-changed', handler)
    },
    configureSync: (scope) => call('online:sync-configure', scope),
    linkFieldRdo: (date, workId) => call('online:sync-link-field-rdo', { date, workId }),
    syncProjects: () => call('online:sync-projects'),
    fieldInbox: () => call('online:field-inbox-list'),
    obra360Progress: (workId) => call('online:obra360-progress-list', { workId }),
    saveObra360Progress: (input) => call('online:obra360-progress-save', input),
    obra360History: (input) => call('online:obra360-history', input),
    applyFieldInbox: (id, funcionarioId, overwrite) => call('online:field-inbox-apply', { id, funcionarioId, overwrite }),
    dismissFieldInbox: (id) => call('online:field-inbox-dismiss', { id }),
    separateSync: () => call('online:sync-separate'),
    addSyncProject: (workId, remoteProjectId) => call('online:sync-add-project', { workId, remoteProjectId }),
    syncNow: () => call('online:sync-now'),
    resolveLocalConflict: (id, resolution) => call('online:sync-resolve-local', { id, resolution }),
    state: () => call('online:state'),
    setBaseUrl: (baseUrl) => call('online:set-base-url', { baseUrl }),
    start: (activationCode) => call('online:start', { activationCode }),
    status: () => call('online:status'),
    completeStorage: (address = '') => call('online:complete-storage', { address }),
    localTransferPreview: () => call('online:local-transfer-preview'),
    transferToLocal: (input) => call('online:local-transfer', input),
    session: () => call('online:session'),
    premiumRead: input => call('online:premium-read', input),
    premiumOperation: input => call('online:premium-operation', input),
    setStorageTopology: (input) => call('online:set-storage-topology', input),
    membersList: (projectId) => call('online:members-list', { projectId }),
    membersCompany: () => call('online:members-company'),
    memberWorks: (input) => call('online:member-works', input),
    memberSave: (input) => call('online:member-save', input),
    memberStatus: (memberId, status, projectId) => call('online:member-status', { memberId, status, projectId }),
    companyDevices: () => call('online:company-devices'),
    revokeCompanyDevice: (deviceId) => call('online:revoke-company-device', { deviceId }),
    disconnect: () => call('online:disconnect'),
    syncPull: (sinceRevision) => call('online:sync-pull', { sinceRevision }),
    syncPush: (changes) => call('online:sync-push', { changes }),
    publishMobileSummary: (summary) => call('online:mobile-summary', { summary }),
    financeRead: (view) => call('online:finance-read', { view }),
    financeWrite: (action, input) => call('online:finance-write', { action, input }),
    publishFinanceReference: (obligations) => call('online:finance-reference', { obligations }),
    aiAnalyze: (input) => call('online:ai-analyze', input),
    conflicts: () => call('online:conflicts'),
    resolveConflict: (conflictId, resolution) => call('online:resolve-conflict', { conflictId, resolution })
  },
  updater: {
    state: () => call('updater:state'),
    check: () => call('updater:check'),
    download: () => call('updater:download'),
    install: () => call('updater:install'),
    onStateChanged: (listener) => {
      const handler = (_event, state) => listener(state)
      ipcRenderer.on('updater:state-changed', handler)
      return () => ipcRenderer.removeListener('updater:state-changed', handler)
    }
  },
  backup: { create: () => call('backup:create'), restore: () => call('backup:restore'), openDataFolder: () => call('backup:open-data-folder') }
})
