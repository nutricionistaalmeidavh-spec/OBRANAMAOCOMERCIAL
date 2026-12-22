import { describe,it,expect,vi } from 'vitest';
import { provisionPremiumTenant,PremiumTenant } from './premium-tenant';
describe('provisionamento premium',()=>{
  it('não resolve namespace sem ativação explícita de piloto',async()=>{
    const ns={idFromName:vi.fn(),get:vi.fn()};
    expect((await provisionPremiumTenant({PREMIUM_TENANTS:ns},'company-a')).status).toBe(503);
    expect(ns.idFromName).not.toHaveBeenCalled();
    expect((await provisionPremiumTenant({WEB_PREMIUM_PILOT_ENABLED:'true'},'company-a')).status).toBe(503);
  });
  it('deriva namespace de ID canônico, não do caminho arbitrário',async()=>{
    const fetch=vi.fn(async()=>new Response('{}'));
    const ns={idFromName:vi.fn((name:string)=>name),get:vi.fn(()=>({fetch}))};
    expect((await provisionPremiumTenant({WEB_PREMIUM_PILOT_ENABLED:'true',PREMIUM_TENANTS:ns},'company-a')).status).toBe(200);
    expect(ns.idFromName).toHaveBeenCalledWith('company:company-a');
    expect(await (fetch.mock.calls as any)[0][0].json()).toEqual({companyId:'company-a'});
    expect((await provisionPremiumTenant({WEB_PREMIUM_PILOT_ENABLED:'true',PREMIUM_TENANTS:ns},'../bad')).status).toBe(400);
  });
  it('não disponibiliza SQL arbitrário nem endpoint de dados',async()=>{
    const object=new PremiumTenant({storage:{}});
    expect((await object.fetch(new Request('https://premium.internal/query',{method:'POST',body:'{}'}))).status).toBe(404);
    expect((await object.fetch(new Request('https://premium.internal/initialize',{method:'POST',body:'{}'}))).status).toBe(400);
  });
});
