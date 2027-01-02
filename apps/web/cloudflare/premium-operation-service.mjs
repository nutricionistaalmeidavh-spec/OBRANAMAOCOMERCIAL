import {authorizeDocument,scopedDocumentRows} from './premium-document-access.mjs';
import {commitSheet} from './premium-sheet-service.mjs';
import {ConcurrencyService} from '../../lan-server/src/concurrency-service.mjs';
import {OperationalP1Core} from '../../desktop/electron/services/operational-p1-core.mjs';
import fieldInboxModule from '../../lan-server/src/field-inbox.cjs';
import {runUniversalImport,universalAreas,validateUniversalImport} from './premium-universal-import.mjs';
import {createHash} from 'node:crypto';
import {LanRepositoryCore,TABLE_FIELDS} from '../../lan-server/src/repository-core.mjs';
import {VersionedRepository} from '../../lan-server/src/versioned-repository.mjs';
import {domainForTable} from '../../lan-server/src/business-permissions.mjs';
import {createFinanceServiceClass} from '../../lan-server/src/finance-service-core.mjs';
import {createPlanningServiceClass} from '../../lan-server/src/planning-service-core.mjs';
import {createFieldServiceClass} from '../../lan-server/src/field-service-core.mjs';
import {createPayrollServiceClass} from '../../lan-server/src/payroll-service-core.mjs';
import {createTimeServiceClass} from '../../lan-server/src/time-service-core.mjs';
import {createProcurementServiceClass} from '../../lan-server/src/procurement-service-core.mjs';
import {createFieldRdoCatalogClass} from '../../lan-server/src/field-rdo-catalog-core.mjs';
import {createRdoMaterialConsumptionClass} from '../../lan-server/src/rdo-material-consumption-core.mjs';
import {createContractsServiceClass} from '../../lan-server/src/contracts-service-core.mjs';
import {createMeasurementServiceClass} from '../../lan-server/src/measurement-service-core.mjs';
import {CompensationPolicyService} from '../../lan-server/src/compensation-policy-service.mjs';
import bankModule from '../../lan-server/src/bank-finance.cjs';
import locationBatch from '../../lan-server/src/location-batch.cjs';
import locationIntegrity from '../../lan-server/src/location-integrity.cjs';
import domainCore from '../../../packages/domain-core/index.cjs';
import {parseNfeXml} from '../../../packages/domain-core/nfe-xml.mjs';
import {SaxesParser} from 'saxes';
import {withDurableRepositoryTransaction} from './premium-repository-connection.mjs';
const FinanceService=createFinanceServiceClass(domainCore),PlanningService=createPlanningServiceClass(domainCore);
const FieldService=createFieldServiceClass(domainCore),PayrollService=createPayrollServiceClass(domainCore),TimeService=createTimeServiceClass(domainCore);
const ProcurementService=createProcurementServiceClass(domainCore,xml=>parseNfeXml(xml,SaxesParser));
const FieldRdoCatalog=createFieldRdoCatalogClass(domainCore),RdoMaterialConsumption=createRdoMaterialConsumptionClass(domainCore,FieldRdoCatalog);
const ContractsService=createContractsServiceClass(domainCore),MeasurementService=createMeasurementServiceClass(domainCore);
const {BankFinanceService}=bankModule;
/** Edição escolhida no Desktop e guardada na sincronização; decide se contrato gera conta a receber. */
const storedEdition=db=>{
  if(!db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='tenant_sync_meta'").get())return null;
  try{return JSON.parse(db.prepare('SELECT info FROM tenant_sync_meta WHERE singleton=1').get()?.info||'{}').edition||null}catch{return null}
};
export class PremiumOperationError extends Error{constructor(message,status=400,code='invalid_operation'){super(message);this.status=status;this.code=code}}
const fail=(message,status=400,code='invalid_operation')=>{throw new PremiumOperationError(message,status,code)};
const isRecord=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const pos=value=>{if(!/^\d+$/.test(String(value))||!Number.isSafeInteger(Number(value))||Number(value)<1)fail('Identificador inválido');return Number(value)};
const smallInt=(value,min,max)=>{if(!/^\d+$/.test(String(value)))fail('Paginação inválida');const n=Number(value);if(!Number.isSafeInteger(n)||n<min||n>max)fail('Paginação inválida');return n};
const stable=value=>Array.isArray(value)?value.map(stable):isRecord(value)?Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])):value;
const sha=value=>createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
const maxBody=6*1024*1024,maxReceipt=1024*1024;
// Compound records cannot be mutated via generic CRUD. Reuse the service that
// maintains canonical foreign keys, financial effects and inventory movements.
const compound=new Set(['rdos','rdo_equipe','rdo_equipamentos','rdo_ocorrencias','rdo_anexos','medicoes','medicao_itens','medicao_mapa_itens','pedidos_compra','pedido_compra_itens','recebimentos_materiais','movimentacoes_estoque','contratos_obra','contrato_aditivos','pagamentos_conta','folhas_pagamento','folha_lancamentos','pagamentos_funcionario','pontos_mensais','ponto_marcacoes','arquivos','documentos','medicao_anexos','contrato_anexos','pedido_compra_anexos','notas_recebidas','nota_recebida_itens','materiais_estoque','material_fornecedor_equivalencias','cargo_beneficios']);
const safeGeneric=new Set(['empresas','clientes','obras','locais_obra','frentes_obra','subfrentes_obra','checklist_frente_itens','tarefas_obra','etapas_obra','cronograma_etapas','itens_orcamentarios','fornecedores','categorias_financeiras','contas','solicitacoes_compra','cotacoes_compra','funcionarios','funcionario_obras','cargos','beneficios','funcionario_beneficios','epis','funcionario_epis','cargo_epi_kits','fontes_documentais','documentos_editaveis','modelos_documento_rh','empresa_documentos_admissionais']);
const serviceRoutes=new Map();
const route=(method,path,domain,action,service,fn,options={})=>serviceRoutes.set(method+' /api/v1/'+path,{domain,action,service,fn,...options});
const read=(path,domain,service,fn,options)=>route('GET',path,domain,'view',service,fn,options);
const post=(path,domain,action,service,fn,options)=>route('POST',path,domain,action,service,fn,options);
read('planning/overview','planning','planning','overview',{queryId:'obra_id'});
read('finance/dre','finance','finance','dre');
read('finance/dashboard','finance','finance','dashboard');
post('finance/accounts/settle','finance','approve','finance','settleAccounts');
post('field/rdo','operation','edit','field','saveDailyReport',{createOrEdit:true});
read('field/rdo/materials','operation','rdoMaterials','list',{queryId:'rdo_id'});
post('field/rdo/materials','operation','edit','rdoMaterials','save',{extra:[['finance','edit']]});
read('field/rdo/catalog','operation','rdoCatalog','list',{catalog:true});
read('locais/counts','operation','locations','counts',{queryId:'obra_id'});
post('locais/batch','operation','create','locations','batch');
post('measurements/save','planning','edit','measurements','save',{createOrEdit:true,financialLink:true});
read('procurement/summary','finance','procurement','summary',{queryId:'obra_id'});
for(const [path,fn] of [['stock-page','stockPage'],['stock-export','stockExport'],['stock-revision','stockRevision'],['materials','catalogPage'],['material-aliases','catalogAliases']])read('procurement/'+path,'finance','procurement',fn);
for(const [path,fn,action] of [['order','createOrder','create'],['receive','receiveMaterial','edit'],['stock','moveStock','edit'],['materials','catalogSave','edit'],['material-aliases','catalogConfirm','edit'],['material-reclassification/preview','reclassificationPreview','view'],['material-reclassification/confirm','reclassificationConfirm','edit'],['nfe-commit','nfeCommit','create'],['nfe-details','nfeDetails','view'],['nfe-receive','nfeReceive','edit'],['nfe-reverse','nfeReverse','approve'],['nfe-recognize','nfeRecognize','view']])
  post('procurement/'+path,'finance',action,'procurement',fn,{actor:['catalogConfirm','reclassificationConfirm','nfeReverse'].includes(fn)});
