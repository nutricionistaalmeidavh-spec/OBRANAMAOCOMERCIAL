import { ConcurrencyService } from './concurrency-service.mjs'


export function createPayrollServiceClass(domainCore) {
const { payrollDueDate, admittedIn, assertAdmitted, admissionSalary, payrollAmount, payrollPendingRows, buildPayrollOverview, createPayrollImportEngine, classifyPayrollOverviewLaunch, paymentStatus, isActiveEmployee, settleReceiptCredits, payrollLocked, planPayrollFixed, payrollSheetStatus, payrollPaymentCents } = domainCore
return class PayrollService {
  constructor({ repository, now = () => new Date().toISOString() }) {
    if (!repository?.connection) throw new Error('Repositório LAN inválido para Folha.')
    this.repository = repository
    this.now = now
    this.concurrency = new ConcurrencyService({ db: repository.connection() })
    this.importEngine = createPayrollImportEngine({
      db: repository.connection(),
      save: (table,data) => repository.save(table,data),
      get: (table,id) => repository.get(table,id),
      ensureSheet: (employeeId,competencia) => this.ensureSheet(employeeId,competencia)
    })
  }

  get db() { return this.repository.connection() }

  activeEmployee(employeeId) {
    const employee = this.repository.get('funcionarios', Number(employeeId))
    if (!isActiveEmployee(employee)) throw new Error('Funcionário ativo não encontrado.')
    return employee
  }

  companyEmployees(companyId) {
    return this.db.prepare("SELECT * FROM funcionarios WHERE empresa_id IS ? AND deleted_at IS NULL AND LOWER(TRIM(COALESCE(status,'')))='ativo' ORDER BY id").all(companyId)
  }

  cargoOf(employee) { return employee.cargo_id ? this.repository.get('cargos', employee.cargo_id) : null }

  /** Folha, conta e catálogo de uma empresa no mês, só leitura. `locked`: a conta já tem pagamento. */
  sheetContext(companyId, competencia) {
    const sheet = this.db.prepare('SELECT * FROM folhas_pagamento WHERE empresa_id IS ? AND competencia=?').get(companyId, competencia) || null
    const account = this.liveAccount(sheet)
    const paid = account ? this.accountPaid(account.id) : 0
    const direct = account ? this.accountPaid(account.id, " AND COALESCE(observacoes,'') NOT LIKE 'RH pagamento funcionário #%' AND COALESCE(observacoes,'') NOT LIKE 'RH crédito de benefício #%'") : 0
    const catalog = new Map(this.db.prepare("SELECT id,nome,tipo FROM beneficios WHERE ativo=1 AND empresa_id=?").all(companyId).map(item=>[Number(item.id),item]))
    return { companyId, competencia, sheet, account, paid, direct, catalog, locked: payrollLocked(account, paid, direct) }
  }

  liveAccount(sheet) {
    if (!sheet) return null
    const linked = sheet.conta_id ? this.repository.get('contas', sheet.conta_id) : null
    if (linked && !linked.deleted_at) return linked
    return this.db.prepare("SELECT * FROM contas WHERE empresa_id=? AND origem_tipo='folha_pagamento' AND origem_id=? AND deleted_at IS NULL LIMIT 1").get(sheet.empresa_id, sheet.id) || null
  }

  accountPaid(accountId, only = '') {
    return Number(this.db.prepare(`SELECT COALESCE(SUM(valor_centavos),0) total FROM pagamentos_conta WHERE conta_id=?${only}`).get(accountId)?.total || 0)
  }

  /** O que falta gravar para a pessoa ficar com o cadastro atual. Quem já recebeu e folha já paga não mudam. */
  planEmployee(context, employee, recalculate = false) {
    const { sheet, competencia, catalog } = context
    const launches = sheet ? this.db.prepare('SELECT * FROM folha_lancamentos WHERE folha_id=? AND funcionario_id=? ORDER BY quinzena,editavel,tipo,id').all(sheet.id, employee.id) : []
    const paid = Number(this.db.prepare("SELECT COUNT(*) total FROM pagamentos_funcionario WHERE funcionario_id=? AND competencia=? AND status='pago'").get(employee.id, competencia)?.total || 0)
    const locked = paid > 0 || (context.locked && !recalculate)
    const admitted = admittedIn(employee, competencia)
    const fixed = locked || !admitted ? [] : this.fixedItems(employee, this.cargoOf(employee), competencia)
    return planPayrollFixed({ launches, fixed, admitted, catalog, locked })
  }

  applyPlan(sheet, employee, plan) {
    for (const id of plan.remove) this.db.prepare('DELETE FROM folha_lancamentos WHERE id=?').run(id)
    const update = this.db.prepare("UPDATE folha_lancamentos SET descricao=?,natureza=?,quinzena=?,valor_centavos=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pendente' AND importacao_linha_id IS NULL")
    for (const item of plan.update) update.run(item.descricao, item.natureza, item.quinzena, item.valor_centavos, item.id)
    const insert = this.db.prepare("INSERT INTO folha_lancamentos(empresa_id,folha_id,funcionario_id,tipo,descricao,natureza,quinzena,valor_centavos,origem,editavel,status,updated_at) VALUES (?,?,?,?,?,?,?,?,'cargo',0,'pendente',CURRENT_TIMESTAMP)")
    for (const item of plan.insert) insert.run(employee.empresa_id, sheet.id, employee.id, item.tipo, item.descricao, item.natureza, item.quinzena, item.valor_centavos)
  }

  /** Consulta não grava: folha ainda sem controle de revisão é a revisão 1, a mesma que a primeira gravação cria. */
  withRevision(sheet) {
    return sheet ? { ...sheet, revision: this.concurrency.current('folhas_pagamento', sheet.id) || 1 } : null
  }

  /**
   * Cria ou atualiza a folha do mês e a conta a pagar. Grava: só para quem pediu (gerar, lançar, pagar, importar).
   * Consulta usa getEmployee, overview e pending, que não passam por aqui. Folha já paga só é recalculada com `recalculate`.
   */
  ensureSheet(employeeId, competencia, { recalculate = false, recreateAccount = false } = {}) {
    const employee = this.activeEmployee(employeeId)
    const cargo = this.cargoOf(employee)
    const context = this.sheetContext(employee.empresa_id, competencia)
    let sheet = context.sheet
    const created = !sheet
    if (!sheet) sheet = this.repository.save('folhas_pagamento', { empresa_id: employee.empresa_id, competencia, status: 'aberta' })
    if (!context.locked || recalculate) {
      for (const person of this.companyEmployees(employee.empresa_id)) this.applyPlan(sheet, person, this.planEmployee(context, person, recalculate))
      sheet = this.syncPayrollAccount(sheet, { recreateAccount })
    } else sheet = this.keepPaidAccount(sheet, context.account)
    const revision = this.concurrency.current('folhas_pagamento', sheet.id) || this.concurrency.initialize('folhas_pagamento', sheet.id)
    return { employee, cargo, sheet: { ...sheet, revision }, created }
  }

  /** Conta já paga fica como está; só confere o vínculo com a folha. */
  keepPaidAccount(sheet, account) {
    return Number(sheet.conta_id || 0) === Number(account.id) ? sheet : this.linkAccount(sheet, account.id)
  }

  linkAccount(sheet, accountId) {
    this.db.prepare('UPDATE folhas_pagamento SET conta_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(accountId, sheet.id)
    return this.repository.get('folhas_pagamento', sheet.id)
  }

  payrollAccountAmount(sheetId) {
    const rows = this.db.prepare("SELECT natureza,valor_centavos FROM folha_lancamentos WHERE folha_id=? AND quinzena IN (1,2)").all(sheetId)
    return payrollAmount(rows)
  }

  /** A conta excluída por alguém só volta quando a pessoa manda gerar a folha (`recreateAccount`). */
  syncPayrollAccount(sheet, { recreateAccount = false } = {}) {
    const companyId = Number(sheet?.empresa_id || 0)
    if (!companyId) return sheet
    const amount = this.payrollAccountAmount(sheet.id)
    if (amount <= 0) return sheet
    let category = this.db.prepare("SELECT * FROM categorias_financeiras WHERE lower(nome)=lower('Folha de pagamento') LIMIT 1").get()
    if (!category) category = this.repository.save('categorias_financeiras', { nome:'Folha de pagamento', natureza:'despesa', grupo_dre:'pessoal', ativa:1 })
    let account = this.liveAccount(sheet)
    if (!account && sheet.conta_id && !recreateAccount) account = this.repository.get('contas', sheet.conta_id)
    const paid = account ? this.accountPaid(account.id) : 0
    const data = {
      tipo:'pagar',
      empresa_id:companyId,
      categoria_id:category.id,
      descricao:`Folha ${sheet.competencia}`,
      competencia:sheet.competencia,
      vencimento:payrollDueDate(sheet.competencia),
      valor_bruto_centavos:amount,
      valor_centavos:amount,
      status:paid>0?paymentStatus({tipo:'pagar',valor_centavos:amount},paid):'pendente',
      data_efetiva:paid>0?(account?.data_efetiva||null):null,
      origem_tipo:'folha_pagamento',
      origem_id:sheet.id
    }
    account = this.repository.save('contas', account ? { ...data, id:account.id } : data)
    if (Number(sheet.conta_id || 0) !== Number(account.id)) return this.linkAccount(sheet, account.id)
    return this.repository.get('folhas_pagamento', sheet.id)
  }

  recordPayrollAccountPayment(sheet, payment, benefitCredit = false) {
    if (!sheet?.conta_id || Number(payment?.valor_centavos || 0) <= 0) return
    const account = this.repository.get('contas', sheet.conta_id)
    if (!account) return
    const requestId = benefitCredit ? `rh-benefit-credit:${payment.id}` : `rh-payroll-payment:${payment.id}`
    const existing = this.db.prepare('SELECT id FROM pagamentos_conta WHERE request_id=?').get(requestId)
    const cents = existing ? 0 : payrollPaymentCents(this.db, account, payment.valor_centavos)
    if (cents > 0) this.repository.save('pagamentos_conta', {
      conta_id:account.id,
      valor_centavos:cents,
      data:payment.data,
      forma_pagamento:payment.forma_pagamento || 'PIX',
      observacoes:benefitCredit ? `RH crédito de benefício #${payment.id}` : `RH pagamento funcionário #${payment.id}`,
      request_id:requestId
    })
    const paid = Number(this.db.prepare('SELECT COALESCE(SUM(valor_centavos),0) total FROM pagamentos_conta WHERE conta_id=?').get(account.id)?.total || 0)
    const status = paymentStatus(account, paid)
    this.db.prepare('UPDATE contas SET status=?,data_efetiva=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(status, payment.data, account.id)
  }

  /** Salário e benefícios da pessoa no mês, conforme o cadastro. Só leitura. */
  fixedItems(employee, cargo, competencia) {
    const fixed = []
    const salary = Number(employee.salario_centavos || cargo?.salario_base_centavos || 0)
    if (salary) fixed.push({ tipo: 'salario', ...admissionSalary(employee, competencia, salary), natureza: 'credito', quinzena: 1 })

    const benefitMap = new Map()
    if (cargo) {
      const benefits = this.db.prepare(`
        SELECT cb.*,b.nome,b.tipo
        FROM cargo_beneficios cb JOIN beneficios b ON b.id=cb.beneficio_id
        WHERE cb.empresa_id=? AND cb.cargo_id=? AND cb.ativo=1 AND b.ativo=1
      `).all(employee.empresa_id, cargo.id)
      for (const benefit of benefits) {
        benefitMap.set(benefit.beneficio_id, {
          tipo: `beneficio_${benefit.beneficio_id}`,
          descricao: benefit.nome,
          valor: benefit.valor_centavos,
          natureza: benefit.natureza,
          quinzena: benefit.quinzena
        })
      }
    }

    const overrides = this.db.prepare(`
      SELECT fb.*,b.nome,b.tipo
      FROM funcionario_beneficios fb JOIN beneficios b ON b.id=fb.beneficio_id
      WHERE fb.empresa_id=? AND fb.funcionario_id=? AND b.ativo=1
        AND (fb.inicio IS NULL OR substr(fb.inicio,1,7)<=?)
        AND (fb.fim IS NULL OR substr(fb.fim,1,7)>=?)
      ORDER BY fb.beneficio_id,fb.inicio DESC
    `).all(employee.empresa_id, employee.id, competencia, competencia)

    const overridden = new Set()
    for (const benefit of overrides) {
      if (overridden.has(benefit.beneficio_id)) continue
      overridden.add(benefit.beneficio_id)
      benefitMap.set(benefit.beneficio_id, {
        tipo: `beneficio_${benefit.beneficio_id}`,
        descricao: benefit.nome,
        valor: benefit.valor_centavos,
        natureza: 'credito',
        quinzena: 1
      })
    }

    for (const benefit of benefitMap.values()) fixed.push(benefit)

    return fixed
  }

  /** Folha da pessoa com o cadastro atual. Só leitura: o que ainda não foi gravado vem com id negativo. */
  getEmployee(payload, context) {
    const employee = this.activeEmployee(payload.funcionario_id)
    context ||= this.sheetContext(employee.empresa_id, payload.competencia)
    const { launches } = this.planEmployee(context, employee)
    const payments = this.db.prepare('SELECT * FROM pagamentos_funcionario WHERE funcionario_id=? AND competencia=? ORDER BY quinzena').all(employee.id, payload.competencia)
    return { employee, cargo: this.cargoOf(employee), sheet: this.withRevision(context.sheet), launches, payments }
  }

  /** Uma leitura de folha e conta por empresa, para não repetir a consulta a cada pessoa da lista. */
  contextReader(competencia) {
    const contexts = new Map()
    return companyId => {
      const key = companyId || null
      if (!contexts.has(key)) contexts.set(key, this.sheetContext(key, competencia))
      return contexts.get(key)
    }
  }

  /** Compara a folha do mês com o contas a pagar de cada empresa. Só leitura. */
  sheetStatus(companyIds, competencia, contextOf = this.contextReader(competencia)) {
    return payrollSheetStatus(companyIds.map(companyId => {
      const context = contextOf(companyId)
      const plans = new Map(this.companyEmployees(companyId).map(person => [Number(person.id), this.planEmployee(context, person)]))
      const stored = context.sheet ? this.db.prepare('SELECT * FROM folha_lancamentos WHERE folha_id=?').all(context.sheet.id) : []
      const rows = [...stored.filter(row => !plans.has(Number(row.funcionario_id))), ...[...plans.values()].flatMap(plan => plan.launches)]
      const others = companyId ? this.db.prepare(`
        SELECT c.id,c.descricao,c.valor_centavos,c.status FROM contas c JOIN categorias_financeiras cf ON cf.id=c.categoria_id
        WHERE c.empresa_id=? AND c.tipo='pagar' AND c.competencia=? AND c.deleted_at IS NULL AND c.status<>'cancelado'
          AND lower(cf.nome)=lower('Folha de pagamento') AND COALESCE(c.origem_tipo,'')<>'folha_pagamento'
        ORDER BY c.valor_centavos DESC,c.id
      `).all(companyId, competencia) : []
      return {
        amount: payrollAmount(rows.filter(row => [1, 2].includes(Number(row.quinzena)))),
        changed: [...plans.values()].some(plan => plan.remove.length || plan.update.length || plan.insert.length),
        account: context.account, paid: context.paid, direct: context.direct, semEmpresa: !companyId, others
      }
    }))
  }

  /** Gera ou atualiza a folha do mês a pedido. Folha já paga só muda com `recalcular`. */
  generate(payload = {}) {
    const competencia = String(payload.competencia || '')
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(competencia)) throw new Error('Competência inválida para gerar a folha.')
    const empresaId = Number(payload.empresa_id) || null
    const recalculate = payload.recalcular === true
    const first = new Map()
    for (const person of this.db.prepare("SELECT * FROM funcionarios WHERE deleted_at IS NULL AND LOWER(TRIM(COALESCE(status,'')))='ativo' ORDER BY id").all()) {
      if ((empresaId && Number(person.empresa_id) !== empresaId) || !admittedIn(person, competencia)) continue
      if (!first.has(person.empresa_id || null)) first.set(person.empresa_id || null, person)
    }
    if (!first.size) throw new Error('Nenhum funcionário ativo nesta competência para gerar a folha.')
    this.db.exec('BEGIN IMMEDIATE;')
    try {
      for (const person of first.values()) {
        const paid = this.sheetContext(person.empresa_id || null, competencia).locked
        if (!paid || recalculate) this.ensureSheet(person.id, competencia, { recalculate, recreateAccount: true })
      }
      this.db.exec('COMMIT;')
    } catch (error) {
      try { this.db.exec('ROLLBACK;') } catch {}
      throw error
    }
    return { folha: this.sheetStatus([...first.keys()], competencia) }
  }

  saveVariable(payload) {
    assertAdmitted(this.activeEmployee(payload.funcionario_id), payload.competencia)
    const { employee, sheet } = this.ensureSheet(payload.funcionario_id, payload.competencia)
    const data = {
      id: payload.id,
      empresa_id: employee.empresa_id,
      folha_id: sheet.id,
      funcionario_id: employee.id,
      tipo: payload.tipo,
      descricao: payload.descricao,
      natureza: payload.natureza,
      quinzena: Number(payload.quinzena),
      valor_centavos: Math.max(0, Number(payload.valor_centavos) || 0),
      quantidade: payload.quantidade || null,
      data: payload.data || null,
      origem: 'variavel',
      editavel: 1,
      status: 'pendente'
    }
    const confirmed = this.db.prepare("SELECT id FROM pagamentos_funcionario WHERE funcionario_id=? AND competencia=? AND quinzena=? AND status='pago'").get(employee.id, payload.competencia, data.quinzena)
    if (confirmed) throw new Error('Esta quinzena já está paga; não é permitido criar ou editar variáveis.')
    if (data.id) {
      const current = this.repository.get('folha_lancamentos', data.id)
      if (!current || Number(current.empresa_id) !== Number(employee.empresa_id) || !current.editavel || current.status === 'pago' || Number(current.funcionario_id) !== Number(employee.id) || Number(current.folha_id) !== Number(sheet.id)) {
        throw new Error('Este lançamento não pode ser alterado.')
      }
    }
    const saved = this.repository.save('folha_lancamentos', data)
    this.syncPayrollAccount(sheet)
    return saved
  }

  removeVariable(id) {
    const current = this.repository.get('folha_lancamentos', Number(id))
    if (!current?.editavel || current.status === 'pago') throw new Error('Este lançamento não pode ser excluído.')
    const sheet = this.repository.get('folhas_pagamento', current.folha_id)
    this.db.prepare('DELETE FROM folha_lancamentos WHERE id=?').run(current.id)
    if (sheet) this.syncPayrollAccount(sheet)
    return true
  }

  confirmReceiptCredits(payload) {
    this.db.exec('BEGIN IMMEDIATE;')
    try {
      const employee = this.repository.get('funcionarios', Number(payload.funcionario_id))
      const company = employee?.empresa_id ? this.repository.get('empresas', employee.empresa_id) : null
      const current = employee && this.db.prepare('SELECT * FROM folhas_pagamento WHERE empresa_id IS ? AND competencia=?').get(employee.empresa_id || null, payload.competencia)
      const context = current && this.sheetContext(current.empresa_id, current.competencia)
      const sheet = current && (context.locked ? this.keepPaidAccount(current, context.account) : this.syncPayrollAccount(current))
      const result = settleReceiptCredits({
        db: this.db, employee, sheet, company, payload, companyScopedCatalog: true,
        recordPayment: payment => {
          if (!sheet.conta_id || !this.repository.get('contas', sheet.conta_id)) throw new Error('Conta da folha não encontrada.')
          this.recordPayrollAccountPayment(sheet, payment, true)
        }
      })
      if (result.confirmed) this.concurrency.bump('folhas_pagamento', sheet.id)
      this.db.exec('COMMIT;')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK;')
      throw error
    }
  }

  confirm(payload) {
    this.db.exec('BEGIN IMMEDIATE;')
    try {
      const { employee, sheet, created } = this.ensureSheet(payload.funcionario_id, payload.competencia)
      if (!created) {
        this.concurrency.assertExpected('folhas_pagamento', sheet.id, payload.expectedRevision, sheet)
      }

      const quinzena = Number(payload.quinzena)
      const existing = this.db.prepare("SELECT id FROM pagamentos_funcionario WHERE funcionario_id=? AND competencia=? AND quinzena=? AND status='pago'").get(employee.id, payload.competencia, quinzena)
      if (existing) throw new Error('Esta quinzena já foi confirmada.')

      const rows = this.db.prepare("SELECT * FROM folha_lancamentos WHERE folha_id=? AND funcionario_id=? AND quinzena=? AND status='pendente'").all(sheet.id, employee.id, quinzena)
      const amount = payrollAmount(rows)
      if (payload.expectedAmount !== undefined && payload.expectedAmount !== amount) {
        throw new Error('O valor mudou. Revise a folha antes de confirmar.')
      }

      const payment = this.repository.save('pagamentos_funcionario', {
        empresa_id: employee.empresa_id,
        funcionario_id: employee.id,
        folha_id: sheet.id,
        competencia: payload.competencia,
        quinzena,
        valor_centavos: amount,
        data: payload.data,
        status: 'pago',
        observacoes: payload.observacoes || null,
        forma_pagamento: payload.forma_pagamento || 'PIX',
        confirmado_em: this.now()
      })
      this.db.prepare("UPDATE folha_lancamentos SET status='pago',updated_at=CURRENT_TIMESTAMP WHERE folha_id=? AND funcionario_id=? AND quinzena=? AND status='pendente'").run(sheet.id, employee.id, quinzena)
      this.recordPayrollAccountPayment(sheet, payment)
      const sheetRevision = created ? sheet.revision : this.concurrency.bump('folhas_pagamento', sheet.id)
      this.db.exec('COMMIT;')
      return { ...payment, sheetRevision }
    } catch (error) {
      try { this.db.exec('ROLLBACK;') } catch {}
      throw error
    }
  }

  overview(payload = {}) {
    const competencia = String(payload.competencia || '')
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(competencia)) throw new Error('Competência inválida para a visão geral da folha.')
    const empresaId = Number(payload.empresa_id) || null
    const obraId = Number(payload.obra_id) || null

    const employeeWhere = ["deleted_at IS NULL", "LOWER(TRIM(COALESCE(status,'')))='ativo'"]
    const employeeParams = []
    if (empresaId) { employeeWhere.push('empresa_id=?'); employeeParams.push(empresaId) }
    if (obraId) { employeeWhere.push('obra_atual_id=?'); employeeParams.push(obraId) }
    const employees = this.db.prepare(`SELECT * FROM funcionarios WHERE ${employeeWhere.join(' AND ')} ORDER BY nome COLLATE NOCASE`).all(...employeeParams)

    const benefitWhere = ['ativo=1']
    const benefitParams = []
    if (empresaId) { benefitWhere.push('empresa_id=?'); benefitParams.push(empresaId) }
    const benefits = this.db.prepare(`SELECT * FROM beneficios WHERE ${benefitWhere.join(' AND ')} ORDER BY nome COLLATE NOCASE`).all(...benefitParams)
    const contextOf = this.contextReader(competencia)
    const employeeEntries = employees.map(employee => {
      const data = this.getEmployee({ funcionario_id: employee.id, competencia }, contextOf(employee.empresa_id))
      return { employee: data.employee, cargo: data.cargo, launches: data.launches, payments: data.payments }
    }).filter(entry => entry.launches.length || admittedIn(entry.employee, competencia))

    const accountWhere = ["c.deleted_at IS NULL", "c.tipo='pagar'", 'c.competencia=?']
    const accountParams = [competencia]
    if (empresaId) { accountWhere.push('c.empresa_id=?'); accountParams.push(empresaId) }
    if (obraId) { accountWhere.push('c.obra_id=?'); accountParams.push(obraId) }
    const accounts = this.db.prepare(`
      SELECT c.*, cf.nome AS categoria_nome
      FROM contas c
      LEFT JOIN categorias_financeiras cf ON cf.id=c.categoria_id
      WHERE ${accountWhere.join(' AND ')}
      ORDER BY c.vencimento, c.descricao COLLATE NOCASE, c.id
    `).all(...accountParams)

    const folha = this.sheetStatus([...new Set(employeeEntries.map(entry => entry.employee.empresa_id || null))], competencia, contextOf)
    return { ...buildPayrollOverview({
      competencia,
      empresa_id: empresaId,
      obra_id: obraId,
      employeeEntries,
      accounts,
      benefits
    }), folha }
  }

  importPreview(payload) { return this.importEngine.preview(payload) }
  importCommit(payload) {
    const result = this.importEngine.commit(payload)
    const sheet = this.db.prepare('SELECT * FROM folhas_pagamento WHERE empresa_id IS ? AND competencia=?').get(result.empresa_id, result.competencia)
    if (sheet) this.syncPayrollAccount(sheet)
    return result
  }
  importHistory(limit) { return this.importEngine.history(limit) }
  importUndo(importacaoId) {
    const result = this.importEngine.undo(importacaoId)
    // Só o mês da importação desfeita: as outras folhas não mudaram.
    let scope = {}
    try { scope = JSON.parse(this.db.prepare('SELECT resumo FROM importacoes WHERE id=?').get(Number(importacaoId))?.resumo || '{}') } catch {}
    const sheet = this.db.prepare('SELECT * FROM folhas_pagamento WHERE empresa_id IS ? AND competencia=?').get(Number(scope.empresa_id) || null, String(scope.competencia || ''))
    if (sheet) this.syncPayrollAccount(sheet)
    return result
  }

  pending(competencia) {
    const employees = this.db.prepare("SELECT * FROM funcionarios WHERE deleted_at IS NULL AND LOWER(TRIM(status))='ativo' ORDER BY nome COLLATE NOCASE").all()
    const result = [], contextOf = this.contextReader(competencia)
    for (const employee of employees) {
      const data = this.getEmployee({ funcionario_id: employee.id, competencia }, contextOf(employee.empresa_id))
      if (!data.launches.length && !admittedIn(employee, competencia)) continue
      result.push(...payrollPendingRows({ employee, cargo: data.cargo, competencia, launches: data.launches, payments: data.payments }))
    }
    return result
  }
}

}
