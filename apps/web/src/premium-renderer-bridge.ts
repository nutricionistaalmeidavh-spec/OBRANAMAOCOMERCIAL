import type {PremiumContractClient} from './premium-contract-client';
type Row={id?:number;revision?:number;[key:string]:unknown};
/** Portable operational part of window.fluxoDre. No local filesystem, device
 *  pairing, fake storage topology or silently successful placeholder methods.
 *  Caller must install this only in an isolated, authorized browser renderer. */
export function createPremiumRendererBridge(client:PremiumContractClient){
  const revisions=new Map<string,number>(),pageSize=200,maxRows=5000;
  const remember=(table:string,row:Row)=>{if(Number.isSafeInteger(row?.id)&&Number.isSafeInteger(row?.revision)&&Number(row.revision)>0)revisions.set(table+':'+row.id,Number(row.revision));return row};
  const entity=(table:string)=>({
    async list(filters:Record<string,unknown>={}){
      const explicitPage=filters.limit!==undefined||filters.offset!==undefined;
      if(explicitPage)return (await client.list(table,filters)).map(row=>remember(table,row));
      const rows:Row[]=[];
      for(let offset=0;offset<=maxRows;offset+=pageSize){
        const batch=await client.list(table,{...filters,limit:pageSize,offset});
        if(!Array.isArray(batch)||batch.length>pageSize)throw Error('Resposta paginada inválida');
        rows.push(...batch.map(row=>remember(table,row)));
        if(rows.length>maxRows)throw Error('A consulta excede o limite; use filtros ou paginação.');
        if(batch.length<pageSize)return rows;
      }
      throw Error('A consulta excede o limite; use filtros ou paginação.');
    },
    async get(id:number){return remember(table,await client.get(table,id))},
    async save(data:Row){
      if(data.id&&!Number.isSafeInteger(data.revision))throw Error('Recarregue o registro antes de editar.');
      return remember(table,await client.save(table,data));
    },
    async remove(id:number,revision?:number){
      const expected=revision??revisions.get(table+':'+id);
      if(!Number.isSafeInteger(expected)||Number(expected)<1)throw Error('Recarregue o registro antes de excluir.');
      const result=await client.remove(table,id,Number(expected));revisions.delete(table+':'+id);return result;
    }
  });
  const req=(method:string,path:string,body?:unknown,query?:Record<string,unknown>)=>client.request(method,'/api/v1/'+path,{body,query});
  return {
    empresas:entity('empresas'),clientes:entity('clientes'),fornecedores:entity('fornecedores'),obras:entity('obras'),
    etapas:entity('etapas_obra'),locais:{...entity('locais_obra'),counts:(id:number)=>req('GET','locais/counts',undefined,{obra_id:id}),batch:(id:number,spec:unknown,dryRun:boolean)=>req('POST','locais/batch',{obra_id:id,spec,dryRun})},
    orcamentos:entity('itens_orcamentarios'),cronograma:entity('cronograma_etapas'),frentes:entity('frentes_obra'),subfrentes:entity('subfrentes_obra'),checklistFrente:entity('checklist_frente_itens'),tarefas:entity('tarefas_obra'),
    rdos:entity('rdos'),rdoEquipe:entity('rdo_equipe'),rdoEquipamentos:entity('rdo_equipamentos'),rdoOcorrencias:entity('rdo_ocorrencias'),rdoAnexos:entity('rdo_anexos'),
    campo:{saveRdo:(data:unknown)=>client.saveDailyReport(data),materials:(id:number,update?:unknown)=>update?req('POST','field/rdo/materials',{...(update as object),rdoId:id}):req('GET','field/rdo/materials',undefined,{rdo_id:id})},
    planejamento:{overview:(id:number)=>client.planningOverview(id)},
    medicoes:{...entity('medicoes'),saveWithItems:(data:unknown)=>client.saveMeasurement(data),anexos:entity('medicao_anexos'),itensMedidos:entity('medicao_itens'),mapa:entity('medicao_mapa_itens')},
    contas:{...entity('contas'),payment:(id:number,payment:unknown)=>client.accountPayment(id,payment,crypto.randomUUID()),payments:(id:number)=>client.accountPayments(id),reversePayments:(id:number,input:unknown)=>client.reversePayments(id,input,crypto.randomUUID()),settle:(input:unknown)=>client.settleAccounts(input,crypto.randomUUID())},
    categorias:entity('categorias_financeiras'),
    bancos:{list:(empresaId:number)=>client.bankList({empresaId}),manualBalances:client.bankManualBalances.bind(client),recordBalance:client.bankRecordBalance.bind(client),save:client.bankSave.bind(client),preview:client.bankPreview.bind(client),confirm:client.bankConfirm.bind(client),imports:client.bankImports.bind(client),transactions:client.bankTransactions.bind(client),suggestions:client.bankSuggestions.bind(client),reconcile:client.bankReconcile.bind(client),reverse:client.bankReverse.bind(client),reconciliations:client.bankReconciliations.bind(client),cashFlow:client.bankCashFlow.bind(client),works:client.bankWorks.bind(client),planned:client.bankPlannedAccounts.bind(client),assignPlan:client.bankPlanAssignment.bind(client),audit:client.bankAudit.bind(client),periodStatus:client.bankPeriodStatus.bind(client),periodEvents:client.bankPeriodEvents.bind(client),closePeriod:client.bankPeriodClose.bind(client),reopenPeriod:client.bankPeriodReopen.bind(client),simulateCash:client.bankSimulateCash.bind(client),cashReport:client.bankCashReport.bind(client),captureForecast:client.bankCaptureForecast.bind(client),forecasts:client.bankListForecasts.bind(client)},
    relatorios:{dashboard:client.financeDashboard.bind(client),dre:client.financeDre.bind(client)},
    compras:{...entity('solicitacoes_compra'),cotacoes:entity('cotacoes_compra'),pedidos:entity('pedidos_compra'),itens:entity('pedido_compra_itens'),recebimentos:entity('recebimentos_materiais'),estoque:entity('movimentacoes_estoque'),summary:client.procurementSummary.bind(client),createOrder:client.procurementCreateOrder.bind(client),receiveMaterial:client.procurementReceiveMaterial.bind(client),moveStock:client.procurementMoveStock.bind(client),stockPage:client.procurementStockPage.bind(client),stockExport:client.procurementStockExport.bind(client),stockRevision:client.procurementStockRevision.bind(client),reclassificationPreview:client.reclassificationPreview.bind(client),reclassificationConfirm:client.reclassificationConfirm.bind(client),nfeCommit:client.nfeCommit.bind(client),nfeDetails:client.nfeDetails.bind(client),nfeReceive:client.nfeReceive.bind(client),nfeReverse:client.nfeReverse.bind(client),nfeRecognize:client.nfeRecognize.bind(client),catalogPage:client.catalogPage.bind(client),catalogAliases:client.catalogAliases.bind(client),catalogSave:client.catalogSave.bind(client),catalogConfirm:client.catalogConfirm.bind(client),
      notas:{list:client.receivedNotesList.bind(client),get:client.receivedNotesGet.bind(client),summary:client.receivedNotesSummary.bind(client),report:client.receivedNotesReport.bind(client),costs:client.workCosts.bind(client),unclassified:client.unclassifiedAccounts.bind(client),classify:client.classifyAccounts.bind(client),update:client.receivedNotesUpdate.bind(client),history:client.receivedNotesHistory.bind(client),create:client.receivedNotesCreate.bind(client),attach:client.receivedNotesAttach.bind(client)}},
    contratos:{...entity('contratos_obra'),aditivos:entity('contrato_aditivos'),create:client.contractCreate.bind(client),addendum:client.contractAddendum.bind(client)},
    funcionarios:entity('funcionarios'),cargos:entity('cargos'),beneficios:entity('beneficios'),folhas:entity('folhas_pagamento'),lancamentosFolha:entity('folha_lancamentos'),pagamentosFuncionario:entity('pagamentos_funcionario'),epis:entity('epis'),funcionarioEpis:entity('funcionario_epis'),
    catalogo:{saveCompensationPolicy:client.saveCompensationPolicy.bind(client)},
    folha:{overview:client.payrollOverview.bind(client),employee:client.payrollEmployee.bind(client),generate:client.payrollGenerate.bind(client),saveVariable:client.payrollSaveVariable.bind(client),removeVariable:client.payrollRemoveVariable.bind(client),confirm:client.payrollConfirm.bind(client),pending:client.payrollPending.bind(client)},
    importacaoFolha:{preview:client.payrollImportPreview.bind(client),commit:client.payrollImportCommit.bind(client),history:client.payrollImportHistory.bind(client),undo:client.payrollImportUndo.bind(client)},
    ponto:{get:client.timeGet.bind(client),save:client.timeSave.bind(client),documentContext:client.timeDocumentContext.bind(client)},
    arquivos:entity('arquivos'),fontes:entity('fontes_documentais'),
    documentos:{...entity('documentos'),upload:client.uploadDocument.bind(client),pendingFiles:client.pendingDocumentFiles.bind(client),recover:client.recoverDocumentFile.bind(client),download:client.downloadFile.bind(client),delete:(data:{id:number;deletePhysical?:boolean})=>client.deleteDocument(data.id,{deletePhysical:data.deletePhysical})}
  };
}
