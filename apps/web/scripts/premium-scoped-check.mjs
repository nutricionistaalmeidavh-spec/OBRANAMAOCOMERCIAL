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
