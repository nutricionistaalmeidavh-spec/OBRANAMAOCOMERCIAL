import http from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { authenticateLanRequest, authorizeAction, authorizeBusinessRoute, LanAuthorizationError } from './authorization.mjs'
import { PairingError } from './pairing-service.mjs'
import { FieldService } from './field-service.mjs'
import { PlanningService } from './planning-service.mjs'
import { FinanceService } from './finance-service.mjs'
import bankFinanceModule from './bank-finance.cjs'
const { BankFinanceService } = bankFinanceModule
import { MeasurementService } from './measurement-service.mjs'
import { ProcurementService } from './procurement-service.mjs'
import domainCore from './domain-core.cjs'
const { createReceivedNotesService } = domainCore
import { RdoMaterialConsumption } from './rdo-material-consumption.mjs'
import { FieldRdoImport } from './field-rdo-import.mjs'
import { FieldRdoCatalog } from './field-rdo-catalog.mjs'
import fieldInboxModule from './field-inbox.cjs'
import locationIntegrity from './location-integrity.cjs'
import locationBatchModule from './location-batch.cjs'
import { ContractsService } from './contracts-service.mjs'
import { PayrollService } from './payroll-service.mjs'
import { TimeService } from './time-service.mjs'
import { CompensationPolicyService } from './compensation-policy-service.mjs'
import { MigrationService } from './migration-service.mjs'
import { RevisionConflictError } from './concurrency-service.mjs'
import { createVersionedRepository } from './versioned-repository.mjs'

export const LAN_API_VERSION = '1'
export const LAN_SERVER_VERSION = '0.4.7'

const MAX_BODY_BYTES = 1024 * 1024
const MAX_DOCUMENT_BODY_BYTES = 36 * 1024 * 1024
const MAX_FIELD_RDO_BODY_BYTES = 48 * 1024 * 1024
const { FieldInbox } = fieldInboxModule
const DEFAULT_IDENTITY_STALE_MS = 15 * 60 * 1000
const ENTITY_ROUTE = /^\/api\/v1\/(empresas|clientes|obras|locais_obra|frentes_obra|subfrentes_obra|checklist_frente_itens|tarefas_obra|rdos|rdo_equipe|rdo_equipamentos|rdo_ocorrencias|rdo_anexos|etapas_obra|cronograma_etapas|itens_orcamentarios|medicoes|medicao_itens|medicao_mapa_itens|fornecedores|categorias_financeiras|contas|pagamentos_conta|solicitacoes_compra|cotacoes_compra|pedidos_compra|pedido_compra_itens|recebimentos_materiais|movimentacoes_estoque|contratos_obra|contrato_aditivos|funcionarios|funcionario_obras|cargos|beneficios|cargo_beneficios|funcionario_beneficios|folhas_pagamento|folha_lancamentos|pagamentos_funcionario|pontos_mensais|ponto_marcacoes|epis|funcionario_epis|fontes_documentais|arquivos|documentos|medicao_anexos|contrato_anexos|pedido_compra_anexos|documentos_editaveis|modelos_documento_rh|empresa_documentos_admissionais|cargo_epi_kits)(?:\/(\d+))?\/?$/
const ADMIN_DEVICE_ROUTE = /^\/api\/v1\/admin\/devices\/([^/]+)\/?$/
const FINANCE_PAYMENT_ROUTE = /^\/api\/v1\/finance\/accounts\/(\d+)\/payment\/?$/
const FINANCE_PAYMENTS_ROUTE = /^\/api\/v1\/finance\/accounts\/(\d+)\/payments(\/reverse)?\/?$/
const MIGRATION_ROUTE = /^\/api\/v1\/migrations\/([^/]+)\/(record|status|validate|commit|rollback)\/?$/
const FILE_CONTENT_ROUTE = /^\/api\/v1\/files\/(\d+)\/content\/?$/
const DOCUMENT_DELETE_ROUTE = /^\/api\/v1\/documents\/(\d+)\/?$/

const digest = value => createHash('sha256').update(String(value)).digest('hex')
const randomDeviceToken = () => randomBytes(32).toString('hex')

function sendJson(response, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    ...extraHeaders
  })
  response.end(payload)
}

