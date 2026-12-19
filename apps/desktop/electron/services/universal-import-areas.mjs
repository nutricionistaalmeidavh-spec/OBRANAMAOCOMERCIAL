export const AREAS = {
  financeiro: { label: 'Financeiro', fields: ['descricao','valor','tipo','competencia','vencimento','categoria','obra','fornecedor','cliente'] },
  obras: { label: 'Obras', fields: ['nome','codigo','cliente','endereco','responsavel','valor','data_inicio','previsao_termino','status'] },
  orcamento: { label: 'Orcamento', fields: ['obra','frente','descricao','codigo','unidade','quantidade','valor_unitario','tipo','etapa','local'] },
  funcionarios: { label: 'Funcionarios', fields: ['nome','cpf','telefone','email','cargo','salario','departamento','obra','status'] },
  compras: { label: 'Compras', fields: ['obra','frente','descricao','fornecedor','valor','quantidade','unidade','data','vencimento','status','nota_fiscal'] },
  contratos: { label: 'Contratos', fields: ['obra','frente','numero','descricao','cliente','fornecedor','valor','data_inicio','data_fim','status','tipo','retencao','garantia'] },
  aditivos: { label: 'Aditivos', fields: ['contrato','numero','descricao','valor','data','status','impacto_prazo_dias'] },
  medicoes: { label: 'Medicoes', fields: ['obra','frente','contrato','numero','competencia','data','periodo_inicio','periodo_fim','descricao','valor','retencao','desconto','status'] },
  ponto: { label: 'Ponto', fields: ['funcionario','competencia','data','entrada','saida','horas','observacoes'] },
  documentos: { label: 'Documentos', fields: ['obra','frente','funcionario','categoria','titulo','vencimento','observacoes'] },
  estoque: { label: 'Estoque', fields: ['obra','frente','descricao','unidade','quantidade','tipo','data','observacoes'] }
}
