class RhSourceService {
  constructor({ localPayroll, localTime, lanClient, moduleStorage }) {
    this.localPayroll = localPayroll
    this.localTime = localTime
    this.lanClient = lanClient
    this.moduleStorage = moduleStorage
    this.payrollRevisions = new Map()
    this.timeRevisions = new Map()
  }

  state() {
    return this.moduleStorage.state('rh').state
  }

  blocked() {
    throw new Error('O RH central ainda não está ativo neste computador; nenhum dado será salvo localmente como fallback.')
  }

  payrollKey(payload = {}) {
    return `${Number(payload.funcionario_id)}:${String(payload.competencia || '')}`
  }

  timeKey(payload = {}) {
    return `${Number(payload.funcionario_id)}:${String(payload.competencia || '')}`
  }

  async localOrCentral(localCall, centralCall) {
    const state = this.state()
    if (state === 'local' || state === 'migration-required') return await localCall()
    if (state === 'central-active') return await centralCall()
    return this.blocked()
  }

  async getEmployee(payload) {
    return this.localOrCentral(
      () => this.localPayroll.getEmployee(payload),
      async () => {
        const result = await this.lanClient.payrollEmployee(payload)
        if (Number.isFinite(Number(result?.sheet?.revision))) this.payrollRevisions.set(this.payrollKey(payload), Number(result.sheet.revision))
        return result
      }
    )
  }

  async saveVariable(payload) {
    return this.localOrCentral(
      () => this.localPayroll.saveVariable(payload),
      () => this.lanClient.payrollSaveVariable(payload)
    )
  }

  async removeVariable(id) {
    return this.localOrCentral(
      () => this.localPayroll.removeVariable(id),
      () => this.lanClient.payrollRemoveVariable(id)
    )
  }

  async confirmReceiptCredits(payload) {
    return this.localOrCentral(
      () => this.localPayroll.confirmReceiptCredits(payload),
      () => this.lanClient.payrollConfirmReceiptCredits(payload)
    )
  }

  async confirm(payload) {
    return this.localOrCentral(
      () => this.localPayroll.confirm(payload),
      async () => {
        const key = this.payrollKey(payload)
        const expectedRevision = payload.expectedRevision ?? this.payrollRevisions.get(key)
        const result = await this.lanClient.payrollConfirm({ ...payload, expectedRevision })
        if (Number.isFinite(Number(result?.sheetRevision))) this.payrollRevisions.set(key, Number(result.sheetRevision))
        return result
      }
    )
  }

  async overview(payload) {
    return this.localOrCentral(
      () => this.localPayroll.overview(payload),
      () => this.lanClient.payrollOverview(payload)
    )
  }

  async importPreview(payload) {
    return this.localOrCentral(
      () => this.localPayroll.importPreview(payload),
      () => this.lanClient.payrollImportPreview(payload)
    )
  }

  async importCommit(payload) {
    return this.localOrCentral(
      () => this.localPayroll.importCommit(payload),
      () => this.lanClient.payrollImportCommit(payload)
    )
  }

  async importHistory(limit) {
    return this.localOrCentral(
      () => this.localPayroll.importHistory(limit),
      () => this.lanClient.payrollImportHistory(limit)
    )
  }

  async importUndo(importacaoId) {
    return this.localOrCentral(
      () => this.localPayroll.importUndo(importacaoId),
      () => this.lanClient.payrollImportUndo(importacaoId)
    )
  }

  async pending(competencia) {
    return this.localOrCentral(
      () => this.localPayroll.pending(competencia),
      () => this.lanClient.payrollPending(competencia)
    )
  }

  async timeGet(payload) {
    return this.localOrCentral(
      () => this.localTime.get(payload),
      async () => {
        const result = await this.lanClient.timeGet(payload)
        if (Number.isFinite(Number(result?.point?.revision))) this.timeRevisions.set(this.timeKey(payload), Number(result.point.revision))
        return result
      }
    )
  }

  async timeAutoFill(payload) {
    return this.localOrCentral(
      () => this.localTime.autoFill(payload),
      async () => {
        const key = this.timeKey(payload)
        const expectedRevision = payload.expectedRevision ?? this.timeRevisions.get(key)
        const result = await this.lanClient.timeAutoFill({ ...payload, expectedRevision })
        if (Number.isFinite(Number(result?.point?.revision))) this.timeRevisions.set(key, Number(result.point.revision))
        return result
      }
    )
  }

  // Um servidor anterior gravaria o atestado como dia trabalhado, sem avisar.
  async requireAtestadoSupport(payload) {
    if (this.atestadoSupported || !payload?.marks?.some(mark => mark.tipo === 'atestado')) return
    const capabilities = await this.lanClient.syncSourceCapabilities()
    if (!capabilities?.features?.includes('ponto-atestado-v1')) {
      throw Object.assign(new Error('O Obra na Mão Server desta empresa precisa ser atualizado para registrar atestado no ponto. Nada foi salvo.'), { code: 'SERVER_UPDATE_REQUIRED' })
    }
    this.atestadoSupported = true
  }

  async timeSave(payload) {
    return this.localOrCentral(
      () => this.localTime.save(payload),
      async () => {
        await this.requireAtestadoSupport(payload)
        const key = this.timeKey(payload)
        const expectedRevision = payload.expectedRevision ?? this.timeRevisions.get(key)
        const result = await this.lanClient.timeSave({ ...payload, expectedRevision })
        if (Number.isFinite(Number(result?.point?.revision))) this.timeRevisions.set(key, Number(result.point.revision))
        return result
      }
    )
  }

  async timeDocumentContext(payload) {
    const state = this.state()
    if (state === 'central-active') {
      const result = await this.lanClient.timeDocumentContext(payload)
      if (Number.isFinite(Number(result?.point?.revision))) this.timeRevisions.set(this.timeKey(payload), Number(result.point.revision))
      return result
    }
    if (state === 'central-ready') return this.blocked()
    if (typeof this.localTime.documentContext === 'function') return await this.localTime.documentContext(payload)
    return null
  }

  get(payload) { return this.timeGet(payload) }
  autoFill(payload) { return this.timeAutoFill(payload) }
  save(payload) { return this.timeSave(payload) }
}

module.exports = { RhSourceService }
