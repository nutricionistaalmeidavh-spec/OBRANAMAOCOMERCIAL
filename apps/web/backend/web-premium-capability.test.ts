import {describe,it,expect} from 'vitest';
import {readWebPremiumCapability,webPremiumCapability} from '../../../packages/contracts/src/web-premium';
describe('compatibilidade universal Web premium',()=>{
  it('trata servidores antigos e indisponibilidade como não autorizados sem bloquear Desktop',()=>{
    for(const value of [null,undefined,{}, {compatible:true,authorized:true},{protocolVersion:2,compatible:true,authorized:true}])
      expect(readWebPremiumCapability(value)).toMatchObject({compatible:false,authorized:false,operationalReady:false});
  });
  it('nunca muda fonte operacional mesmo com licença e piloto ativos',()=>{
    expect(readWebPremiumCapability({...webPremiumCapability(true,true),operationalReady:true})).toEqual(webPremiumCapability(true,true));
    expect(webPremiumCapability(true,true).operationalReady).toBe(false);
  });
});
