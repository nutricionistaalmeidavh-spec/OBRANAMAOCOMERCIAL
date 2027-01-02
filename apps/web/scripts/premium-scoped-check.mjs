import {DatabaseSync} from 'node:sqlite';
import {nodeSqlitePort} from '../../../packages/domain-core/sqlite-port.mjs';
import {initializeOperationalSchema} from '../cloudflare/premium-operational-schema.mjs';
const db=new DatabaseSync(':memory:');initializeOperationalSchema(nodeSqlitePort(db));
import {scopedRead} from '../cloudflare/premium-scoped-read.mjs';
import {premiumCrudCatalog,premiumOperationCatalog} from '../cloudflare/premium-operation-service.mjs';
import {operationClass} from '../cloudflare/premium-work-scope.mjs';
db.exec("INSERT INTO empresas(id,razao_social) VALUES(1,'Fictícia');INSERT INTO obras(id,empresa_id,nome) VALUES(11,1,'Norte'),(22,1,'Sul'),(33,1,'Centro');UPDATE obras SET status='ativa';INSERT INTO materiais_estoque(id,empresa_id,uid,descricao,unidade) VALUES(1,1,'abcdefabcdefabcdefabcdef','Areia','kg');INSERT INTO rdos(id,obra_id,data) VALUES(1,11,'2026-01-01')");
const storage={sql:{exec:(sql,...args)=>({toArray:()=>db.prepare(sql).all(...args)})}};
const workScope={mode:'works',workIds:[11]},permissions=Object.fromEntries(['finance','documents','operation','core','planning','rh'].map(k=>[k,['view']]));
const scope={workScope,principal:false,companyAdmin:false,groups:[{workScope,permissions,role:'admin'}]};
const call=(route,query={})=>scopedRead(storage,null,{path:'/api/v1/'+route,method:'GET',query},scope,'a');
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const bytes=Buffer.from('Norte'),hash=createHash('sha256').update(bytes).digest('hex');
db.exec(`
INSERT INTO fornecedores(id,empresa_id,nome) VALUES(1,1,'Fornecedor');
INSERT INTO contas(id,tipo,empresa_id,obra_id,descricao,competencia,vencimento,valor_centavos) VALUES
 (1,'pagar',1,11,'Norte','2026-01','2026-01-31',100),(2,'pagar',1,22,'Sul','2026-01','2026-01-31',800),
 (3,'pagar',1,NULL,'Sem obra','2026-01','2026-01-31',900);
INSERT INTO notas_recebidas(id,empresa_id,obra_id,fornecedor_id,numero,emissao,valor_total_centavos) VALUES
 (1,1,11,1,'Norte','2026-01-01',100),(2,1,22,1,'Sul','2026-01-01',800),(3,1,11,1,'Mista','2026-01-01',800);
INSERT INTO nota_recebida_rateios(nota_id,conta_id,obra_id,valor_centavos) VALUES(3,2,22,800);
INSERT INTO movimentacoes_estoque(obra_id,tipo,descricao,quantidade,data) VALUES(11,'entrada','Areia',1,'2026-01-01'),(22,'entrada','Areia',900,'2026-01-01');
INSERT INTO funcionarios(id,empresa_id,nome,salario_centavos) VALUES(1,1,'Norte',10000),(2,1,'Sul',15000);
INSERT INTO funcionario_obras(empresa_id,funcionario_id,obra_id,inicio) VALUES(1,1,11,'2020-01-01'),(1,2,22,'2020-01-01');
INSERT INTO arquivos(id,nome_original,nome_armazenado,caminho,tamanho,hash) VALUES
 (1,'Norte','a','premium/a/files/${hash}',5,'${hash}'),(2,'Sul','b','missing://file/2',1,'b'),(3,'Norte','c','missing://file/3',1,'c');
INSERT INTO documentos(id,obra_id,arquivo_id,categoria,titulo) VALUES(1,11,1,'rh','Norte'),(2,22,2,'rh','Sul'),(3,11,3,'obra','Norte');
INSERT INTO rdos(id,obra_id,data) VALUES(2,22,'2026-01-01');
INSERT INTO rdo_ocorrencias(rdo_id,descricao) VALUES(1,'Norte'),(2,'Sul');
`);
const query={obra_id:11,empresa_id:1,empresaId:1,obraId:11,material_id:1,workId:11,rdo_id:1,competencia:'2026-01',inicio:'2026-01-01',fim:'2026-01-31'};
for(const route of [...premiumCrudCatalog(),...premiumOperationCatalog().filter(x=>x.startsWith('GET')).map(x=>x.slice(12)),'documents/pending-files']){
 test(route,async()=>{
   const kind=operationClass({method:'GET',path:'/api/v1/'+route});
   assert.ok(kind);
   const service=route.includes('/')||route==='received-notes';
   if(kind==='company-only'){
     for(const obra_id of [11,22])await assert.rejects(call(route,{obra_id}),{status:403});
     return;
   }
   const result=await call(route,service?query:{});
   const south={mode:'works',workIds:[22]};
   const other=await scopedRead(storage,null,{method:'GET',path:'/api/v1/'+route,query:service?{...query,workId:22,obraId:22,obra_id:22,rdo_id:2}:{}},
     {...scope,workScope:south,groups:[{role:'admin',permissions,workScope:south}]},'a');
   assert.doesNotMatch(JSON.stringify(other),/Norte|Sem obra|Mista|salario_centavos/);
   assert.doesNotMatch(JSON.stringify(result),/Sul|Sem obra|Mista|salario_centavos/);
   if(service)await assert.rejects(call(route,{obra_id:22}),{status:404});
   else await assert.rejects(call(route+'/99999'),{status:404});
 });
}
test('filtros inválidos não são confundidos com registros ausentes',async()=>{
 for(const [path,key] of [['planning/measurement-map','obraId'],['finance/works','empresaId'],['procurement/material-aliases','material_id']])
   await assert.rejects(call(path,{...query,[key]:'abc'}),{status:400});
});
test('paginação, rateio, registro pai, arquivos e perfis',async()=>{
 assert.deepEqual((await call('contas',{limit:1})).map(r=>r.id),[1]);
 assert.deepEqual(await call('contas',{limit:1,offset:1}),[]);
 assert.deepEqual((await call('rdo_ocorrencias')).map(r=>r.descricao),['Norte']);
 assert.deepEqual((await call('funcionarios')).map(r=>r.id),[1]);
 assert.deepEqual((await call('documents/pending-files')).map(r=>r.id),[3]);
 for(const path of ['received-notes/1','received-notes/1/history','finance/accounts/1/payments']){
   await call(path);
   await assert.rejects(call(path.replace('/1','/2')),{status:404});
 }
 for(const path of ['received-notes/3','contas/2','contas/3','documentos/2','obras/22','files/2/content'])await assert.rejects(call(path),{status:404});
 const bucket={get:async()=>({size:5,arrayBuffer:async()=>bytes})};
 const read=(route,groups)=>scopedRead(storage,bucket,{path:'/api/v1/'+route,method:'GET'},{...scope,groups,workScope:{mode:'works',workIds:groups.flatMap(g=>g.workScope.workIds)}},'a');
 assert.equal((await read('files/1/content',scope.groups)).contentBase64,bytes.toString('base64'));
 const groups=[{...scope.groups[0],permissions:{...permissions,rh:[]}},{...scope.groups[0],workScope:{mode:'works',workIds:[22]},permissions:{...permissions,finance:[],documents:[]}}];
 await assert.rejects(read('files/1/content',groups),{status:404});
 await assert.rejects(read('contas/2',groups),{status:404});
 assert.equal((await read('funcionarios/2',groups)).nome,'Sul');
 for(const method of ['POST','PUT','DELETE','PATCH'])await assert.rejects(scopedRead(storage,null,{method,path:'/api/v1/rh/time/matrix'},scope,'a'),{status:403});
});
test('totais antes dos limites, exportação e escopos grandes',async()=>{
 const dashboard=await call('finance/dashboard',{competencia:'2026-01'});
 assert.equal(dashboard.despesas,100);
 for(const route of ['procurement/stock-export','procurement/stock-page']){
   const stock=await call(route);
   assert.equal(stock.total,1);
   assert.equal(stock.rows[0].saldo,1);
   assert.equal(stock.rows[0].obra_id,11);
 }
 const workScope={mode:'works',workIds:[11,22,...Array.from({length:120},(_,i)=>100+i)]};
 const both={...scope,workScope,groups:[{role:'admin',permissions,workScope}]};
 const read=path=>scopedRead(storage,null,{method:'GET',path:'/api/v1/'+path},both,'a');
 assert.equal((await read('received-notes/3')).numero,'Mista');
 assert.equal((await read('obras')).length,2);
});
import {moneyPolicy} from '../cloudflare/premium-money.mjs';
test('política monetária cobre o esquema e as views',()=>{
 const columns=db.prepare("SELECT m.name||'.'||p.name field FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type IN ('table','view') AND p.name GLOB '*_centavos'").all();
 assert.deepEqual(columns.map(c=>c.field).sort(),Object.keys(moneyPolicy).sort());
});
test('folha não compõe contas, pagamentos, resumos ou totais',async()=>{
 const paths=['contas','finance/dashboard','finance/dre','received-notes/unclassified','received-notes/costs','received-notes/report','pagamentos_conta'];
 const snapshot=()=>Promise.all(paths.map(p=>call(p,p.includes('/')?query:{})));
 const before=await snapshot();
 db.exec("INSERT INTO categorias_financeiras(id,nome,natureza) VALUES(900,'Folha de Pagamento','despesa')");
 for(const [i,origin] of ['folha_pagamento','payroll_import_line','folha','manual'].entries()){
   db.prepare("INSERT INTO contas(id,tipo,empresa_id,obra_id,descricao,competencia,vencimento,valor_centavos,origem_tipo,categoria_id) VALUES(?,'pagar',1,11,'Teste','2026-01','2026-01-31',?,?,?)").run(101+i,800001+i,origin,i===3?900:null);
   db.prepare("INSERT INTO pagamentos_conta(conta_id,data,valor_centavos) VALUES(?,'2026-01-01',?)").run(101+i,700001+i);
   await assert.rejects(call('finance/accounts/'+(101+i)+'/payments'),{status:404});
 }
 assert.deepEqual(await snapshot(),before);
});
test('matriz de leitura por perfil e obra com marcadores monetários distintos',async()=>{
 // Cópia sem gatilhos para que os valores de teste não sejam recalculados.
 const copy=new DatabaseSync(':memory:');
 const source={sql:{exec:(sql,...args)=>({toArray:()=>copy.prepare(sql).all(...args)})}};
 const markers=new Map();
 for(const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%'").all()){
   const fields=db.prepare('pragma table_info('+name+')').all().map(c=>c.name);
   copy.exec('CREATE TABLE '+name+' ('+fields.map(c=>'"'+c+'"').join(',')+')');
   const money=fields.filter(c=>c.endsWith('_centavos'));
   if(!money.length&&!['rdos','empresas','funcionario_obras','materiais_estoque','fornecedores'].includes(name))continue;
   const row={id:1,empresa_id:1,obra_id:11,funcionario_id:1,rdo_id:1,conta_id:1,medicao_id:1,nota_id:1,material_id:1,fornecedor_id:1,contrato_id:1,pedido_compra_id:1,solicitacao_id:1,inicio:'2020-01-01',status:'ativo',nome:'Teste',competencia:'2026-01',tipo:'pagar',quantidade:1,emissao:'2026-01-01',data:'2026-01-01'};
   if(name==='obras')Object.assign(row,{id:11,status:'ativa'});
   for(const column of money){
     const value=910001+markers.size;
     row[column]=value;
     markers.set(value,moneyPolicy[name+'.'+column]);
   }
   copy.prepare('INSERT INTO '+name+' VALUES('+fields.map(()=>'?').join(',')+')').run(...fields.map(c=>row[c]??null));
 }
 copy.exec("INSERT INTO obras(id,empresa_id,nome,status,valor_contratado_centavos) VALUES(22,1,'Sul','ativa',990001);INSERT INTO empresas(id,razao_social) VALUES(2,'Outra')");
 const group=(role,finance,rh,id=11)=>({role,workScope:{mode:'works',workIds:[id]},permissions:{...permissions,finance:finance?['view']:[],rh:rh?['view']:[]}});
 const read=(path,groups,q={})=>scopedRead(source,null,{method:'GET',path:'/api/v1/'+path,query:q},{...scope,groups,workScope:{mode:'works',workIds:groups.flatMap(g=>g.workScope.workIds)}},'a');
 const routes=[...premiumCrudCatalog(),...premiumOperationCatalog().filter(x=>x.startsWith('GET')).map(x=>x.slice(12)),'documents/pending-files','files/1/content','finance/accounts/1/payments','received-notes/1','received-notes/1/history'];
 for(const [role,finance,rh] of [['foreman',false,false],['employee',false,false],['admin',true,false],['admin',false,true]]){
   const groups=[group(role,finance,rh)];
   for(const route of [...routes,...premiumCrudCatalog().map(name=>name+(name==='obras'?'/11':'/1'))]){
     let result;
     try{result=await read(route,groups,routes.includes(route)&&(route.includes('/')||route==='received-notes')?query:{})}
     catch(e){if([403,404].includes(e.status))continue;throw e}
     const text=JSON.stringify(result);
     for(const [value,rule] of markers)if(rule==='never'||!finance||(rule==='finance+rh'&&!rh))assert.ok(!text.includes(String(value)),role+' '+route+' '+value);
   }
   assert.equal((await read('rdo_equipe/1',groups)).custo_centavos,null);
   assert.deepEqual(Object.keys(await read('empresas/1',groups)),['id','razao_social','nome_fantasia']);
   await assert.rejects(read('empresas/2',groups),{status:404});
 }
 const mixed=[group('admin',true,false),group('admin',false,true,22)];
 assert.ok((await read('obras/11',mixed)).valor_contratado_centavos>0);
 assert.equal((await read('obras/22',mixed)).valor_contratado_centavos,null);
 copy.close();
});
test('recibos ficam reservados mesmo com RH e documentos',async()=>{
 for(const category of ['recibo','recibos','recibo_beneficios']){
   const {lastInsertRowid}=db.prepare("INSERT INTO documentos(obra_id,categoria,titulo) VALUES(11,?,'Teste')").run(category);
   await assert.rejects(call('documentos/'+lastInsertRowid),{status:404});
 }
});

