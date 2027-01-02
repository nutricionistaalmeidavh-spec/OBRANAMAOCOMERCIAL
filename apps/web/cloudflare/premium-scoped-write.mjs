import {createHash} from 'node:crypto';
import {LanRepositoryCore} from '../../lan-server/src/repository-core.mjs';
import {domainForTable} from '../../lan-server/src/business-permissions.mjs';
import {operationClass} from './premium-work-scope.mjs';
import {accessFor,readConnection} from './premium-scoped-read.mjs';
import {sheetTables} from './premium-sheet-service.mjs';
import {executeGeneric,executeService,readIdempotentReceipt,executeIdempotentReceipt,parsePremiumOperation,PremiumOperationError,receiveMany} from './premium-operation-service.mjs';
import {withDurableRepositoryTransaction,durableRepositoryConnection} from './premium-repository-connection.mjs';
import {isPremiumDocumentOperation,parsePremiumDocumentOperation,executePremiumDocumentOperation} from './premium-document-service.mjs';
import {protectedRow} from './premium-document-access.mjs';

const deny=()=>{throw new PremiumOperationError('Alteração não autorizada.',403)};
const id=value=>Number.isSafeInteger(Number(value))&&Number(value)>0&&['string','number'].includes(typeof value)?Number(value):deny();
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const editable=new Set('locais_obra frentes_obra subfrentes_obra checklist_frente_itens tarefas_obra etapas_obra cronograma_etapas itens_orcamentarios contas solicitacoes_compra cotacoes_compra'.split(' '));
const refs={
 frente_id:'frentes_obra',subfrente_id:'subfrentes_obra',etapa_id:'etapas_obra',local_id:'locais_obra',local_pai_id:'locais_obra',
 rdo_id:'rdos',rdo_ocorrencia_id:'rdo_ocorrencias',medicao_id:'medicoes',item_orcamentario_id:'itens_orcamentarios',
 conta_id:'contas',contrato_id:'contratos_obra',contrato_aditivo_id:'contrato_aditivos',pedido_compra_id:'pedidos_compra',
 pedido_item_id:'pedido_compra_itens',pedido_compra_item_id:'pedido_compra_itens',solicitacao_id:'solicitacoes_compra',
 solicitacao_compra_id:'solicitacoes_compra',cotacao_id:'cotacoes_compra',cotacao_escolhida_id:'cotacoes_compra',
 recebimento_material_id:'recebimentos_materiais',nota_id:'notas_recebidas',documento_id:'documentos',documento_principal_id:'documentos',
 fornecedor_id:'fornecedores',cliente_id:'clientes',categoria_id:'categorias_financeiras',material_id:'materiais_estoque'
};
const parents={rdo_ocorrencias:['rdos','rdo_id'],pedido_compra_itens:['pedidos_compra','pedido_compra_id'],cotacoes_compra:['solicitacoes_compra','solicitacao_id'],contrato_aditivos:['contratos_obra','contrato_id']};
const openStatuses=new Set(['pendente','vencido']);
const accountStatuses=new Set([...openStatuses,'pago','recebido','parcialmente_pago','quitado','cancelado']);

export function rejectionMessage(message,financeVisible=false){
 if(financeVisible||!/R\$|centavos|orçado:|saldo:|já medido:|acumulado:|[0-9]+[.,][0-9]{2}/i.test(message))return message;
 if(message.startsWith('A baixa de '))return 'O valor informado é maior que o saldo da conta.';
 if(message.startsWith('O que falta pagar'))return 'O saldo da conta mudou. Atualize a lista.';
 if(/estornar/i.test(message))return 'O estorno ultrapassa o valor permitido.';
 return 'Confira os valores informados para esta operação.';
}

