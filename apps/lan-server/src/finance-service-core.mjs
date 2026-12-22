const CLOSED_ACCOUNT_STATUSES = new Set(['pago', 'recebido', 'quitado', 'cancelado'])

export function createFinanceServiceClass({paymentStatus}) {
return class FinanceService {
  constructor({ repository, now = Date.now }) {
    this.repository = repository
    this.now = now
  }

  get db() {
    if (!this.repository?.connection) throw new Error('Repositório financeiro central indisponível.')
    return this.repository.connection()
  }

  paymentResult(account, paymentRow) {
    const paid = Number(this.db.prepare('SELECT COALESCE(SUM(valor_centavos),0) AS total FROM pagamentos_conta WHERE conta_id=? AND id<=?').get(account.id, paymentRow.id)?.total || 0)
    return {
      ...account,
      status: paymentStatus(account, paid),
      data_efetiva: paymentRow.data,
      pago_centavos: paid
    }
  }

  accountPayment(contaId, payment, requestId) {
    const id = Number(contaId)
    const key = String(requestId || '').trim()
    if (!key) throw new Error('Identificador idempotente do pagamento não informado.')

    const existing = this.db.prepare('SELECT * FROM pagamentos_conta WHERE request_id=?').get(key)
    if (existing) {
      if (Number(existing.conta_id) !== id) throw new Error('Identificador de pagamento já utilizado em outra conta.')
      const account = this.repository.get('contas', id)
      if (!account) throw new Error('Conta não encontrada.')
      return this.paymentResult(account, existing)
    }

    this.db.exec('BEGIN IMMEDIATE;')
    try {
      const account = this.repository.get('contas', id)
      if (!account || account.deleted_at) throw new Error('Conta não encontrada.')
      const value = Number(payment?.valor_centavos)
      if (!Number.isInteger(value) || value <= 0) throw new Error('Valor de pagamento inválido.')
      const date = String(payment?.data || '').trim()
      if (!date) throw new Error('Data do pagamento não informada.')

      const inserted = this.db.prepare(`
        INSERT INTO pagamentos_conta(conta_id,valor_centavos,data,forma_pagamento,observacoes,request_id)
        VALUES (?,?,?,?,?,?)
      `).run(account.id, value, date, payment?.forma_pagamento || null, payment?.observacoes || null, key)
      const paymentRow = this.db.prepare('SELECT * FROM pagamentos_conta WHERE id=?').get(Number(inserted.lastInsertRowid))
      const paid = Number(this.db.prepare('SELECT COALESCE(SUM(valor_centavos),0) AS total FROM pagamentos_conta WHERE conta_id=?').get(account.id)?.total || 0)
      const status = paymentStatus(account, paid)
      this.db.prepare('UPDATE contas SET status=?,data_efetiva=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(status, date, account.id)
      const result = { ...this.repository.get('contas', account.id), pago_centavos: paid }
      this.db.exec('COMMIT;')
      return result
    } catch (error) {
      try { this.db.exec('ROLLBACK;') } catch {}
      if (/UNIQUE constraint failed: pagamentos_conta\.request_id/i.test(String(error?.message || ''))) {
        const replay = this.db.prepare('SELECT * FROM pagamentos_conta WHERE request_id=?').get(key)
        if (replay && Number(replay.conta_id) === id) {
          const account = this.repository.get('contas', id)
          if (account) return this.paymentResult(account, replay)
        }
      }
      throw error
    }
  }

  dre({ competencia, ano, empresa_id, obra_id } = {}) {
    const clauses = ['c.deleted_at IS NULL', "c.status!='cancelado'"]
    const params = {}
    if (competencia) {
      clauses.push('c.competencia=@competencia')
      params.competencia = competencia
    } else {
      clauses.push('substr(c.competencia,1,4)=@ano')
      params.ano = String(ano || new Date(this.now()).getFullYear())
    }
    if (empresa_id) {
      clauses.push('c.empresa_id=@empresa_id')
      params.empresa_id = Number(empresa_id)
    }
    if (obra_id) {
      clauses.push('c.obra_id=@obra_id')
      params.obra_id = Number(obra_id)
    }
    return this.db.prepare(`
      SELECT c.competencia,c.tipo,COALESCE(cf.grupo_dre,'operacional') grupo,COALESCE(cf.nome,'Sem categoria') categoria,SUM(c.valor_centavos) valor,
        SUM(c.paid_cents) valor_realizado
      FROM v_financeiro_apropriacoes c LEFT JOIN categorias_financeiras cf ON cf.id=c.categoria_id
      WHERE ${clauses.join(' AND ')}
      GROUP BY c.competencia,c.tipo,grupo,categoria
      ORDER BY c.competencia,c.tipo,categoria
    `).all(params)
  }

  dashboard(filters = {}) {
    const competencia = filters.competencia || new Date(this.now()).toISOString().slice(0, 7)
    const companyClause = filters.empresa_id ? ' AND empresa_id=@empresa_id' : ''
    const companyParams = filters.empresa_id ? { empresa_id: Number(filters.empresa_id) } : {}
    const financeParams = { competencia, ...companyParams }
    const sums = this.db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN tipo='receber' AND status!='cancelado' THEN valor_centavos ELSE 0 END),0) receitas,
        COALESCE(SUM(CASE WHEN tipo='pagar' AND status!='cancelado' THEN valor_centavos ELSE 0 END),0) despesas,
        COALESCE(SUM(CASE WHEN tipo='pagar' AND status IN ('pendente','vencido','parcialmente_pago') THEN valor_centavos ELSE 0 END),0) pagar,
        COALESCE(SUM(CASE WHEN tipo='receber' AND status IN ('pendente','vencido','parcialmente_pago') THEN valor_centavos ELSE 0 END),0) receber,
        COALESCE(SUM(CASE WHEN status='vencido' THEN valor_centavos ELSE 0 END),0) vencidos
      FROM contas WHERE deleted_at IS NULL AND competencia=@competencia ${companyClause}
    `).get(financeParams)
    const works = this.db.prepare(`
      SELECT COUNT(*) quantidade, COALESCE(SUM(valor_contratado_centavos),0) total
      FROM obras WHERE deleted_at IS NULL AND status NOT IN ('concluida','cancelada')${filters.empresa_id ? ' AND empresa_id=@empresa_id' : ''}
    `).get(companyParams)
    const budget = this.db.prepare(`
      SELECT COALESCE(SUM(i.quantidade*i.valor_unitario_centavos),0) total
      FROM itens_orcamentarios i JOIN obras o ON o.id=i.obra_id
      WHERE i.deleted_at IS NULL${filters.empresa_id ? ' AND o.empresa_id=@empresa_id' : ''}
    `).get(companyParams)
    const trend = this.db.prepare(`
      SELECT competencia,
        SUM(CASE WHEN tipo='receber' AND status!='cancelado' THEN valor_centavos ELSE 0 END) receitas,
        SUM(CASE WHEN tipo='pagar' AND status!='cancelado' THEN valor_centavos ELSE 0 END) despesas
      FROM contas WHERE deleted_at IS NULL AND substr(competencia,1,4)=substr(@competencia,1,4) ${companyClause}
      GROUP BY competencia ORDER BY competencia
    `).all(financeParams)
    const today = new Date(this.now()).toISOString().slice(0, 10)
    const attention = this.db.prepare(`
      SELECT o.id,o.nome,o.status,o.previsao_termino,o.percentual_fisico,o.valor_contratado_centavos,
        COALESCE(SUM(i.quantidade*i.valor_unitario_centavos),0) orcado_centavos
      FROM obras o
      LEFT JOIN itens_orcamentarios i ON i.obra_id=o.id AND i.deleted_at IS NULL
      WHERE o.deleted_at IS NULL AND o.status NOT IN ('concluida','cancelada')${filters.empresa_id ? ' AND o.empresa_id=@empresa_id' : ''}
      GROUP BY o.id
      ORDER BY CASE WHEN o.previsao_termino IS NOT NULL AND o.previsao_termino < date('now') THEN 0 ELSE 1 END, o.previsao_termino ASC
      LIMIT 6
    `).all(companyParams).map(work => {
      const reasons = []
      if (work.previsao_termino && work.previsao_termino < today) reasons.push('prazo vencido')
      if (work.orcado_centavos > work.valor_contratado_centavos && work.valor_contratado_centavos > 0) reasons.push('orcamento acima do contrato')
      if (!reasons.length && Number(work.percentual_fisico) < 100) reasons.push('acompanhar progresso')
      return { ...work, motivo: reasons.join(' | '), nivel: reasons.some(reason => /vencido|acima/.test(reason)) ? 'critico' : 'atencao' }
    })
    const measured = Number(this.db.prepare(`
      SELECT COALESCE(SUM(m.valor_liquido_centavos),0) total FROM medicoes m JOIN obras o ON o.id=m.obra_id
      WHERE m.deleted_at IS NULL AND m.status!='cancelada'${filters.empresa_id ? ' AND o.empresa_id=@empresa_id' : ''}
    `).get(companyParams).total)
    return {
      ...sums,
      resultado: Number(sums.receitas) - Number(sums.despesas),
      contratos_ativos: works.quantidade,
      total_contratado: works.total,
      total_orcado: Math.round(Number(budget.total || 0)),
      total_medido: measured,
      saldo_medir: Math.max(0, Number(works.total || 0) - measured),
      trend,
      obras_atencao: attention
    }
  }

  assertSyncScope({ companyId, workId }) {
    const company = Number(companyId)
    const work = Number(workId)
    if (!Number.isSafeInteger(company) || company <= 0 || !Number.isSafeInteger(work) || work <= 0) {
      throw new Error('Escopo financeiro central inválido.')
    }
    const row = this.db.prepare('SELECT * FROM obras WHERE id=? AND empresa_id=? AND deleted_at IS NULL').get(work, company)
    if (!row) throw new Error('Obra central não pertence à empresa informada.')
    return row
  }

  syncAccounts({ companyId, workId }) {
    this.assertSyncScope({ companyId, workId })
    return this.db.prepare(`
      SELECT c.*,f.nome AS beneficiary,cf.nome AS category_name,
        COALESCE((SELECT SUM(p.valor_centavos) FROM pagamentos_conta p WHERE p.conta_id=c.id),0) AS paid_cents
      FROM contas c
      LEFT JOIN fornecedores f ON f.id=c.fornecedor_id
      LEFT JOIN categorias_financeiras cf ON cf.id=c.categoria_id
      WHERE c.empresa_id=? AND c.obra_id=? AND c.deleted_at IS NULL
      ORDER BY c.id
    `).all(Number(companyId), Number(workId))
  }

  accountSourceType(account) {
    const category = String(account.category_name || '')
    if (/folha de pagamento/i.test(category)) return 'payroll'
    if (/benef[ií]cios?|vale[- ]/i.test(category)) return 'benefit'
    if (/encargos?|impostos?|tributos?|fgts|inss|darf|das/i.test(category)) return 'tax'
    if (account.pedido_compra_id != null || account.origem_tipo === 'pedido_compra') return 'purchase'
    if (account.contrato_id != null || account.origem_tipo === 'contrato') return 'contract'
    if (account.origem_tipo === 'medicao') return 'measurement'
    return 'payable'
  }

  accountComponents(account) {
    const sheet = this.db.prepare('SELECT id FROM folhas_pagamento WHERE conta_id=? AND empresa_id=? LIMIT 1').get(account.id, account.empresa_id)
    if (!sheet) return []
    return this.db.prepare(`
      SELECT fl.*,f.nome AS employee_name
      FROM folha_lancamentos fl
      JOIN funcionarios f ON f.id=fl.funcionario_id
      WHERE fl.folha_id=?
      ORDER BY fl.id
    `).all(sheet.id).map(row => ({
      id: `folha_lancamento:${row.id}`,
      type: row.tipo,
      label: row.descricao || row.tipo,
      amountCents: Number(row.valor_centavos || 0),
      nature: row.natureza,
      installment: row.quinzena || undefined,
      employeeId: String(row.funcionario_id),
      employeeName: row.employee_name,
      status: row.status || undefined
    }))
  }

  accountProvenance(account, scope) {
    const sheet = this.db.prepare('SELECT id,competencia FROM folhas_pagamento WHERE conta_id=? AND empresa_id=? LIMIT 1').get(account.id, account.empresa_id)
    if (sheet) return {
      canonicalEntity: 'conta',
      canonicalId: `lan:${scope.companyId}:${account.id}`,
      originModule: 'rh',
      originEntity: 'folhas_pagamento',
      originId: String(sheet.id),
      originLabel: `Folha ${sheet.competencia || ''}`.trim(),
      originReason: 'Conta vinculada à folha de pagamento'
    }
    const purchaseId = account.pedido_compra_id || this.db.prepare('SELECT id FROM pedidos_compra WHERE conta_id=? AND obra_id=? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1').get(account.id, account.obra_id)?.id
    if (purchaseId) {
      const purchase = this.db.prepare('SELECT id,numero,descricao FROM pedidos_compra WHERE id=? AND obra_id=? AND deleted_at IS NULL').get(Number(purchaseId), account.obra_id)
      if (purchase) return {
        canonicalEntity: 'conta',
        canonicalId: `lan:${scope.companyId}:${account.id}`,
        originModule: 'procurement',
        originEntity: 'pedidos_compra',
        originId: String(purchase.id),
        originLabel: `Pedido ${purchase.numero || '#'+purchase.id} · ${purchase.descricao}`,
        originReason: 'Conta vinculada a pedido de compra'
      }
    }
    const contractId = account.contrato_id || this.db.prepare('SELECT id FROM contratos_obra WHERE conta_id=? AND obra_id=? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1').get(account.id, account.obra_id)?.id
    if (contractId) {
      const contract = this.db.prepare('SELECT id,numero,descricao FROM contratos_obra WHERE id=? AND obra_id=? AND deleted_at IS NULL').get(Number(contractId), account.obra_id)
      if (contract) return {
        canonicalEntity: 'conta',
        canonicalId: `lan:${scope.companyId}:${account.id}`,
        originModule: 'contracts',
        originEntity: 'contratos_obra',
        originId: String(contract.id),
        originLabel: `Contrato ${contract.numero || '#'+contract.id} · ${contract.descricao}`,
        originReason: 'Conta vinculada a contrato da obra'
      }
    }
    const mappings = {
      pedido_compra: ['procurement', 'pedidos_compra', 'Pedido de compra'],
      contrato: ['contracts', 'contratos_obra', 'Contrato'],
      medicao: ['measurements', 'medicoes', 'Medição'],
      importacao_2026: ['finance', 'importacoes', 'Importação financeira'],
      importacao_universal: ['finance', 'importacoes', 'Importação universal']
    }
    const mapped = mappings[String(account.origem_tipo || '')]
    if (mapped && account.origem_id != null) return {
      canonicalEntity: 'conta',
      canonicalId: `lan:${scope.companyId}:${account.id}`,
      originModule: mapped[0],
      originEntity: mapped[1],
      originId: String(account.origem_id),
      originLabel: `${mapped[2]} #${account.origem_id}`,
      originReason: 'Conta gerada por um registro de origem do Obra na Mão'
    }
    return {
      canonicalEntity: 'conta',
      canonicalId: `lan:${scope.companyId}:${account.id}`,
      originModule: 'finance',
      originEntity: 'contas',
      originId: String(account.id),
      originLabel: account.descricao,
      originReason: 'Conta a pagar registrada no Financeiro'
    }
  }

  syncSummary(scope, allowed = []) {
    const work = this.assertSyncScope(scope)
    const accounts = this.db.prepare('SELECT * FROM v_financeiro_apropriacoes WHERE empresa_id=? AND obra_id=? AND deleted_at IS NULL').all(Number(scope.companyId),Number(scope.workId))
    const today = new Date(this.now()).toISOString().slice(0, 10)
    const stages = this.db.prepare('SELECT * FROM cronograma_etapas WHERE obra_id=? AND deleted_at IS NULL').all(Number(scope.workId))
    const rdos = this.db.prepare('SELECT * FROM rdos WHERE obra_id=? AND deleted_at IS NULL').all(Number(scope.workId))
    const paid = type => accounts.filter(row => row.tipo === type).reduce((sum, row) => sum + Number(row.paid_cents || 0), 0)
    const competence = type => accounts.filter(row => row.tipo === type && row.status !== 'cancelado').reduce((sum,row)=>sum+Number(row.valor_centavos||0),0)
    const open = type => accounts.filter(row => row.tipo === type && !CLOSED_ACCOUNT_STATUSES.has(row.status))
    const remaining = rows => rows.reduce((sum, row) => sum + Math.max(0, Number(row.valor_centavos || 0) - Number(row.paid_cents || 0)), 0)
    const modules = {
      obra360: {
        physicalProgress: work.percentual_fisico,
        activeStages: stages.filter(row => !['concluida', 'concluido', 'cancelada'].includes(row.status)).length,
        overdueStages: stages.filter(row => row.previsto_fim && row.previsto_fim < today && !['concluida', 'concluido', 'cancelada'].includes(row.status)).length
      },
      rdo: {
        total: rdos.length,
        pending: rdos.filter(row => !['fechado', 'finalizado'].includes(row.status)).length,
        finalized: rdos.filter(row => ['fechado', 'finalizado'].includes(row.status)).length
      },
      dre: {
        competenceRevenue: competence('receber'),
        competenceExpense: competence('pagar'),
        competenceResult: competence('receber') - competence('pagar'),
        revenue: paid('receber'),
        expense: paid('pagar'),
        result: paid('receber') - paid('pagar')
      },
      finance: {
        payableCents: remaining(open('pagar')),
        receivableCents: remaining(open('receber')),
        overdueCents: remaining(open('pagar').filter(row => row.vencimento && row.vencimento < today)),
        scope: 'work'
      }
    }
    const requested = Array.isArray(allowed) ? allowed : []
    return {
      scope: {
        companyId: scope.remoteCompanyId || String(scope.companyId),
        projectId: scope.remoteProjectId || String(scope.workId),
        workName: scope.workName || work.nome,
        period: 'Histórico da obra · caixa'
      },
      modules: Object.fromEntries(Object.entries(modules).filter(([key]) => requested.includes(key)))
    }
  }

  syncObligations(scope) {
    const accounts = this.syncAccounts(scope).filter(account => account.tipo === 'pagar')
    return accounts.map(account => ({
      sourceId: `${scope.deviceId}:conta:${account.id}`,
      sourceType: this.accountSourceType(account),
      beneficiaryName: account.beneficiary || account.descricao,
      description: account.descricao,
      category: account.category_name || undefined,
      amountCents: account.valor_centavos,
      dueDate: account.vencimento,
      competence: account.competencia,
      projectId: scope.remoteProjectId || String(scope.workId),
      status: account.status,
      sourceUpdatedAt: account.updated_at || account.created_at,
      components: this.accountComponents(account),
      ...this.accountProvenance(account, scope)
    }))
  }
}

}
