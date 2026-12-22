import {describe,it,expect,vi} from 'vitest';
import {premiumTransport} from './premium-transport';
describe('bridge browser premium',()=>{
  it('usa apenas URL fixa da aplicação e sessão vinculada à obra',async()=>{
    const fake=vi.fn(async()=>new Response(JSON.stringify([])));
    const transport=premiumTransport('project-a',fake as typeof fetch);
    await transport.read({method:'GET',path:'/api/v1/obras',query:{limit:30}});
    expect(fake).toHaveBeenCalledWith('/api/v1/web-premium/transport',expect.objectContaining({method:'POST',credentials:'same-origin',cache:'no-store',headers:expect.objectContaining({'x-obn-project':'project-a'})}));
    await expect(transport.read({method:'GET',path:'https://example.test'})).rejects.toThrow();
    expect(fake).toHaveBeenCalledTimes(1);
  });
  it('não retorna dados de resposta não autorizada',async()=>{
    const transport=premiumTransport('project-a',vi.fn(async()=>new Response('{"private":true}',{status:403})) as typeof fetch);
    await expect(transport.read({method:'GET',path:'/api/v1/obras'})).rejects.toThrow('403');
  });
});
