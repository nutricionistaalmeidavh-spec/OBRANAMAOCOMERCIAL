const {centralWorkOverview}=require('./works-overview-core.mjs')
class WorksService {
  constructor({ db, dataAccess = null, moduleStorage = null }) {
    this.db = db
    this.dataAccess = dataAccess
    this.moduleStorage = moduleStorage
  }

  moduleState(module) {
    return this.moduleStorage?.state?.(module)?.state || 'local'
  }

  async overview(obraId) {
    if (!this.dataAccess || this.moduleState('core') !== 'central-active') return this.db.workOverview(obraId)
    return this.centralOverview(Number(obraId))
  }

  async centralOverview(obraId) {return centralWorkOverview(this.dataAccess,module=>this.moduleState(module),obraId)}

  timeline(obraId) {
    const rows = this.db.db.prepare(`
      SELECT entidade, entidade_id, acao, dados, created_at
      FROM auditoria
      WHERE (entidade='obras' AND entidade_id=?)
         OR (entidade IN ('contas','medicoes','cronograma_etapas','rdos','solicitacoes_compra','pedidos_compra','contratos_obra')
             AND dados LIKE ?)
      ORDER BY created_at DESC LIMIT 100
    `).all(Number(obraId), `%\"obra_id\":${Number(obraId)}%`)
    return rows.map((row) => ({ ...row, dados: JSON.parse(row.dados || '{}') }))
  }
}
module.exports = { WorksService }
