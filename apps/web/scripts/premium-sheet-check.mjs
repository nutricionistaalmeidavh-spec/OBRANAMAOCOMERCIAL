import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {LanRepository} from '../../lan-server/src/repository.mjs';
import {commitSheet} from '../cloudflare/premium-sheet-service.mjs';
 const setup=()=>{const repo=new LanRepository({filename:':memory:'});repo.applyMigrations(fileURLToPath(new URL('../../lan-server/migrations',import.meta.url)));const db=repo.connection(),company=repo.save('empresas',{razao_social:'A'}),work=repo.save('obras',{empresa_id:company.id,nome:'O'}),front=repo.save('frentes_obra',{obra_id:work.id,nome:'F'}),item=repo.save('itens_orcamentarios',{obra_id:work.id,frente_id:front.id,descricao:'Tubo',unidade:'m',quantidade:1,valor_unitario_centavos:100,tipo:'material'}),bill=repo.save('contas',{tipo:'pagar',empresa_id:company.id,obra_id:work.id,descricao:'C',competencia:'2026-12',vencimento:'2026-12-20',valor_centavos:100,status:'pendente'});return {repo,db,company,work,front,item,bill}};
 test('grava orçamento, etapas e contas com as regras do Desktop',()=>{
  const x=setup();
  assert.equal(commitSheet(x.repo,x.db,{area:'orcamento',obraId:x.work.id,rows:[{id:x.item.id,quantidade:'2,5',valor_unitario_centavos:300}]}).updated,1);
  const row=x.repo.get('itens_orcamentarios',x.item.id);assert.deepEqual([row.quantidade,row.valor_unitario_centavos],[2.5,300]);
  assert.equal(commitSheet(x.repo,x.db,{area:'etapas',obraId:x.work.id,rows:[{id:null,nome:'Nova',ordem:2,status:'ativa'}]}).updated,1);
  commitSheet(x.repo,x.db,{area:'financeiro',rows:[{id:x.bill.id,valor_centavos:250}]});assert.equal(x.repo.get('contas',x.bill.id).valor_centavos,250);
 });
 test('recusa conta com baixa, registro de outra obra e planilha desatualizada',()=>{
  const x=setup();x.repo.save('pagamentos_conta',{conta_id:x.bill.id,valor_centavos:10,data:'2026-12-01'});
  assert.throws(()=>commitSheet(x.repo,x.db,{area:'financeiro',rows:[{id:x.bill.id,valor_centavos:1}]}),/movimento ou baixa/);
  const other=x.repo.save('obras',{empresa_id:x.company.id,nome:'P'});
  assert.throws(()=>commitSheet(x.repo,x.db,{area:'orcamento',obraId:other.id,rows:[{id:x.item.id,quantidade:1,valor_unitario_centavos:1}]}),/outra obra/);
  assert.throws(()=>commitSheet(x.repo,x.db,{area:'orcamento',obraId:x.work.id,rows:[{id:x.item.id,quantidade:1,valor_unitario_centavos:1,updated_at:'2000-01-01'}]}),/Linha 1/);
 });
