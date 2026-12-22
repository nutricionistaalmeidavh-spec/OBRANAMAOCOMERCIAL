const { randomUUID: defaultRandomUUID } = require('node:crypto')

class ProcurementSourceService {
  constructor({ local, lanClient, moduleStorage, notes, randomUUID = defaultRandomUUID }) {
    this.local = local
    this.notes = notes
    this.lanClient = lanClient
    this.moduleStorage = moduleStorage
    this.randomUUID = randomUUID
    this.pending = new Map()
  }

  state() { const info=this.moduleStorage.state('finance',{routingOnly:true}); if(info.state==='migration-required'&&(info.contractUpgradeRequired||Number(info.contractVersion||0)>0))return 'central-upgrade-blocked';return info.state }
  blocked() { throw new Error('Compras/estoque centrais ainda não estão ativos; nenhum dado será salvo localmente como fallback.') }

  key(kind, payload) {
    return kind + ':' + JSON.stringify(payload || {})
  }

  requestId(kind, payload) {
    const key = this.key(kind, payload)
    if (!this.pending.has(key)) this.pending.set(key, this.randomUUID())
    return { key, requestId:this.pending.get(key) }
  }

  async central(kind, payload, fn) {
    const { key, requestId } = this.requestId(kind, payload)
    try {
      const result = await fn(requestId)
      this.pending.delete(key)
      return result
    } catch (error) {
      throw error
    }
  }

  async reclassificationPreview(payload){const state=this.state();if(state==='local'||state==='migration-required')return this.local.reclassificationPreview(payload);if(state==='central-active')return this.lanClient.reclassificationPreview(payload);return this.blocked()}
  async reclassificationConfirm(payload,actor){const state=this.state();if(state==='local'||state==='migration-required')return this.local.reclassificationConfirm(payload,actor);if(state==='central-active')return this.lanClient.reclassificationConfirm(payload);return this.blocked()}
  async stockRevision(filters){const state=this.state();if(state==='local'||state==='migration-required')return this.local.stockRevision(filters);if(state==='central-active')return this.lanClient.procurementStockRevision(filters);return this.blocked()}
  async nfeOperation(method,payload,actor){const state=this.state();if(state==='local')return this.local[method](payload,actor);if(state==='central-active')return this.lanClient[method](payload);return this.blocked()}
  async nfeCommit(payload){return this.nfeOperation('nfeCommit',payload)}
  async nfeDetails(payload){return this.nfeOperation('nfeDetails',payload)}
  async nfeReceive(payload){return this.nfeOperation('nfeReceive',payload)}
  async nfeReverse(payload,actor){return this.nfeOperation('nfeReverse',payload,actor)}
  async nfeRecognize(payload){const state=this.state();if(state==='local'||state==='migration-required')return this.local.nfeRecognize(payload);if(state==='central-active')return this.lanClient.nfeRecognize(payload);return this.blocked()}
  async catalogPage(filters){const state=this.state();if(state==='local'||state==='migration-required')return this.local.catalogPage(filters);if(state==='central-active')return this.lanClient.catalogPage(filters);return this.blocked()}
  async catalogAliases(filters){const state=this.state();if(state==='local'||state==='migration-required')return this.local.catalogAliases(filters);if(state==='central-active')return this.lanClient.catalogAliases(filters);return this.blocked()}
  async catalogSave(payload){const state=this.state();if(state==='local'||state==='migration-required')return this.local.catalogSave(payload);if(state==='central-active')return this.lanClient.catalogSave(payload);return this.blocked()}
  async catalogConfirm(payload,actor){const state=this.state();if(state==='local'||state==='migration-required')return this.local.catalogConfirm(payload,actor);if(state==='central-active')return this.lanClient.catalogConfirm(payload);return this.blocked()}

  async stockExport(filters){const state=this.state();if(state==='local'||state==='migration-required')return this.local.stockExport(filters);if(state==='central-active')return this.lanClient.procurementStockExport(filters);return this.blocked()}

  async stockPage(filters) {
    const state=this.state()
    if(state==='local'||state==='migration-required')return this.local.stockPage(filters)
    if(state==='central-active')return this.lanClient.procurementStockPage(filters)
    return this.blocked()
  }