function authorize(storage,scope,op,checked=new Set()){
 const raw=durableRepositoryConnection(storage),repo=new LanRepositoryCore(raw);
 accessFor(scope,op);
 const row=(table,key)=>{
   const r=repo.get(table,id(key));
   if(!r||r.deleted_at)deny();
   return r;
 };
 const owner=(table,r)=>{
   const parent=parents[table];
   return id(parent?row(parent[0],r[parent[1]]).obra_id:r.obra_id);
 };
 const group=(work,domain,action)=>{
   const g=scope.groups.find(g=>g.workScope.workIds.includes(work));
   const actions=g?.permissions?.[domain];
   if(!actions?.includes('view')||!actions.includes(action)||row('obras',work).status!=='ativa')deny();
   checked.add(g);
   return g;
 };
 function accountInput(data,work){
   if(Object.hasOwn(data,'status')){
     if(!openStatuses.has(data.status))group(work,'finance','approve');
     if(!accountStatuses.has(data.status))throw Error('Situação da conta inválida.');
   }
   if(data.data_efetiva)group(work,'finance','approve');
 }
 function existing(table,key,action){
   const r=row(table,key),work=owner(table,r),domain=domainForTable(table);
   group(work,domain,action);
   if(table==='contas'&&action!=='view'&&(!openStatuses.has(r.status)||r.data_efetiva||
      raw.prepare('SELECT 1 FROM pagamentos_conta WHERE conta_id=? LIMIT 1').get(r.id)))group(work,'finance','approve');
   if(table==='notas_recebidas'||table==='contas'){
     const notes=table==='notas_recebidas'?[{nota_id:r.id}]:raw.prepare('SELECT nota_id FROM nota_recebida_contas WHERE conta_id=? UNION SELECT nota_id FROM nota_recebida_rateios WHERE conta_id=?').all(r.id,r.id);
     for(const {nota_id} of notes){
       const works=raw.prepare('SELECT obra_id FROM notas_recebidas WHERE id=? UNION SELECT obra_id FROM nota_recebida_rateios WHERE nota_id=? UNION SELECT obra_id FROM nota_recebida_itens WHERE nota_id=? AND obra_id IS NOT NULL').all(nota_id,nota_id,nota_id);
       for(const link of works)group(id(link.obra_id),'finance',action);
     }
   }
   const read={domain,query:{}};
   const visible=readConnection(storage,read,accessFor(scope,read));
   if(!visible.prepare('SELECT id FROM '+table+' WHERE id=?').get(r.id))deny();
   return work;
 }
 function validate(data,work,action,depth=0){
   if(!data||typeof data!=='object'||depth>10)deny();
   for(const [key,value] of Object.entries(data)){
     if(value==null||value==='')continue;
     if(typeof value==='object'){
       if(key.endsWith('_id')||key==='id')deny();
       validate(value,work,action,depth+1);continue;
     }
     if(key==='id'&&depth)deny();
     if(key==='request_id')deny();
     if(key.endsWith('_centavos'))group(work,'finance',action);
     if(key==='origem_tipo'&&value!=='manual')deny();
     if(['obra_id','obraId','workId'].includes(key)){if(id(value)!==work)deny();continue}
     if(['empresa_id','empresaId'].includes(key)){if(id(value)!==row('obras',work).empresa_id)deny();continue}
     if(key==='funcionario_id'){
       group(work,'rh','view');
       if(!raw.prepare("SELECT 1 FROM funcionario_obras WHERE funcionario_id=? AND obra_id=? AND date(inicio)<=date('now') AND (fim IS NULL OR date(fim)>=date('now'))").get(id(value),work))deny();
       row('funcionarios',value);continue;
     }
     if(Object.hasOwn(refs,key)){
       const table=refs[key],target=row(table,value);
       if(operationClass({method:'GET',path:'/api/v1/'+table})==='shared-read'){
         if(target.empresa_id&&target.empresa_id!==row('obras',work).empresa_id)deny();
         if(key==='categoria_id'&&target.nome.toLowerCase()==='folha de pagamento')deny();
       }else if(existing(table,value,'view')!==work)deny();
     }else if((key.endsWith('_id')||key.endsWith('Id'))&&!['requestId','request_id'].includes(key))deny();
   }
 }
 function change(table,key,data,workHint,action){
   const domain=domainForTable(table);
   const current=key?existing(table,key,action):null;
   const work=id(workHint??data.obra_id??current??owner(table,data));
   group(work,domain,action);
   if(current&&current!==work){
     // Only independent tasks can move without moving dependent records.
     if(table!=='tarefas_obra')deny();
     const merged={...row(table,key),...data};
     if(merged.rdo_ocorrencia_id||merged.origem_id)deny();
     for(const field of ['frente_id','local_id'])if(merged[field])validate({[field]:merged[field]},work,action);
   }
   if(Object.hasOwn(data,'obra_id')&&id(data.obra_id)!==work)deny();
   if(table==='tarefas_obra'&&action!=='delete'&&(!key||Object.hasOwn(data,'titulo'))&&!String(data.titulo??'').trim())throw Error('Informe o título da tarefa.');
   if(table==='contas')accountInput(data,work);
   if(table==='contas'&&key&&![null,'','manual'].includes(row(table,key).origem_tipo))deny();
   if(['cronograma_etapas','itens_orcamentarios','medicoes'].includes(table))group(work,'finance',action);
   validate(data,work,action);
   return work;
 }
 const b=op.body;
 if(b.conta&&['/api/v1/measurements/save','/api/v1/contracts/create','/api/v1/procurement/order'].includes(op.path)){
   const work=b.id?existing(op.path.endsWith('/save')?'medicoes':'contratos_obra',b.id,'edit'):id(b.obra_id);
   accountInput(b.conta,work);
 }
 if(op.table){
   if(op.table==='documentos_editaveis'){
     const data=op.method==='PUT'?b.data:b;
     const previous=op.id?row(op.table,op.id).documento_id:null;
     const doc=previous??data.documento_id;
     if(previous&&Object.hasOwn(data,'documento_id')&&id(data.documento_id)!==previous)deny();
     const work=existing('documentos',doc,op.action);
     if(raw.prepare('SELECT 1 FROM documentos d WHERE d.id=? AND '+protectedRow).get(doc))group(work,'rh',op.action);
     return;
   }
   if(!editable.has(op.table))deny();
   const data=op.method==='PUT'?b.data:b;
   change(op.table,op.id,data,null,op.action);
 }else if(op.kind){
   if(op.kind==='recover'){
     const docs=raw.prepare('SELECT id FROM documentos WHERE arquivo_id=?').all(op.id);
     if(!docs.length)deny();
     let permissions;
     for(const doc of docs){
       const work=existing('documentos',doc.id,op.action);
       permissions=group(work,'documents',op.action).permissions;
       if(raw.prepare('SELECT 1 FROM documentos d WHERE d.id=? AND '+protectedRow).get(doc.id))group(work,'rh',op.action);
     }
     return permissions;
   }
   if(!['upload','delete','signed'].includes(op.kind))deny();
   const doc=op.id?row('documentos',op.id):b.document;
   if(!doc||/^(recibos?|recibo_beneficios|folha|folha_pagamento|contracheque|holerite)$/i.test(String(doc.categoria).trim()))deny();
   const work=op.id?existing('documentos',op.id,op.action):id(doc.obra_id);
   const g=group(work,'documents',op.action);
   if(raw.prepare('SELECT 1 FROM (SELECT ? funcionario_id,? categoria) d WHERE '+protectedRow).get(doc.funcionario_id??null,doc.categoria??null))group(work,'rh',op.action);
   if(!op.id){
     validate(doc,work,op.action);
     for(const key of ['rdo_id','medicao_id','contrato_id','pedido_compra_id'])if(doc[key])existing(refs[key],doc[key],'edit');
   }
   else{
     for(const [table,fk] of [['rdo_anexos','rdo_id'],['medicao_anexos','medicao_id'],['contrato_anexos','contrato_id'],['pedido_compra_anexos','pedido_compra_id']])
       for(const link of raw.prepare('SELECT '+fk+' parent FROM '+table+' WHERE documento_id=?').all(op.id))
         if(existing(refs[fk],link.parent,'view')!==work)deny();
     if(op.kind==='signed'){
       const read={domain:'documents',query:{obra_id:work}};
       if(!readConnection(storage,read,accessFor(scope,read)).prepare('SELECT id FROM arquivos WHERE id=?').get(doc.arquivo_id))deny();
       for(const link of raw.prepare('SELECT id FROM documentos WHERE documento_origem_id=? AND deleted_at IS NULL').all(op.id))
         if(existing('documentos',link.id,'view')!==work)deny();
     }
   }
   return g.permissions;
 }else if(op.service?.fn==='commit'){
   if(!Object.hasOwn(sheetTables,b.area)||!Array.isArray(b.rows)||!b.rows.length||b.rows.length>500)deny();
   const table=sheetTables[b.area];
   if(domainForTable(table)!==op.domain)deny();
   for(const item of b.rows)change(table,item.id,item,b.obraId,item.id?'edit':'create');
 }else if(op.receiveMany||op.service?.fn==='receiveMaterial'){
   for(const item of op.receiveMany?b.items:[b]){
     const work=existing('pedido_compra_itens',item.pedido_item_id,'edit');
     validate(item,work,'edit');
   }
 }else if(op.service?.fn==='nfeRecognize'){
   group(id(b.obra_id),'finance','view');
 }else if(op.service?.fn==='nfeCommit'){
   if(!Array.isArray(b.destinos)||!b.destinos.length||b.destinos.length>5000)deny();
   const first=b.destinos[0],work=id(first.obra_id);
   group(work,'finance','create');
   validate({empresa_id:b.empresa_id,fornecedor_id:b.fornecedor_id,categoria_id:b.categoria_id},work,'create');
   for(const item of b.destinos){
     // Different cost centers produce company-level obligations in the shared service.
     if(id(item.obra_id)!==work||Number(item.frente_id||0)!==Number(first.frente_id||0))deny();
     validate({frente_id:item.frente_id,subfrente_id:item.subfrente_id,categoria_id:item.categoria_id,material_id:item.material_id,
       pedido_item_id:item.pedido_item_id,recebimento_material_id:item.recebimento_existente_id},work,'create');
     if(item.pedido_item_id||item.recebimento_existente_id)group(work,'finance','edit');
   }
   for(const installment of b.parcelas??[])if(installment.conta_id&&existing('contas',installment.conta_id,'edit')!==work)deny();
 }else if(['nfeReceive','nfeReverse','nfeDetails'].includes(op.service?.fn)){
   existing('notas_recebidas',b.nota_id,op.action);
   for(const account of raw.prepare('SELECT conta_id FROM nota_recebida_contas WHERE nota_id=?').all(b.nota_id))
     existing('contas',account.conta_id,op.action);
   if(op.service.fn==='nfeReceive'&&row('nota_recebida_itens',b.nota_item_id).nota_id!==id(b.nota_id))deny();
 }else if(op.service?.fn==='moveStock'){
   if(b.id)deny();
   const work=id(b.obra_id);
   group(work,'finance','edit');
   const {obra_destino_id,frente_destino_id,...source}=b;
   validate(source,work,'edit');
   if(b.tipo==='transferencia'){
     const destination=id(obra_destino_id);
     group(destination,'finance','edit');
     validate({frente_id:frente_destino_id},destination,'edit');
   }else if(obra_destino_id||frente_destino_id)deny();
 }else if(op.service?.fn==='classify'){
   const work=id(b.obra_id);
   group(work,'finance','edit');
   if(!Array.isArray(b.conta_ids)||b.conta_ids.length>100)deny();
   for(const key of b.conta_ids)if(existing('contas',key,'edit')!==work)deny();
   validate({frente_id:b.frente_id,subfrente_id:b.subfrente_id},work,'edit');
 }else if(op.service?.attach){
   const work=existing('notas_recebidas',op.id,'edit');
   if(existing('documentos',b.documento_id,'edit')!==work)deny();
 }else if(op.path==='/api/v1/contracts/addendum'){
   if(b.id)deny();
   const work=existing('contratos_obra',b.contrato_id,'edit');
   validate(b,work,'edit');
 }else if(op.path==='/api/v1/contracts/create'){
   const work=change('contratos_obra',b.id,b,null,op.action);
   if(b.id){
     const current=row('contratos_obra',b.id);
     if(current.conta_id&&existing('contas',current.conta_id,'edit')!==work)deny();
     for(const account of raw.prepare("SELECT id FROM contas WHERE origem_tipo='contrato' AND origem_id=? AND deleted_at IS NULL").all(current.id))
       if(existing('contas',account.id,'edit')!==work)deny();
   }
   if(b.conta_id&&existing('contas',b.conta_id,'edit')!==work)deny();
 }else if(op.service?.fn==='settleAccounts'){
   if(!Array.isArray(b.contas)||!b.contas.length||b.contas.length>100)deny();
   for(const item of b.contas)existing('contas',item.id,'approve');
 }else if(op.service?.fn==='reversePayments'){
   existing('contas',op.id,'approve');
   if(!Array.isArray(b.baixas)||!b.baixas.length||b.baixas.length>100)deny();
   for(const key of b.baixas)if(row('pagamentos_conta',key).conta_id!==op.id)deny();
 }else if(op.service?.service==='rdoMaterials'){
   const work=existing('rdos',b.rdoId,'edit');
   group(work,'finance','edit');
   if(b.applyPending||!Array.isArray(b.items))deny();
   for(const item of b.items)validate({frente_id:item.frente_id},work,'edit');
 }else if(['inboxApply','inboxDismiss'].includes(op.service?.fn)){
   const entry=raw.prepare("SELECT work_id,payload_json FROM field_inbox WHERE id=? AND kind IN ('attendance','compensation') AND status='pending'").get(id(b.id));
   if(!entry)deny();
   const employee=id(JSON.parse(entry.payload_json).funcionarioId);
   group(id(entry.work_id),'rh','edit');
   validate({funcionario_id:employee},entry.work_id,'edit');
   if(b.funcionarioId&&id(b.funcionarioId)!==employee)deny();
   for(const link of raw.prepare("SELECT obra_id FROM funcionario_obras WHERE funcionario_id=? AND inicio<=date('now') AND (fim IS NULL OR fim>=date('now'))").all(employee))
     group(id(link.obra_id),'rh','edit');
 }else if(op.service?.fn==='timeCommit'||op.service?.service==='time'){
   if(!['get','save','timeCommit'].includes(op.service.fn))deny();
   const rows=op.service.fn==='timeCommit'?b.rows:[b];
   if(!Array.isArray(rows)||!rows.length||rows.length>500)deny();
   for(const item of rows){
     const employee=row('funcionarios',item.funcionario_id);
     const links=raw.prepare("SELECT DISTINCT obra_id FROM funcionario_obras WHERE funcionario_id=? AND date(inicio)<=date('now') AND (fim IS NULL OR date(fim)>=date('now'))").all(employee.id);
     if(!links.length||employee.status!=='ativo')deny();
     if(b.obraId&&!links.some(link=>link.obra_id===id(b.obraId)))deny();
     // Monthly time cards are shared by all active assignments.
     for(const link of links)group(id(link.obra_id),'rh','edit');
   }
   if(op.service.fn==='save'&&(!Array.isArray(b.marks)||b.marks.some(m=>!String(m.data).startsWith(b.competencia+'-'))))deny();
 }else if(op.service?.payment){
   const work=existing('contas',op.id,'approve');
   validate(b,work,'approve');
 }else if(op.path==='/api/v1/field/rdo'){
   const data={...b};
   for(const key of ['equipe','equipamentos','ocorrencias','anexos']){
     if(!Object.hasOwn(b,key))continue;
     if(!Array.isArray(b[key]))deny();
     data[key]=b[key].map(({id:child,rdo_id:parent,...item})=>{
       if(child&&(!b.id||row('rdo_'+key,child).rdo_id!==id(b.id)))deny();
       if(parent&&id(parent)!==id(b.id))deny();
       if(item.custo_centavos===0)delete item.custo_centavos;
       return item;
     });
   }
   const work=change('rdos',b.id,data,null,op.action);
   if(b.id){
     const permissions=group(work,'operation',op.action).permissions;
     const crew=raw.prepare('SELECT 1 FROM rdo_equipe WHERE rdo_id=? AND coalesce(custo_centavos,0)<>0').get(b.id);
     const equipment=raw.prepare('SELECT 1 FROM rdo_equipamentos WHERE rdo_id=? AND coalesce(custo_centavos,0)<>0').get(b.id);
     if(crew&&!permissions.rh?.includes('view')||(crew||equipment)&&!permissions.finance?.includes('view'))
       throw Error('Este diário tem custos lançados. Peça a um administrador para editar.');
   }
   if(b.id){
     for(const task of raw.prepare('SELECT id FROM tarefas_obra WHERE deleted_at IS NULL AND rdo_ocorrencia_id IN (SELECT id FROM rdo_ocorrencias WHERE rdo_id=?)').all(b.id))
       if(existing('tarefas_obra',task.id,'edit')!==work)deny();
     if(b.anexos)for(const doc of raw.prepare('SELECT documento_id FROM rdo_anexos WHERE rdo_id=?').all(b.id))
       if(existing('documentos',doc.documento_id,'edit')!==work)deny();
   }
   if(data.equipe?.some(r=>r.custo_centavos!=null)||b.id&&raw.prepare('SELECT 1 FROM rdo_equipe WHERE rdo_id=? AND coalesce(custo_centavos,0)<>0').get(b.id)){
     group(work,'rh',op.action);group(work,'finance',op.action);
   }
   if(b.id&&raw.prepare('SELECT 1 FROM rdo_equipamentos WHERE rdo_id=? AND coalesce(custo_centavos,0)<>0').get(b.id))group(work,'finance','edit');
 }else if(op.path==='/api/v1/measurements/save'){
   const work=change('medicoes',b.id,b,null,op.action);
   if(b.conta)group(work,'finance','edit');
   if(b.id)for(const account of raw.prepare("SELECT id FROM contas WHERE (medicao_id=? OR (origem_tipo='medicao' AND origem_id=?)) AND deleted_at IS NULL").all(b.id,b.id))
     if(existing('contas',account.id,'edit')!==work)deny();
 }else if(op.path==='/api/v1/received-notes'||op.service?.updateId){
   if(b.id&&Number(b.id)!==op.id)deny();
   if(b.itens!=null&&!Array.isArray(b.itens))deny();
   const itens=b.itens?.map(({id:key,...item})=>{
     if(key&&(!op.id||row('nota_recebida_itens',key).nota_id!==op.id))deny();
     return item;
   });
   change('notas_recebidas',op.id,{...b,itens},null,op.action);
 }else if(['field/obra360/progress','locais/batch','procurement/order'].includes(op.path.slice(8))){
   if(b.id)deny();
   const work=id(b.obra_id??b.workId);
   group(work,op.domain,op.action);
   validate(b,work,op.action);
 }else deny();
}

