import {describe,it,expect,vi} from 'vitest';
import {PremiumContractClient} from './premium-contract-client';
describe('mesmo contrato LAN no navegador',()=>{
 it('preserva operações CRUD e contratos especializados',async()=>{
  const mock=vi.fn(async()=>new Response(JSON.stringify({ok:true})));
  const bridge=new PremiumContractClient('project-a',mock as typeof fetch,()=> 'qa-request-1');
  await bridge.list('obras',{empresa_id:2});
  await bridge.save('obras',{id:7,revision:3,nome:'Obra editada'});
  await bridge.procurementCreateOrder({requestId:'purchase-1',obra_id:7});
  await bridge.payrollEmployee({funcionario_id:2,competencia:'2026-12'});
  const bodies=(mock.mock.calls as any).map((args:any[])=>JSON.parse(args[1].body));
  expect(bodies[0]).toMatchObject({method:'GET',path:'/api/v1/obras',query:{empresa_id:2}});
  expect(bodies[1]).toMatchObject({method:'PUT',path:'/api/v1/obras/7',requestId:'qa-request-1',body:{expectedRevision:3,data:{nome:'Obra editada'}}});
  expect(bodies[2]).toMatchObject({method:'POST',path:'/api/v1/procurement/order',requestId:'purchase-1'});
  expect(bodies[3]).toMatchObject({method:'POST',path:'/api/v1/rh/payroll/employee'});
 });
});