  async summary(obraId) {
    const state = this.state()
    if (state === 'local' || state === 'migration-required') return this.local.summary(obraId)
    if (state === 'central-active') return this.lanClient.procurementSummary(obraId)
    return this.blocked()
  }

  async createOrder(payload) {
    const state = this.state()
    if (state === 'local' || state === 'migration-required') return this.local.createOrder(payload)
    if (state !== 'central-active') return this.blocked()
    return this.central('order', payload, requestId => this.lanClient.procurementCreateOrder({ ...payload, requestId }))
  }

  async receiveMaterial(payload) {
    const state = this.state()
    if (state === 'local' || state === 'migration-required') return this.local.receiveMaterial(payload)
    if (state !== 'central-active') return this.blocked()
    return this.central('receive', payload, requestId => this.lanClient.procurementReceiveMaterial({ ...payload, requestId }))
  }

  async receiveMany(payload) {
    const state=this.state()
    if(state==='local'||state==='migration-required')return this.local.receiveMany(payload)
    if(state==='central-active')throw new Error('Recebimento em lote ainda não homologado no servidor. Use recebimentos individuais, que são sincronizados.')
    return this.blocked()
  }

  async moveStock(payload) {
    const state = this.state()
    if (state === 'local' || state === 'migration-required') return this.local.moveStock(payload)
    if (state !== 'central-active') return this.blocked()
    return this.central('stock', payload, requestId => this.lanClient.procurementMoveStock({ ...payload, requestId }))
  }
  async listReceivedNotes(obraId) {
    const state=this.state()
    if (state==='local'||state==='migration-required') return this.notes.list(obraId)
    if (state==='central-active') return this.lanClient.receivedNotesList(obraId)
    return this.blocked()
  }
  async getReceivedNote(id) {
    const state=this.state()
    if (state==='local'||state==='migration-required') return this.notes.read(id)
    if (state==='central-active') return this.lanClient.receivedNotesGet(id)
    return this.blocked()
  }
  async receivedNotesSummary(obraId) {
    const state=this.state()
    if (state==='local'||state==='migration-required') return this.notes.summary(obraId)
    if (state==='central-active') return this.lanClient.receivedNotesSummary(obraId)
    return this.blocked()
  }
  async receivedCostsReport(filters) {
    const state=this.state()
    if(state==='local'||state==='migration-required')return this.notes.report(filters)
    if(state==='central-active')return this.lanClient.receivedNotesReport(filters)
    return this.blocked()
  }
  /** Operações novas: um servidor da empresa ainda não atualizado responde 404 ou 405. */
  async notesOperation(local,remote) {
    const state=this.state()
    if(state==='local'||state==='migration-required')return local(this.notes)
    if(state!=='central-active')return this.blocked()
    try{return await remote(this.lanClient)}
    catch(error){if(/respondeu HTTP 40[45]\.$/.test(String(error?.message)))throw new Error('Atualize o Obra na Mão Server para usar esta função.');throw error}
  }
  async workCosts(filters) { return this.notesOperation(notes=>notes.costs(filters),client=>client.workCosts(filters)) }
  async unclassifiedAccounts(filters) { return this.notesOperation(notes=>notes.unclassified(filters),client=>client.unclassifiedAccounts(filters)) }
  async classifyAccounts(payload) { return this.notesOperation(notes=>notes.classify(payload),client=>client.classifyAccounts(payload)) }
  async updateReceivedNote(id,payload) { return this.notesOperation(notes=>notes.update(id,payload),client=>client.receivedNotesUpdate(id,payload)) }
  async receivedNoteHistory(id) { return this.notesOperation(notes=>notes.history(id),client=>client.receivedNotesHistory(id)) }
  async createReceivedNote(payload) {
    const state=this.state()
    if (state==='local'||state==='migration-required') return this.notes.create(payload)
    if (state!=='central-active') return this.blocked()
    return this.central('received-note',payload,requestId=>this.lanClient.receivedNotesCreate({...payload,requestId}))
  }
  async attachReceivedNote(id,documentId) {
    const state=this.state()
    if (state==='local'||state==='migration-required') return this.notes.attach(id,documentId)
    if (state==='central-active') return this.lanClient.receivedNotesAttach(id,documentId)
    return this.blocked()
  }

}

module.exports = { ProcurementSourceService }