export function scopedWrite(storage,bucket,input,scope,companyId,context={}){
 const kind=operationClass(input);
 if(!scope?.actorId||!scope?.map?.epoch||!kind||['company-only','shared-read'].includes(kind)||!['POST','PUT','DELETE'].includes(input.method))deny();
 const doc=isPremiumDocumentOperation(input);
 const op=doc?parsePremiumDocumentOperation(input):parsePremiumOperation(input);
 const actor={...scope,actorId:'works:'+digest([scope.actorId,scope.groups,scope.map.epoch,scope.map.projects?.filter(p=>scope.workScope.workIds.includes(p.workId))])};
 if(doc){
   const check=()=>authorize(storage,scope,op);
   return executePremiumDocumentOperation(storage,bucket,companyId,input,{...actor,permissions:check()},{allowWrites:true,check});
 }
 return withDurableRepositoryTransaction(storage,db=>{
   const checked=new Set();
   authorize(storage,scope,op,checked);
   context.financeVisible=checked.size>0&&[...checked].every(g=>g.permissions.finance?.includes('view'));
   const repo=new LanRepositoryCore(db);
   if(op.service?.fn==='nfeRecognize'||op.service?.fn==='nfeDetails'){
     const scoped=readConnection(storage,op,accessFor(scope,op));
     return executeService(op,actor,new LanRepositoryCore(scoped),scoped);
   }
   const receipt=readIdempotentReceipt(db,op,actor);
   if(receipt.found){
     // Recheck created records too, since the request only contains the original work.
     const table=op.table??({'field/rdo':'rdos','measurements/save':'medicoes','contracts/create':'contratos_obra','procurement/order':'pedidos_compra','received-notes':'notas_recebidas','procurement/stock':'movimentacoes_estoque'})[op.path.slice(8)];
     if(op.service?.fn==='nfeCommit')authorize(storage,scope,{...op,service:{fn:'nfeDetails'},body:{nota_id:receipt.result.nota_id}});
     if(table&&receipt.result?.id){
       const current=readConnection(storage,op,accessFor(scope,op)).prepare('SELECT * FROM '+table+' WHERE id=?').get(receipt.result.id);
       if(!current||current.deleted_at||current.obra_id!==receipt.result.obra_id)deny();
     }
     if(op.service?.fn==='commit'){
       const table=sheetTables[op.body.area],visible=readConnection(storage,op,accessFor(scope,op));
       for(const key of receipt.result.ids)if(!visible.prepare('SELECT id FROM '+table+' WHERE id=?').get(key))deny();
     }
     return receipt.result;
   }
   return executeIdempotentReceipt(db,op,actor,()=>{
     const key=digest([actor.actorId,op.requestId]);
     const command={...op,requestId:key,body:{...op.body,requestId:key}};
     if(['nfeReceive','nfeReverse'].includes(op.service?.fn))command.body.request_id=key;
     if(op.path==='/api/v1/field/rdo'){
       for(const name of ['equipe','equipamentos','ocorrencias','anexos'])
         if(Array.isArray(command.body[name]))command.body[name]=command.body[name].map(({id,rdo_id,...fields})=>fields);
     }
     if(op.receiveMany)return receiveMany(repo,command);
     if(op.service){
       const result=executeService(command,actor,repo,db);
       if(op.service.fn==='nfeCommit')authorize(storage,scope,{...op,service:{fn:'nfeDetails'},body:{nota_id:result.nota_id}});
       if(op.service.service==='time'){
         const {id,nome,empresa_id,admissao}=result.employee;
         return {employee:{id,nome,empresa_id,admissao},point:result.point,marks:result.marks};
       }
       return result;
     }
     return executeGeneric(op,repo,actor);
   });
 });
}