post('contracts/create','finance','edit','contracts','create',{createOrEdit:true});
post('contracts/addendum','finance','edit','contracts','addendum');
read('received-notes','finance','notes','list',{queryId:'obra_id'});
read('received-notes/summary','finance','notes','summary',{queryId:'obra_id'});
read('received-notes/report','finance','notes','report');
post('received-notes','finance','create','notes','create');
read('received-notes/costs','finance','notes','costs');
read('received-notes/unclassified','finance','notes','unclassified');
post('received-notes/classify','finance','edit','notes','classify',{actor:true});
for(const [path,fn] of [['bank-accounts','listAccounts'],['bank-balances','listManualBalances'],['bank-imports','listImports'],['bank-transactions','listTransactions'],['works','listWorks'],['planned-banks','listPlannedAccounts'],['bank-reconciliation/suggestions','suggestReconciliation'],['bank-reconciliation','listReconciliations'],['cash-flow','cashFlow'],['bank-period/audit','auditPeriod'],['bank-period/status','periodStatus'],['bank-period/events','periodEvents'],['cash-report','cashReport'],['forecast-snapshots','listForecasts']])
  read('finance/'+path,'finance','bank',fn);
for(const [path,fn,action] of [['bank-accounts','saveAccount','create'],['bank-balances','recordManualBalance','approve'],['bank-imports/preview','previewImport','view'],['bank-imports/confirm','confirmImport','create'],['planned-banks','assignPlannedBank','edit'],['bank-reconciliation/confirm','confirmReconciliation','approve'],['bank-reconciliation/reverse','reverseReconciliation','approve'],['bank-period/close','closePeriod','approve'],['bank-period/reopen','reopenPeriod','approve'],['forecast-snapshots','captureForecast','approve'],['cash-simulate','simulateCashFlow','view']])
  post('finance/'+path,'finance',action,'bank',fn,{injectActor:true});
