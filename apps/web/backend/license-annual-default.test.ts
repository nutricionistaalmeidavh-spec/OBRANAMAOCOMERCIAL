import { describe, expect, it } from 'vitest';
import { newLicenseExpiry } from './license-service';
import { buildLicenseWelcome } from './license-delivery';

const base={id:'l1',email:'cliente@example.com',code:'ABCD1234EFGH',status:'active' as const,channels:['desktop'],modules:['rdo'],createdAt:'2026-12-16',updatedAt:'2026-12-16'};

describe('Obra na Mão: licença nova é anual',()=>{
  const from=new Date('2026-12-16T13:00:00.000Z');
  it('dá um ano quando a data não é informada',()=>{
    expect(newLicenseExpiry('manual',undefined,from)).toBe('2027-12-16T13:00:00.000Z');
    expect(newLicenseExpiry('custom',undefined,from)).toBe('2027-12-16T13:00:00.000Z');
  });
  it('respeita a data escolhida e os planos sem vencimento',()=>{
    expect(newLicenseExpiry('manual','2027-03-01',from)).toBe('2027-03-01');
    for(const plan of ['lifetime-manual','Vitalícia','demo'])expect(newLicenseExpiry(plan,undefined,from)).toBeUndefined();
  });
  it('mostra a validade no e-mail, sem mudar a de quem já é vitalício',()=>{
    const annual=buildLicenseWelcome({...base,plan:'manual',expiresAt:'2099-12-16T13:00:00.000Z'});
    expect(annual.text).toContain('Validade: 16/12/2099');
    expect(annual.html).toContain('16/12/2099');
    expect(buildLicenseWelcome({...base,plan:'lifetime-manual'}).text).toContain('Validade: sem vencimento');
  });
});
