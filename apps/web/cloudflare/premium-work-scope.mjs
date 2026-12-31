// Entries are explicit. New parser routes must opt in here before dispatch.
const tables={
  work:'obras locais_obra frentes_obra subfrentes_obra checklist_frente_itens medicao_mapa_itens tarefas_obra etapas_obra cronograma_etapas itens_orcamentarios contas solicitacoes_compra rdos medicoes pedidos_compra recebimentos_materiais movimentacoes_estoque contratos_obra documentos notas_recebidas funcionario_obras',
  'via-parent':'nota_recebida_xml nota_recebida_contas nota_recebida_recebimentos nota_recebida_rateios nota_recebida_estornos nota_recebida_estorno_movimentos pagamento_conta_estornos cotacoes_compra rdo_equipe rdo_equipamentos rdo_ocorrencias rdo_anexos medicao_itens pedido_compra_itens contrato_aditivos pagamentos_conta arquivos medicao_anexos contrato_anexos pedido_compra_anexos nota_recebida_itens documentos_editaveis',
  employee:'funcionarios funcionario_beneficios funcionario_epis',
  'shared-read':'clientes fornecedores categorias_financeiras materiais_estoque material_fornecedor_equivalencias',
  'company-only':'material_reclassificacoes importacoes importacao_linhas empresas cargos beneficios epis cargo_epi_kits fontes_documentais modelos_documento_rh empresa_documentos_admissionais folhas_pagamento folha_lancamentos pagamentos_funcionario pontos_mensais ponto_marcacoes cargo_beneficios'
};
const classes=new Map();
for(const [kind,names] of Object.entries(tables))for(const table of names.split(' '))classes.set(table,kind);
const services={
  'GET field/obra360/history':'work',
  'GET field/obra360/progress':'work',
  'GET field/rdo/catalog':'work',
  'GET field/rdo/materials':'via-parent',
  'GET finance/bank-accounts':'company-only',
  'GET finance/bank-balances':'company-only',
  'GET finance/bank-imports':'company-only',
  'GET finance/bank-period/audit':'company-only',
  'GET finance/bank-period/events':'company-only',
  'GET finance/bank-period/status':'company-only',
  'GET finance/bank-reconciliation':'company-only',
  'GET finance/bank-reconciliation/suggestions':'company-only',
  'GET finance/bank-transactions':'company-only',
  'GET finance/cash-flow':'company-only',
  'GET finance/cash-report':'company-only',
  'GET finance/dashboard':'work',
  'GET finance/dre':'work',
  'GET finance/forecast-snapshots':'company-only',
  'GET finance/planned-banks':'company-only',
  'GET finance/works':'work',
  'GET locais/counts':'work',
  'GET planning/measurement-map':'work',
  'GET planning/overview':'work',
  'GET procurement/material-aliases':'shared-read',
  'GET procurement/materials':'shared-read',
  'GET procurement/stock-export':'work',
  'GET procurement/stock-page':'work',
  'GET procurement/stock-revision':'work',
  'GET procurement/summary':'work',
  'GET received-notes':'work',
  'GET received-notes/costs':'work',
  'GET received-notes/report':'work',
  'GET received-notes/summary':'work',
  'GET received-notes/unclassified':'work',
  'GET rh/field-inbox':'employee',
  'GET rh/payroll/import/history':'company-only',
  'GET rh/time/matrix':'employee',
  'POST contracts/addendum':'via-parent',
  'POST contracts/create':'work',
  'POST field/obra360/progress':'work',
  'POST field/rdo':'work',
  'POST field/rdo/materials':'via-parent',
  'POST finance/accounts/settle':'via-parent',
  'POST finance/bank-accounts':'company-only',
  'POST finance/bank-balances':'company-only',
  'POST finance/bank-imports/confirm':'company-only',
  'POST finance/bank-imports/preview':'company-only',
  'POST finance/bank-period/close':'company-only',
  'POST finance/bank-period/reopen':'company-only',
  'POST finance/bank-reconciliation/confirm':'company-only',
  'POST finance/bank-reconciliation/reverse':'company-only',
  'POST finance/cash-simulate':'company-only',
  'POST finance/forecast-snapshots':'company-only',
  'POST finance/planned-banks':'company-only',
  'POST finance/sheet':'work',
  'POST locais/batch':'work',
  'POST measurements/save':'work',
  'POST operation/sheet':'work',
  'POST planning/sheet':'work',
  'POST procurement/material-aliases':'company-only',
  'POST procurement/material-reclassification/confirm':'company-only',
  'POST procurement/material-reclassification/preview':'company-only',
  'POST procurement/materials':'company-only',
  'POST procurement/nfe-commit':'work',
  'POST procurement/nfe-details':'work',
  'POST procurement/nfe-receive':'via-parent',
  'POST procurement/nfe-recognize':'work',
  'POST procurement/nfe-reverse':'work',
  'POST procurement/order':'work',
  'POST procurement/receive':'via-parent',
  'POST procurement/stock':'work',
  'POST received-notes':'work',
  'POST received-notes/classify':'work',
  'POST rh/catalog/compensation-policy':'company-only',
  'POST rh/field-inbox/apply':'employee',
  'POST rh/field-inbox/dismiss':'employee',
  'POST rh/payroll/confirm':'company-only',
  'POST rh/payroll/confirm-receipt-credits':'company-only',
  'POST rh/payroll/employee':'company-only',
  'POST rh/payroll/generate':'company-only',
  'POST rh/payroll/import/commit':'company-only',
  'POST rh/payroll/import/preview':'company-only',
  'POST rh/payroll/import/undo':'company-only',
  'POST rh/payroll/overview':'company-only',
  'POST rh/payroll/pending':'company-only',
  'POST rh/payroll/remove-variable':'company-only',
  'POST rh/payroll/save-variable':'company-only',
  'POST rh/time/document-context':'employee',
  'POST rh/time/get':'employee',
  'POST rh/time/matrix':'employee',
  'POST rh/time/save':'employee',
  'POST procurement/receive-many':'via-parent',
  'POST import/registries':'company-only',
  'POST import/universal/preview':'company-only',
  'POST import/universal/commit':'company-only',
  'POST documents/admission-batch':'employee',
  'POST documents/upload':'work',
  'GET documents/pending-files':'via-parent',
  'GET files/:id/content':'via-parent',
  'POST files/:id/recover':'via-parent',
  'DELETE documents/:id':'work',
  'POST documents/:id/signed':'via-parent',
  'POST finance/accounts/:id/payment':'via-parent',
  'GET finance/accounts/:id/payments':'via-parent',
  'POST finance/accounts/:id/payments/reverse':'via-parent',
  'PATCH finance/bank-accounts/:id':'company-only',
  'GET received-notes/:id':'work',
  'PUT received-notes/:id':'work',
  'GET received-notes/:id/history':'via-parent',
  'POST received-notes/:id/attach':'via-parent'
};
export function operationClass({method,path}={}){
  if(typeof path!=='string'||!path.startsWith('/api/v1/'))return null;
  const route=path.slice(8).replace(/\/\d+(?=\/|$)/g,'/:id');
  const key=method+' '+route;
  if(Object.hasOwn(services,key))return services[key];
  const match=/^([a-z_]+)(\/:id)?$/.exec(route);
  if(!match||!['GET',...(match[2]?['PUT','DELETE']:['POST'])].includes(method))return null;
  const kind=classes.get(match[1]);
  return kind==='shared-read'&&method!=='GET'?'company-only':kind??null;
}
export function validScope(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  if(value.mode==='company')return Object.keys(value).length===1;
  const ids=value.workIds;
  return value.mode==='works'&&Object.keys(value).length===2&&Array.isArray(ids)&&ids.length>0&&ids.every(id=>Number.isSafeInteger(id)&&id>0)&&new Set(ids).size===ids.length;
}
export function companyAccess(scope){
  return scope?.role==='admin'&&(scope.principal===true||scope.companyAdmin===true)&&validScope(scope.workScope)&&scope.workScope.mode==='company';
}

// B1 keeps all work-scoped traffic closed, including recognized operations.
export function dispatchClass(scope,input){
  if(!companyAccess(scope)||!input||typeof input!=='object')return null;
  return operationClass(input);
}
