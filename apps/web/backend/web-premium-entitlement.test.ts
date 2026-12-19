import { describe, it, expect } from 'vitest';
import { normalizeWebAccess, effectiveWebAccess } from './web-premium-entitlement';
const now=Date.parse('2026-12-17T15:00:00Z');
const base={status:'active',companyId:'company-1'};
describe('Web premium: autorização independente',()=>{
  it('nega licenças antigas sem feature, inclusive vitalícias',()=>expect(effectiveWebAccess(base,'company-1',now)).toBe(false));
  it('exige autorização e empresa exata',()=>{
    const license={...base,webAccess:{enabled:true,expiresAt:null}};
    expect(effectiveWebAccess(license,'company-1',now)).toBe(true);
    expect(effectiveWebAccess(license,'company-2',now)).toBe(false);
    expect(effectiveWebAccess({...license,status:'revoked'},'company-1',now)).toBe(false);
  });
  it('nega vencimento da feature ou licença base',()=>{
    const license={...base,webAccess:{enabled:true,expiresAt:'2026-12-17T15:00:00Z'}};
    expect(effectiveWebAccess(license,'company-1',now)).toBe(false);
    expect(effectiveWebAccess({...license,expiresAt:'2026-12-16',webAccess:{enabled:true,expiresAt:null}},'company-1',now)).toBe(false);
  });
  it('exige validade explícita e rejeita valores malformados',()=>{
    expect(()=>normalizeWebAccess({enabled:true},now)).toThrow();
    expect(()=>normalizeWebAccess({enabled:'true',expiresAt:null},now)).toThrow();
    expect(()=>normalizeWebAccess({enabled:true,expiresAt:'2026-02-30'},now)).toThrow();
    expect(normalizeWebAccess({enabled:true,expiresAt:'2027-04-02'},now)).toEqual({enabled:true,expiresAt:'2027-04-03T03:00:00.000Z'});
    expect(normalizeWebAccess({enabled:true,expiresAt:null},now)).toEqual({enabled:true,expiresAt:null});
    expect(normalizeWebAccess({enabled:false},now)).toEqual({enabled:false,expiresAt:null});
  });
});