post('rh/catalog/compensation-policy','rh','edit','compensation','save');
for(const [path,fn,action] of [['import/preview','importPreview','view'],['import/commit','importCommit','edit'],['import/undo','importUndo','edit'],['overview','overview','view'],['employee','getEmployee','view'],['generate','generate','edit'],['save-variable','saveVariable','edit'],['remove-variable','removeVariable','edit'],['confirm-receipt-credits','confirmReceiptCredits','approve'],['confirm','confirm','approve'],['pending','pending','view']])
  post('rh/payroll/'+path,'rh',action,'payroll',fn,{financialEffect:!['importPreview','overview','pending','getEmployee'].includes(fn),readOnly:['overview','pending','getEmployee'].includes(fn),bodyKey:fn==='importUndo'?'importacao_id':fn==='removeVariable'?'id':fn==='pending'?'competencia':undefined,wrapOk:fn==='removeVariable'});
read('rh/payroll/import/history','rh','payroll','importHistory',{queryLimit:true});
for(const [path,fn,action] of [['get','get','view'],['save','save','edit'],['document-context','documentContext','view']])post('rh/time/'+path,'rh',action,'time',fn);
for(const [path,domain] of [['planning/sheet','planning'],['operation/sheet','operation'],['finance/sheet','finance']])post(path,domain,'edit','sheet','commit');
read('planning/measurement-map','planning','sheet','measurements');
read('rh/time/matrix','rh','sheet','timeMatrix');
post('rh/time/matrix','rh','edit','sheet','timeCommit');
read('field/obra360/progress','operation','obra360','progress',{queryId:'workId'});
read('field/obra360/history','operation','obra360','history');
post('field/obra360/progress','operation','edit','obra360','save');
read('rh/field-inbox','rh','obra360','inbox');
post('rh/field-inbox/apply','rh','edit','obra360','inboxApply');
post('rh/field-inbox/dismiss','rh','edit','obra360','inboxDismiss');
// Canonical, atomic registry import. No arbitrary table names or IDs from a spreadsheet.
const registryImportFields={
 empresas:new Set(['razao_social','nome_fantasia','cnpj','telefone','email','endereco','observacoes']),
 clientes:new Set(['nome','documento','telefone','email','observacoes']),
 fornecedores:new Set(['nome','documento','telefone','email','observacoes'])
};
function importRegistry(repo,body){
 const table=body.table,fields=Object.hasOwn(registryImportFields,table)?registryImportFields[table]:null;
 if(!fields||!Array.isArray(body.rows)||!body.rows.length||body.rows.length>1000)fail('Importação de cadastro inválida');
 const companyId=table==='empresas'?null:pos(body.companyId);
 if(companyId!==null){const company=repo.get('empresas',companyId);if(!company||company.deleted_at||company.status==='inativa')fail('Empresa de destino inválida');}
 const required=table==='empresas'?'razao_social':'nome';
 const rows=body.rows.map((row,index)=>{
  if(!isRecord(row)||Object.keys(row).some(key=>!fields.has(key)&&key!=='empresa_id')||(row.empresa_id!==undefined&&row.empresa_id!==companyId)||typeof row[required]!=='string'||!row[required].trim())fail('Linha '+(index+2)+' inválida');
  const clean={};
  for(const [key,value] of Object.entries(row)){if(key==='empresa_id')continue;if(typeof value!=='string'||value.length>2000)fail('Linha '+(index+2)+' com valor inválido');clean[key]=value.trim();}
  return companyId===null?clean:{...clean,empresa_id:companyId};
 });
 const versioned=new VersionedRepository({repository:repo});
 const ids=rows.map(row=>versioned.create(table,row).id);
 return {imported:ids.length,ids};
}

