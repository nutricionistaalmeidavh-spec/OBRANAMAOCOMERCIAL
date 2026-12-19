import {describe,it,expect,vi} from 'vitest';
import {PremiumContractClient} from './premium-contract-client';
import {createPremiumRendererBridge} from './premium-renderer-bridge';
describe('ponte do renderer operacional',()=>{
 it('carrega páginas e exclui com a revisão que foi observada, sem fallback silencioso',async()=>{
  const fake=vi.fn(async(_url:unknown,options:any)=>{
    const body=JSON.parse(options.body);
    const records=body.method==='GET'?(body.query.offset===0?[{id:9,revision:3,nome:'QA'}]:[]):{ok:true};
    return new Response(JSON.stringify(records));
  });
  const bridge=createPremiumRendererBridge(new PremiumContractClient('project-a',fake as typeof fetch,()=> 'qa-bridge-1'));
  expect(await bridge.obras.list()).toEqual([{id:9,revision:3,nome:'QA'}]);
  await expect(bridge.obras.remove(9)).resolves.toBe(true);
  expect(JSON.parse((fake.mock.calls as any)[1][1].body)).toMatchObject({method:'DELETE',path:'/api/v1/obras/9',query:{expectedRevision:3}});
  await expect(bridge.obras.remove(10)).rejects.toThrow('Recarregue');
 });
 it('não inventa módulos do Electron',()=>{
  const bridge=createPremiumRendererBridge(new PremiumContractClient('project-a',vi.fn() as any));
  expect('storage' in bridge).toBe(false);
  expect('updater' in bridge).toBe(false);
  expect('explorador' in bridge).toBe(false);
  expect(typeof bridge.compras.nfeCommit).toBe('function');
  expect(typeof bridge.folha.confirm).toBe('function');
 });
});
