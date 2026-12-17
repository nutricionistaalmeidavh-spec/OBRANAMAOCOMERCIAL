/// <reference types="vite/client" />
type EntityApi = { list(filters?: Record<string, unknown>): Promise<any[]>; get(id: number): Promise<any>; save(data: Record<string, unknown>): Promise<any>; remove(id: number, revision?: number): Promise<boolean> }
type RevisionConflictDetails = { resourceType:string|null; resourceId:string|null; expectedRevision:number; currentRevision:number; current:any }
type EmployeeBatchRow = { line: number; name: string; errors: string[] }
type EmployeeBatchPreview = { token: string; filename: string; rows: EmployeeBatchRow[] }
type EmployeeBatchResult = { created: number; rows: EmployeeBatchRow[] }
type EmployeeReportField = 'empresa'|'cnpj'|'nome'|'cpf'|'data_nascimento'|'email'|'telefone'|'beneficios'
type EmployeeReportFormat = 'xlsx'|'csv'|'pdf'|'docx'
type EmployeeReportSelection = { ids: number[]; empresaId: number|null; campos: EmployeeReportField[]; formato: EmployeeReportFormat; competencia: string }
type UpdaterState = { status:'idle'|'checking'|'current'|'available'|'downloading'|'downloaded'|'error'|'unsupported'; currentVersion:string; availableVersion:string|null; progress:number|null; error:string|null; supported:boolean }
type OperationalStorageMode = 'local'|'lan-host'|'lan-client'|'remote'
type CompanyStorageRequirement = { mode:'lan-server'|'remote'; serverId:string; autoEnroll?:boolean }
type ModuleStorageKey = 'core'|'operation'|'planning'|'finance'|'rh'|'documents'
type ModuleStorageStateName = 'local'|'central-ready'|'central-active'|'migration-required'
type ModuleStorageState = { module:ModuleStorageKey; state:ModuleStorageStateName; localRecords:number; capabilityAvailable?:boolean; dependencyBlockedBy?:ModuleStorageKey; coreDependencyBlocked?:boolean }
type ModuleStorageStates = Record<ModuleStorageKey,ModuleStorageState>
type ModuleMigrationAttempt = { migrationId:string; module:ModuleStorageKey; sourceFingerprint:string; expectedCounts:Record<string,number>; status:string; lastError?:string|null; createdAt?:string; updatedAt?:string }
type ModuleMigrationStatus = { module:ModuleStorageKey; attempt:ModuleMigrationAttempt|null; storage:ModuleStorageState }
type ModuleMigrationPreflight = { module:ModuleStorageKey; state:ModuleStorageStateName; localCounts:Record<string,number>; capability:boolean; dependencies:{core:ModuleStorageStateName;blockedBy?:ModuleStorageKey|null}; canMigrate:boolean; reason?:string }
type ModuleMigrationResult = { migrationId:string; module:ModuleStorageKey; status:string; counts?:Record<string,number>; backup?:{database?:string;manifest?:string;fingerprint?:string;folder?:string} }
type StorageConnectionState = { mode:'local'|'server'; operationalMode:OperationalStorageMode; scheme:'http'|'https'; host:string; port:number; baseUrl:string; serverId:string|null; transport:'local-network'|'private-network'|'https' }
type StorageConnectionTest = { ok:true; baseUrl:string; latencyMs:number; serverId:string|null; health:{status:'ok';product:'Obra na Mão';apiVersion:'1'}; readiness?:{ready:boolean;status?:string;identity?:{serverId?:string|null}} }
type DiscoveredServer = { serverId:string; name:string; host:string; port:number; baseUrl:string; apiVersion:'1'; ready:true; latencyMs:number }
type LanMember = { memberId:string; email?:string; name?:string; role:string; modules?:string[]; channels?:string[]; status?:string }
type LanCredentialState = { paired:boolean; serverKey?:string; deviceId?:string|null; member?:LanMember|null; pairedAt?:string|null }
type LanHostState = { running:boolean; pid:number|null; startedAt:string|null; lastError:string|null; setupCode?:string|null }
type LanSetupStatus = { serverId?:string|null; claimed?:boolean; company?:{id:string;name?:string}|null; credential?:LanCredentialState; host?:LanHostState }
type LanAdminStatus = { company?:{id:string;name?:string}; revision?:string|null; lastCloudRefreshAt?:string|null; deviceCount?:number; stale?:boolean; paired?:LanCredentialState }
type LanReconnectState = { status:'connected'|'pairing-required'|'unreachable'|'not-applicable'; serverId:string|null; reason?:string; endpointChanged:boolean; reusedCredential:boolean; baseUrl?:string; device?:{id:string;status:string}|null; member?:LanMember|null }
type ServerBackup = { backupId:string; createdAt?:string; fingerprint?:string; schemaVersion?:number; serverId?:string|null; companyId?:string|null; serverVersion?:string|null; sizeBytes?:number; reason?:string; integrity?:string }
type ServerOperationsStatus = {
  server:{version:string;apiVersion:string;serverId:string|null;runtime:{mode:string|null;transport:string|null}}
  readiness:{ready:boolean;status:string}
  storage:{accessible?:boolean;integrity?:string;schemaVersion?:number;sizeBytes?:number;lastBackup?:ServerBackup|null;maintenance?:boolean}
  backup:{policy:{enabled:boolean;running:boolean;intervalHours:number;retentionCount:number;lastRun?:any;nextRunAt?:string|null};lastBackup?:ServerBackup|null}
  devices:{total:number;active:number;revoked:number}
  authority:{company:{id:string|null;name:string|null};revision:string|null;lastCloudRefreshAt:string|null;stale:boolean}
  sync:{authorityRevision:string|null;lastCloudRefreshAt:string|null;stale:boolean}
  capabilities:{version:number;modules:string[];bridgeEntities:string[];features:string[]}
}
type ExplorerEntry = { name:string; relativePath:string; kind:'folder'|'file'|'link'; extension:string; size:number|null; modifiedAt:string; canOpen:boolean }
type ExplorerDirectory = { rootId:string; name:string; relativePath:string; parentRelativePath:string|null; items:ExplorerEntry[] }
type ExplorerPreview = { rootId:string; name:string; relativePath:string; extension:string; size:number; modifiedAt:string; previewKind:'pdf'|'image'|'unsupported'; mimeType:string|null; dataUrl:string|null; previewBlockedReason:'size'|'type'|null }
type ExplorerMutationResult = { name:string; relativePath:string }
type ExplorerEmployee = { id:number; nome:string; cpf:string|null }
type ExplorerDocumentContext = { relativePath:string; employee:ExplorerEmployee|null; competencia:string|null; categoria:string|null; status:string; documentId:number|null; arquivoId:number|null }
type ExplorerDocumentIndex = { items:ExplorerDocumentContext[]; facets:{employees:ExplorerEmployee[];competencias:string[];categorias:string[];statuses:string[]} }
type ExplorerApi = {
  list(rootId:string,relativePath?:string):Promise<ExplorerDirectory>
  preview(rootId:string,relativePath:string):Promise<ExplorerPreview>
  open(rootId:string,relativePath?:string):Promise<string>
  createFolder(rootId:string,parentRelativePath:string,name:string):Promise<ExplorerMutationResult>
  rename(rootId:string,relativePath:string,newName:string):Promise<ExplorerMutationResult>
  move(rootId:string,relativePath:string,destinationRelativePath:string):Promise<ExplorerMutationResult>
  remove(rootId:string,relativePath:string,recursive?:boolean):Promise<boolean>
  pickImport(rootId:string,destinationRelativePath?:string):Promise<ExplorerMutationResult[]>
  importFiles(rootId:string,destinationRelativePath:string,sourcePaths:string[]):Promise<ExplorerMutationResult[]>
  pathForFile(file:File):string
  context(rootId:string,relativePath:string):Promise<ExplorerDocumentContext>
  index(rootId:string):Promise<ExplorerDocumentIndex>
  moveToSigned(rootId:string,relativePath:string):Promise<ExplorerDocumentContext>
}
type ScannerMode = 'grayscale'|'color'
type ScannerPage = { index:number; mode:ScannerMode; preview:string }
type ScannerSession = { sessionId:string; pages:ScannerPage[] }
type ScannerCapabilities = { platform:string; supported:boolean; available:boolean; backend:'wia'|null; dpi:number; modes:ScannerMode[] }
type ScannerSaveResult = { conflict:true; path:string; existingDocumentId:number|null } | { conflict:false; path:string; document:any }
type ScannerApi = {
  capabilities():Promise<ScannerCapabilities>
  start(data:{mode:ScannerMode}):Promise<ScannerSession>
  addPage(data:{sessionId:string;mode:ScannerMode}):Promise<ScannerSession>
  redoPage(data:{sessionId:string;pageIndex:number;mode:ScannerMode}):Promise<ScannerSession>
  discard(data:{sessionId:string}):Promise<boolean>
  saveSigned(data:{sessionId:string;documentId:number;replace:boolean}):Promise<ScannerSaveResult>
}
interface NfeCaptureState { empresa_id:number; configurado:boolean; cnpj:string|null; uf:string|null; ambiente:number; ativo:boolean; certificado_titular:string|null; certificado_validade:string|null; ultima_consulta_em:string|null; proxima_consulta_em:string|null; ultimo_cstat:string|null; ultimo_motivo:string|null; notas:number; completas:number; pendentes:number; criptografia_disponivel:boolean }
interface NfeCaptureSyncResult { skipped:boolean; novas:number; completadas?:number; cStat?:string; motivo?:string; proxima_consulta_em:string; erro?:string|null; aviso?:string }
interface NfeCaptureRow { id:number; chave:string; numero:string; serie:string; emitente_documento:string|null; emitente_nome:string|null; emissao:string|null; valor_centavos:number|null; situacao:'autorizada'|'denegada'|'cancelada'; ciencia_status:string; ciencia_erro:string|null; completa:boolean; importada:boolean }
interface Window { fluxoDre: {
  app: { bootstrap(): Promise<any>; retryDatabase(): Promise<boolean>; getLayout(): Promise<'command-center'|'classic'>; setLayout(layout:'command-center'|'classic'): Promise<'command-center'|'classic'> }; product:{getEdition():Promise<{edition:'construtora'|'empreiteira';locked:boolean}>;setEdition(edition:'construtora'|'empreiteira'):Promise<any>}; demo:{seed():Promise<any>}
  storage:{state():Promise<StorageConnectionState>;configure(input:{mode?:'local'|'server';operationalMode?:OperationalStorageMode;scheme?:'http'|'https';host?:string;port?:number;address?:string}):Promise<StorageConnectionState>;testConnection():Promise<StorageConnectionTest>;discoverServers():Promise<DiscoveredServer[]>;probeAddress(address:string,operationalMode?:'lan-client'|'remote'):Promise<StorageConnectionTest>;connectAddress(address:string,operationalMode?:'lan-client'|'remote'):Promise<{state:StorageConnectionState;server:StorageConnectionTest}>;moduleState(module:ModuleStorageKey):Promise<ModuleStorageState>;refreshModuleCapabilities():Promise<ModuleStorageStates>;migrationPreflight(module:ModuleStorageKey):Promise<ModuleMigrationPreflight>;migrationStatus(module:ModuleStorageKey):Promise<ModuleMigrationStatus>;migrateModule(module:ModuleStorageKey):Promise<ModuleMigrationResult>;rollbackModuleMigration(module:ModuleStorageKey):Promise<{module:ModuleStorageKey;status:string}>}
  lan:{
    hostState():Promise<LanHostState>;startHost():Promise<LanHostState>;stopHost():Promise<LanHostState>;status():Promise<LanSetupStatus>;reconnect():Promise<LanReconnectState>;
    operationsStatus():Promise<ServerOperationsStatus>;listBackups():Promise<ServerBackup[]>;createBackup(reason?:string):Promise<ServerBackup>;testBackup(backupId:string):Promise<{restorable:boolean;backupId:string;integrity?:string}>;preUpgradeBackup():Promise<any>;restoreBackup(backupId:string):Promise<any>;
    claimHost(setupCode?:string):Promise<LanSetupStatus>;pair(code:string):Promise<LanCredentialState>;disconnect():Promise<LanCredentialState>;
    adminStatus():Promise<LanAdminStatus>;createPairing(memberId:string):Promise<{code:string;expiresAt:string;member?:LanMember}>;
    listDevices():Promise<Array<{id:string;memberId:string;installationId:string;deviceName:string;status:string;pairedAt?:string;lastSeenAt?:string}>>;
    setDeviceStatus(deviceId:string,status:'active'|'revoked'):Promise<any>;refreshIdentity():Promise<LanAdminStatus>;
    startAtLoginState():Promise<{enabled:boolean}>;setStartAtLogin(enabled:boolean):Promise<{enabled:boolean}>
  }
  conflicts:{onRevisionConflict(listener:(details:RevisionConflictDetails)=>void):()=>void}
  empresas: EntityApi; clientes: EntityApi; fornecedores: EntityApi; obras: EntityApi & { importSpreadsheets(): Promise<any>; overview(obra_id:number): Promise<any>; timeline(obra_id:number): Promise<any[]> }; etapas: EntityApi; locais: EntityApi & { counts(workId: number): Promise<LocationCounts>; batch(workId: number, spec: LocationBatchSpec, dryRun: boolean): Promise<LocationBatchResult>; exportPdf(workId: number, heat?: boolean): Promise<{ path: string } | null> }; orcamentos: EntityApi; cronograma: EntityApi; rdos: EntityApi; rdoEquipe: EntityApi; rdoEquipamentos: EntityApi; rdoOcorrencias: EntityApi; rdoAnexos: EntityApi; arquivos: EntityApi
  medicoes: EntityApi & { saveWithItems(data:any):Promise<any>; anexos:EntityApi; itensMedidos:EntityApi; importAttachment(data:any):Promise<any>; mapa: EntityApi }; contas: EntityApi & { payment(id:number,payment:any):Promise<any> }
  bancos: { list(empresaId:number):Promise<any[]>; manualBalances(payload:any):Promise<any[]>; recordBalance(payload:any):Promise<any>; save(payload:any):Promise<any>; preview(payload:any):Promise<any>; confirm(payload:any):Promise<any>; imports(payload:any):Promise<any[]>; transactions(payload:any):Promise<any[]>; suggestions(payload:any):Promise<any>; reconcile(payload:any):Promise<any>; reverse(payload:any):Promise<any>; reconciliations(payload:any):Promise<any[]>; cashFlow(payload:any):Promise<any>; works(payload:any):Promise<any[]>; planned(payload:any):Promise<any[]>; assignPlan(payload:any):Promise<any>; audit(payload:any):Promise<any>; periodStatus(payload:any):Promise<any>; periodEvents(payload:any):Promise<any[]>; closePeriod(payload:any):Promise<any>; reopenPeriod(payload:any):Promise<any>; simulateCash(payload:any):Promise<any>; cashReport(payload:any):Promise<any>; captureForecast(payload:any):Promise<any>; forecasts(payload:any):Promise<any[]> };
  categorias: EntityApi; cargos: EntityApi; funcionarios: EntityApi & { exportReport(selection: EmployeeReportSelection): Promise<string|null>; downloadAdmissionTemplate(): Promise<boolean>; previewAdmissionBatch(companyId: number): Promise<EmployeeBatchPreview|null>; commitAdmissionBatch(token: string): Promise<EmployeeBatchResult> }; folhas: EntityApi; lancamentosFolha: EntityApi; pagamentosFuncionario: EntityApi; beneficios: EntityApi; epis: EntityApi; funcionarioEpis: EntityApi; fontes: EntityApi; pastas: EntityApi
  documentos: EntityApi & { pendingFiles():Promise<Array<{id:number;nome_original:string;hash:string|null}>>; recoverBackup():Promise<{restored:number;skipped:number;pending:number;errors:string[]}|null>; generate(data:any):Promise<any>; templates():Promise<any[]>; saveTemplate(data:any):Promise<any>; chooseLocalTemplate():Promise<any>; setDefaultTemplate(data:any):Promise<any>; importForEmployee(data:any):Promise<any>; importForWork(data:any):Promise<any>; open(path:string):Promise<any>; reveal(path:string):Promise<any>; copyPath(path:string):Promise<any>; openFolder():Promise<any>; chooseRoot():Promise<any>; getRoot():Promise<string>; rootStatus():Promise<{source?:'local'|'server';root:string;configured:boolean;ready:boolean;code:string|null;message:string|null}>; retryRoot():Promise<{source?:'local'|'server';root:string;configured:boolean;ready:boolean;code:string|null;message:string|null}>; delete(data:any):Promise<any> }
  explorador: ExplorerApi
  scanner: ScannerApi
  nfeCapture: {
    state(empresa_id:number):Promise<NfeCaptureState>; configure(data:{empresa_id:number;uf:string;ambiente?:1|2;certificado_base64:string;senha:string}):Promise<NfeCaptureState>;
    removeCertificate(empresa_id:number):Promise<NfeCaptureState>; sync(empresa_id:number):Promise<NfeCaptureSyncResult>;
    list(filters:{empresa_id:number;competencia?:string;situacao?:'todas'|'pendentes'|'nao_importadas';busca?:string;limit?:number;offset?:number}):Promise<{total:number;rows:NfeCaptureRow[]}>;
    xml(id:number):Promise<{name:string;base64:string}>; exportMonth(data:{empresa_id:number;competencia:string}):Promise<{saved:boolean;path?:string;notas?:number;com_xml?:number}>;
    onChanged(listener:(data:{empresa_id:number;novas?:number})=>void):()=>void
  };
  planejamento: { overview(obra_id:number):Promise<any> }; campo:{materials(rdoId:number,update?:any):Promise<any>;saveRdo(data:any):Promise<any>}; tarefas:EntityApi; compras: EntityApi & { notas: { list(obra_id:number):Promise<any[]>; get(id:number):Promise<any>; summary(obra_id:number):Promise<any>; report(filters:{obra_id:number;data_inicio?:string;data_fim?:string;frente_id?:number|null;subfrente_id?:number|null;fornecedor_id?:number|null;limit?:number;offset?:number}):Promise<any>; create(data:any):Promise<any>; attach(id:number,documento_id:number):Promise<any> }; cotacoes: EntityApi; pedidos: EntityApi; itens:EntityApi; recebimentos: EntityApi; estoque:EntityApi; reclassificationPreview(payload:{empresa_id:number;origem_id:number;destino_id:number}):Promise<{origem:{id:number;descricao:string;unidade:string};destino:{id:number;descricao:string;unidade:string};movimentacoes:number;pedidos:number;revision:string}>; reclassificationConfirm(payload:any):Promise<any>; stockRevision(filters:{empresa_id?:number;obra_id?:number}):Promise<{revision:string}>; onStockChanged(listener:(payload:{obra_id:number|null})=>void):()=>void; nfeCommit(payload:{xml_base64?:string;manual?:import('./utils/nfe-preview').ManualNoteSource;empresa_id:number;fornecedor_id:number;categoria_id:number;data_recebimento:string;destinos:Array<{nfe_item_numero:string;obra_id:number;frente_id?:number|null;subfrente_id?:number|null;quantidade:string;quantidade_recebida:string;valor_alocado:string;pedido_item_id?:number|null;recebimento_existente_id?:number|null}>;parcelas:Array<{valor:string;vencimento:string;conta_id?:number|null}>}):Promise<{nota_id:number;contas?:number[];replayed:boolean}>; nfeDetails(payload:{empresa_id:number;nota_id:number}):Promise<{nota_id:number;empresa_id:number;numero:string;itens:Array<{id:number;descricao:string;obra_nome:string;unidade:string;quantidade_decimal:string;recebida:string;material_id?:number|null;pedido_item_id:number|null}>;contas:Array<{id:number;valor_centavos:number;vencimento:string;status:string}>}>; nfeReceive(payload:{empresa_id:number;nota_id:number;nota_item_id:number;quantidade:string;data:string;request_id:string}):Promise<{recebimento_id:number;replayed:boolean}>; nfeReverse(payload:{empresa_id:number;nota_id:number;data:string;motivo:string;request_id:string}):Promise<{estorno_id:number;replayed:boolean}>; nfeRecognize(payload:{obra_id:number;xml_base64?:string;manual?:import('./utils/nfe-preview').ManualNoteSource;empresa_id?:number;fornecedor_id?:number}):Promise<{fiscal?:import('./utils/nfe-preview').IntegrationPreview;empresa_id:number;fornecedor_id:number;operacao:string;registro_existente:{id:number;status_integracao:string}|null;elegivel_compra:boolean;opcoes:{obras:Array<{id:number;nome:string}>;etapas:Array<{id:number;obra_id:number;nome:string}>;subetapas:Array<{id:number;obra_id:number;frente_id:number;nome:string}>;categorias:Array<{id:number;nome:string}>;pedidos:Array<{id:number;material_id:number;descricao:string;quantidade_pedida:number;quantidade_recebida:number;unidade:string;pedido_id:number;numero:string;obra_id:number;frente_id:number|null;status:string}>;recebimentos:Array<{id:number;pedido_item_id:number;quantidade_recebida:number;data:string}>;contas:Array<{id:number;descricao:string;valor_centavos:number;vencimento:string;status:string;pedido_compra_id:number|null}>};pedidos_referenciados:Array<{referencia:string;pedidos:Array<{id:number;numero:string;obra_id:number;obra_nome:string;status:string}>}>;itens:Array<{numero:string;status:string;material_id:number|null;servico?:boolean;descricao?:string;unidade?:string;fator_num?:number;fator_den?:number;conflitos:string[];candidatos:Array<{material_id:number;descricao:string;unidade:string;pontuacao:number;conflitos:string[];conversao_necessaria:boolean;origem:string}>}>}>; catalogPage(filters:{empresa_id:number;q?:string;offset?:number;limit?:number}):Promise<{rows:any[];total:number}>; catalogAliases(filters:{empresa_id:number;material_id:number;offset?:number}):Promise<{rows:any[];total:number}>; catalogSave(payload:any):Promise<any>; catalogConfirm(payload:any):Promise<any>; stockExport(payload:{filters:{empresa_id?:number;obra_id?:number;frente_id?:number;q?:string;history?:boolean};format:'xlsx'|'csv'}):Promise<{canceled?:boolean;path?:string;rows?:number}>; stockPage(filters:{empresa_id?:number;obra_id?:number;frente_id?:number;q?:string;history?:boolean;limit?:number;offset?:number}):Promise<{rows:any[];total:number;limit:number;offset:number}>; summary(obra_id:number):Promise<any>; createOrder(data:any):Promise<any>;receiveMaterial(data:any):Promise<any>;receiveMany(data:{data:string;nota_fiscal?:string;items:Array<{pedido_item_id:number;quantidade_recebida:number}>}):Promise<{received:number;ids:number[]}>; moveStock(data:any):Promise<any> }; contratos: EntityApi & { aditivos:EntityApi; create(data:any):Promise<any>; addendum(data:any):Promise<any> }; frentes:EntityApi; subfrentes:EntityApi; checklistFrente:EntityApi
  folha: { overview(data:{competencia:string;empresa_id?:number|null;obra_id?:number|null}):Promise<any>; exportOverview(data:{format:'xlsx'|'pdf';competencia:string;empresa_id?:number|null;obra_id?:number|null;empresa_nome?:string;obra_nome?:string}):Promise<any>; employee(data:any):Promise<any>; saveVariable(data:any):Promise<any>; removeVariable(id:number):Promise<any>; confirm(data:any):Promise<any>; pending(competencia:string):Promise<any[]> }
  importacaoFolha: { choose():Promise<any>; filePreview(token:string,options:any):Promise<any>; template():Promise<any>; release(token:string):Promise<boolean>; preview(data:any):Promise<any>; commit(data:any):Promise<any>; history(limit?:number):Promise<any[]>; undo(id:number):Promise<any> }
  ponto: { receiptPolicy():Promise<any[]>; saveReceiptPolicy(data:any):Promise<any[]>; get(data:any):Promise<any>; autoFill(data:any):Promise<any>; save(data:any):Promise<any>; generate(data:any):Promise<any>; generateAll(data:{competencia:string;previewCredits:true}):Promise<Array<{funcionario_id:number;nome:string;credits:Array<{id:number;descricao:string;valor_centavos:number}>;error?:string}>>; generateAll(data:{competencia:string;latestBatch:true}):Promise<{month:string;pdf:string;folder:string}|null>; generateAll(data:{competencia:string;preview:true;paymentDate:string}):Promise<{results:Array<{funcionario_id:number;nome:string;ok:boolean;error?:string;documents?:{point?:{localPath?:string;path?:string};receipt?:{localPath?:string;path?:string};unsignedFolder?:string;receiptWarning?:string}}> ;documents:number;batchPdfPath:string}>; generateAll(data:any):Promise<any[]> }
  catalogo: { list():Promise<any>; saveCargo(data:any):Promise<any>; saveCompensationPolicy(data:any):Promise<any>; saveBenefit(data:any):Promise<any>; saveLink(data:any):Promise<any>; deactivate(type:string,id:number):Promise<any> }
  operationalSheet: {commit(data:{area:'orcamento'|'financeiro';rows:any[];obraId?:number;empresaId?:number}):Promise<{updated:number;ids:number[]}>;exportFile(data:{area:string;format:'xlsx'|'csv';filename?:string;columns:Array<{key:string;label:string}>;rows:any[]}):Promise<{canceled?:boolean;path?:string}>;loadNoteItems():Promise<{rows:Array<{descricao:string;quantidade:string;unidade:string;valor_unitario:string}>;file:string}|null>;p1Commit(data:{area:'cronograma'|'etapas'|'subetapas';obraId:number;rows:any[]}):Promise<{updated:number;ids:number[]}>;p1Measurements(data:{obraId:number;competencia:string}):Promise<any>;p1TimeMatrix(data:{competencia:string;obraId?:number;empresaId?:number}):Promise<any>;p1TimeCommit(data:{competencia:string;obraId?:number;empresaId?:number;rows:any[]}):Promise<{updated:number;employees:number}>};
  importacoes: EntityApi & { preview():Promise<any>; commit(token:string):Promise<any> }; importadorUniversal:{choose():Promise<any>;dropped(file:File):Promise<any>;template(area:string):Promise<any>;exportIssues(token:string,options:any):Promise<any>;saveMapping(options:any):Promise<any>;preview(token:string,options:any):Promise<any>;commit(token:string,options:any):Promise<any>}; relatorios:{dashboard(filters?:any):Promise<any>;dre(filters?:any):Promise<any[]>};
  online:{
    passwordAuth(input:{email:string;password:string;code?:string;firstAccess:boolean;accessPurpose?:'company-activation'|'member-invitation'}):Promise<{linked:boolean;needsSetup:boolean;company?:{id:string;name:string};project?:{id:string;name:string};storageRequired?:CompanyStorageRequirement|null;message?:string}>;
    passwordSetup(input:{companyName:string;projectName:string}):Promise<{linked:boolean;needsSetup:boolean;company?:{id:string;name:string};project?:{id:string;name:string};storageRequired?:CompanyStorageRequirement|null;message?:string}>;
    syncState():Promise<import('../../../packages/contracts/src/desktop-sync').DesktopSyncState>;
    onSyncStateChanged(listener:(state:import('../../../packages/contracts/src/desktop-sync').DesktopSyncState)=>void):()=>void;
    configureSync(scope:{companyId:number;workId:number}):Promise<import('../../../packages/contracts/src/desktop-sync').DesktopSyncState>;
    syncNow():Promise<import('../../../packages/contracts/src/desktop-sync').DesktopSyncState>;
    linkFieldRdo(date:string,workId?:number):Promise<{rdoId:number;date:string}>;
    syncProjects():Promise<{configured:boolean;limits:{maxProjects:number;used:number}|null;projects:Array<{id:string;name:string;primary?:boolean;role?:string;localWorkId:number|null}>;localWorks:Array<{id:number;nome:string;empresaId:number;bound:boolean}>}>;
    fieldInbox():Promise<{items:Array<{id:number;kind:'issue'|'attendance'|'compensation';workId:number;message:string|null;date?:string;employeeId?:string;status?:string;funcionarioId?:number|null;name?:string;title?:string;reason?:string}>;issue:{message:string;at:string}|null}>;
    obra360Progress(workId:number):Promise<Obra360Progress[]>;
    saveObra360Progress(input:{workId:number;nivel:number;service:string;status:Obra360Progress['status'];checklist:Obra360Progress['checklist']}):Promise<Obra360Progress>;
    obra360History(input:{workId:number;nivel?:number;date?:string;limit?:number}):Promise<Obra360HistoryEntry[]>;
    applyFieldInbox(id:number,funcionarioId?:number,overwrite?:boolean):Promise<{ok:boolean;taskId?:number}>;
    dismissFieldInbox(id:number):Promise<{ok:boolean}>;
    addSyncProject(workId:number,remoteProjectId?:string):Promise<{workId:number;remoteProjectId:string;name:string}>;
    resolveLocalConflict(id:number,resolution:import('../../../packages/contracts/src/desktop-sync').LocalConflictResolution):Promise<import('../../../packages/contracts/src/desktop-sync').DesktopSyncState>;
    state():Promise<{baseUrl:string;installationId:string;linked:boolean;linkedAt:string|null;pending:{expiresAt:string|null}|null;storageRequired:CompanyStorageRequirement|null}>;
    setBaseUrl(baseUrl:string):Promise<any>;
    start(activationCode?:string):Promise<{approvalUrl:string;expiresAt:string}>;
    status():Promise<{status:'idle'|'pending'|'approved';linked:boolean;expiresAt?:string;deviceId?:string;storageRequired?:CompanyStorageRequirement|null;message?:string}>;
    completeStorage(address?:string):Promise<{linked:boolean;storageStatus:string;storageRequired?:CompanyStorageRequirement|null;message?:string}>;
    localTransferPreview():Promise<{serverId:string;alreadyLocal:boolean;devices:Array<{id:string;name:string;email?:string}>}>;
    transferToLocal(input:{confirmed:boolean;expectedServerId:string;otherDeviceIds:string[]}):Promise<{linked:boolean;storageStatus:string;storageRequired:CompanyStorageRequirement|null}>;
    setStorageTopology(input:{mode:'local-single'|'lan-server'|'remote';serverId?:string;validateOnly?:boolean}):Promise<any>;
    membersList(projectId?:string):Promise<{members:Array<{id:string;email:string;name?:string;role:'admin'|'foreman'|'employee';employeeId?:string;userId?:string;joinCode?:string;status:'active'|'revoked';modules:string[];channels:string[];desktopStorage?:{mode:'lan-server'|'remote';serverId:string;autoEnroll?:boolean}|null;permissions?:Record<string,string[]>|null;effectivePermissions?:Record<string,string[]>;permissionsRevision?:string}>;companyAccess:{modules:string[];channels:string[]};storageTopology:{mode:'local-single'|'lan-server'|'remote';serverId?:string|null}}>;
    memberSave(input:{projectId?:string;email:string;role:'admin'|'foreman'|'employee';employeeId?:string;modules?:string[];channels?:string[];permissions?:Record<string,string[]>}):Promise<any>;
    memberStatus(memberId:string,status:'active'|'revoked',projectId?:string):Promise<{member:{id:string;email:string;role:string;status:'active'|'revoked'}}>;
    companyDevices():Promise<{devices:Array<{id:string;name:string;platform?:string;email?:string;status:'active'|'revoked';lastSeenAt?:string;installationId?:string}>}>;
    revokeCompanyDevice(deviceId:string):Promise<{ok:boolean}>;
    session():Promise<any>;disconnect():Promise<any>;syncPull(sinceRevision?:number):Promise<any>;syncPush(changes:any[]):Promise<any>;
    publishMobileSummary(summary:any):Promise<any>;financeRead(view:string):Promise<any>;financeWrite(action:string,input:any):Promise<any>;
    publishFinanceReference(obligations:any[]):Promise<any>;aiAnalyze(input:any):Promise<any>;conflicts():Promise<any>;resolveConflict(conflictId:string,resolution:'accept_desktop'|'keep_mobile'):Promise<any>
  };
  updater:{state():Promise<UpdaterState>;check():Promise<UpdaterState>;download():Promise<UpdaterState>;install():Promise<boolean>;onStateChanged(listener:(state:UpdaterState)=>void):()=>void};
  backup:{create():Promise<any>;restore():Promise<any>;openDataFolder():Promise<any>}
} }

type Obra360Progress = { nivel:number; service:string; status:'not_started'|'released'|'in_progress'|'completed'|'blocked'; checklist:Array<{id:string;label:string;checked:boolean;required:boolean}>; updatedAt:string; origin:'campo'|'escritorio' }
type Obra360HistoryEntry = { id:number; nivel:number|null; service:string|null; date:string; time:string|null; label:string; origin:'campo'|'escritorio'; rdoId:number|null }
type LocationCounts = { open: number; byLocal: Record<string, { tasks: number; occurrences: number; own: number; total: number }> }
type LocationBatchRange = { de: number; ate: number; unidades: number; padrao: 'numero' | 'letra'; prefixo: string; duplex: boolean; ambientes: string }
type LocationBatchSpec = { criarPavimentos: boolean; faixas: LocationBatchRange[] }
type LocationBatchResult = { dryRun: boolean; floors: number; units: number; upper: number; rooms: number; existing: number; total: number; missingFloors: number[]; sample: Array<{ floor: string; units: number; first: string; last: string; duplex: boolean }> }
