// A mesma operação, no Desktop e na web, precisa dar o mesmo resultado e a mesma recusa.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {nodeSqlitePort} from '../../../packages/domain-core/sqlite-port.mjs';
import server from '../../../packages/domain-core/tenant-sync-server.cjs';
import core from '../../../packages/domain-core/tenant-sync.cjs';
import {initializeOperationalSchema} from '../cloudflare/premium-operational-schema.mjs';
import {executePremiumOperation} from '../cloudflare/premium-operation-service.mjs';
const require=createRequire(new URL('../../desktop/package.json',import.meta.url));
const {DatabaseService}=require('./electron/services/database.cjs');
const {ContractsService}=require('./electron/services/contracts-service.cjs');
const {ProcurementService}=require('./electron/services/procurement-service.cjs');
const {PlanningService}=require('./electron/services/planning-service.cjs');
const {PayrollService}=require('./electron/services/payroll-service.cjs');
const {FieldService}=require('./electron/services/field-service.cjs');
const actions=['view','create','edit','delete','approve'];
const scope={role:'admin',principal:true,actorId:'web:paridade',permissions:Object.fromEntries(['core','operation','planning','finance','rh','documents'].map(key=>[key,actions]))};
function web(){
  const db=new DatabaseSync(':memory:'),port=nodeSqlitePort(db);initializeOperationalSchema(port);
  server.ensureServer(port,'uid-paridade');core.setInfo(port,{edition:'empreiteira'});
  const storage={sql:{exec:(sql,...args)=>{const statement=db.prepare(sql),rows=statement.columns().length?statement.all(...args):(statement.run(...args),[]);return {toArray:()=>rows}}},
    transactionSync(fn){db.exec('SAVEPOINT p');try{const result=fn();db.exec('RELEASE p');return result}catch(error){db.exec('ROLLBACK TO p');db.exec('RELEASE p');throw error}}};
  let count=0;
  return {db,call:(method,path,data)=>executePremiumOperation(storage,{method,path:'/api/v1/'+path,...(method==='GET'?{query:data||{}}:method==='DELETE'?{query:data,requestId:'paridade-'+(++count)}:{body:data,requestId:'paridade-'+(++count)})},scope,{allowWrites:true})};
}
function pair(t){
  const folder=mkdtempSync(join(tmpdir(),'paridade-')),desktop=new DatabaseService({dataDir:folder,migrationsDir:fileURLToPath(new URL('../../desktop/database/migrations',import.meta.url))});desktop.open();
  t.after(()=>{desktop.close();rmSync(folder,{recursive:true,force:true})});
  const cloud=web();
  const same=(label,left,right,pick=()=>true)=>{
    const run=fn=>{try{return {ok:pick(fn())}}catch(error){return {erro:String(error.message)}}};
    // O texto da recusa pode variar; a decisão e o resultado, não.
    const a=run(left),b=run(right),plain=value=>value.erro?{erro:true}:JSON.parse(JSON.stringify(value)),drop=(key,value)=>['created_at','updated_at','revision','request_id','replayed'].includes(key)?undefined:value;
    assert.deepEqual(JSON.parse(JSON.stringify(plain(b),drop)),JSON.parse(JSON.stringify(plain(a),drop)),label+' | Desktop: '+(a.erro||'ok')+' | web: '+(b.erro||'ok'));return a;
  };
  const table=(label,sql)=>same(label,()=>desktop.db.prepare(sql).all(),()=>cloud.db.prepare(sql).all(),rows=>rows.map(row=>({...row})));
  /** Cadastro criado nos dois lados; os números coincidem. */
  const add=(name,data)=>{const one=desktop.save(name,data),two=cloud.call('POST',name,data);assert.equal(one.id,two.id,name);return one.id};
  const company=add('empresas',{razao_social:'Construtora Paridade',cnpj:'12345678000195'});
  const work=add('obras',{empresa_id:company,nome:'Obra 1',valor_contratado_centavos:1000000}),other=add('obras',{empresa_id:company,nome:'Obra 2'});
  return {desktop,cloud,same,table,add,company,work,other};
}
const accounts="SELECT descricao,tipo,valor_centavos,status,origem_tipo,obra_id,deleted_at IS NOT NULL excluida FROM contas ORDER BY id";

