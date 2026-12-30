import {describe,it,expect} from 'vitest';
import {parsePremiumOperation,assertPremiumPermission} from './premium-operation-service.mjs';
const scope={principal:true,role:'admin',permissions:{core:['view','create','edit','delete'],finance:['view','create','edit'],rh:['view','edit'],operation:['view','create','edit']}};
describe('P2 contrato de escrita',()=>{
 it('usa revisão obrigatória nas edições e exclusões',()=>{
  const op=parsePremiumOperation({method:'PUT',path:'/api/v1/obras/1',body:{expectedRevision:2,data:{nome:'Obra A'}},requestId:'qa-001'});
  expect(op.action).toBe('edit'); expect(op.id).toBe(1); expect(op.revision).toBe(2);
  expect(()=>parsePremiumOperation({method:'PUT',path:'/api/v1/obras/1',body:{data:{nome:'Obra A'}},requestId:'qa-002'})).toThrow();
 });
 it('não permite operações compostas através de CRUD genérico',()=>{
  for(const table of ['rdos','medicoes','pedidos_compra','movimentacoes_estoque','folhas_pagamento','documentos','pagamentos_conta'])expect(()=>parsePremiumOperation({method:'POST',path:'/api/v1/'+table,body:{},requestId:'qa-003'})).toThrow();
 });
 it('exige autorização de escrita independente, mesmo para administrador',()=>{
  const op=parsePremiumOperation({method:'POST',path:'/api/v1/empresas',body:{razao_social:'QA'},requestId:'qa-004'});
  expect(()=>assertPremiumPermission(op,scope,false)).toThrow();
  expect(()=>assertPremiumPermission(op,{...scope,permissions:{core:['view']}},true)).toThrow();
  expect(()=>assertPremiumPermission(op,scope,true)).not.toThrow();
  // Outro Admin da empresa entra pelas permissões dele; sem vínculo com a empresa inteira, não.
  const other={...scope,principal:false,companyAdmin:true};
  expect(()=>assertPremiumPermission(op,other,true)).not.toThrow();
  expect(()=>assertPremiumPermission(op,{...other,permissions:{core:['view']}},true)).toThrow();
  expect(()=>assertPremiumPermission(op,{...other,companyAdmin:false},true)).toThrow();
  expect(()=>assertPremiumPermission(op,{...other,role:'foreman'},true)).toThrow();
 });
 it('rejeita métodos e rotas desconhecidos e IDs de criação fornecidos pelo cliente',()=>{
  for(const input of [{method:'POST',path:'/api/v1/empresas',body:{id:4},requestId:'qa-005'},{method:'POST',path:'/api/v1/admin/storage/restore',body:{},requestId:'qa-006'},{method:'POST',path:'https://evil.test',body:{},requestId:'qa-007'}])expect(()=>parsePremiumOperation(input)).toThrow();
 });
});