export function parsePremiumOperation(input){
  if(!isRecord(input)||!['GET','POST','PUT','PATCH','DELETE'].includes(input.method)||typeof input.path!=='string'||!/^\/api\/v1\/[a-z0-9_/-]+$/.test(input.path))fail('Rota ou método inválido');
  const method=input.method,path=input.path,query=input.query??{},body=input.body??{};
  if(!isRecord(query)||!isRecord(body)||Object.keys(query).length>40||Object.values(query).some(v=>v!==null&&!['string','number','boolean'].includes(typeof v)))fail('Consulta ou corpo inválido');
  if(new TextEncoder().encode(JSON.stringify(body)).byteLength>maxBody)fail('Corpo excede limite',413);
  const requestId=method==='GET'?null:input.requestId;
  if(method!=='GET'&&(typeof requestId!=='string'||!/^[-_a-zA-Z0-9]{6,128}$/.test(requestId)))fail('Identificador idempotente obrigatório');
  if(method==='POST'&&path==='/api/v1/procurement/receive-many'){
    if(!Array.isArray(body.items)||!body.items.length||body.items.length>100)fail('Recebimento em lote inválido');
    return {method,path,query,body,requestId,domain:'finance',action:'edit',receiveMany:true};
  }
  if(method==='POST'&&['/api/v1/import/universal/preview','/api/v1/import/universal/commit'].includes(path)){
    validateUniversalImport(body);const mode=path.endsWith('/preview')?'preview':'commit',domains=universalAreas[body.area];
    const action=mode==='preview'?'view':'create';
    return {method,path,query,body,requestId,domain:domains[0],action,universalImport:mode,service:{extra:domains.flatMap(domain=>mode==='preview'?[[domain,'view']]:[[domain,'view'],[domain,'create'],[domain,'edit']])}};
  }
  if(method==='POST'&&path==='/api/v1/import/registries'){
    if(!Object.hasOwn(registryImportFields,body.table))fail('Área de importação inválida');
    return {method,path,query,body,requestId,domain:domainForTable(body.table),action:'create',registryImport:true};
  }
  let service=serviceRoutes.get(method+' '+path),match,id=null;
  if(!service&&(match=path.match(/^\/api\/v1\/finance\/accounts\/(\d+)\/payment$/))&&method==='POST'){
    id=pos(match[1]);service={domain:'finance',action:'approve',service:'finance',fn:'accountPayment',payment:true};
  }
  if(!service&&(match=path.match(/^\/api\/v1\/finance\/accounts\/(\d+)\/payments(\/reverse)?$/))&&method===(match[2]?'POST':'GET')){
    id=pos(match[1]);service=match[2]?{domain:'finance',action:'approve',service:'finance',fn:'reversePayments',operator:true}:{domain:'finance',action:'view',service:'finance',fn:'accountPayments',routeId:true};
  }
  if(!service&&(match=path.match(/^\/api\/v1\/finance\/bank-accounts\/(\d+)$/))&&method==='PATCH'){
    id=pos(match[1]);service={domain:'finance',action:'edit',service:'bank',fn:'saveAccount',injectId:true,injectActor:true};
  }
  if(!service&&(match=path.match(/^\/api\/v1\/received-notes\/(\d+)(\/attach|\/history)?$/))){
    id=pos(match[1]);
    if(method==='GET'&&!match[2])service={domain:'finance',action:'view',service:'notes',fn:'read',routeId:true};
    if(method==='GET'&&match[2]==='/history')service={domain:'finance',action:'view',service:'notes',fn:'history',routeId:true};
    if(method==='PUT'&&!match[2])service={domain:'finance',action:'edit',service:'notes',fn:'update',updateId:true};
    if(method==='POST'&&match[2]==='/attach')service={domain:'finance',action:'edit',service:'notes',fn:'attach',attach:true};
  }
  if(service){
    const action=service.createOrEdit?(body.id?'edit':'create'):service.action;
    return {method,path,query,body,requestId,domain:service.domain,action,service,id};
  }
  match=path.match(/^\/api\/v1\/([a-z_]+)(?:\/(\d+))?$/);
  if(!match||!Object.hasOwn(TABLE_FIELDS,match[1])||(!safeGeneric.has(match[1])&&!compound.has(match[1])))fail('Rota não homologada',404);
  const table=match[1],domain=domainForTable(table);
  if(!domain)fail('Domínio não homologado',404);
  id=match[2]?pos(match[2]):null;
  if((method==='POST'&&id!==null)||(['PUT','PATCH','DELETE'].includes(method)&&id===null)||method==='PATCH')fail('Método incompatível com CRUD');
  if(method!=='GET'&&(!safeGeneric.has(table)||compound.has(table)))fail('Use a operação canônica do domínio',405);
  if(method==='POST'&&Object.hasOwn(body,'id'))fail('ID de criação não pode ser fornecido');
  const action={GET:'view',POST:'create',PUT:'edit',DELETE:'delete'}[method];
  const filters={};
  if(method==='GET'){
    for(const [key,value] of Object.entries(query)){
      if(id===null&&['limit','offset'].includes(key))continue;
      if(id!==null||!TABLE_FIELDS[table].has(key))fail('Filtro não permitido: '+key);
      if(value===null||value==='')fail('Filtro vazio');
      filters[key]=key.endsWith('_id')?pos(value):value;
    }
  }
  const revision=method==='PUT'?pos(body.expectedRevision):method==='DELETE'?pos(query.expectedRevision):null;
  if(method==='PUT'&&(!isRecord(body.data)||(body.data.id!==undefined&&Number(body.data.id)!==id)))fail('Dados ou ID de edição inválidos');
  return {method,path,query,body,table,id,domain,action,requestId,revision,filters,options:{limit:smallInt(query.limit??100,1,200),offset:smallInt(query.offset??0,0,100000)}};
}
export function assertPremiumPermission(op,scope,allowWrites=false){
  if(scope?.role!=='admin'||(scope.principal!==true&&scope.companyAdmin!==true)||!scope.permissions?.[op.domain]?.includes(op.action))fail('Acesso não autorizado',403,'forbidden');
  if(op.method!=='GET'&&!allowWrites)fail('Escrita desativada até migração e sincronização',403,'premium_write_disabled');
  const extra=[...(op.service?.extra||[])];
  if(op.service?.financialLink&&op.body.conta)extra.push(['finance','edit']);
  if(op.service?.financialEffect)extra.push(['finance','edit']);
  if(extra.some(([domain,action])=>!scope.permissions?.[domain]?.includes(action)))fail('Permissão de vínculo insuficiente',403,'forbidden');
}
function batchService(repo,db){
  const revisions=new ConcurrencyService({db}),time=new TimeService({repository:repo});
  // Cada ficha é gravada com a revisão lida nesta mesma transação; o conflito por marcação já foi conferido linha a linha.
  const timeService={save:payload=>{const point=db.prepare('SELECT id FROM pontos_mensais WHERE funcionario_id=? AND competencia=?').get(payload.funcionario_id,payload.competencia);
    return time.save({...payload,expectedRevision:point?revisions.current('pontos_mensais',point.id)||revisions.initialize('pontos_mensais',point.id):undefined})}};
  const core=new OperationalP1Core({db:{get:(table,id)=>repo.get(table,id),db:{prepare:sql=>db.prepare(sql),transaction:fn=>fn}},timeService});
  return {commit:body=>commitSheet(repo,db,body),measurements:query=>core.measurementOverview(query),timeMatrix:query=>core.timeMatrix(query),timeCommit:body=>core.commitTime(body)};
}
function services(repo,db){
  const options={repository:repo};
  return {finance:new FinanceService(options),planning:new PlanningService(options),field:new FieldService(options),procurement:new ProcurementService(options),contracts:new ContractsService(options),measurements:new MeasurementService(options),payroll:new PayrollService(options),time:new TimeService(options),compensation:new CompensationPolicyService(options),rdoCatalog:new FieldRdoCatalog(options),rdoMaterials:new RdoMaterialConsumption(options),bank:new BankFinanceService({db}),sheet:batchService(repo,db),obra360:(()=>{const inbox=new fieldInboxModule.FieldInbox({database:{db,get:(table,id)=>repo.get(table,id),save:(table,data)=>repo.save(table,data)}}),pendingRow=id=>{const row=inbox.get(pos(id));if(!row||row.status!=='pending')throw Error('Registro do celular não encontrado ou já conferido.');return row};return {
    inbox:()=>({items:db.prepare("SELECT id,kind,work_id,message,payload_json FROM field_inbox WHERE status='pending' ORDER BY kind,created_at LIMIT 300").all().map(row=>({id:row.id,kind:row.kind,workId:row.work_id,message:row.message,...JSON.parse(row.payload_json)})),issue:null}),
    inboxApply:body=>{const row=pendingRow(body.id);return inbox.applyItem({id:row.id,funcionarioId:body.funcionarioId,overwrite:body.overwrite===true,workIds:[row.work_id]},new TimeService(options))},
    inboxDismiss:body=>{inbox.mark(pendingRow(body.id).id,'dismissed');return {ok:true}},
    progress:id=>inbox.progressList(id),
    history:query=>inbox.historyList({workId:pos(query.workId),nivel:query.nivel===undefined?undefined:Number(query.nivel),date:query.date,limit:query.limit}),
    save:body=>inbox.progressSave(body)
  }})(),notes:domainCore.createReceivedNotesService(db),locations:{
    counts:id=>locationIntegrity.locationCounts(db,id),
    batch:input=>input.dryRun!==false?locationBatch.batchLocations({db,save:(t,d)=>repo.save(t,d)},pos(input.obra_id),input.spec,{dryRun:true}):locationBatch.applyLocationBatch({db,save:(t,d)=>repo.save(t,d)},pos(input.obra_id),input.spec)
  }};
}
export function executeService(op,scope,repo,db){
  const s=op.service,instance=services(repo,db)[s.service],method=instance[s.fn].bind(instance);
  const actor=String(scope.actorId||'');
  const body={...op.body,...(op.method!=='GET'&&op.body.requestId===undefined?{requestId:op.requestId}:{})};
  if(s.queryId)return method(pos(op.query[s.queryId]));
  if(s.queryLimit)return method(smallInt(op.query.limit??12,1,200));
  if(s.payment)return method(op.id,body.payment||{},body.requestId);
  if(s.routeId)return method(op.id);
  if(s.operator)return method(op.id,body,String(scope.actorName||actor));
  if(s.updateId)return method(op.id,body);
  if(s.attach)return method(op.id,pos(body.documento_id));
  if(s.catalog){const work=repo.get('obras',pos(op.query.obra_id));if(!work||work.deleted_at)fail('Obra não encontrada',404);return method({companyId:work.empresa_id,workId:work.id})}
  if(s.bodyKey){const result=method(s.bodyKey==='competencia'?body[s.bodyKey]:pos(body[s.bodyKey]));return s.wrapOk?{ok:result}:result}
  if(s.service==='contracts'&&s.fn!=='addendum')body.edition=storedEdition(db)||body.edition||'construtora';
  if(s.injectId)body.id=op.id;
  if(s.injectActor)body.actorId=actor;
  if(s.actor)return method(body,actor);
  return method(op.method==='GET'?op.query:body);
}
export function executeGeneric(op,repo,scope){
  const v=new VersionedRepository({repository:repo});
  if(op.method==='GET'){
    const rows=scopedDocumentRows(repo.connection(),op,scope);
    if(rows){
      if(op.id===null)return rows.map(row=>v.decorate(op.table,row));
      if(!rows.length)fail('Registro não encontrado',404);
      return v.decorate(op.table,rows[0]);
    }
    if(op.id===null)return repo.list(op.table,op.filters,op.options).map(row=>v.decorate(op.table,row));
    const row=repo.get(op.table,op.id);
    if(!row||row.deleted_at)fail('Registro não encontrado',404);
    return v.decorate(op.table,row);
  }
  if(op.method==='POST')return v.create(op.table,op.body);
  const row=repo.get(op.table,op.id);
  if(!row||row.deleted_at)fail('Registro não encontrado',404);
  if(op.method==='PUT')return v.update(op.table,op.id,op.revision,op.body.data);
  if(op.method==='DELETE'&&op.table==='etapas_obra'){
    // O Desktop exclui a etapa de verdade e recusa quando há vínculos; a web faz igual.
    for(const {name} of repo.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all())
      for(const link of repo.db.prepare('PRAGMA foreign_key_list("'+name+'")').all()){
        if(link.table!=='etapas_obra'||['SET NULL','CASCADE'].includes(String(link.on_delete).toUpperCase()))continue;
        if(repo.db.prepare('SELECT 1 AS ok FROM "'+name+'" WHERE "'+link.from+'"=? LIMIT 1').get(op.id))fail('Esta etapa tem registros vinculados e não pode ser excluída.',409,'linked_records');
      }
    v.remove(op.table,op.id,op.revision);
    repo.db.prepare('DELETE FROM etapas_obra WHERE id=?').run(op.id);
    return {ok:true};
  }
  if(op.method==='DELETE'){if(!v.remove(op.table,op.id,op.revision))fail('Registro não encontrado',404);return {ok:true}}
  fail('Método não suportado',405);
}
// This dispatcher is deliberately invoked with allowWrites=true only by QA.
// P4/P5 must establish an authoritative, migrated tenant before enabling it.
export function executePremiumOperation(storage,input,scope,{allowWrites=false}={}){
  const op=parsePremiumOperation(input);assertPremiumPermission(op,scope,allowWrites);
  return withDurableRepositoryTransaction(storage,db=>{
    const repo=new LanRepositoryCore(db);
    authorizeDocument(db,op,scope,fail);
    // Consulta da folha vem por POST, mas só lê: não deixa recibo nem nada no banco.
    if(op.method==='GET'||op.service?.readOnly)return op.service?executeService(op,scope,repo,db):executeGeneric(op,repo,scope);
    return executeIdempotentReceipt(db,op,scope,()=>op.universalImport?runUniversalImport(repo,db,op.body,op.universalImport,services(repo,db),op.requestId):op.receiveMany?receiveMany(repo,op):op.registryImport?importRegistry(repo,op.body):op.service?executeService(op,scope,repo,db):executeGeneric(op,repo,scope));
  });
}
export function premiumCrudCatalog(){return [...safeGeneric,...compound]}
export function premiumOperationCatalog(){return [...serviceRoutes.keys()].sort()}