test('estoque: entradas, saídas, saldo e transferência',t=>{
  const p=pair(t),service=new ProcurementService({db:p.desktop});
  const move=(label,data)=>p.same(label,()=>service.moveStock(data),()=>p.cloud.call('POST','procurement/stock',data));
  const base={obra_id:p.work,descricao:'Cimento',unidade:'sc',data:'2026-12-01'};
  assert.ok(move('entrada',{...base,tipo:'entrada',quantidade:10}).ok);
  assert.ok(move('saída',{...base,tipo:'saida',quantidade:4}).ok);
  assert.match(move('saída acima do saldo',{...base,tipo:'saida',quantidade:7}).erro,/./);
  for(const quantidade of [0,-1,'x'])move('quantidade '+quantidade,{...base,tipo:'entrada',quantidade});
  move('tipo inválido',{...base,tipo:'doacao',quantidade:1});
  move('ajuste',{...base,tipo:'ajuste',quantidade:2});
  move('transferência',{...base,tipo:'transferencia',quantidade:3,destino_obra_id:p.other,obra_destino_id:p.other});
  move('transferência acima do saldo',{...base,tipo:'transferencia',quantidade:300,destino_obra_id:p.other,obra_destino_id:p.other});
  p.table('movimentos','SELECT obra_id,tipo,descricao,unidade,quantidade,data FROM movimentacoes_estoque ORDER BY id');
});
test('compras: pedido, conta a pagar e recebimento',t=>{
  const p=pair(t),service=new ProcurementService({db:p.desktop});
  const order=(label,data)=>p.same(label,()=>service.createOrder(data),()=>p.cloud.call('POST','procurement/order',data),row=>row.id);
  const data={obra_id:p.work,numero:'P1',descricao:'Pedido',data:'2026-12-01',valor_centavos:5000,itens:[{descricao:'Tubo',unidade:'m',quantidade_pedida:10,valor_centavos:5000}],conta:{empresa_id:p.company,competencia:'2026-12',vencimento:'2026-12-20'}};
  order('pedido',data);order('quantidade zero',{...data,numero:'P2',itens:[{descricao:'Tubo',unidade:'m',quantidade_pedida:0}]});
  order('sem conta',{...data,numero:'P3',conta:null});
  const receive=(label,quantidade_recebida)=>p.same(label,()=>service.receiveMaterial({pedido_item_id:1,quantidade_recebida,data:'2026-12-02'}),()=>p.cloud.call('POST','procurement/receive',{pedido_item_id:1,quantidade_recebida,data:'2026-12-02'}));
  receive('parcial',4);assert.ok(receive('acima do pedido',7).erro);receive('zero',0);receive('restante',6);
  p.table('pedidos','SELECT numero,status,valor_centavos,conta_id FROM pedidos_compra ORDER BY id');p.table('contas',accounts);
  p.table('itens','SELECT descricao,quantidade_pedida,quantidade_recebida FROM pedido_compra_itens ORDER BY id');
  p.table('estoque','SELECT tipo,descricao,quantidade FROM movimentacoes_estoque ORDER BY id');
});
test('medições: conta a receber, edição, pagamento e limite do orçamento',t=>{
  const p=pair(t),budget=p.add('itens_orcamentarios',{obra_id:p.work,descricao:'Piso',unidade:'m2',quantidade:10,valor_unitario_centavos:1000,tipo:'material'});
  const foreign=p.add('itens_orcamentarios',{obra_id:p.other,descricao:'Outro',unidade:'m2',quantidade:10,valor_unitario_centavos:1000,tipo:'material'});
  const save=(label,data)=>p.same(label,()=>p.desktop.saveMeasurement(data),()=>{const row=data.id?p.cloud.call('GET','medicoes/'+data.id):null;return p.cloud.call('POST','measurements/save',{...data,...(row?{revision:row.revision,expectedRevision:row.revision}:{})})},row=>row.id);
  const data=(quantity,extra={})=>({obra_id:p.work,numero:'1',competencia:'2026-12',data:'2026-12-05',valor_bruto_centavos:quantity*1000,valor_liquido_centavos:quantity*1000,status:'faturada',itens:[{item_orcamentario_id:budget,quantidade_periodo:quantity,valor_periodo_centavos:quantity*1000}],...extra});
  const conta={empresa_id:p.company,competencia:'2026-12',vencimento:'2026-12-30'};
  save('rascunho não cobra',data(2,{status:'rascunho',conta}));p.table('contas 1',accounts);
  save('faturada cobra',data(6,{id:1,conta}));p.table('contas 2',accounts);
  save('edição sem reinformar empresa',data(7,{id:1,conta:null}));p.table('contas 3',accounts);
  assert.ok(save('segunda passa do orçamento',data(4,{numero:'2',conta})).erro);
  save('item de outra obra',data(1,{numero:'3',itens:[{item_orcamentario_id:foreign,quantidade_periodo:1,valor_periodo_centavos:1000}]}));
  save('quantidade negativa',data(-1,{numero:'4'}));
  save('volta a rascunho',data(7,{id:1,status:'rascunho',conta:null}));p.table('contas 4',accounts);
  p.table('medicoes','SELECT numero,status,valor_bruto_centavos,valor_liquido_centavos FROM medicoes WHERE deleted_at IS NULL ORDER BY id');
  p.table('itens','SELECT item_orcamentario_id,quantidade_periodo,valor_periodo_centavos FROM medicao_itens ORDER BY id');
});
test('contratos e aditivos: conta a receber e valores',t=>{
  const p=pair(t),service=new ContractsService({db:p.desktop,product:{getEdition:()=>({edition:'empreiteira'})}});
  const conta={empresa_id:p.company,competencia:'2026-12',vencimento:'2026-12-30'};
  const save=(label,data)=>p.same(label,()=>service.createReceivable(data),()=>{const row=data.id?p.cloud.call('GET','contratos_obra/'+data.id):null;return p.cloud.call('POST','contracts/create',{...data,...(row?{expectedRevision:row.revision}:{})})},row=>row.id);
  const data={obra_id:p.work,tipo:'principal',descricao:'Contrato',valor_centavos:50000,status:'ativo'};
  save('contrato',{...data,conta});p.table('contas 1',accounts);
  save('edição sem empresa',{...data,id:1,valor_centavos:60000,conta:null});p.table('contas 2',accounts);
  const addendum=(label,extra)=>{const value={contrato_id:1,numero:'1',descricao:'Aditivo',valor_centavos:1000,data:'2026-12-10',...extra};return p.same(label,()=>service.createAddendum(value),()=>p.cloud.call('POST','contracts/addendum',{...value,expectedContractRevision:p.cloud.call('GET','contratos_obra/1').revision}))};
  addendum('aditivo em análise',{status:'em_analise'});addendum('aditivo contratado',{numero:'2',status:'contratado'});
  p.table('contratos','SELECT descricao,valor_centavos,status FROM contratos_obra ORDER BY id');p.table('aditivos','SELECT numero,valor_centavos,status FROM contrato_aditivos ORDER BY id');p.table('contas 3',accounts);
});
test('planejamento, painel e baixa de contas',t=>{
  const p=pair(t);
  p.add('itens_orcamentarios',{obra_id:p.work,descricao:'Piso',unidade:'m2',quantidade:10,valor_unitario_centavos:1000,tipo:'material'});
  p.add('etapas_obra',{obra_id:p.work,nome:'Fundação',percentual:40});
  const pay=p.add('contas',{tipo:'pagar',empresa_id:p.company,obra_id:p.work,descricao:'Areia',competencia:'2026-12',vencimento:'2026-12-20',valor_centavos:9000,status:'pendente'});
  p.add('contas',{tipo:'receber',empresa_id:p.company,obra_id:p.work,descricao:'Parcela',competencia:'2026-12',vencimento:'2026-12-22',valor_centavos:30000,status:'pendente'});
  const settle=(label,payment)=>p.same(label,()=>p.desktop.accountPayment(pay,payment),()=>p.cloud.call('POST','finance/accounts/'+pay+'/payment',{payment}));
  settle('parcial',{valor_centavos:4000,data:'2026-12-20',forma_pagamento:'Pix'});settle('acima do saldo',{valor_centavos:9000,data:'2026-12-20'});settle('zero',{valor_centavos:0,data:'2026-12-20'});settle('restante',{valor_centavos:5000,data:'2026-12-21'});
  p.table('contas',accounts);
  const clean=value=>JSON.parse(JSON.stringify(value,(key,item)=>['created_at','updated_at','revision','request_id','trend','obras_atencao'].includes(key)?undefined:item));
  p.same('planejamento',()=>new PlanningService({db:p.desktop}).overview(p.work),()=>p.cloud.call('GET','planning/overview',{obra_id:p.work}),row=>{const value=clean(row);return Object.fromEntries(Object.entries(value).filter(([,item])=>typeof item!=='object'||item===null))});
  p.same('caixa do planejamento',()=>new PlanningService({db:p.desktop}).overview(p.work),()=>p.cloud.call('GET','planning/overview',{obra_id:p.work}),row=>clean(row.cash??null));
  p.same('painel',()=>p.desktop.dashboard({competencia:'2026-12'}),()=>p.cloud.call('GET','finance/dashboard',{competencia:'2026-12'}),clean);
  p.same('DRE',()=>p.desktop.dre({competencia:'2026-12'}),()=>p.cloud.call('GET','finance/dre',{competencia:'2026-12'}),clean);
});
test('baixas: lote, conferência do saldo e estorno',t=>{
  const p=pair(t),row={empresa_id:p.company,obra_id:p.work,tipo:'pagar',competencia:'2026-12',vencimento:'2026-12-20',status:'pendente'};
  const a=p.add('contas',{...row,descricao:'Areia',valor_centavos:9000}),b=p.add('contas',{...row,descricao:'Brita',valor_centavos:2000,vencimento:'2026-12-22'});
  const settle=(label,input)=>p.same(label,()=>p.desktop.settleAccounts(input),()=>p.cloud.call('POST','finance/accounts/settle',input),result=>result);
  assert.match(settle('saldo mudou',{data:'2026-12-21',contas:[{id:b,saldo_centavos:2000},{id:a,saldo_centavos:1}]}).erro,/nenhuma baixa/);
  assert.equal(settle('lote no vencimento',{usar_vencimento:true,forma_pagamento:'PIX',contas:[{id:a,saldo_centavos:9000},{id:b,saldo_centavos:2000}]}).ok.total_centavos,11000);
  assert.ok(settle('já quitadas',{data:'2026-12-21',contas:[{id:a,saldo_centavos:9000}]}).erro);
  const view=label=>p.same(label,()=>p.desktop.accountPayments(a),()=>p.cloud.call('GET','finance/accounts/'+a+'/payments'),result=>result);
  const paid=view('baixas').ok.baixas[0].id;
  const reverse=(label,motivo)=>p.same(label,()=>p.desktop.reversePayments(a,{baixas:[paid],motivo},'web:paridade'),()=>p.cloud.call('POST','finance/accounts/'+a+'/payments/reverse',{baixas:[paid],motivo}),result=>result);
  assert.ok(reverse('sem motivo','').erro);assert.equal(reverse('estorno','Lançada em dobro').ok.baixas.length,0);assert.ok(reverse('de novo','Lançada em dobro').erro);
  assert.equal(view('histórico').ok.estornos[0].motivo,'Lançada em dobro');p.table('contas','SELECT status,data_efetiva FROM contas ORDER BY id');
  assert.equal(p.desktop.db.prepare("SELECT COUNT(*) n FROM auditoria WHERE entidade='contas' AND acao='estornar_baixa'").get().n,1);
  assert.throws(()=>p.cloud.call('POST','pagamento_conta_estornos',{conta_id:a}),/homologada/);
});
test('folha baixada direto em Contas não recebe a mesma baixa de novo pelo RH',t=>{
  const p=pair(t),service=new PayrollService({db:p.desktop});
  const role=p.desktop.save('cargos',{nome:'Pedreiro',salario_base_centavos:300000,ativo:1}).id,remote=p.cloud.call('POST','cargos',{empresa_id:p.company,nome:'Pedreiro',salario_base_centavos:300000,ativo:1}).id;
  const data={empresa_id:p.company,obra_atual_id:p.work,nome:'Maria',cpf:'52998224725',status:'ativo'},person=p.desktop.save('funcionarios',{...data,cargo_id:role}).id;p.cloud.call('POST','funcionarios',{...data,cargo_id:remote});
  p.same('gerar',()=>service.generate({competencia:'2026-12'}),()=>p.cloud.call('POST','rh/payroll/generate',{competencia:'2026-12'}));
  const bill=p.desktop.db.prepare('SELECT id,valor_centavos FROM contas').get(),payment={valor_centavos:bill.valor_centavos-50000,data:'2027-01-05'};
  p.same('direto',()=>p.desktop.accountPayment(bill.id,payment),()=>p.cloud.call('POST','finance/accounts/'+bill.id+'/payment',{payment}));
  const body={funcionario_id:person,competencia:'2026-12',quinzena:1,data:'2027-01-05'},revision=p.cloud.call('POST','rh/payroll/employee',body).sheet.revision;
  assert.ok(p.same('confirmar no RH',()=>service.confirm(body),()=>p.cloud.call('POST','rh/payroll/confirm',{...body,expectedRevision:revision}),row=>row.valor_centavos).ok);
  const rows=p.table('baixas','SELECT valor_centavos,observacoes FROM pagamentos_conta ORDER BY id').ok;
  assert.deepEqual(rows.map(item=>item.valor_centavos),[bill.valor_centavos-50000,50000]);p.table('conta',accounts);
});
test('folha: status com maiúscula, quinzena paga e variável recusada',t=>{
  const p=pair(t),service=new PayrollService({db:p.desktop});
  const role=p.desktop.save('cargos',{nome:'Pedreiro',salario_base_centavos:300000,ativo:1}).id;
  const remote=p.cloud.call('POST','cargos',{empresa_id:p.company,nome:'Pedreiro',salario_base_centavos:300000,ativo:1}).id;
  const data={empresa_id:p.company,obra_atual_id:p.work,nome:'Maria',cpf:'52998224725',status:'Ativo'},person=p.desktop.save('funcionarios',{...data,cargo_id:role}).id;
  assert.equal(p.cloud.call('POST','funcionarios',{...data,cargo_id:remote}).id,person);
  const body={funcionario_id:person,competencia:'2026-12'};
  const mine=()=>p.cloud.call('POST','rh/payroll/employee',body);
  assert.ok(p.same('gerar',()=>service.generate({competencia:body.competencia}),()=>p.cloud.call('POST','rh/payroll/generate',{competencia:body.competencia}),row=>row.folha).ok);
  p.table('lançamentos','SELECT tipo,quinzena,valor_centavos,natureza,status FROM folha_lancamentos ORDER BY quinzena,tipo,natureza');
  const variable=(label,quinzena)=>{const data={...body,quinzena,tipo:'diaria',descricao:'Diária',natureza:'credito',valor_centavos:100};return p.same(label,()=>service.saveVariable(data),()=>p.cloud.call('POST','rh/payroll/save-variable',data),()=>true)};
  assert.ok(variable('variável aberta',1).ok);
  assert.ok(p.same('confirmar',()=>service.confirm({...body,quinzena:1,data:'2026-12-15'}),()=>p.cloud.call('POST','rh/payroll/confirm',{...body,quinzena:1,data:'2026-12-15',expectedRevision:mine().sheet?.revision}),row=>row.valor_centavos).ok);
  assert.ok(variable('variável em quinzena paga',1).erro);
  p.table('contas','SELECT valor_centavos,status FROM contas ORDER BY id');
});
test('etapa: exclusão recusada com vínculo e definitiva sem vínculo',t=>{
  const p=pair(t),free=p.add('etapas_obra',{obra_id:p.work,nome:'Livre'}),used=p.add('etapas_obra',{obra_id:p.work,nome:'Usada'});
  p.add('contas',{tipo:'pagar',empresa_id:p.company,obra_id:p.work,etapa_id:used,descricao:'Vinculada',competencia:'2026-12',vencimento:'2026-12-20',valor_centavos:100,status:'pendente'});
  const remove=id=>{const run=fn=>{try{fn();return 'excluída'}catch{return 'recusada'}};const a=run(()=>p.desktop.remove('etapas_obra',id)),b=run(()=>p.cloud.call('DELETE','etapas_obra/'+id,{expectedRevision:p.cloud.call('GET','etapas_obra/'+id).revision}));assert.equal(b,a);return a};
  assert.equal(remove(free),'excluída');remove(used);
  p.table('etapas','SELECT nome FROM etapas_obra ORDER BY id');
});
test('RDO: mesma gravação e mesma recusa',t=>{
  const p=pair(t),service=new FieldService({db:p.desktop});
  const save=(label,data)=>p.same(label,()=>service.saveDailyReport(data),()=>p.cloud.call('POST','field/rdo',data),row=>row.id);
  const data={rdo:{obra_id:p.work,data:'2026-12-10',status:'rascunho',atividades:'Alvenaria'},obra_id:p.work,data:'2026-12-10',status:'rascunho',equipe:[],equipamentos:[],ocorrencias:[]};
  save('novo',data);save('mesma data',data);save('sem obra',{...data,obra_id:null,rdo:{...data.rdo,obra_id:null}});
  p.table('rdos','SELECT obra_id,data,status FROM rdos ORDER BY id');
});
test('custos por etapa: conta, classificação em lote, nota corrigida e consolidado',t=>{
  const p=pair(t),notes=require('../../packages/domain-core/index.cjs').createReceivedNotesService(p.desktop.db);
  const stage=p.add('frentes_obra',{obra_id:p.work,nome:'Hidráulica'}),foreign=p.add('frentes_obra',{obra_id:p.other,nome:'Externa'}),sub=p.add('subfrentes_obra',{obra_id:p.work,frente_id:stage,nome:'Prumadas'}),supplier=p.add('fornecedores',{empresa_id:p.company,nome:'Fornecedor'});
  const bill=(label,data)=>{const row={empresa_id:p.company,obra_id:p.work,tipo:'pagar',descricao:label,competencia:'2026-12',vencimento:'2026-12-20',valor_centavos:4000,valor_bruto_centavos:4000,...data};return p.same(label,()=>p.desktop.save('contas',row),()=>p.cloud.call('POST','contas',row),saved=>saved.id)};
  assert.equal(bill('Tubos',{}).ok,1);assert.ok(bill('Etapa de outra obra',{frente_id:foreign}).erro);assert.ok(bill('Subetapa sem etapa',{subfrente_id:sub}).erro);bill('Já com etapa',{frente_id:stage,subfrente_id:sub});
  const call=(label,fn,args,method,path,data)=>p.same(label,()=>notes[fn](...args),()=>p.cloud.call(method,'received-notes'+path,data));
  const query={obra_id:p.work};
  assert.equal(call('sem etapa','unclassified',[query],'GET','/unclassified',query).ok,true);
  const wrong={obra_id:p.work,conta_ids:[1],frente_id:foreign},right={obra_id:p.work,conta_ids:[1],frente_id:stage,subfrente_id:sub};
  assert.ok(call('etapa errada','classify',[wrong],'POST','/classify',wrong).erro);assert.ok(call('classificar','classify',[right],'POST','/classify',right).ok);assert.ok(call('classificar de novo','classify',[right],'POST','/classify',right).erro);
  assert.deepEqual(p.cloud.db.prepare('SELECT conta_id,ator FROM conta_classificacoes').all().map(row=>({...row})),[{conta_id:1,ator:'web:paridade'}]);
  assert.equal(p.desktop.db.prepare("SELECT COUNT(*) n FROM auditoria WHERE entidade='contas' AND acao='criar'").get().n,2);
  p.table('contas','SELECT descricao,frente_id,subfrente_id,valor_centavos,status FROM contas ORDER BY id');
  const note={empresa_id:p.company,obra_id:p.work,fornecedor_id:supplier,numero:'55',emissao:'2026-12-10',conta_id:1,itens:[{descricao:'Tubo',quantidade:2,valor_unitario_centavos:1000,frente_id:stage}]};
  const pick=row=>[row.id,row.valor_total_centavos,row.revision,row.editavel];
  p.same('nota',()=>notes.create(note),()=>p.cloud.call('POST','received-notes',note),pick);
  const fixed={...note,revision:1,itens:[{...note.itens[0],id:1,quantidade:3}]};
  p.same('corrigir',()=>notes.update(1,fixed),()=>p.cloud.call('PUT','received-notes/1',fixed),pick);
  assert.ok(p.same('corrigir versão velha',()=>notes.update(1,fixed),()=>p.cloud.call('PUT','received-notes/1',fixed),pick).erro);
  p.same('abrir',()=>notes.read(1),()=>p.cloud.call('GET','received-notes/1'),pick);
  p.same('histórico',()=>notes.history(1),()=>p.cloud.call('GET','received-notes/1/history'),rows=>rows.map(row=>[row.revision,row.valor_total_centavos,row.itens.length]));
  const costs=p.same('custos',()=>notes.costs(query),()=>p.cloud.call('GET','received-notes/costs',query),result=>result);
  assert.equal(costs.ok.totais.custo_centavos,8000);
});
