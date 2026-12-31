export const moneyPolicy={
  'beneficios.valor_padrao_centavos':'never',
  'cargo_beneficios.valor_centavos':'never',
  'cargos.salario_base_centavos':'never',
  'contas.valor_bruto_centavos':'finance',
  'contas.retencoes_centavos':'finance',
  'contas.descontos_centavos':'finance',
  'contas.valor_centavos':'finance',
  'contas_bancarias.saldo_inicial_centavos':'never',
  'contrato_aditivos.valor_centavos':'finance',
  'contratos_obra.valor_centavos':'finance',
  'contratos_obra.retencao_centavos':'finance',
  'cotacoes_compra.valor_centavos':'finance',
  'cronograma_etapas.custo_planejado_centavos':'finance',
  'cronograma_etapas.custo_realizado_centavos':'finance',
  'finance_bank_manual_balances.saldo_centavos':'never',
  'folha_lancamentos.valor_centavos':'never',
  'funcionario_beneficios.valor_centavos':'never',
  'funcionarios.salario_centavos':'never',
  'importacao_linhas.valor_centavos':'never',
  'itens_orcamentarios.valor_unitario_centavos':'finance',
  'medicao_itens.valor_periodo_centavos':'finance',
  'medicao_mapa_itens.valor_periodo_centavos':'finance',
  'medicoes.retencoes_centavos':'finance',
  'medicoes.descontos_centavos':'finance',
  'medicoes.valor_bruto_centavos':'finance',
  'medicoes.valor_liquido_centavos':'finance',
  'nota_recebida_itens.valor_unitario_centavos':'finance',
  'nota_recebida_itens.valor_total_centavos':'finance',
  'nota_recebida_rateios.valor_centavos':'finance',
  'notas_recebidas.valor_total_centavos':'finance',
  'notas_recebidas.total_produtos_centavos':'finance',
  'obras.valor_contratado_centavos':'finance',
  'pagamento_conta_estornos.valor_centavos':'finance',
  'pagamentos_conta.valor_centavos':'finance',
  'pagamentos_funcionario.valor_centavos':'never',
  'pedido_compra_itens.valor_centavos':'finance',
  'pedidos_compra.valor_centavos':'finance',
  'rdo_equipamentos.custo_centavos':'finance',
  'rdo_equipe.custo_centavos':'finance+rh',
  'reconciliacao_alocacoes.valor_centavos':'never',
  'transacoes_bancarias.valor_centavos':'never',
  'v_financeiro_apropriacoes.valor_centavos':'finance',
  'v_financeiro_banco_apropriado.valor_centavos':'never',
  'v_financeiro_pagamentos_apropriados.valor_centavos':'finance',
};
const fields={
  obras:'id empresa_id cliente_id nome codigo endereco responsavel valor_contratado_centavos data_inicio previsao_termino status percentual_fisico observacoes created_at updated_at deleted_at tipo_obra engenheiro centro_custo status_operacional',
  cronograma_etapas:'id obra_id etapa_id frente_id nome responsavel previsto_inicio previsto_fim percentual_previsto percentual_realizado custo_planejado_centavos custo_realizado_centavos status observacoes created_at updated_at deleted_at',
  itens_orcamentarios:'id obra_id etapa_id frente_id codigo descricao unidade quantidade valor_unitario_centavos tipo observacoes atualizado_em created_at updated_at deleted_at fonte_documental_id subfrente_id local_id',
  medicoes:'id obra_id frente_id contrato_id numero competencia data periodo_inicio periodo_fim status descricao retencoes_centavos descontos_centavos valor_bruto_centavos valor_liquido_centavos observacoes created_at updated_at deleted_at request_id',
  medicao_itens:'id medicao_id item_orcamentario_id etapa_id descricao unidade quantidade_total quantidade_periodo quantidade_acumulada valor_periodo_centavos justificativa_excesso created_at',
  medicao_mapa_itens:'id obra_id medicao_id competencia local_nome servico_nome valor_periodo_centavos percentual_contrato origem_arquivo origem_aba origem_celula created_at updated_at deleted_at',
  rdo_equipe:'id rdo_id frente_id funcionario_id nome funcao horas custo_centavos observacoes created_at local_id',
  rdo_equipamentos:'id rdo_id frente_id nome horas_uso custo_centavos observacoes created_at',
  funcionario_beneficios:'id empresa_id funcionario_id beneficio_id valor_centavos inicio fim',
};
// The remaining financial columns are confined to finance relations or excluded entirely.
export function projection(table,ids,parent){
  if(!Object.hasOwn(fields,table))return '*';
  const work=parent?'(SELECT obra_id FROM '+parent[0]+' WHERE id='+table+'.'+parent[1]+')':table==='obras'?'obras.id':'obra_id';
  return fields[table].split(' ').map(column=>{
    if(!column.endsWith('_centavos'))return column;
    const rule=moneyPolicy[table+'.'+column];
    if(!rule||rule==='never')return 'NULL AS '+column;
    const condition=rule.split('+').map(domain=>work+' IN ('+ids(domain)+')').join(' AND ');
    return 'CASE WHEN '+condition+' THEN '+column+' END AS '+column;
  }).join(',');
}
