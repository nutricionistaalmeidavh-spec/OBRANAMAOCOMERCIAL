class DemoDataService {
  constructor({ db, product }) {
    this.db = db
    this.product = product
  }

  getOrCreate(table, whereSql, params, data) {
    const existing = this.db.db.prepare(`SELECT * FROM ${table} WHERE ${whereSql} LIMIT 1`).get(...params)
    if (existing) return existing
    return this.db.save(table, data)
  }

  seed(now = new Date()) {
    // Datas relativas ao mês atual: a demo sempre abre populada no painel, DRE e fluxo de caixa.
    const pad = (n) => String(n).padStart(2, '0')
    const ym = (off) => { const d = new Date(now.getFullYear(), now.getMonth() + off, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}` }
    const day = (off, dd) => { const [y, m] = ym(off).split('-').map(Number); const last = new Date(y, m, 0).getDate(); return `${ym(off)}-${pad(Math.min(dd, last))}` }
    const rel = (offDays) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offDays); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
    return this.db.db.transaction(() => {
      try { this.product.setEdition('empreiteira') } catch {}
      const empresa = this.getOrCreate('empresas', 'cnpj=? AND deleted_at IS NULL', ['00.000.000/0001-00'], {
        razao_social: 'Demo Engenharia e Instalacoes Ltda',
        nome_fantasia: 'Demo Obras',
        cnpj: '00.000.000/0001-00',
        status: 'ativa'
      })
      const cliente = this.getOrCreate('clientes', 'nome=? AND deleted_at IS NULL', ['Condominio Jardim das Aguas'], {
        empresa_id: empresa.id,
        nome: 'Condominio Jardim das Aguas',
        documento: '11.111.111/0001-11'
      })
      const fornecedor = this.getOrCreate('fornecedores', 'nome=? AND deleted_at IS NULL', ['HidroFort Materiais'], {
        empresa_id: empresa.id,
        nome: 'HidroFort Materiais',
        documento: '22.222.222/0001-22'
      })
      const obra = this.getOrCreate('obras', 'nome=? AND deleted_at IS NULL', ['Obra Demo - Torre A'], {
        empresa_id: empresa.id,
        cliente_id: cliente.id,
        nome: 'Obra Demo - Torre A',
        codigo: 'DEMO-TA',
        endereco: 'Rua das Instalacoes, 100',
        responsavel: 'Eng. Marina Costa',
        valor_contratado_centavos: 42000000,
        data_inicio: day(-3, 1),
        previsao_termino: day(2, 20),
        status: 'em_execucao',
        status_operacional: 'em_execucao',
        percentual_fisico: 62
      })
      const hidraulica = this.getOrCreate('frentes_obra', 'obra_id=? AND nome=? AND deleted_at IS NULL', [obra.id, 'Hidraulica'], {
        obra_id: obra.id,
        nome: 'Hidraulica',
        codigo: 'HID',
        ordem: 1,
        status: 'ativa',
        observacoes: 'Instalacoes hidrossanitarias da Torre A.'
      })
      const eletrica = this.getOrCreate('frentes_obra', 'obra_id=? AND nome=? AND deleted_at IS NULL', [obra.id, 'Eletrica'], {
        obra_id: obra.id,
        nome: 'Eletrica',
        codigo: 'ELE',
        ordem: 2,
        status: 'ativa'
      })
      const prumadas = this.getOrCreate('subfrentes_obra', "frente_id=? AND nome=? AND COALESCE(pavimento,'')=? AND deleted_at IS NULL", [hidraulica.id, 'Prumadas', 'Geral'], {
        obra_id: obra.id,
        frente_id: hidraulica.id,
        nome: 'Prumadas',
        codigo: 'HID-PRU',
        pavimento: 'Geral',
        escopo: 'Prumadas de agua fria, agua quente, esgoto e ventilacao.',
        ordem: 1,
        status: 'ativa'
      })
      const barrilete = this.getOrCreate('subfrentes_obra', "frente_id=? AND nome=? AND COALESCE(pavimento,'')=? AND deleted_at IS NULL", [hidraulica.id, 'Barrilete', 'Cobertura'], {
        obra_id: obra.id,
        frente_id: hidraulica.id,
        nome: 'Barrilete',
        codigo: 'HID-BAR',
        pavimento: 'Cobertura',
        escopo: 'Distribuicao superior e registros principais.',
        ordem: 2,
        status: 'ativa'
      })
      const checklist = [
        ['1o pavimento', 'Conferir shafts liberados', 'concluido'],
        ['1o pavimento', 'Fixar tubulacao PPR agua quente', 'em_andamento'],
        ['2o pavimento', 'Executar coluna de esgoto DN100', 'pendente'],
        ['3o pavimento', 'Teste de estanqueidade por trecho', 'pendente'],
        ['Geral', 'Registrar fotos antes do fechamento', 'pendente']
      ]
      for (const [pavimento, descricao, status] of checklist) {
        this.getOrCreate('checklist_frente_itens', 'subfrente_id=? AND pavimento=? AND descricao=? AND deleted_at IS NULL', [prumadas.id, pavimento, descricao], {
          obra_id: obra.id,
          frente_id: hidraulica.id,
          subfrente_id: prumadas.id,
          pavimento,
          descricao,
          tipo: 'execucao',
          status,
          responsavel: 'Carlos Lima',
          prazo: status === 'concluido' ? day(-3, 8) : rel(10),
          concluido_em: status === 'concluido' ? day(-3, 8) : null
        })
      }
      const etapa = this.getOrCreate('etapas_obra', 'obra_id=? AND nome=?', [obra.id, 'Instalacoes hidraulicas'], {
        obra_id: obra.id,
        nome: 'Instalacoes hidraulicas',
        ordem: 1,
        status: 'em_andamento',
        frente_id: hidraulica.id
      })
      const itemBudget = this.getOrCreate('itens_orcamentarios', 'obra_id=? AND codigo=? AND deleted_at IS NULL', [obra.id, 'HID-001'], {
        obra_id: obra.id,
        frente_id: hidraulica.id,
        etapa_id: etapa.id,
        codigo: 'HID-001',
        descricao: 'Execucao de prumadas hidraulicas por pavimento',
        unidade: 'pav',
        quantidade: 12,
        valor_unitario_centavos: 3000000,
        tipo: 'servico',
        observacoes: 'Modelo ficticio para demonstracao.'
      })
      this.getOrCreate('cronograma_etapas', 'obra_id=? AND nome=? AND deleted_at IS NULL', [obra.id, 'Prumadas hidraulicas'], {
        obra_id: obra.id,
        etapa_id: etapa.id,
        frente_id: hidraulica.id,
        nome: 'Prumadas hidraulicas',
        responsavel: 'Carlos Lima',
        previsto_inicio: day(-3, 1),
        previsto_fim: day(0, 28),
        percentual_previsto: 70,
        percentual_realizado: 62,
        custo_planejado_centavos: 22200000,
        custo_realizado_centavos: 8200000,
        status: 'em_andamento'
      })
      const contrato = this.getOrCreate('contratos_obra', 'obra_id=? AND numero=? AND deleted_at IS NULL', [obra.id, 'CT-HID-001'], {
        obra_id: obra.id,
        frente_id: hidraulica.id,
        cliente_id: cliente.id,
        numero: 'CT-HID-001',
        tipo: 'subempreitada',
        descricao: 'Contrato hidraulica Torre A',
        valor_centavos: 42000000,
        retencao_centavos: 2100000,
        garantia: '5% retido ate aceite final',
        reajuste: 'Sem reajuste na demo',
        data_inicio: day(-3, 1),
        data_fim: day(2, 20),
        status: 'ativo'
      })
      const medicao = this.getOrCreate('medicoes', 'obra_id=? AND numero=? AND deleted_at IS NULL', [obra.id, 'MED-HID-001'], {
        obra_id: obra.id,
        frente_id: hidraulica.id,
        contrato_id: contrato.id,
        numero: 'MED-HID-001',
        competencia: ym(-3),
        data: day(-3, 28),
        periodo_inicio: day(-3, 1),
        periodo_fim: day(-3, 28),
        status: 'faturada',
        descricao: 'Medicao ficticia das prumadas 1o ao 3o pavimento',
        valor_bruto_centavos: 8200000,
        retencoes_centavos: 410000,
        descontos_centavos: 0,
        valor_liquido_centavos: 7790000
      })
      this.getOrCreate('medicao_itens', 'medicao_id=? AND item_orcamentario_id=?', [medicao.id, itemBudget.id], {
        medicao_id: medicao.id,
        item_orcamentario_id: itemBudget.id,
        etapa_id: etapa.id,
        descricao: itemBudget.descricao,
        unidade: 'pav',
        quantidade_total: 12,
        quantidade_periodo: 3,
        quantidade_acumulada: 3,
        valor_periodo_centavos: 8200000
      })
      const categoriaReceita = this.getOrCreate('categorias_financeiras', 'nome=?', ['Receita de medicao'], {
        nome: 'Receita de medicao',
        natureza: 'receita',
        grupo_dre: 'receita_operacional',
        ativa: 1
      })
      this.getOrCreate('contas', 'origem_tipo=? AND origem_id=? AND deleted_at IS NULL', ['medicao_demo', medicao.id], {
        tipo: 'receber',
        empresa_id: empresa.id,
        obra_id: obra.id,
        frente_id: hidraulica.id,
        cliente_id: cliente.id,
        categoria_id: categoriaReceita.id,
        medicao_id: medicao.id,
        descricao: 'Recebimento medicao demo hidraulica',
        competencia: ym(-3),
        vencimento: day(-2, 10),
        valor_bruto_centavos: 8200000,
        retencoes_centavos: 410000,
        valor_centavos: 7790000,
        status: 'recebido',
        data_efetiva: day(-2, 10),
        origem_tipo: 'medicao_demo',
        origem_id: medicao.id
      })
      const pedido = this.getOrCreate('pedidos_compra', 'obra_id=? AND numero=? AND deleted_at IS NULL', [obra.id, 'PC-HID-001'], {
        obra_id: obra.id,
        frente_id: hidraulica.id,
        fornecedor_id: fornecedor.id,
        numero: 'PC-HID-001',
        descricao: 'Tubos e conexoes PPR para prumadas',
        valor_centavos: 1850000,
        entrega_prevista: day(-3, 12),
        status: 'recebido_parcial'
      })
      const pedidoItem = this.getOrCreate('pedido_compra_itens', 'pedido_compra_id=? AND descricao=?', [pedido.id, 'Tubos e conexoes PPR'], {
        pedido_compra_id: pedido.id,
        descricao: 'Tubos e conexoes PPR',
        unidade: 'lote',
        quantidade_pedida: 1,
        quantidade_recebida: 0.6,
        valor_centavos: 1850000
      })
      this.getOrCreate('movimentacoes_estoque', 'obra_id=? AND pedido_item_id=? AND tipo=?', [obra.id, pedidoItem.id, 'entrada'], {
        obra_id: obra.id,
        frente_id: hidraulica.id,
        pedido_item_id: pedidoItem.id,
        tipo: 'entrada',
        descricao: pedidoItem.descricao,
        unidade: 'lote',
        quantidade: 0.6,
        data: day(-3, 11),
        observacoes: 'Entrada ficticia parcial.'
      })
      const rdo = this.getOrCreate('rdos', 'obra_id=? AND data=? AND deleted_at IS NULL', [obra.id, day(-3, 11)], {
        obra_id: obra.id,
        frente_id: hidraulica.id,
        data: day(-3, 11),
        clima: 'ensolarado',
        status: 'concluido',
        atividades: 'Execucao de prumadas no 1o pavimento e conferencia de shafts.',
        observacoes: 'Demo criada automaticamente.'
      })
      this.getOrCreate('rdo_ocorrencias', 'rdo_id=? AND descricao=?', [rdo.id, 'Falta liberar shaft do 2o pavimento'], {
        rdo_id: rdo.id,
        frente_id: hidraulica.id,
        tipo: 'atraso',
        descricao: 'Falta liberar shaft do 2o pavimento',
        status: 'aberta',
        prioridade: 'alta',
        responsavel: 'Cliente',
        prazo: day(-3, 15)
      })
      this.getOrCreate('tarefas_obra', 'obra_id=? AND titulo=? AND deleted_at IS NULL', [obra.id, 'Liberar shaft do 2o pavimento'], {
        obra_id: obra.id,
        frente_id: hidraulica.id,
        origem_tipo: 'demo',
        titulo: 'Liberar shaft do 2o pavimento',
        descricao: 'Pendencia ficticia gerada para demonstrar acompanhamento por frente.',
        responsavel: 'Cliente',
        prazo: rel(5),
        prioridade: 'alta',
        status: 'aberta'
      })
      this.seedHistory({ empresa, cliente, fornecedor, obra, hidraulica, eletrica, etapa, contrato, itemBudget, categoriaReceita, ym, day, rel })
      this.db.db.prepare('INSERT INTO configuracoes(chave,valor,updated_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor,updated_at=CURRENT_TIMESTAMP').run('demo_seeded_at', new Date().toISOString())
      return { obra_id: obra.id, frente_id: hidraulica.id, subfrente_id: prumadas.id, medicao_id: medicao.id }
    })()
  }
}

DemoDataService.prototype.seedHistory = function ({ empresa, cliente, fornecedor, obra, hidraulica, eletrica, etapa, contrato, itemBudget, categoriaReceita, ym, day, rel }) {
  const cat = (nome, natureza, grupo) => this.getOrCreate('categorias_financeiras', 'nome=?', [nome], { nome, natureza, grupo_dre: grupo, ativa: 1 })
  const materiais = cat('Materiais', 'despesa', 'custos_obra')
  const terceiros = cat('Serviços terceiros', 'despesa', 'operacional')
  const folha = cat('Folha de pagamento', 'despesa', 'pessoal')
  // Medições e contas dos três meses seguintes ao inicial, até o mês atual
  const meses = [
    { off: -2, med: 7800000, mat: 2350000, ter: 1800000, fol: 2900000 },
    { off: -1, med: 8600000, mat: 2780000, ter: 2100000, fol: 3100000 },
    { off: 0, med: 6400000, mat: 1950000, ter: 1600000, fol: 3100000 }
  ]
  meses.forEach((m, i) => {
    const numero = `MED-HID-00${i + 2}`
    const atual = m.off === 0
    const medicao = this.getOrCreate('medicoes', 'obra_id=? AND numero=? AND deleted_at IS NULL', [obra.id, numero], {
      obra_id: obra.id, frente_id: hidraulica.id, contrato_id: contrato.id, numero, competencia: ym(m.off),
      data: atual ? rel(-2) : day(m.off, 28), periodo_inicio: day(m.off, 1), periodo_fim: atual ? rel(-2) : day(m.off, 28),
      status: atual ? 'em_aprovacao' : 'faturada', descricao: `Medicao ficticia de prumadas e barrilete (${ym(m.off)})`,
      valor_bruto_centavos: m.med, retencoes_centavos: Math.round(m.med * 0.05), descontos_centavos: 0, valor_liquido_centavos: Math.round(m.med * 0.95)
    })
    this.getOrCreate('medicao_itens', 'medicao_id=? AND item_orcamentario_id=?', [medicao.id, itemBudget.id], {
      medicao_id: medicao.id, item_orcamentario_id: itemBudget.id, etapa_id: etapa.id, descricao: itemBudget.descricao, unidade: 'pav',
      quantidade_total: 12, quantidade_periodo: 2 + i, quantidade_acumulada: 5 + i * 3, valor_periodo_centavos: m.med
    })
    this.getOrCreate('contas', 'origem_tipo=? AND origem_id=? AND deleted_at IS NULL', ['medicao_demo', medicao.id], {
      tipo: 'receber', empresa_id: empresa.id, obra_id: obra.id, frente_id: hidraulica.id, cliente_id: cliente.id, categoria_id: categoriaReceita.id,
      medicao_id: medicao.id, descricao: `Recebimento ${numero}`, competencia: ym(m.off), vencimento: atual ? rel(12) : day(m.off + 1, 10),
      valor_bruto_centavos: m.med, retencoes_centavos: Math.round(m.med * 0.05), valor_centavos: Math.round(m.med * 0.95),
      status: m.off <= -2 ? 'recebido' : 'pendente', data_efetiva: m.off <= -2 ? day(m.off + 1, 10) : null, origem_tipo: 'medicao_demo', origem_id: medicao.id
    })
    const despesas = [
      ['Tubos, conexoes e registros', materiais, m.mat, fornecedor.id, hidraulica.id],
      ['Subempreitada de mao de obra', terceiros, m.ter, null, hidraulica.id],
      ['Equipe propria de instalacao', folha, m.fol, null, eletrica.id]
    ]
    despesas.forEach(([descricao, categoria, valor, fornecedorId, frenteId], j) => {
      const chave = `demo-${ym(m.off)}-${j}`
      const vencido = !atual
      this.getOrCreate('contas', 'origem_tipo=? AND observacoes=? AND deleted_at IS NULL', ['despesa_demo', chave], {
        tipo: 'pagar', empresa_id: empresa.id, obra_id: obra.id, frente_id: frenteId, fornecedor_id: fornecedorId, categoria_id: categoria.id,
        descricao, competencia: ym(m.off), vencimento: atual ? rel(4 + j * 3) : day(m.off, 15 + j * 5),
        valor_bruto_centavos: valor, valor_centavos: valor, status: vencido ? 'pago' : 'pendente', data_efetiva: vencido ? day(m.off, 15 + j * 5) : null,
        origem_tipo: 'despesa_demo', observacoes: chave
      })
    })
  })
  // Conta bancária para o fluxo de caixa
  const banco = this.db.db.prepare('SELECT id FROM contas_bancarias WHERE empresa_id=? AND nome=? AND deleted_at IS NULL LIMIT 1').get(empresa.id, 'Conta movimento (demo)')
  if (!banco) {
    this.db.db.prepare(`INSERT INTO contas_bancarias (empresa_id,nome,banco_nome,agencia,conta_identificador,tipo_conta,saldo_inicial_centavos,saldo_referencia_data,ativo)
      VALUES (?,?,?,?,?,?,?,?,1)`).run(empresa.id, 'Conta movimento (demo)', 'Banco Demo', '0001', '12345-6', 'corrente', 4500000, day(-3, 1))
  }
  // Diário de obra recente
  const rdos = [
    [-6, 'nublado', 'Execucao de prumadas no 4o pavimento e teste de estanqueidade do 3o.'],
    [-4, 'ensolarado', 'Montagem do barrilete na cobertura e fixacao de suportes.'],
    [-3, 'chuvoso', 'Servicos internos: conferencia de shafts do 5o pavimento.'],
    [-1, 'ensolarado', 'Ligacao de registros principais e inspecao com o cliente.']
  ]
  for (const [off, clima, atividades] of rdos) {
    this.getOrCreate('rdos', 'obra_id=? AND data=? AND deleted_at IS NULL', [obra.id, rel(off)], {
      obra_id: obra.id, frente_id: hidraulica.id, data: rel(off), clima, status: off === -1 ? 'em_andamento' : 'concluido', atividades, observacoes: 'Demo criada automaticamente.'
    })
  }
  // Tarefas em aberto
  const tarefas = [
    ['Comprar registros de gaveta 3/4', 'Compras', 3, 'media'],
    ['Agendar teste de pressao do barrilete', 'Eng. Marina Costa', 6, 'alta'],
    ['Enviar medicao do mes para aprovacao', 'Financeiro', 2, 'alta']
  ]
  for (const [titulo, responsavel, off, prioridade] of tarefas) {
    this.getOrCreate('tarefas_obra', 'obra_id=? AND titulo=? AND deleted_at IS NULL', [obra.id, titulo], {
      obra_id: obra.id, frente_id: hidraulica.id, origem_tipo: 'demo', titulo, descricao: 'Pendencia ficticia da demo.', responsavel, prazo: rel(off), prioridade, status: 'aberta'
    })
  }
  // Cronograma das etapas seguintes
  const cron = [['Barrilete e registros', day(-1, 1), day(1, 10), 55, 40, 9800000, 3900000, 'em_andamento'],
                ['Testes e entrega da hidraulica', day(1, 1), day(2, 20), 0, 0, 4200000, 0, 'nao_iniciada']]
  for (const [nome, ini, fim, prev, real, plan, custo, status] of cron) {
    this.getOrCreate('cronograma_etapas', 'obra_id=? AND nome=? AND deleted_at IS NULL', [obra.id, nome], {
      obra_id: obra.id, etapa_id: etapa.id, frente_id: hidraulica.id, nome, responsavel: 'Carlos Lima', previsto_inicio: ini, previsto_fim: fim,
      percentual_previsto: prev, percentual_realizado: real, custo_planejado_centavos: plan, custo_realizado_centavos: custo, status
    })
  }
}

module.exports = { DemoDataService }
