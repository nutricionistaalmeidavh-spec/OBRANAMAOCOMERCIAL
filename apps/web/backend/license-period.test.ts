import { describe, expect, it } from 'vitest';
import { chosenLicenseExpiry, LICENSE_PERIOD_REQUIRED } from './license-service';
import { buildLicenseWelcome } from './license-delivery';

const base={id:'l1',email:'cliente@example.com',code:'ABCD1234EFGH',status:'active' as const,channels:['desktop'],modules:['rdo'],createdAt:'2026-12-16',updatedAt:'2026-12-16'};

describe('Obra na Mão: quem ativa define o período',()=>{
  it('usa exatamente a data escolhida',()=>{
    expect(chosenLicenseExpiry({plan:'manual',expiresAt:'2027-03-01'})).toBe('2027-03-01');
  });
  it('não cria licença sem período definido',()=>{
    for(const plan of ['manual','custom',undefined])expect(()=>chosenLicenseExpiry({plan})).toThrow(LICENSE_PERIOD_REQUIRED);
    expect(()=>chosenLicenseExpiry({plan:'manual',expiresAt:'amanhã'})).toThrow(LICENSE_PERIOD_REQUIRED);
  });
  it('aceita vitalícia só quando ela é escolhida',()=>{
    expect(chosenLicenseExpiry({plan:'manual',lifetime:true})).toBeUndefined();
    expect(chosenLicenseExpiry({plan:'lifetime-manual'})).toBeUndefined();
    expect(()=>chosenLicenseExpiry({plan:'manual',lifetime:'true'})).toThrow();
  });
  it('mostra a validade no e-mail, sem mudar a de quem já é vitalício',()=>{
    const annual=buildLicenseWelcome({...base,plan:'manual',expiresAt:'2099-12-16T13:00:00.000Z'});
    expect(annual.text).toContain('Validade: 16/12/2099');
    expect(annual.html).toContain('16/12/2099');
    expect(buildLicenseWelcome({...base,plan:'lifetime-manual'}).text).toContain('Validade: sem vencimento');
  });
});