export function readIdempotentReceipt(db,op,scope){
    if(typeof scope.actorId!=='string'||!scope.actorId||scope.actorId.length>200)fail('Ator autenticado obrigatório',403);
    const signature=sha({method:op.method,path:op.path,query:op.query,body:op.body}),previous=db.prepare('SELECT actor_id,signature,response_json FROM premium_operation_receipts WHERE request_id=?').get(op.requestId);
    if(previous){
      if(previous.actor_id!==scope.actorId||previous.signature!==signature)fail('Identificador idempotente já utilizado em outra operação',409,'idempotency_conflict');
      return {found:true,result:JSON.parse(previous.response_json),signature};
    }
    return {found:false,signature};
}
export function executeIdempotentReceipt(db,op,scope,callback){
    const previous=readIdempotentReceipt(db,op,scope);
    if(previous.found)return previous.result;
    const signature=previous.signature,result=callback();
    const encoded=JSON.stringify(result??null);
    if(new TextEncoder().encode(encoded).byteLength>maxReceipt)fail('Resposta excede limite transacional',413);
    db.prepare('INSERT INTO premium_operation_receipts(request_id,actor_id,signature,response_json) VALUES(?,?,?,?)').run(op.requestId,scope.actorId,signature,encoded);
    return result??null;
}

export function receiveMany(repo,op){
 const service=new ProcurementService({repository:repo}),seen=new Set(),items=op.body.items;
 return {items:items.map((item,index)=>{
  const id=pos(item?.pedido_item_id);
  if(seen.has(id))fail('Item repetido no recebimento');seen.add(id);
  return service.receiveMaterial({pedido_item_id:id,quantidade_recebida:item.quantidade_recebida,data:op.body.data,nota_fiscal:op.body.nota_fiscal,requestId:sha({requestId:op.requestId,index})});
 })};
}
