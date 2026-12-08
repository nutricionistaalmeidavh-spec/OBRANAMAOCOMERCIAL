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

  seed() {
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
        data_inicio: '2026-08-01',
        previsao_termino: '2026-12-20',
        status: 'em_execucao',
        status_operacional: 'em_execucao',
        percentual_fisico: 38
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
          prazo: status === 'concluido' ? '2026-08-08' : '2026-08-20',
          concluido_em: status === 'concluido' ? '2026-08-08' : null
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
        valor_unitario_centavos: 1850000,
        tipo: 'servico',
        observacoes: 'Modelo ficticio para demonstracao.'
      })
      this.getOrCreate('cronograma_etapas', 'obra_id=? AND nome=? AND deleted_at IS NULL', [obra.id, 'Prumadas hidraulicas'], {
        obra_id: obra.id,
        etapa_id: etapa.id,
        frente_id: hidraulica.id,
        nome: 'Prumadas hidraulicas',
        responsavel: 'Carlos Lima',
        previsto_inicio: '2026-08-01',
        previsto_fim: '2026-09-15',
        percentual_previsto: 45,
        percentual_realizado: 38,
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
        data_inicio: '2026-08-01',
        data_fim: '2026-12-20',
        status: 'ativo'
      })
      const medicao = this.getOrCreate('medicoes', 'obra_id=? AND numero=? AND deleted_at IS NULL', [obra.id, 'MED-HID-001'], {
        obra_id: obra.id,
        frente_id: hidraulica.id,
        contrato_id: contrato.id,
        numero: 'MED-HID-001',
        competencia: '2026-08',
        data: '2026-08-10',
        periodo_inicio: '2026-08-01',
        periodo_fim: '2026-08-10',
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
        competencia: '2026-08',
        vencimento: '2026-08-20',
        valor_bruto_centavos: 8200000,
        retencoes_centavos: 410000,
        valor_centavos: 7790000,
        status: 'pendente',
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
        entrega_prevista: '2026-08-12',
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
        data: '2026-08-11',
        observacoes: 'Entrada ficticia parcial.'
      })
      const rdo = this.getOrCreate('rdos', 'obra_id=? AND data=? AND deleted_at IS NULL', [obra.id, '2026-08-11'], {
        obra_id: obra.id,
        frente_id: hidraulica.id,
        data: '2026-08-11',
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
        prazo: '2026-08-15'
      })
      this.getOrCreate('tarefas_obra', 'obra_id=? AND titulo=? AND deleted_at IS NULL', [obra.id, 'Liberar shaft do 2o pavimento'], {
        obra_id: obra.id,
        frente_id: hidraulica.id,
        origem_tipo: 'demo',
        titulo: 'Liberar shaft do 2o pavimento',
        descricao: 'Pendencia ficticia gerada para demonstrar acompanhamento por frente.',
        responsavel: 'Cliente',
        prazo: '2026-08-15',
        prioridade: 'alta',
        status: 'aberta'
      })

      // Rich capture-only fixture. Never runs in a normal customer installation.
      if (process.env.ARTISYS_QA === '1' && process.env.OBRA_NA_MAO_DATA_DIR) {
        const sql = this.db.db
        const put = (table, key, data) => {
          const fields = Object.keys(key)
          const existing = sql.prepare('SELECT * FROM '+table+' WHERE '+fields.map(k=>k+'=?').join(' AND ')+' LIMIT 1').get(...Object.values(key))
          if (existing) return existing
          const row = {...key,...data}
          const cols = Object.keys(row)
          const result = sql.prepare('INSERT INTO '+table+' ('+cols.join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')').run(...Object.values(row))
          return {...row,id:Number(result.lastInsertRowid)}
        }
        const now = new Date()
        const month = offset => new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+offset,1)).toISOString().slice(0,7)
        const date = (offset,day) => month(offset)+'-'+String(day).padStart(2,'0')
        const recent = days => new Date(now.getTime()-days*86400000).toISOString().slice(0,10)
        const comp=month(0)
        const company=empresa.id
        sql.prepare('UPDATE empresas SET razao_social=?,nome_fantasia=? WHERE id=?').run('Horizonte Engenharia e Instalações Ltda','Horizonte Engenharia',company)
        const vendors=[fornecedor,...['Conexões Brasil','Eletrovia Distribuidora','Casa do Construtor','Fortel Aço e Ferragens','Piso & Acabamento'].map(nome=>put('fornecedores',{empresa_id:company,nome},{}))]
        const customers=[cliente,...['Residencial Bosque das Flores','Centro Empresarial Aurora','Incorporadora Vila Serena'].map(nome=>put('clientes',{empresa_id:company,nome},{}))]
        const income=put('categorias_financeiras',{nome:'Medições de serviços'},{natureza:'receita',grupo_dre:'receita_operacional',ativa:1})
        const costs=['Materiais de obra','Mão de obra','Locação de equipamentos','Serviços terceirizados','Despesas administrativas'].map(nome=>put('categorias_financeiras',{nome},{natureza:'despesa',grupo_dre:'custo_direto',ativa:1}))
        const jobs=[['Engenheiro civil',980000],['Mestre de obras',620000],['Encanador',365000],['Eletricista',385000],['Pedreiro',345000],['Ajudante',218000],['Almoxarife',310000],['Assistente administrativo',295000]].map(([nome,salario_base_centavos])=>put('cargos',{nome},{salario_base_centavos,ativo:1}))
        const people=['Marina Costa','Carlos Lima','Rafael Nunes','Bruno Martins','Lucas Ribeiro','André Moreira','Diego Santos','Pedro Carvalho','Gabriel Souza','Felipe Rocha','Mateus Oliveira','João Almeida','Paulo Mendes','Henrique Silva','Renato Alves','Camila Ferreira','Juliana Lopes','Thiago Ramos','Vinícius Gomes','Eduardo Dias','Daniel Barbosa','Larissa Teixeira','Marcelo Vieira','Ana Monteiro']
        const works=[obra,...['Residencial Bosque das Flores','Centro Empresarial Aurora','Vila Serena - Bloco B'].map((nome,i)=>put('obras',{empresa_id:company,nome},{cliente_id:customers[i+1].id,codigo:'HZ-0'+(i+2),endereco:['Av. das Acácias, 240','Rua do Comércio, 890','Rua das Palmeiras, 125'][i],responsavel:people[i],valor_contratado_centavos:[68000000,125000000,54000000][i],data_inicio:date(-4,1),previsao_termino:date(3,28),status:'ativa',status_operacional:'em_execucao',percentual_fisico:[62,44,21][i]}))]
        sql.prepare('UPDATE obras SET codigo=?, data_inicio=?, previsao_termino=?, status=? WHERE id=?').run('HZ-001',date(-4,1),date(2,28),'ativa',obra.id)
        const staff=people.map((nome,i)=>put('funcionarios',{nome},{empresa_id:company,obra_atual_id:works[i%works.length].id,cargo_id:jobs[i%jobs.length].id,matricula:'HZ-'+String(i+1).padStart(3,'0'),departamento:i%8===7?'Administrativo':'Operacional',admissao:date(-6,1),salario_centavos:jobs[i%jobs.length].salario_base_centavos,status:'ativo',jornada_inicio:'07:00',intervalo_inicio:'11:00',intervalo_fim:'12:00',jornada_fim:'17:00'}))
        const materials=[['Tubo PPR DN 25','m',240,1920],['Tubo PVC esgoto DN 100','m',180,2890],['Joelho 90° DN 25','un',160,650],['Registro de esfera 3/4','un',50,4890],['Cabo flexível 2,5 mm²','m',1000,245],['Disjuntor bipolar 32 A','un',38,6890],['Argamassa AC-II','sc',120,3490],['Cimento CP-II 50 kg','sc',150,3890],['Conduíte corrugado 25 mm','m',350,280],['Caixa de passagem 4x2','un',200,420]]
        const taskNames=['Conferir pressão da rede','Liberar shafts do pavimento','Validar projeto executivo','Acompanhar entrega de materiais','Inspecionar quadro elétrico','Finalizar impermeabilização','Conferir ensaio de estanqueidade','Emitir relatório semanal']
        const stages=['Hidráulica','Elétrica','Estrutura','Alvenaria','Acabamentos','Impermeabilização']
        const ensure=(table,key,data)=>put(table,key,data)
        for (let wi=0;wi<works.length;wi++){
          const w=works[wi], work=w.id
          const ff=stages.map((nome,i)=>ensure('frentes_obra',{obra_id:work,nome},{codigo:'F'+(i+1),ordem:i+1,status:'ativa'}))
          const ee=stages.map((nome,i)=>ensure('etapas_obra',{obra_id:work,nome},{ordem:i+1,status:i<2?'em_andamento':'pendente',frente_id:ff[i].id}))
          for(let i=0;i<8;i++)ensure('locais_obra',{obra_id:work,nome:i===0?'Térreo':i+'º pavimento'},{tipo:'pavimento',nivel:i,ordem:i})
          for(let i=0;i<stages.length;i++){
            const sub=ensure('subfrentes_obra',{obra_id:work,frente_id:ff[i].id,nome:['Prumadas','Quadros e circuitos','Lajes','Paredes internas','Revestimentos','Áreas molhadas'][i],pavimento:'Geral'},{ordem:1,status:'ativa'})
            ensure('cronograma_etapas',{obra_id:work,nome:stages[i]+' - execução'},{etapa_id:ee[i].id,frente_id:ff[i].id,responsavel:people[i],previsto_inicio:date(-3+i%3,1),previsto_fim:date(1+i%3,25),percentual_previsto:80-i*8,percentual_realizado:65-i*9,custo_planejado_centavos:6500000+i*750000,custo_realizado_centavos:3400000+i*300000,status:i<4?'em_andamento':'pendente'})
            for(let k=0;k<4;k++)ensure('checklist_frente_itens',{subfrente_id:sub.id,pavimento:(k+1)+'º pavimento',descricao:taskNames[(i+k)%taskNames.length]},{obra_id:work,frente_id:ff[i].id,tipo:'execucao',status:k===0?'concluido':k===1?'em_andamento':'pendente',responsavel:people[i],prazo:date(0,12+k)})
          }
          const budgets=materials.map(([descricao,unidade,quantidade,valor_unitario_centavos],i)=>ensure('itens_orcamentarios',{obra_id:work,codigo:'HZ-'+(i+1)},{frente_id:ff[i%6].id,etapa_id:ee[i%6].id,descricao,unidade,quantidade,valor_unitario_centavos,tipo:'material'}))
          for(let i=0;i<6;i++)ensure('itens_orcamentarios',{obra_id:work,codigo:'SV-'+(i+1)},{frente_id:ff[i].id,etapa_id:ee[i].id,descricao:'Execução de '+stages[i].toLowerCase(),unidade:'m²',quantidade:400+i*50,valor_unitario_centavos:17500+i*1800,tipo:'servico'})
          const contract=ensure('contratos_obra',{obra_id:work,numero:'HZ-CT-'+(wi+1)},{cliente_id:customers[wi].id,frente_id:ff[0].id,tipo:'principal',descricao:'Execução de instalações e serviços civis',valor_centavos:48000000+wi*9000000,retencao_centavos:2400000,data_inicio:date(-4,1),data_fim:date(3,28),status:'ativo'})
          for(let m=-3;m<=0;m++){
            const amount=4800000+wi*530000+(m+3)*650000
            const med=ensure('medicoes',{obra_id:work,numero:'HZ-MED-'+month(m)},{frente_id:ff[0].id,contrato_id:contract.id,competencia:month(m),data:date(m,5),periodo_inicio:date(m,1),periodo_fim:date(m,5),status:m<0?'faturada':'rascunho',descricao:'Medição de avanço físico e serviços executados',valor_bruto_centavos:amount,retencoes_centavos:Math.round(amount*.05),valor_liquido_centavos:Math.round(amount*.95)})
            for(let i=0;i<3;i++)ensure('medicao_itens',{medicao_id:med.id,item_orcamentario_id:budgets[i].id},{etapa_id:ee[i].id,descricao:budgets[i].descricao,unidade:budgets[i].unidade,quantidade_total:budgets[i].quantidade,quantidade_periodo:20,quantidade_acumulada:20*(m+4),valor_periodo_centavos:Math.floor(amount/3)})
            const rec=ensure('contas',{obra_id:work,descricao:'Medição contratual '+month(m)},{empresa_id:company,tipo:'receber',cliente_id:customers[wi].id,categoria_id:income.id,medicao_id:med.id,frente_id:ff[0].id,competencia:month(m),emissao:date(m,5),vencimento:date(m,15),valor_bruto_centavos:amount,valor_centavos:Math.round(amount*.95),retencoes_centavos:Math.round(amount*.05),status:m<0?'recebida':'pendente',data_efetiva:m<0?date(m,15):null})
            if(m<0)ensure('pagamentos_conta',{conta_id:rec.id,data:date(m,15)},{valor_centavos:rec.valor_centavos,forma_pagamento:'PIX'})
            for(let i=0;i<5;i++){
              const value=420000+i*155000+wi*60000
              const c=ensure('contas',{obra_id:work,descricao:costs[i].nome+' - '+month(m)},{empresa_id:company,tipo:'pagar',fornecedor_id:vendors[i].id,categoria_id:costs[i].id,frente_id:ff[i].id,competencia:month(m),emissao:date(m,1),vencimento:date(m,8+i*3),valor_bruto_centavos:value,valor_centavos:value,status:m<0?'paga':'pendente',data_efetiva:m<0?date(m,8+i*3):null})
              if(m<0)ensure('pagamentos_conta',{conta_id:c.id,data:date(m,8+i*3)},{valor_centavos:value,forma_pagamento:'PIX'})
            }
          }
          for(let i=0;i<materials.length;i++){
            const [descricao,unidade,q,price]=materials[i]
            const v=vendors[i%vendors.length], f=ff[i%6]
            const order=ensure('pedidos_compra',{obra_id:work,numero:'HZ-PC-'+(wi+1)+'-'+(i+1)},{frente_id:f.id,fornecedor_id:v.id,descricao,valor_centavos:q*price,entrega_prevista:date(0,10+i),status:i%3===0?'emitido':'recebido_parcial'})
            const received=i%3===0?0:Math.floor(q*.75)
            const item=ensure('pedido_compra_itens',{pedido_compra_id:order.id,descricao},{unidade,quantidade_pedida:q,quantidade_recebida:received,valor_centavos:q*price})
            if(received){
              ensure('movimentacoes_estoque',{obra_id:work,pedido_item_id:item.id,tipo:'entrada'},{frente_id:f.id,descricao,unidade,quantidade:received,data:recent(5)})
              ensure('movimentacoes_estoque',{obra_id:work,pedido_item_id:item.id,tipo:'saida'},{frente_id:f.id,descricao,unidade,quantidade:Math.max(1,Math.floor(received*.25)),data:recent(2)})
            }
          }
          for(let i=0;i<12;i++){
            const f=ff[i%6]
            const log=ensure('rdos',{obra_id:work,data:recent(i+1)},{frente_id:f.id,clima:i%4===0?'nublado':'ensolarado',status:i<2?'rascunho':'concluido',atividades:'Execução de '+stages[i%6].toLowerCase()+'. '+taskNames[i%8]+'.',observacoes:'Equipe acompanhada pelo encarregado.'})
            for(const e of staff.filter(x=>x.obra_atual_id===work).slice(0,4))ensure('rdo_equipe',{rdo_id:log.id,funcionario_id:e.id},{frente_id:f.id,nome:e.nome,horas:8,custo_centavos:Math.round(e.salario_centavos/22)})
          }
          for(let i=0;i<taskNames.length;i++)ensure('tarefas_obra',{obra_id:work,titulo:taskNames[i]},{frente_id:ff[i%6].id,descricao:'Acompanhar execução e registrar evidências de campo.',responsavel:people[i],prazo:date(0,9+i),prioridade:i%3===0?'alta':'normal',status:i%3===0?'concluida':'aberta'})
        }
        for(let m=-2;m<=0;m++){
          const folha=ensure('folhas_pagamento',{empresa_id:company,competencia:month(m)},{status:'aberta'})
          for(const e of staff){
            ensure('folha_lancamentos',{folha_id:folha.id,funcionario_id:e.id,tipo:'hora_extra',descricao:'Horas extras 50%'},{natureza:'credito',valor_centavos:16500,quantidade:6,data:date(m,5),quinzena:1})
            const p=ensure('pontos_mensais',{funcionario_id:e.id,competencia:month(m)},{status:'rascunho',preenchimento_automatico:0})
            for(let day=1;day<=(m===0?Math.min(now.getUTCDate(),28):28);day++){
              const d=date(m,day), wd=new Date(d+'T12:00:00Z').getUTCDay()
              if(wd===0||wd===6)continue
              ensure('ponto_marcacoes',{ponto_mensal_id:p.id,data:d},{tipo:'trabalho',entrada:'07:00',intervalo_saida:'11:00',intervalo_entrada:'12:00',saida:'17:00'})
            }
          }
        }
        for(const [nome,banco_nome,saldo_inicial_centavos] of [['Conta operacional','Banco do Brasil',38500000],['Conta de pagamentos','Caixa Econômica',14200000],['Reserva financeira','Sicredi',7600000]])ensure('contas_bancarias',{empresa_id:company,nome},{banco_nome,saldo_inicial_centavos,saldo_referencia_data:date(-1,1),tipo_conta:'corrente',ativo:1})
        for(const [table,minimum] of [['obras',4],['funcionarios',24],['rdos',48],['contas',96],['itens_orcamentarios',64],['medicoes',16],['movimentacoes_estoque',40],['ponto_marcacoes',200]]){
          const count=sql.prepare('SELECT count(*) AS n FROM '+table).get().n
          if(count<minimum)throw new Error('Demo insuficiente: '+table+' '+count+' < '+minimum)
        }
      }

      this.db.db.prepare('INSERT INTO configuracoes(chave,valor,updated_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor,updated_at=CURRENT_TIMESTAMP').run('demo_seeded_at', new Date().toISOString())
      return { obra_id: obra.id, frente_id: hidraulica.id, subfrente_id: prumadas.id, medicao_id: medicao.id }
    })()
  }
}

module.exports = { DemoDataService }