import {scopedWrite,rejectionMessage} from '../cloudflare/premium-scoped-write.mjs';
test('gravação por obra, referências, lote e repetição',async()=>{
 const tx={...storage,transactionSync(fn){
   db.exec('SAVEPOINT scoped');
   try{const result=fn();db.exec('RELEASE scoped');return result}
   catch(error){db.exec('ROLLBACK TO scoped; RELEASE scoped');throw error}
 }};
 const group={role:'foreman',workScope,permissions:{operation:['view','create','edit','delete'],core:['view']}};
 const actor={...scope,groups:[group],actorId:'qa',map:{epoch:'qa'}};
 let seq=0;
 const send=(path,body,method='POST',requestId='teste-'+(++seq),query={})=>scopedWrite(tx,null,{path:'/api/v1/'+path,method,body,requestId,query},actor,'a');
 const snapshot=(tables=db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(r=>r.name))=>
   tables.map(name=>[name,db.prepare('SELECT * FROM "'+name+'"').all()]);
 const forbidden=fn=>{
   const before=snapshot();
   assert.throws(fn,e=>e.status===403||e.status===404);
   assert.deepEqual(snapshot(),before);
 };
 const item={obra_id:11,titulo:'Tarefa Norte'};
 const daily={obra_id:11,data:'2026-02-03',equipe:[{nome:'Equipe QA',horas:2,custo_centavos:0}]};
 assert.throws(()=>send('tarefas_obra',{...item,titulo:'  '}),/Informe o título/);
 const full=['view','create','edit','delete','approve'];
 const profiles=[
   ['employee',['view','create'],{}],
   ['foreman',['view','create','edit','approve'],{}],
   ['admin',full,{finance:full,planning:full}],
   ['admin',full,{rh:full,planning:full}],
   ['foreman',['view','create','edit'],{finance:full,planning:full}]
 ];
 for(const [i,[role,operation,extra]] of profiles.entries()){
   const saved=actor.groups;
   actor.groups=[{role,workScope,permissions:{operation,...extra}}];
   if(i===4){
     actor.groups.push({role,workScope:{mode:'works',workIds:[22]},permissions:{operation:['view']}});
     actor.workScope={mode:'works',workIds:[11,22]};
   }
   for(const [path,body] of [['tarefas_obra',item],['frentes_obra',{obra_id:11,nome:'Etapa '+i}],['field/rdo',{...daily,data:'2026-03-1'+i}]]){
     const created=send(path,body);
     assert.equal(created.obra_id,11);
     assert.doesNotMatch(JSON.stringify(created),/"\w+_centavos":\s*[1-9]/);
     forbidden(()=>send(path,{...body,obra_id:22}));
     if(path==='tarefas_obra'){
       const route=path+'/'+created.id;
       const edit=()=>send(route,{expectedRevision:1,data:{titulo:'Revisada'}},'PUT');
       if(operation.includes('edit'))assert.equal(edit().titulo,'Revisada');
       else forbidden(edit);
       const remove=()=>send(route,{},'DELETE',undefined,{expectedRevision:operation.includes('edit')?2:1});
       if(operation.includes('delete'))assert.equal(remove().ok,true);
       else forbidden(remove);
     }
   }
   const conta={empresa_id:1,competencia:'2026-12',vencimento:'2026-12-30'};
   for(const [path,fields] of [
     ['contas',{...conta,descricao:'Conta '+i,tipo:'pagar',valor_centavos:87123}],
     ['contracts/create',{tipo:'principal',descricao:'Contrato '+i,valor_centavos:87123,status:'ativo',conta}],
     ['procurement/order',{numero:'P'+i,descricao:'Pedido',data:'2026-12-01',valor_centavos:87123,itens:[{descricao:'Tubo',unidade:'m',quantidade_pedida:10,valor_centavos:87123}],conta}],
     ['itens_orcamentarios',{descricao:'Piso',unidade:'m2',quantidade:10,valor_unitario_centavos:87123,tipo:'material'}]
   ]){
     const create=obra_id=>send(path,{...fields,obra_id});
     forbidden(()=>create(22));
     if(extra.finance)assert.ok(create(11).id);
     else forbidden(()=>create(11));
   }
   actor.groups=saved;
   actor.workScope=workScope;
 }
 const report=send('field/rdo',daily);
 assert.equal(report.obra_id,11);
 forbidden(()=>send('field/rdo',{...daily,obra_id:22}));
 forbidden(()=>send('field/rdo',{...daily,equipe:[{nome:'Equipe QA',custo_centavos:10}]}));
 const first=send('tarefas_obra',item,'POST','tarefa-1');
 assert.equal(first.obra_id,11);
 assert.equal(send('tarefas_obra',item,'POST','tarefa-1').id,first.id);
 db.prepare('UPDATE tarefas_obra SET obra_id=22 WHERE id=?').run(first.id);
 forbidden(()=>send('tarefas_obra',item,'POST','tarefa-1'));
 db.prepare('UPDATE tarefas_obra SET obra_id=11 WHERE id=?').run(first.id);
 const path='tarefas_obra/'+first.id;
 const revision=(await call(path)).revision;
 const update=data=>send(path,{expectedRevision:revision,data},'PUT');
 forbidden(()=>update({obra_id:22}));
 forbidden(()=>update({obra_id:null}));
 forbidden(()=>send('tarefas_obra',{...item,obra_id:22}));
 forbidden(()=>send('tarefas_obra',{titulo:'Empresa'}));
 forbidden(()=>send('empresas',{razao_social:'Outra'}));
 forbidden(()=>send('finance/accounts/2/payment',{payment:{valor_centavos:10}}));
 db.exec("INSERT INTO frentes_obra(id,obra_id,nome) VALUES(500,22,'Sul')");
 forbidden(()=>update({frente_id:500}));
 forbidden(()=>send('operation/sheet',{area:'etapas',obraId:11,rows:[{nome:'Cancelar'},{id:500,nome:'Teste'}]}));
 assert.equal(db.prepare("SELECT count(*) n FROM frentes_obra WHERE nome='Cancelar'").get().n,0);
 assert.equal(send('operation/sheet',{area:'etapas',obraId:11,rows:[{nome:'Permitida'}]}).updated,1);
 assert.equal(update({titulo:'Editada'}).titulo,'Editada');
 const basic=['view','create','edit','delete'];
 const approve=enabled=>group.permissions.finance=enabled?[...basic,'approve']:basic;
 const bill={tipo:'pagar',empresa_id:1,obra_id:11,descricao:'Teste de conta',competencia:'2026-01',vencimento:'2026-01-31',valor_centavos:10000};
 const create=status=>send('contas',{...bill,status});
 const editBill=(id,data,expectedRevision=1)=>send('contas/'+id,{expectedRevision,data},'PUT');
 const removeBill=(id,expectedRevision=1)=>send('contas/'+id,{},'DELETE',undefined,{expectedRevision});
 const sheet=(id,data)=>send('finance/sheet',{area:'financeiro',rows:[{id,valor_centavos:12000,...data}]});
 approve(false);
 const pending=create('pendente');
 for(const status of ['pago','recebido','parcialmente_pago','quitado','cancelado','parcial','paga','baixado','liquidado','inexistente']){
   approve(false);
   forbidden(()=>create(status));
   forbidden(()=>editBill(pending.id,{status}));
   forbidden(()=>sheet(pending.id,{status}));
   approve(true);
   if(['pago','recebido','parcialmente_pago','quitado','cancelado'].includes(status))assert.equal(create(status).status,status);
   else{
     const before=snapshot();
     assert.throws(()=>create(status),/Situação da conta inválida/);
     assert.throws(()=>sheet(pending.id,{status}),/Situação da conta inválida/);
     assert.deepEqual(snapshot(),before);
   }
 }
 approve(false);
 assert.equal(editBill(pending.id,{status:'vencido'}).status,'vencido');
 assert.equal(removeBill(pending.id,2).ok,true);
 for(const scenario of ['total','parcial','apenas baixa','cancelado','data']){
   approve(true);
   const {id}=create(scenario==='cancelado'?'cancelado':'pendente');
   const route='finance/accounts/'+id+'/payment';
   if(scenario==='data')db.prepare("UPDATE contas SET data_efetiva='2026-01-05' WHERE id=?").run(id);
   else if(scenario!=='cancelado'){
     const payment={data:'2026-01-05',valor_centavos:scenario==='total'?10000:4000};
     send(route,{payment});
     assert.equal(db.prepare('SELECT valor_centavos FROM pagamentos_conta WHERE conta_id=?').get(id).valor_centavos,payment.valor_centavos);
     if(scenario==='apenas baixa')db.prepare("UPDATE contas SET status='pendente',data_efetiva=NULL WHERE id=?").run(id);
     if(scenario==='parcial'){
       const context={},before=snapshot();
       assert.throws(()=>scopedWrite(tx,null,{path:'/api/v1/'+route,method:'POST',body:{payment:{...payment,valor_centavos:7000}},requestId:'excesso'},actor,'a',context),err=>{
         assert.match(rejectionMessage(err.message,context.financeVisible),/R\$ 70,00.*R\$ 60,00/);
         assert.equal(rejectionMessage(err.message,false),'O valor informado é maior que o saldo da conta.');
         return true;
       });
       assert.deepEqual(snapshot(),before);
     }
   }
   const rev=(await call('contas/'+id)).revision;
   for(const act of [()=>editBill(id,{status:'pendente'},rev),()=>editBill(id,{valor_centavos:12000},rev),()=>removeBill(id,rev)]){
     approve(false);
     forbidden(act);
     approve(true);
     db.exec('SAVEPOINT approved');
     try{assert.ok(act())}finally{db.exec('ROLLBACK TO approved; RELEASE approved')}
   }
   approve(false);
   forbidden(()=>sheet(id,{}));
 }
 group.permissions.finance=['view','create','edit'];
 const accountRevision=(await call('contas/1')).revision;
 for(const data of [{status:'pago'},{status:'parcial'},{status:'cancelado'},{data_efetiva:'2026-01-15'}]){
   forbidden(()=>send('contas/1',{expectedRevision:accountRevision,data},'PUT'));
   forbidden(()=>send('finance/sheet',{area:'financeiro',obraId:11,rows:[{id:1,...data}]}));
 }
 group.permissions.finance.push('approve');
 forbidden(()=>send('finance/accounts/settle',{contas:[{id:1},{id:2}],data:'2026-01-15'}));
 forbidden(()=>send('procurement/stock',{obra_id:11,obra_destino_id:22,tipo:'transferencia'}));
 forbidden(()=>send('received-notes/3',{obra_id:11},'PUT'));
 actor.groups.push({workScope:{mode:'works',workIds:[22]},role:'admin',permissions:{finance:['view']}});
 actor.workScope={mode:'works',workIds:[11,22]};
 forbidden(()=>send('received-notes/3',{obra_id:11},'PUT'));
 actor.groups.pop();actor.workScope=workScope;
 db.exec("INSERT INTO categorias_financeiras(id,nome,natureza) VALUES(901,'Materiais QA','despesa')");
 const manual={obra_id:11,empresa_id:1,fornecedor_id:1,categoria_id:901,manual:{numero:'420',emissao:'2026-02-01',itens:[
   {numero:'1',descricao:'Areia',material_id:1,unidade:'kg',quantidade:'1',valor_unitario:'25.00',valor_produto:'25.00'}]},
   destinos:[{nfe_item_numero:'1',obra_id:11,quantidade:'1',valor_alocado:'25.00'}],
   parcelas:[{valor:'25.00',vencimento:'2026-02-28'}]};
 forbidden(()=>send('procurement/nfe-commit',{...manual,destinos:[{...manual.destinos[0],obra_id:22}]}));
 assert.equal(send('procurement/nfe-recognize',manual).elegivel_compra,true);
 const catalogs=()=>snapshot(['fornecedores','materiais_estoque','material_fornecedor_equivalencias']);
 const beforeInvoice=catalogs();
 const fiscal=send('procurement/nfe-commit',manual);
 assert.ok(fiscal.nota_id);
 assert.deepEqual(catalogs(),beforeInvoice);
 assert.equal(send('procurement/nfe-details',{empresa_id:1,nota_id:fiscal.nota_id}).numero,'420');
 forbidden(()=>send('finance/accounts/101/payment',{payment:{valor_centavos:10}}));
 forbidden(()=>send('field/rdo',{obra_id:11,equipe:[{funcionario_id:2}]}));
 forbidden(()=>send('documents/upload',{document:{obra_id:22}}));
 forbidden(()=>send('rh/time/matrix',{rows:[{funcionario_id:2}]}));
 assert.equal(db.prepare('SELECT count(*) n FROM pagamentos_conta WHERE conta_id=1').get().n,0);
 group.permissions.operation=['view'];
 forbidden(()=>send('tarefas_obra',item,'POST','tarefa-1'));
 forbidden(()=>send(path,{},'DELETE','delete-1',{expectedRevision:2}));
 group.permissions.operation.push('delete');
 assert.equal(send(path,{},'DELETE','delete-2',{expectedRevision:2}).ok,true);
});