function sendBytes(response,status,bytes,{contentType='application/octet-stream',fileName='arquivo'}={}){
  const safe=String(fileName||'arquivo').replace(/[\r\n"]/g,'_')
  response.writeHead(status,{'content-type':contentType,'content-length':bytes.length,'content-disposition':`inline; filename="${safe}"`,'cache-control':'private, no-store'})
  response.end(bytes)
}

function methodNotAllowed(response, allow) {
  return sendJson(response, 405, { error: 'method_not_allowed' }, { allow: allow.join(', ') })
}

function requireAdminContext(context) {
  if (context?.member?.role !== 'admin') throw new LanAuthorizationError('Apenas Admin pode executar esta operação.', 403, 'admin_required')
}

function publicCentralBackup(result = {}) {
  const allowed = ['backupId','createdAt','fingerprint','schemaVersion','serverId','companyId','serverVersion','sizeBytes','filesCount','filesSizeBytes','filesFingerprint','reason','integrity','restored','safetyBackupId','maintenance','accessible','claimed','migrationsApplied','lastBackup','error']
  return Object.fromEntries(allowed.filter(key => result?.[key] !== undefined).map(key => [key, result[key]]))
}

const SERVER_CAPABILITIES = Object.freeze({
  version:1,
  modules:['core','operation','planning','finance','rh','documents','summary'],
  moduleContractVersions:{core:2,operation:2,planning:2,finance:2,rh:3,documents:2},
  bridgeEntities:['frentes_obra','subfrentes_obra','checklist_frente_itens','tarefas_obra','rdos','cronograma_etapas','medicoes','pedidos_compra','contratos_obra'],
  features:['optimistic-concurrency-v1','phase2-5-parity-v1','phase6-shared-documents-v1','stock-material-catalog-v1','stock-material-reclassification-v1','nfe-integrated-migration-v1','obra360-field-inbox-v1','location-counts-v1','location-batch-v1']
})

function publicServerCapabilities(versionedRepository) {
  return {
    version:SERVER_CAPABILITIES.version,
    modules:SERVER_CAPABILITIES.modules,
    moduleContractVersions:SERVER_CAPABILITIES.moduleContractVersions,
    bridgeEntities:SERVER_CAPABILITIES.bridgeEntities,
    ...(versionedRepository ? { features:SERVER_CAPABILITIES.features } : {})
  }
}

function publicBackupOperation(result = {}) {
  return {
    ...(result.backup ? { backup:publicCentralBackup(result.backup) } : {}),
    ...(result.verified !== undefined ? { verified:!!result.verified } : {}),
    ...(result.retention ? { retention:{ retained:result.retention.retained ?? null, removed:Array.isArray(result.retention.removed)?result.retention.removed:[] } } : {})
  }
}

function publicOperationalStorageHealth(health = {}) {
  const allowed = ['accessible','integrity','schemaVersion','serverId','companyId','sizeBytes','maintenance','claimed','migrationsApplied','lastBackup']
  return Object.fromEntries(allowed.filter(key => health?.[key] !== undefined).map(key => [key, key === 'lastBackup' ? publicCentralBackup(health[key]) : health[key]]))
}

function publicBackupPolicy(status = {}) {
  return {
    enabled:status.enabled === true,
    running:status.running === true,
    intervalHours:Number(status.intervalHours || 0),
    retentionCount:Number(status.retentionCount || 0),
    lastRun:status.lastRun ? {
      status:status.lastRun.status || null,
      reason:status.lastRun.reason || null,
      at:status.lastRun.at || null,
      backupId:status.lastRun.backupId || null
    } : null,
    nextRunAt:status.nextRunAt || null
  }
}

function syncSourceScope(url) {
  return {
    companyId: Number(url.searchParams.get('company_id')),
    workId: Number(url.searchParams.get('obra_id')),
    remoteCompanyId: url.searchParams.get('remote_company_id') || null,
    remoteProjectId: url.searchParams.get('remote_project_id') || null,
    deviceId: url.searchParams.get('device_id') || null,
    workName: url.searchParams.get('work_name') || null,
    modules: String(url.searchParams.get('modules') || '').split(',').map(value => value.trim()).filter(Boolean)
  }
}

async function readJson(request, maxBytes = MAX_BODY_BYTES) {
  const chunks = []
  let total = 0
  for await (const chunk of request) {
    total += chunk.length
    if (total > maxBytes) {
      const error = new Error('Corpo da requisição excede 1 MB.')
      error.code = 'payload_too_large'
      throw error
    }
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('JSON deve ser um objeto.')
    return parsed
  } catch (cause) {
    const error = new Error('Corpo JSON inválido.')
    error.code = 'invalid_json'
    error.cause = cause
    throw error
  }
}

const COMPOUND_MUTATION_TABLES = new Set(['notas_recebidas','nota_recebida_itens','nota_recebida_xml','nota_recebida_contas','nota_recebida_recebimentos','nota_recebida_rateios','nota_recebida_estornos','nota_recebida_estorno_movimentos','medicoes','medicao_itens','pedidos_compra','pedido_compra_itens','recebimentos_materiais','movimentacoes_estoque','contratos_obra','contrato_aditivos','arquivos','documentos','medicao_anexos','contrato_anexos','pedido_compra_anexos'])
const COMPOUND_CREATE_TABLES = new Set([])

function assertCanonicalEntityMutation(table, method, id) {
  if (method === 'GET') return
  if (COMPOUND_MUTATION_TABLES.has(table)) {
    throw new Error(`A alteração de ${table} deve usar a operação canônica do domínio para preservar atomicidade e idempotência.`)
  }
  if (method === 'POST' && id === null && COMPOUND_CREATE_TABLES.has(table)) {
    throw new Error(`A criação de ${table} deve usar a operação canônica do domínio.`)
  }
}

async function handleEntityRequest(request, response, url, repository, versionedRepository, match, context) {
  if (!repository) return sendJson(response, 503, { error: 'repository_unavailable', message: 'Banco central do servidor indisponível.' })

  const table = match[1]
  const id = match[2] ? Number(match[2]) : null
  authorizeBusinessRoute(context, { table, method: request.method })
  assertCanonicalEntityMutation(table, request.method, id)

  if (id === null) {
    if (request.method === 'GET') {
      const filters = Object.fromEntries(url.searchParams.entries())
      return sendJson(response, 200, versionedRepository ? versionedRepository.list(table, filters) : repository.list(table, filters))
    }
    if (request.method === 'POST') {
      const data = await readJson(request)
      const saved = versionedRepository ? versionedRepository.create(table, data) : repository.save(table, data)
      return sendJson(response, 201, saved)
    }
    return methodNotAllowed(response, ['GET', 'POST'])
  }

  if (request.method === 'GET') {
    const item = versionedRepository ? versionedRepository.get(table, id) : repository.get(table, id)
    return item ? sendJson(response, 200, item) : sendJson(response, 404, { error: 'not_found' })
  }
  if (request.method === 'PUT') {
    const body = await readJson(request)
    const saved = versionedRepository
      ? versionedRepository.update(table, id, body.expectedRevision, body.data)
      : repository.save(table, { ...body, id })
    return saved ? sendJson(response, 200, saved) : sendJson(response, 404, { error: 'not_found' })
  }
  if (request.method === 'DELETE') {
    const removed = versionedRepository
      ? versionedRepository.remove(table, id, url.searchParams.get('expectedRevision'))
      : repository.remove(table, id)
    return removed ? sendJson(response, 200, { ok: true }) : sendJson(response, 404, { error: 'not_found' })
  }
  return methodNotAllowed(response, ['GET', 'PUT', 'DELETE'])
}

function adminFromRedeem(redeemed) {
  if (redeemed?.claimingAdmin) return redeemed.claimingAdmin
  if (!redeemed?.claimingMemberId) return null
  return redeemed?.snapshot?.members?.find(member => String(member.memberId) === String(redeemed.claimingMemberId)) || null
}

function validClaimAdmin(member) {
  return !!member && member.role === 'admin' && member.status === 'active' && Array.isArray(member.channels) && member.channels.includes('desktop')
}

export async function refreshIdentitySnapshot({ security, cloudAuthority }) {
  const state = security?.serverState?.()
  if (!state?.claimed || !state.serverToken) throw new Error('Servidor LAN ainda não foi vinculado à Cloud.')
  if (!cloudAuthority?.snapshot) throw new Error('Autoridade Cloud indisponível.')
  const result = await cloudAuthority.snapshot({ serverToken: state.serverToken })
  const snapshot = result?.snapshot || result
  if (!snapshot || String(snapshot.companyId || '') !== String(state.companyId || '')) throw new Error('Snapshot Cloud pertence a outra empresa.')
  security.replaceSnapshot(snapshot)
  return security.serverState()
}

async function handleSetupClaim(request, response, { security, identity, cloudAuthority, cloudBaseUrl }) {
  const current = identity?.state?.() || security?.serverState?.()
  if (!current?.serverId) return sendJson(response, 503, { error: 'setup_unavailable', message: 'Identidade do servidor LAN indisponível.' })
  if (current.claimed || security?.serverState?.()?.claimed) return sendJson(response, 409, { error: 'already_claimed', message: 'Este servidor LAN já está vinculado a uma empresa.' })
  if (!identity?.verifySetupCode || !cloudAuthority?.redeemClaim || !security?.claimServerWithDevice) {
    return sendJson(response, 503, { error: 'setup_unavailable', message: 'Configuração segura do servidor LAN indisponível.' })
  }

  const body = await readJson(request)
  const setupCode = String(body.setupCode || '').trim().toUpperCase()
  const claimToken = String(body.claimToken || '').trim()
  const installationId = String(body.installationId || '').trim()
  const deviceName = String(body.deviceName || '').trim()
  if (!setupCode || claimToken.length < 8 || !installationId || !deviceName) {
    return sendJson(response, 400, { error: 'invalid_setup', message: 'Informe código, claim e identificação do computador.' })
  }
  if (!(await identity.verifySetupCode(setupCode))) {
    return sendJson(response, 403, { error: 'invalid_setup_code', message: 'Código de configuração LAN inválido.' })
  }

  let redeemed
  try {
    redeemed = await cloudAuthority.redeemClaim({ serverId: current.serverId, claimToken })
  } catch (error) {
    return sendJson(response, 403, { error: 'cloud_claim_rejected', message: error instanceof Error ? error.message : 'Claim Cloud rejeitado.' })
  }

  const company = redeemed?.company || (redeemed?.companyId ? { id: redeemed.companyId, name: '' } : null)
  const snapshot = redeemed?.snapshot
  const admin = adminFromRedeem(redeemed)
  const requestingDevice = redeemed?.requestingDevice || null
  if (!company?.id || !redeemed?.serverToken || !snapshot || String(snapshot.companyId || '') !== String(company.id) || !validClaimAdmin(admin)) {
    return sendJson(response, 403, { error: 'claim_identity_mismatch', message: 'O administrador do claim não está autorizado para este servidor.' })
  }
  if (requestingDevice?.installationId && String(requestingDevice.installationId) !== installationId) {
    return sendJson(response, 403, { error: 'claim_device_mismatch', message: 'O claim foi iniciado por outro computador.' })
  }

  const memberInSnapshot = snapshot.members?.find(member => String(member.memberId) === String(admin.memberId))
  if (!validClaimAdmin(memberInSnapshot)) {
    return sendJson(response, 403, { error: 'claim_identity_mismatch', message: 'O administrador não consta no snapshot autorizado.' })
  }

  const deviceToken = randomDeviceToken()
  const stored = security.claimServerWithDevice({
    company,
    cloudBaseUrl: String(cloudBaseUrl || ''),
    serverToken: String(redeemed.serverToken),
    snapshot,
    device: {
      memberId: String(admin.memberId),
      installationId,
      deviceName,
      tokenHash: digest(deviceToken)
    }
  })
  identity.invalidateSetupCode?.()
  return sendJson(response, 201, {
    claimed: true,
    serverId: current.serverId,
    company: { id: String(company.id), name: String(company.name || '') },
    device: { id: stored.device.id, member: memberInSnapshot },
    deviceToken
  })
}

async function authorizeRh(request, security, action = 'edit') {
  const context = await authenticateLanRequest(request, security)
  authorizeAction(context, { domain: 'rh', action })
  return context
}

export function createLanServer({ serverVersion = LAN_SERVER_VERSION, repository = null, security = null, identity = null, cloudAuthority = null, cloudBaseUrl = '', pairingService = null, fieldService = null, planningService = null, financeService = null, measurementService = null, procurementService = null, contractsService = null, payrollService = null, timeService = null, compensationPolicyService = null, migrationService = null, documentStorageService = null, centralBackupService = null, backupOperationsService = null, runtimeInfo = {}, nowMs = Date.now, identityStaleMs = DEFAULT_IDENTITY_STALE_MS } = {}) {
  const versionedRepository = createVersionedRepository(repository)
  const field = fieldService || (versionedRepository ? new FieldService({ repository }) : null)
  const planning = planningService || (repository ? new PlanningService({ repository }) : null)
  const finance = financeService || (repository ? new FinanceService({ repository, now: nowMs }) : null)
  const repositoryDb = repository?.connection?.()
  const compoundDomainReady = !!repositoryDb && typeof repositoryDb.prepare === 'function' && typeof repositoryDb.exec === 'function'
  const bankFinance = compoundDomainReady ? new BankFinanceService({ db: repositoryDb }) : null
  const measurements = measurementService || (compoundDomainReady ? new MeasurementService({ repository }) : null)
  const procurement = procurementService || (compoundDomainReady ? new ProcurementService({ repository }) : null)
  const receivedNotes = compoundDomainReady ? createReceivedNotesService(repositoryDb) : null
  const rdoMaterials = compoundDomainReady ? new RdoMaterialConsumption({ repository }) : null
  const mobileRdoImport = compoundDomainReady ? new FieldRdoImport({ repository }) : null
  const rdoCatalog = compoundDomainReady ? new FieldRdoCatalog({ repository }) : null
  // Phone (Obra360) records applied to this server base, the owner in LAN and own-server modes.
  const fieldInbox = compoundDomainReady && rdoCatalog ? new FieldInbox({
    database: { db: repositoryDb, save: (table, data) => repository.save(table, data), get: (table, id) => repository.get(table, id) },
    peopleFor: scope => { const work = repository.get('obras', Number(scope.workId)); return work ? rdoCatalog.companyPeople(work.empresa_id, work.id) : [] },
  }) : null
  const contracts = contractsService || (compoundDomainReady ? new ContractsService({ repository }) : null)
  const payroll = payrollService || (versionedRepository ? new PayrollService({ repository }) : null)
  const time = timeService || (versionedRepository ? new TimeService({ repository }) : null)
  const compensationPolicy = compensationPolicyService || (versionedRepository ? new CompensationPolicyService({ repository }) : null)
  const migration = migrationService || (repository ? new MigrationService({ repository, security, fileStorage:documentStorageService }) : null)
  const documents = documentStorageService
  const centralStorage = centralBackupService
  const backupOperations = backupOperationsService
  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url || '/', 'http://localhost')

      if (url.pathname === '/health') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        return sendJson(response, 200, { status: 'ok', product: 'Obra na Mão', apiVersion: LAN_API_VERSION })
      }

      if (url.pathname === '/version') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        return sendJson(response, 200, { product: 'Obra na Mão', apiVersion: LAN_API_VERSION, serverVersion })
      }

      if (url.pathname === '/api/v1/session') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        const actor = await authenticateLanRequest(request, security)
        const state = security?.serverState?.() || {}
        const member = actor.member || {}
        return sendJson(response, 200, {
          serverId: state.serverId || null,
          companyId: actor.companyId || state.companyId || null,
          device: { id: actor.device.id, status: actor.device.status },
          member: {
            memberId: member.memberId,
            email: member.email,
            name: member.name,
            role: member.role,
            modules: Array.isArray(member.modules) ? member.modules : [],
            channels: Array.isArray(member.channels) ? member.channels : [],
            status: member.status
          }
        })
      }

      if (url.pathname === '/api/v1/admin/storage/health') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!centralStorage?.health) return sendJson(response, 503, { error:'storage_admin_unavailable', message:'Diagnóstico do storage central indisponível.' })
        const actor = await authenticateLanRequest(request, security)
        requireAdminContext(actor)
        return sendJson(response, 200, publicCentralBackup(centralStorage.health()))
      }

      if (url.pathname === '/api/v1/admin/operations') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        const actor = await authenticateLanRequest(request, security)
        requireAdminContext(actor)
        const state = security?.serverState?.() || {}
        const lastRefreshMs = state.lastCloudRefreshAt ? Date.parse(state.lastCloudRefreshAt) : NaN
        const stale = !Number.isFinite(lastRefreshMs) || nowMs() - lastRefreshMs > identityStaleMs
        const health = centralStorage?.health?.() || { accessible:false, integrity:'unknown', maintenance:false }
        const backup = publicBackupPolicy(backupOperations?.status?.() || {})
        const devices = security?.listDevices?.() || []
        const authority = {
          company:{ id:state.companyId || null, name:state.companyName || null },
          revision:state.identityRevision || null,
          lastCloudRefreshAt:state.lastCloudRefreshAt || null,
          stale
        }
        const ready = health.accessible === true && health.integrity === 'ok' && health.maintenance !== true
        return sendJson(response, 200, {
          server:{
            version:serverVersion,
            apiVersion:LAN_API_VERSION,
            serverId:state.serverId || null,
            runtime:{ mode:runtimeInfo?.mode || null, transport:runtimeInfo?.transport || null }
          },
          readiness:{ ready, status:ready?'ready':'not_ready' },
          storage:publicOperationalStorageHealth(health),
          backup:{ policy:backup, lastBackup:health.lastBackup || null },
          devices:{
            total:devices.length,
            active:devices.filter(item=>item?.status === 'active').length,
            revoked:devices.filter(item=>item?.status === 'revoked').length
          },
          authority,
          sync:{ authorityRevision:authority.revision, lastCloudRefreshAt:authority.lastCloudRefreshAt, stale:authority.stale },
          capabilities:publicServerCapabilities(versionedRepository)
        })
      }

      if (url.pathname === '/api/v1/admin/storage/backups') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!backupOperations?.list) return sendJson(response, 503, { error:'backup_operations_unavailable', message:'Lista de backups operacionais indisponível.' })
        const actor = await authenticateLanRequest(request, security)
        requireAdminContext(actor)
        return sendJson(response, 200, { backups:backupOperations.list().map(publicCentralBackup) })
      }

      if (url.pathname === '/api/v1/admin/storage/restore-test') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!backupOperations?.testRestore) return sendJson(response, 503, { error:'backup_operations_unavailable', message:'Teste de restore indisponível.' })
        const actor = await authenticateLanRequest(request, security)
        requireAdminContext(actor)
        const body = await readJson(request)
        if (!body.backupId) throw new Error('Identificador do backup central não informado.')
        const result = await backupOperations.testRestore(body.backupId,{ actor })
        return sendJson(response, 200, { restorable:result.restorable === true, ...publicCentralBackup(result) })
      }

      if (url.pathname === '/api/v1/admin/storage/pre-upgrade') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!backupOperations?.preUpgrade) return sendJson(response, 503, { error:'backup_operations_unavailable', message:'Backup pré-upgrade indisponível.' })
        const actor = await authenticateLanRequest(request, security)
        requireAdminContext(actor)
        const result = await backupOperations.preUpgrade({ actor })
        return sendJson(response, 201, publicBackupOperation(result))
      }

      if (url.pathname === '/api/v1/admin/storage/backup') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!centralStorage?.create) return sendJson(response, 503, { error:'storage_admin_unavailable', message:'Backup do storage central indisponível.' })
        const actor = await authenticateLanRequest(request, security)
        requireAdminContext(actor)
        const body = await readJson(request)
        if (backupOperations?.runNow) {
          const result = await backupOperations.runNow({ reason:body.reason || 'manual', actor })
          return sendJson(response, 201, publicCentralBackup(result.backup))
        }
        const result = await centralStorage.create({ reason:body.reason || 'manual', actor })
        return sendJson(response, 201, publicCentralBackup(result))
      }

      if (url.pathname === '/api/v1/admin/storage/verify') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!centralStorage?.verifyManagedBackup) return sendJson(response, 503, { error:'storage_admin_unavailable', message:'Verificação do backup central indisponível.' })
        const actor = await authenticateLanRequest(request, security)
        requireAdminContext(actor)
        const body = await readJson(request)
        if (!body.backupId) throw new Error('Identificador do backup central não informado.')
        const result = centralStorage.verifyManagedBackup(body.backupId,{ enforceCurrentIdentity:true, actor })
        return sendJson(response, 200, publicCentralBackup({ ...result, ...result.manifest }))
      }

      if (url.pathname === '/api/v1/admin/storage/restore') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!centralStorage?.restoreManaged) return sendJson(response, 503, { error:'storage_admin_unavailable', message:'Restore do storage central indisponível.' })
        const actor = await authenticateLanRequest(request, security)
        requireAdminContext(actor)
        const body = await readJson(request)
        if (!body.backupId) throw new Error('Identificador do backup central não informado.')
        const result = await centralStorage.restoreManaged(body.backupId,{ actor })
        return sendJson(response, 200, publicCentralBackup(result))
      }

      if (centralStorage?.isMaintenanceActive?.()) {
        return sendJson(response, 503, { error:'storage_maintenance', message:'Banco central temporariamente indisponível durante manutenção segura.' })
      }

      if (url.pathname === '/api/v1/sync-source/capabilities') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        await authenticateLanRequest(request, security)
        return sendJson(response, 200, publicServerCapabilities(versionedRepository))
      }

      if (url.pathname === '/api/v1/sync-source/summary') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!finance?.syncSummary) return sendJson(response, 503, { error: 'finance_unavailable', message: 'Resumo central indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeBusinessRoute(context, { table: 'contas', method: 'GET' })
        const scope = syncSourceScope(url)
        return sendJson(response, 200, finance.syncSummary(scope, scope.modules))
      }

      if (url.pathname === '/api/v1/sync-source/obligations') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!finance?.syncObligations) return sendJson(response, 503, { error: 'finance_unavailable', message: 'Obrigações financeiras centrais indisponíveis.' })
        const context = await authenticateLanRequest(request, security)
        authorizeBusinessRoute(context, { table: 'contas', method: 'GET' })
        const scope = syncSourceScope(url)
        if (!scope.deviceId || !scope.remoteProjectId) throw new Error('Escopo remoto da obrigação financeira não informado.')
        return sendJson(response, 200, finance.syncObligations(scope))
      }

      if (url.pathname === '/api/v1/documents/pending-files') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain:'documents', action:'view' })
        if (!documents?.pendingFiles) throw new Error('Recuperação documental indisponível neste servidor.')
        return sendJson(response, 200, documents.pendingFiles())
      }
      const recoverFileMatch = url.pathname.match(/^\/api\/v1\/files\/(\d+)\/recover$/)
      if (recoverFileMatch) {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain:'documents', action:'edit' })
        if (!documents?.recoverFile) throw new Error('Recuperação documental indisponível neste servidor.')
        const body = await readJson(request, MAX_DOCUMENT_BODY_BYTES)
        return sendJson(response, 200, documents.recoverFile(Number(recoverFileMatch[1]),body.contentBase64))
      }
      if (url.pathname === '/api/v1/documents/upload') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!documents?.store) return sendJson(response, 503, { error:'documents_unavailable', message:'Storage documental central indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain:'documents', action:'create' })
        return sendJson(response, 201, documents.store(await readJson(request, MAX_DOCUMENT_BODY_BYTES)))
      }

      const fileContentMatch = url.pathname.match(FILE_CONTENT_ROUTE)
      if (fileContentMatch) {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!documents?.read) return sendJson(response, 503, { error:'documents_unavailable', message:'Storage documental central indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain:'documents', action:'view' })
        const item=documents.read(Number(fileContentMatch[1]))
        return sendBytes(response,200,item.bytes,{contentType:item.file.mime_type||'application/octet-stream',fileName:item.file.nome_original||item.file.nome_armazenado})
      }

      const documentDeleteMatch = url.pathname.match(DOCUMENT_DELETE_ROUTE)
      if (documentDeleteMatch && request.method === 'DELETE') {
        if (!documents?.deleteDocument) return sendJson(response, 503, { error:'documents_unavailable', message:'Storage documental central indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain:'documents', action:'delete' })
        return sendJson(response, 200, { ok:documents.deleteDocument(Number(documentDeleteMatch[1]),{deletePhysical:url.searchParams.get('delete_physical')==='1'}) })
      }

      if (url.pathname === '/api/v1/field/rdo') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!field?.saveDailyReport) return sendJson(response, 503, { error: 'field_unavailable', message: 'Serviço central de RDO indisponível.' })
        const context = await authenticateLanRequest(request, security)
        const body = await readJson(request)
        authorizeAction(context, { domain: 'operation', action: body.id ? 'edit' : 'create' })
        return sendJson(response, 201, field.saveDailyReport(body))
      }

      if (url.pathname === '/api/v1/field/rdo/catalog') {
        if(request.method!=='GET')return methodNotAllowed(response,['GET'])
        const context=await authenticateLanRequest(request,security)
        authorizeAction(context,{domain:'operation',action:'view'})
        if(!rdoCatalog)return sendJson(response,503,{error:'catalog_unavailable'})
        if(!context.companyId || String(url.searchParams.get('remote_company_id')||'')!==String(context.companyId))
          return sendJson(response,403,{error:'tenant_mismatch'})
        const work=repository.get('obras',Number(url.searchParams.get('obra_id')))
        if(!work||work.deleted_at)return sendJson(response,404,{error:'work_not_found'})
        return sendJson(response,200,rdoCatalog.list({companyId:work.empresa_id,workId:work.id}))
      }

      if (['/api/v1/field/rdo/import-mobile','/api/v1/field/rdo/retry-materials'].includes(url.pathname)) {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!mobileRdoImport) return sendJson(response, 503, { error:'mobile_rdo_unavailable',message:'Importação do RDO indisponível.' })
        const context = await authenticateLanRequest(request,security)
        authorizeAction(context,{domain:'operation',action:'create'})
        authorizeAction(context,{domain:'finance',action:'edit'})
        const input = await readJson(request, MAX_FIELD_RDO_BODY_BYTES)
        // Cloud company ID is a UUID/string; the SQLite local company ID is numeric.
        // Verify the authorized cloud tenant without replacing the local foreign key.
        const scope = input.scope && typeof input.scope === 'object' && !Array.isArray(input.scope) ? input.scope : {}
        if (!context.companyId || String(scope.remoteCompanyId || '') !== String(context.companyId)) {
          return sendJson(response,403,{error:'tenant_mismatch',message:'Obra não vinculada à empresa autorizada neste servidor.'})
        }
        if(url.pathname.endsWith('/retry-materials'))return sendJson(response,200,{applied:mobileRdoImport.retryPending(scope)})
        return sendJson(response,200,mobileRdoImport.apply({scope,report:input.report}))
      }

      if (url.pathname === '/api/v1/locais/batch') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!compoundDomainReady) return sendJson(response, 503, { error: 'locations_unavailable' })
        const context = await authenticateLanRequest(request, security)
        const input = await readJson(request)
        authorizeAction(context, { domain: 'operation', action: input.dryRun === false ? 'create' : 'view' })
        const work = repository.get('obras', Number(input.obra_id))
        if (!work || work.deleted_at) return sendJson(response, 404, { error: 'work_not_found' })
        const store = { db: repositoryDb, save: (table, data) => repository.save(table, data) }
        try {
          if (input.dryRun !== false) return sendJson(response, 200, locationBatchModule.batchLocations(store, work.id, input.spec, { dryRun: true }))
          return sendJson(response, 200, locationBatchModule.applyLocationBatch(store, work.id, input.spec))
        } catch (error) { return sendJson(response, 400, { error: 'invalid_batch', message: String(error?.message || error) }) }
      }

      if (url.pathname === '/api/v1/locais/counts') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!compoundDomainReady) return sendJson(response, 503, { error: 'locations_unavailable' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain: 'operation', action: 'view' })
        const work = repository.get('obras', Number(url.searchParams.get('obra_id')))
        if (!work || work.deleted_at) return sendJson(response, 404, { error: 'work_not_found' })
        return sendJson(response, 200, locationIntegrity.locationCounts(repositoryDb, work.id))
      }

      if (url.pathname === '/api/v1/field/obra360') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!fieldInbox?.available()) return sendJson(response, 503, { error: 'obra360_unavailable', message: 'Obra360 indisponível neste servidor. Atualize o servidor.' })
        const context = await authenticateLanRequest(request, security)
        const input = await readJson(request, MAX_FIELD_RDO_BODY_BYTES)
        const op = String(input.op || '')
        // Applying a phone snapshot must come from the cloud tenant bound to this server.
        if (op === 'apply' && (!context.companyId || String(input.scope?.remoteCompanyId || '') !== String(context.companyId)))
          return sendJson(response, 403, { error: 'tenant_mismatch', message: 'Obra não vinculada à empresa autorizada neste servidor.' })
        const liveWork = id => { const work = repository.get('obras', Number(id)); return work && !work.deleted_at ? work : null }
        // Other PCs of the LAN do not know which works the syncing PC binds: they see every work of this server.
        const workIds = input.allWorks === true
          ? fieldInbox.db.prepare('SELECT DISTINCT work_id FROM field_inbox').all().map(row => Number(row.work_id)).filter(id => liveWork(id))
          : (Array.isArray(input.workIds) ? input.workIds : []).map(Number).filter(id => liveWork(id))
        if (op === 'apply') {
          authorizeAction(context, { domain: 'operation', action: 'edit' })
          const scope = input.scope && typeof input.scope === 'object' ? input.scope : {}
          if (!scope.remoteProjectId || !liveWork(scope.workId)) return sendJson(response, 404, { error: 'work_not_found' })
          return sendJson(response, 200, fieldInbox.apply({ remoteProjectId: String(scope.remoteProjectId), workId: Number(scope.workId) }, input.snapshot, { applyTasks: true }))
        }
        if (op === 'pending') { authorizeAction(context, { domain: 'operation', action: 'view' }); return sendJson(response, 200, fieldInbox.pending(workIds)) }
        if (op === 'dismiss' || op === 'applyItem') {
          const row = fieldInbox.get(input.id)
          if (!row || !workIds.includes(Number(row.work_id))) return sendJson(response, 404, { error: 'not_found', message: 'Registro do celular não encontrado.' })
          authorizeAction(context, { domain: 'operation', action: 'edit' })
          if (op === 'dismiss') { fieldInbox.mark(row.id, 'dismissed'); return sendJson(response, 200, { ok: true }) }
          if (row.kind !== 'issue') authorizeAction(context, { domain: 'rh', action: 'edit' })
          if (row.kind !== 'issue' && !time) return sendJson(response, 503, { error: 'time_unavailable' })
          try { return sendJson(response, 200, fieldInbox.applyItem({ id: row.id, funcionarioId: input.funcionarioId, overwrite: input.overwrite === true, workIds }, time)) }
          catch (error) { if (error?.code === 'PONTO_EXISTS') return sendJson(response, 409, { error: 'PONTO_EXISTS', message: error.message }); throw error }
        }
        if (op === 'progressList' || op === 'historyList') {
          authorizeAction(context, { domain: 'operation', action: 'view' })
          if (!liveWork(input.workId)) return sendJson(response, 404, { error: 'work_not_found' })
          return sendJson(response, 200, op === 'progressList' ? fieldInbox.progressList(Number(input.workId)) : fieldInbox.historyList({ workId: Number(input.workId), nivel: input.nivel, date: input.date, limit: input.limit }))
        }
        if (op === 'progressSave') {
          authorizeAction(context, { domain: 'operation', action: 'edit' })
          if (!liveWork(input.workId)) return sendJson(response, 404, { error: 'work_not_found' })
          return sendJson(response, 200, fieldInbox.progressSave(input))
        }
        return sendJson(response, 400, { error: 'invalid_operation' })
      }

      if (url.pathname === '/api/v1/field/rdo/link-manual') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!mobileRdoImport) return sendJson(response, 503, { error:'mobile_rdo_unavailable',message:'Importação do RDO indisponível.' })
        const context = await authenticateLanRequest(request,security)
        authorizeAction(context,{domain:'operation',action:'edit'})
        const input = await readJson(request)
        const scope = input.scope && typeof input.scope === 'object' && !Array.isArray(input.scope) ? input.scope : {}
        if (!context.companyId || String(scope.remoteCompanyId || '') !== String(context.companyId)) {
          return sendJson(response,403,{error:'tenant_mismatch',message:'Obra não vinculada à empresa autorizada neste servidor.'})
        }
        return sendJson(response,200,mobileRdoImport.linkManual({scope,date:input.date}))
      }

      if (url.pathname === '/api/v1/field/rdo/materials') {
        if (!['GET','POST'].includes(request.method)) return methodNotAllowed(response, ['GET','POST'])
        if (!rdoMaterials) return sendJson(response, 503, { error:'materials_unavailable', message:'Materiais do RDO indisponíveis.' })
        const context = await authenticateLanRequest(request, security)
        if (request.method === 'GET') {
          authorizeAction(context, { domain:'operation', action:'view' })
          return sendJson(response, 200, rdoMaterials.list(Number(url.searchParams.get('rdo_id'))))
        }
        authorizeAction(context, { domain:'operation', action:'edit' })
        authorizeAction(context, { domain:'finance', action:'edit' })
        return sendJson(response, 200, rdoMaterials.save(await readJson(request)))
      }

      if (url.pathname === '/api/v1/planning/overview') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!planning?.overview) return sendJson(response, 503, { error: 'planning_unavailable', message: 'Serviço central de Planejamento indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain: 'planning', action: 'view' })
        const obraId = Number(url.searchParams.get('obra_id'))
        return sendJson(response, 200, planning.overview(obraId))
      }

      if (url.pathname === '/api/v1/measurements/save') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!measurements?.save) return sendJson(response, 503, { error:'measurement_unavailable', message:'Serviço central de medições indisponível.' })
        const context = await authenticateLanRequest(request, security)
        const body = await readJson(request)
        authorizeAction(context, { domain:'planning', action:body.id ? 'edit' : 'create' })
        return sendJson(response, 200, measurements.save(body))
      }

      if (url.pathname === '/api/v1/received-notes' || url.pathname === '/api/v1/received-notes/summary' || /^\/api\/v1\/received-notes\/(?:report|costs|unclassified|classify|\d+(?:\/(?:attach|history))?)$/.test(url.pathname)) {
        if (!receivedNotes) return sendJson(response,503,{error:'notes_unavailable',message:'Arquivo de notas recebidas indisponível.'})
        const context=await authenticateLanRequest(request,security)
        const isWrite=request.method==='POST'||request.method==='PUT'
        const financeModules=Array.isArray(context.member?.modules)?context.member.modules:[]
        const hasFinance=context.member?.role==='admin'||financeModules.includes('finance')||(!isWrite&&financeModules.includes('dre'))
        if(!hasFinance) return sendJson(response,403,{error:'forbidden',message:'Acesso ao módulo Financeiro não autorizado.'})
        const isEdit=request.method==='PUT'||url.pathname==='/api/v1/received-notes/classify'
        authorizeAction(context,{domain:'finance',action:isEdit?'edit':isWrite?'create':'view'})
        if (url.pathname==='/api/v1/received-notes/classify') {
          if (request.method!=='POST') return methodNotAllowed(response,['POST'])
          return sendJson(response,200,receivedNotes.classify(await readJson(request),context.member?.memberId||context.device?.id))
        }
        if (url.pathname==='/api/v1/received-notes/costs' || url.pathname==='/api/v1/received-notes/unclassified') {
          if (request.method!=='GET') return methodNotAllowed(response,['GET'])
          const query=Object.fromEntries(['obra_id','limit','offset'].filter(key=>url.searchParams.has(key)).map(key=>[key,url.searchParams.get(key)]))
          return sendJson(response,200,url.pathname.endsWith('/costs')?receivedNotes.costs(query):receivedNotes.unclassified(query))
        }
        if (url.pathname==='/api/v1/received-notes') {
          if (request.method==='GET') return sendJson(response,200,receivedNotes.list(Number(url.searchParams.get('obra_id'))))
          if (request.method==='POST') return sendJson(response,201,receivedNotes.create(await readJson(request)))
          return methodNotAllowed(response,['GET','POST'])
        }
        if (url.pathname==='/api/v1/received-notes/report') {
          if (request.method!=='GET') return methodNotAllowed(response,['GET'])
          const query=Object.fromEntries(['obra_id','data_inicio','data_fim','frente_id','subfrente_id','fornecedor_id','limit','offset']
            .filter(key=>url.searchParams.has(key)).map(key=>[key,url.searchParams.get(key)]))
          return sendJson(response,200,receivedNotes.report(query))
        }
        if (url.pathname==='/api/v1/received-notes/summary') {
          if (request.method!=='GET') return methodNotAllowed(response,['GET'])
          return sendJson(response,200,receivedNotes.summary(Number(url.searchParams.get('obra_id'))))
        }
        const parts=url.pathname.split('/')
        const id=Number(parts[4])
        if (parts[5]==='attach') {
          if (request.method!=='POST') return methodNotAllowed(response,['POST'])
          const body=await readJson(request)
          return sendJson(response,200,receivedNotes.attach(id,body.documento_id))
        }
        if (parts[5]==='history') {
          if (request.method!=='GET') return methodNotAllowed(response,['GET'])
          return sendJson(response,200,receivedNotes.history(id))
        }
        if (request.method==='PUT') return sendJson(response,200,receivedNotes.update(id,await readJson(request)))
        if (request.method!=='GET') return methodNotAllowed(response,['GET','PUT'])
        return sendJson(response,200,receivedNotes.read(id))
      }

      if(['/api/v1/procurement/nfe-commit','/api/v1/procurement/nfe-details','/api/v1/procurement/nfe-receive','/api/v1/procurement/nfe-reverse'].includes(url.pathname)){
        if(request.method!=='POST')return methodNotAllowed(response,['POST'])
        const action=url.pathname.split('/').pop(),methods={'nfe-commit':'nfeCommit','nfe-details':'nfeDetails','nfe-receive':'nfeReceive','nfe-reverse':'nfeReverse'},method=methods[action]
        if(!procurement?.[method])return sendJson(response,503,{error:'procurement_unavailable'})
        const context=await authenticateLanRequest(request,security)
        authorizeAction(context,{domain:'finance',action:action==='nfe-details'?'view':'edit'})
        const payload=await readJson(request,action==='nfe-commit'?12*1024*1024:MAX_BODY_BYTES)
        const actor=String(context.member?.memberId||context.member?.id||context.member?.email||'')
        return sendJson(response,200,procurement[method](payload,actor))
      }
      if(url.pathname==='/api/v1/procurement/nfe-recognize'){
        if(request.method!=='POST')return methodNotAllowed(response,['POST'])
        if(!procurement?.nfeRecognize)return sendJson(response,503,{error:'procurement_unavailable'})
        const context=await authenticateLanRequest(request,security)
        authorizeAction(context,{domain:'finance',action:'view'})
        return sendJson(response,200,procurement.nfeRecognize(await readJson(request,12*1024*1024)))
      }
      if(url.pathname==='/api/v1/procurement/materials'||url.pathname==='/api/v1/procurement/material-aliases'){
        if(!['GET','POST'].includes(request.method))return methodNotAllowed(response,['GET','POST'])
        if(!procurement?.catalogPage)return sendJson(response,503,{error:'procurement_unavailable'})
        const context=await authenticateLanRequest(request,security)
        const write=request.method==='POST',aliases=url.pathname.endsWith('material-aliases')
        authorizeAction(context,{domain:'finance',action:write?'edit':'view'})
        if(!write)return sendJson(response,200,aliases?procurement.catalogAliases(Object.fromEntries(url.searchParams)):procurement.catalogPage(Object.fromEntries(url.searchParams)))
        const payload=await readJson(request)
        const actor=String(context.member?.id||context.member?.email||'')
        return sendJson(response,200,aliases?procurement.catalogConfirm(payload,actor):procurement.catalogSave(payload))
      }
      if (url.pathname === '/api/v1/procurement/stock-export') {
        if(request.method!=='GET')return methodNotAllowed(response,['GET'])
        if(!procurement?.stockExport)return sendJson(response,503,{error:'procurement_unavailable'})
        const context=await authenticateLanRequest(request,security)
        authorizeAction(context,{domain:'finance',action:'view'})
        return sendJson(response,200,procurement.stockExport(Object.fromEntries(url.searchParams)))
      }
      if(url.pathname==='/api/v1/procurement/material-reclassification/preview'||url.pathname==='/api/v1/procurement/material-reclassification/confirm'){
        if(request.method!=='POST')return methodNotAllowed(response,['POST'])
        if(!procurement?.reclassificationPreview)return sendJson(response,503,{error:'procurement_unavailable'})
        const context=await authenticateLanRequest(request,security),confirm=url.pathname.endsWith('/confirm')
        authorizeAction(context,{domain:'finance',action:confirm?'edit':'view'})
        const payload=await readJson(request)
        const actor=String(context.member?.id||context.member?.email||'')
        return sendJson(response,200,confirm?procurement.reclassificationConfirm(payload,actor):procurement.reclassificationPreview(payload))
      }
      if(url.pathname==='/api/v1/procurement/stock-revision'){
        if(request.method!=='GET')return methodNotAllowed(response,['GET'])
        if(!procurement?.stockRevision)return sendJson(response,503,{error:'procurement_unavailable'})
        const context=await authenticateLanRequest(request,security)
        authorizeAction(context,{domain:'finance',action:'view'})
        return sendJson(response,200,procurement.stockRevision(Object.fromEntries(url.searchParams)))
      }
      if (url.pathname === '/api/v1/procurement/stock-page') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!procurement?.stockPage) return sendJson(response,503,{error:'procurement_unavailable'})
        const context=await authenticateLanRequest(request,security)
        authorizeAction(context,{domain:'finance',action:'view'})
        return sendJson(response,200,procurement.stockPage(Object.fromEntries(url.searchParams)))
      }

      if (url.pathname === '/api/v1/procurement/summary') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!procurement?.summary) return sendJson(response, 503, { error:'procurement_unavailable', message:'Serviço central de compras indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain:'finance', action:'view' })
        return sendJson(response, 200, procurement.summary(Number(url.searchParams.get('obra_id'))))
      }

      if (url.pathname === '/api/v1/procurement/order') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!procurement?.createOrder) return sendJson(response, 503, { error:'procurement_unavailable', message:'Serviço central de compras indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain:'finance', action:'create' })
        return sendJson(response, 201, procurement.createOrder(await readJson(request)))
      }

      if (url.pathname === '/api/v1/procurement/receive') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!procurement?.receiveMaterial) return sendJson(response, 503, { error:'procurement_unavailable', message:'Serviço central de recebimento indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain:'finance', action:'edit' })
        return sendJson(response, 201, procurement.receiveMaterial(await readJson(request)))
      }

      if (url.pathname === '/api/v1/procurement/stock') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!procurement?.moveStock) return sendJson(response, 503, { error:'procurement_unavailable', message:'Serviço central de estoque indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain:'finance', action:'edit' })
        return sendJson(response, 201, procurement.moveStock(await readJson(request)))
      }

      if (url.pathname === '/api/v1/contracts/create') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!contracts?.create) return sendJson(response, 503, { error:'contracts_unavailable', message:'Serviço central de contratos indisponível.' })
        const context = await authenticateLanRequest(request, security)
        const body = await readJson(request)
        authorizeAction(context, { domain:'finance', action:body.id ? 'edit' : 'create' })
        return sendJson(response, body.id ? 200 : 201, contracts.create(body))
      }

      if (url.pathname === '/api/v1/contracts/addendum') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!contracts?.addendum) return sendJson(response, 503, { error:'contracts_unavailable', message:'Serviço central de aditivos indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain:'finance', action:'edit' })
        return sendJson(response, 201, contracts.addendum(await readJson(request)))
      }

      // B1/B2: contas bancárias e extratos, sem criar baixas em contas/pagamentos_conta.
      if (url.pathname === '/api/v1/finance/bank-accounts') {
        if (!['GET','POST'].includes(request.method)) return methodNotAllowed(response, ['GET','POST'])
        if (!bankFinance) return sendJson(response, 503, { error: 'bank_finance_unavailable', message: 'Financeiro bancário indisponível.' })
        const actor = await authenticateLanRequest(request, security)
        authorizeAction(actor, { domain: 'finance', action: request.method === 'GET' ? 'view' : 'create' })
        const data = request.method === 'GET' ? bankFinance.listAccounts(Object.fromEntries(url.searchParams.entries())) : bankFinance.saveAccount(await readJson(request))
        return sendJson(response, request.method === 'GET' ? 200 : 201, data)
      }

      // Saldo manual absoluto: não cria transação nem pagamento fictício.
      if (url.pathname === '/api/v1/finance/bank-balances') {
        if (!['GET','POST'].includes(request.method)) return methodNotAllowed(response,['GET','POST'])
        if (!bankFinance) return sendJson(response,503,{error:'bank_finance_unavailable'})
        const actor=await authenticateLanRequest(request,security)
        authorizeAction(actor,{domain:'finance',action:request.method==='GET'?'view':'approve'})
        if(request.method==='GET')return sendJson(response,200,bankFinance.listManualBalances(Object.fromEntries(url.searchParams.entries())))
        const body=await readJson(request)
        const saved=bankFinance.recordManualBalance({...body,actorId:String(actor.member?.memberId||actor.device?.id||'lan-user')})
        security?.appendAudit?.({actorMemberId:actor.member?.memberId,actorDeviceId:actor.device?.id,action:'finance_bank_manual_balance',targetType:'bank_account',targetId:String(saved.conta_bancaria_id),details:{empresaId:saved.empresa_id,date:saved.data,balanceId:saved.id}})
        return sendJson(response,201,saved)
      }

      const bankAccountMatch = url.pathname.match(/^\/api\/v1\/finance\/bank-accounts\/(\d+)\/?$/)
      if (bankAccountMatch) {
        if (request.method !== 'PATCH') return methodNotAllowed(response, ['PATCH'])
        if (!bankFinance) return sendJson(response, 503, { error: 'bank_finance_unavailable' })
        const actor = await authenticateLanRequest(request, security)
        authorizeAction(actor, { domain: 'finance', action: 'edit' })
        return sendJson(response, 200, bankFinance.saveAccount({ ...await readJson(request), id: Number(bankAccountMatch[1]) }))
      }

      if (url.pathname === '/api/v1/finance/bank-imports/preview' || url.pathname === '/api/v1/finance/bank-imports/confirm') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!bankFinance) return sendJson(response, 503, { error: 'bank_finance_unavailable' })
        const actor = await authenticateLanRequest(request, security)
        authorizeAction(actor, { domain: 'finance', action: url.pathname.endsWith('/confirm') ? 'create' : 'view' })
        const body = await readJson(request, 6 * 1024 * 1024)
        return sendJson(response, 200, url.pathname.endsWith('/confirm') ? bankFinance.confirmImport(body) : bankFinance.previewImport(body))
      }

      if (url.pathname === '/api/v1/finance/bank-imports' || url.pathname === '/api/v1/finance/bank-transactions') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!bankFinance) return sendJson(response, 503, { error: 'bank_finance_unavailable' })
        const actor = await authenticateLanRequest(request, security)
        authorizeAction(actor, { domain: 'finance', action: 'view' })
        const filters = Object.fromEntries(url.searchParams.entries())
        return sendJson(response, 200, url.pathname.endsWith('/bank-imports') ? bankFinance.listImports(filters) : bankFinance.listTransactions(filters))
      }


      // P1 B4/C2: catálogos do Financeiro e atribuição explícita de banco previsto.
      if (url.pathname === '/api/v1/finance/works' || url.pathname === '/api/v1/finance/planned-banks') {
        if (request.method !== 'GET' && !(url.pathname.endsWith('/planned-banks') && request.method === 'POST')) return methodNotAllowed(response, url.pathname.endsWith('/planned-banks') ? ['GET','POST'] : ['GET'])
        if (!bankFinance) return sendJson(response, 503, { error:'bank_finance_unavailable' })
        const actor = await authenticateLanRequest(request, security)
        authorizeAction(actor, { domain:'finance', action:request.method === 'GET' ? 'view' : 'edit' })
        if (request.method === 'POST') {
          const saved = bankFinance.assignPlannedBank(await readJson(request))
          security?.appendAudit?.({ actorMemberId:actor.member?.memberId, actorDeviceId:actor.device?.id, action:'finance_planned_bank_assigned', targetType:'conta', targetId:String(saved.conta_id), details:{ empresaId:saved.empresa_id, contaBancariaId:saved.conta_bancaria_id } })
          return sendJson(response, 200, saved)
        }
        const filters = Object.fromEntries(url.searchParams.entries())
        const data = url.pathname.endsWith('/works') ? bankFinance.listWorks(filters) : bankFinance.listPlannedAccounts(filters)
        return sendJson(response, 200, data)
      }

      // P0 B3: conciliação auditável de extratos com pagamentos já existentes.
      if (url.pathname === '/api/v1/finance/bank-reconciliation/suggestions' || url.pathname === '/api/v1/finance/bank-reconciliation') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!bankFinance) return sendJson(response, 503, { error:'bank_finance_unavailable' })
        const actor = await authenticateLanRequest(request, security)
        authorizeAction(actor, { domain:'finance', action:'view' })
        const filters = Object.fromEntries(url.searchParams.entries())
        return sendJson(response, 200, url.pathname.endsWith('/suggestions') ? bankFinance.suggestReconciliation(filters) : bankFinance.listReconciliations(filters))
      }

      if (url.pathname === '/api/v1/finance/bank-reconciliation/confirm' || url.pathname === '/api/v1/finance/bank-reconciliation/reverse') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!bankFinance) return sendJson(response, 503, { error:'bank_finance_unavailable' })
        const actor = await authenticateLanRequest(request, security)
        authorizeAction(actor, { domain:'finance', action:'approve' })
        const body = await readJson(request)
        // Do not trust a client-supplied audit actor. Bind to authenticated device/member.
        const payload = { ...body, actorId: String(actor.member?.memberId || actor.device?.id || 'lan-user') }
        return sendJson(response, 200, url.pathname.endsWith('/reverse') ? bankFinance.reverseReconciliation(payload) : bankFinance.confirmReconciliation(payload))
      }

      if (url.pathname === '/api/v1/finance/cash-flow') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!bankFinance) return sendJson(response, 503, { error:'bank_finance_unavailable' })
        const actor = await authenticateLanRequest(request, security)
        authorizeAction(actor, { domain:'finance', action:'view' })
        return sendJson(response, 200, bankFinance.cashFlow(Object.fromEntries(url.searchParams.entries())))
      }


      // P2: relatórios e simulações servem ao Desktop. Não criam interface Web.
      if (url.pathname === '/api/v1/finance/bank-period/audit' ||
          url.pathname === '/api/v1/finance/bank-period/status' ||
          url.pathname === '/api/v1/finance/bank-period/events' ||
          url.pathname === '/api/v1/finance/cash-report') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!bankFinance) return sendJson(response, 503, { error:'bank_finance_unavailable' })
        const actor = await authenticateLanRequest(request, security)
        authorizeAction(actor, { domain:'finance', action:'view' })
        const args = Object.fromEntries(url.searchParams.entries())
        const action = url.pathname.split('/').at(-1)
        const result = action === 'audit' ? bankFinance.auditPeriod(args) :
          action === 'status' ? bankFinance.periodStatus(args) :
          action === 'events' ? bankFinance.periodEvents(args) : bankFinance.cashReport(args)
        return sendJson(response, 200, result)
      }
      if (url.pathname === '/api/v1/finance/bank-period/close' ||
          url.pathname === '/api/v1/finance/bank-period/reopen') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!bankFinance) return sendJson(response, 503, { error:'bank_finance_unavailable' })
        const actor = await authenticateLanRequest(request, security)
        authorizeAction(actor, { domain:'finance', action:'approve' })
        const body = await readJson(request)
        const args = { ...body, actorId:String(actor.member?.memberId || actor.device?.id || 'lan-user') }
        return sendJson(response, 200, url.pathname.endsWith('/close') ? bankFinance.closePeriod(args) : bankFinance.reopenPeriod(args))
      }
      // Desktop C4: o usuário captura explicitamente uma previsão histórica na fonte de dados canônica.
      if (url.pathname === '/api/v1/finance/forecast-snapshots') {
        if (!['GET','POST'].includes(request.method)) return methodNotAllowed(response, ['GET','POST'])
        if (!bankFinance) return sendJson(response, 503, { error:'bank_finance_unavailable' })
        const actor = await authenticateLanRequest(request, security)
        authorizeAction(actor, { domain:'finance', action:request.method==='GET'?'view':'approve' })
        if (request.method==='GET') return sendJson(response, 200, bankFinance.listForecasts(Object.fromEntries(url.searchParams.entries())))
        const input=await readJson(request)
        return sendJson(response, 201, bankFinance.captureForecast({ ...input, actorId:String(actor.member?.memberId || actor.device?.id || 'lan-user') }))
      }
      if (url.pathname === '/api/v1/finance/cash-simulate') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!bankFinance) return sendJson(response, 503, { error:'bank_finance_unavailable' })
        const actor = await authenticateLanRequest(request, security)
        authorizeAction(actor, { domain:'finance', action:'view' })
        return sendJson(response, 200, bankFinance.simulateCashFlow(await readJson(request)))
      }

      const financePaymentMatch = url.pathname.match(FINANCE_PAYMENT_ROUTE)
      if (financePaymentMatch) {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!finance?.accountPayment) return sendJson(response, 503, { error: 'finance_unavailable', message: 'Serviço financeiro central indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain: 'finance', action: 'approve' })
        const body = await readJson(request)
        return sendJson(response, 200, finance.accountPayment(Number(financePaymentMatch[1]), body.payment || {}, body.requestId))
      }

      const financePaymentsMatch = url.pathname.match(FINANCE_PAYMENTS_ROUTE)
      if (financePaymentsMatch) {
        const reverse = Boolean(financePaymentsMatch[2])
        if (request.method !== (reverse ? 'POST' : 'GET')) return methodNotAllowed(response, [reverse ? 'POST' : 'GET'])
        if (!finance?.accountPayments) return sendJson(response, 503, { error: 'finance_unavailable', message: 'Serviço financeiro central indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain: 'finance', action: reverse ? 'approve' : 'view' })
        const id = Number(financePaymentsMatch[1])
        if (!reverse) return sendJson(response, 200, finance.accountPayments(id))
        const actor = String(context.member?.email || context.member?.name || context.member?.memberId || context.device?.id || '')
        return sendJson(response, 200, finance.reversePayments(id, await readJson(request), actor))
      }

      if (url.pathname === '/api/v1/finance/accounts/settle') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!finance?.settleAccounts) return sendJson(response, 503, { error: 'finance_unavailable', message: 'Serviço financeiro central indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain: 'finance', action: 'approve' })
        return sendJson(response, 200, finance.settleAccounts(await readJson(request)))
      }

      if (url.pathname === '/api/v1/finance/dre') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!finance?.dre) return sendJson(response, 503, { error: 'finance_unavailable', message: 'Serviço financeiro central indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain: 'finance', action: 'view' })
        const filters = Object.fromEntries(url.searchParams.entries())
        return sendJson(response, 200, finance.dre(filters))
      }

      if (url.pathname === '/api/v1/finance/dashboard') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!finance?.dashboard) return sendJson(response, 503, { error: 'finance_unavailable', message: 'Serviço financeiro central indisponível.' })
        const context = await authenticateLanRequest(request, security)
        authorizeAction(context, { domain: 'finance', action: 'view' })
        const filters = Object.fromEntries(url.searchParams.entries())
        return sendJson(response, 200, finance.dashboard(filters))
      }

      if (url.pathname === '/api/v1/rh/catalog/compensation-policy') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!compensationPolicy?.save) return sendJson(response, 503, { error: 'rh_unavailable', message: 'Política central de remuneração indisponível.' })
        await authorizeRh(request, security, 'edit')
        return sendJson(response, 200, compensationPolicy.save(await readJson(request)))
      }

      if (url.pathname === '/api/v1/rh/payroll/import/preview') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!payroll?.importPreview) return sendJson(response, 503, { error:'rh_unavailable', message:'Importação da folha indisponível.' })
        await authorizeRh(request, security, 'view')
        return sendJson(response, 200, payroll.importPreview(await readJson(request)))
      }

      if (url.pathname === '/api/v1/rh/payroll/import/commit') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!payroll?.importCommit) return sendJson(response, 503, { error:'rh_unavailable', message:'Importação da folha indisponível.' })
        await authorizeRh(request, security, 'edit')
        return sendJson(response, 200, payroll.importCommit(await readJson(request)))
      }

      if (url.pathname === '/api/v1/rh/payroll/import/history') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!payroll?.importHistory) return sendJson(response, 503, { error:'rh_unavailable', message:'Histórico de importação indisponível.' })
        await authorizeRh(request, security, 'view')
        return sendJson(response, 200, payroll.importHistory(Number(url.searchParams.get('limit')) || 12))
      }

      if (url.pathname === '/api/v1/rh/payroll/import/undo') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!payroll?.importUndo) return sendJson(response, 503, { error:'rh_unavailable', message:'Desfazer importação indisponível.' })
        await authorizeRh(request, security, 'edit')
        const body = await readJson(request)
        return sendJson(response, 200, payroll.importUndo(body.importacao_id))
      }

      if (url.pathname === '/api/v1/rh/payroll/overview') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!payroll?.overview) return sendJson(response, 503, { error: 'rh_unavailable', message: 'Visão geral da folha central indisponível.' })
        await authorizeRh(request, security, 'view')
        return sendJson(response, 200, payroll.overview(await readJson(request)))
      }

      if (url.pathname === '/api/v1/rh/payroll/employee') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!payroll?.getEmployee) return sendJson(response, 503, { error: 'rh_unavailable', message: 'Folha central indisponível.' })
        await authorizeRh(request, security, 'view')
        return sendJson(response, 200, payroll.getEmployee(await readJson(request)))
      }

      if (url.pathname === '/api/v1/rh/payroll/generate') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!payroll?.generate) return sendJson(response, 503, { error: 'rh_unavailable', message: 'Folha central indisponível.' })
        await authorizeRh(request, security, 'edit')
        return sendJson(response, 200, payroll.generate(await readJson(request)))
      }

      if (url.pathname === '/api/v1/rh/payroll/save-variable') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!payroll?.saveVariable) return sendJson(response, 503, { error: 'rh_unavailable', message: 'Folha central indisponível.' })
        await authorizeRh(request, security, 'edit')
        return sendJson(response, 200, payroll.saveVariable(await readJson(request)))
      }

      if (url.pathname === '/api/v1/rh/payroll/remove-variable') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!payroll?.removeVariable) return sendJson(response, 503, { error: 'rh_unavailable', message: 'Folha central indisponível.' })
        await authorizeRh(request, security, 'edit')
        const body = await readJson(request)
        return sendJson(response, 200, { ok: payroll.removeVariable(body.id) })
      }

      if (url.pathname === '/api/v1/rh/payroll/confirm-receipt-credits') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!payroll?.confirmReceiptCredits) return sendJson(response, 503, { error: 'rh_unavailable', message: 'Folha central indisponível.' })
        await authorizeRh(request, security, 'approve')
        return sendJson(response, 200, payroll.confirmReceiptCredits(await readJson(request)))
      }

      if (url.pathname === '/api/v1/rh/payroll/confirm') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!payroll?.confirm) return sendJson(response, 503, { error: 'rh_unavailable', message: 'Folha central indisponível.' })
        await authorizeRh(request, security, 'approve')
        return sendJson(response, 200, payroll.confirm(await readJson(request)))
      }

      if (url.pathname === '/api/v1/rh/payroll/pending') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!payroll?.pending) return sendJson(response, 503, { error: 'rh_unavailable', message: 'Folha central indisponível.' })
        await authorizeRh(request, security, 'view')
        const body = await readJson(request)
        return sendJson(response, 200, payroll.pending(body.competencia))
      }

      if (url.pathname === '/api/v1/rh/time/get') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!time?.get) return sendJson(response, 503, { error: 'rh_unavailable', message: 'Ponto central indisponível.' })
        await authorizeRh(request, security, 'view')
        return sendJson(response, 200, time.get(await readJson(request)))
      }

      if (url.pathname === '/api/v1/rh/time/auto-fill') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!time?.autoFill) return sendJson(response, 503, { error: 'rh_unavailable', message: 'Ponto central indisponível.' })
        await authorizeRh(request, security, 'edit')
        return sendJson(response, 200, time.autoFill(await readJson(request)))
      }

      if (url.pathname === '/api/v1/rh/time/save') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!time?.save) return sendJson(response, 503, { error: 'rh_unavailable', message: 'Ponto central indisponível.' })
        await authorizeRh(request, security, 'edit')
        return sendJson(response, 200, time.save(await readJson(request)))
      }

      if (url.pathname === '/api/v1/rh/time/document-context') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!time?.documentContext) return sendJson(response, 503, { error: 'rh_unavailable', message: 'Contexto central de documentos indisponível.' })
        await authorizeRh(request, security, 'view')
        return sendJson(response, 200, time.documentContext(await readJson(request)))
      }

      if (url.pathname === '/api/v1/migrations/start') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!migration?.start) return sendJson(response, 503, { error: 'migration_unavailable', message: 'Migração central indisponível.' })
        const actor = await authenticateLanRequest(request, security)
        requireAdminContext(actor)
        return sendJson(response, 201, migration.start(await readJson(request), actor))
      }

      const migrationMatch = url.pathname.match(MIGRATION_ROUTE)
      if (migrationMatch) {
        if (!migration) return sendJson(response, 503, { error: 'migration_unavailable', message: 'Migração central indisponível.' })
        const migrationId = decodeURIComponent(migrationMatch[1])
        const action = migrationMatch[2]
        const actor = await authenticateLanRequest(request, security)
        if (action === 'status') {
          if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
          return sendJson(response, 200, migration.status(migrationId, actor))
        }
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        requireAdminContext(actor)
        if (action === 'record') return sendJson(response, 201, migration.importRecord(migrationId, await readJson(request, MAX_DOCUMENT_BODY_BYTES), actor))
        if (action === 'validate') return sendJson(response, 200, migration.validate(migrationId, actor))
        if (action === 'commit') return sendJson(response, 200, migration.commit(migrationId, actor))
        if (action === 'rollback') return sendJson(response, 200, migration.rollback(migrationId, actor))
      }

      if (url.pathname === '/api/v1/setup/status') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        const state = identity?.state?.() || security?.serverState?.()
        if (!state?.serverId) return sendJson(response, 503, { error: 'setup_unavailable' })
        return sendJson(response, 200, { claimed: !!state.claimed, serverId: state.serverId })
      }

      if (url.pathname === '/api/v1/setup/claim') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        return await handleSetupClaim(request, response, { security, identity, cloudAuthority, cloudBaseUrl })
      }

      if (url.pathname === '/api/v1/pair/enroll') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!pairingService?.enrollAuthorized || !cloudAuthority?.redeemEnrollment) return sendJson(response, 503, { error: 'enrollment_unavailable' })
        const body = await readJson(request)
        const state = security?.serverState?.() || identity?.state?.()
        if (!state?.claimed || !state?.serverId || !state?.serverToken || !state?.companyId) {
          return sendJson(response, 409, { error: 'server_not_claimed', message: 'O servidor local ainda não foi vinculado à empresa.' })
        }
        const redeemed = await cloudAuthority.redeemEnrollment({
          serverToken: state.serverToken,
          serverId: state.serverId,
          enrollmentToken: body.enrollmentToken,
          installationId: body.installationId
        })
        if (String(redeemed?.serverId || '') !== String(state.serverId) || String(redeemed?.companyId || '') !== String(state.companyId)) {
          return sendJson(response, 403, { error: 'enrollment_tenant_mismatch', message: 'A matrícula não pertence a este servidor da empresa.' })
        }
        if (redeemed?.snapshot) security?.replaceSnapshot?.(redeemed.snapshot)
        const result = pairingService.enrollAuthorized({
          memberId: redeemed.memberId,
          installationId: body.installationId,
          deviceName: body.deviceName || redeemed.deviceName
        })
        return sendJson(response, 201, result)
      }

      if (url.pathname === '/api/v1/pair/claim') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!pairingService?.claim) return sendJson(response, 503, { error: 'pairing_unavailable' })
        const body = await readJson(request)
        const result = pairingService.claim({
          code: body.code,
          installationId: body.installationId,
          deviceName: body.deviceName,
          clientKey: request.socket?.remoteAddress || 'unknown'
        })
        return sendJson(response, 201, result)
      }

      if (url.pathname === '/api/v1/admin/status') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        const actor = await authenticateLanRequest(request, security)
        requireAdminContext(actor)
        const state = security?.serverState?.() || {}
        const lastRefreshMs = state.lastCloudRefreshAt ? Date.parse(state.lastCloudRefreshAt) : NaN
        const stale = !Number.isFinite(lastRefreshMs) || nowMs() - lastRefreshMs > identityStaleMs
        return sendJson(response, 200, {
          company: { id: state.companyId || null, name: state.companyName || null },
          revision: state.identityRevision || null,
          lastCloudRefreshAt: state.lastCloudRefreshAt || null,
          deviceCount: security?.listDevices?.().length || 0,
          stale
        })
      }

      if (url.pathname === '/api/v1/admin/identity/refresh') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        const actor = await authenticateLanRequest(request, security)
        requireAdminContext(actor)
        try {
          const state = await refreshIdentitySnapshot({ security, cloudAuthority })
          return sendJson(response, 200, { ok: true, revision: state.identityRevision || null, lastCloudRefreshAt: state.lastCloudRefreshAt || null })
        } catch {
          return sendJson(response, 503, { error: 'identity_refresh_failed', message: 'Não foi possível atualizar as permissões pela Cloud. O último snapshot válido foi preservado.' })
        }
      }

      if (url.pathname === '/api/v1/admin/pairing') {
        if (request.method !== 'POST') return methodNotAllowed(response, ['POST'])
        if (!pairingService?.createInvitation) return sendJson(response, 503, { error: 'pairing_unavailable' })
        const actor = await authenticateLanRequest(request, security)
        const body = await readJson(request)
        return sendJson(response, 201, pairingService.createInvitation({ actor, targetMemberId: body.targetMemberId }))
      }

      if (url.pathname === '/api/v1/admin/devices') {
        if (request.method !== 'GET') return methodNotAllowed(response, ['GET'])
        if (!pairingService?.listDevices) return sendJson(response, 503, { error: 'pairing_unavailable' })
        const actor = await authenticateLanRequest(request, security)
        return sendJson(response, 200, { devices: pairingService.listDevices(actor) })
      }

      const adminDeviceMatch = url.pathname.match(ADMIN_DEVICE_ROUTE)
      if (adminDeviceMatch) {
        if (request.method !== 'PUT') return methodNotAllowed(response, ['PUT'])
        if (!pairingService?.setDeviceStatus) return sendJson(response, 503, { error: 'pairing_unavailable' })
        const actor = await authenticateLanRequest(request, security)
        const body = await readJson(request)
        const device = pairingService.setDeviceStatus({ actor, deviceId: decodeURIComponent(adminDeviceMatch[1]), status: body.status })
        return sendJson(response, 200, { device })
      }

      const entityMatch = url.pathname.match(ENTITY_ROUTE)
      if (entityMatch) {
        const context = await authenticateLanRequest(request, security)
        return await handleEntityRequest(request, response, url, repository, versionedRepository, entityMatch, context)
      }

      return sendJson(response, 404, { error: 'not_found' })
    } catch (error) {
      if (error instanceof LanAuthorizationError || error instanceof PairingError) return sendJson(response, error.status, { error: error.code, message: error.message })
      if (error instanceof RevisionConflictError) {
        return sendJson(response, 409, {
          error: error.code,
          resourceType: error.resourceType,
          resourceId: error.resourceId,
          expectedRevision: error.expectedRevision,
          currentRevision: error.currentRevision,
          current: error.current
        })
      }
      if (error?.code === 'invalid_json') return sendJson(response, 400, { error: 'invalid_json', message: error.message })
      if (error?.code === 'payload_too_large') return sendJson(response, 413, { error: 'payload_too_large', message: error.message })
      const message = error instanceof Error ? error.message : String(error)
      return sendJson(response, 400, { error: 'validation_error', message })
    }
  })
}
