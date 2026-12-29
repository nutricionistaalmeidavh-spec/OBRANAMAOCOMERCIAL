import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { semLicenca } from './portal';

describe('conta sem licença no portal',()=>{
  it('vale só para conta comum que ainda não tem empresa',()=>{
    expect(semLicenca({needsClaim:true,platformRole:'user'})).toBe(true);
    expect(semLicenca({needsClaim:false,platformRole:'user'})).toBe(false);
    expect(semLicenca({needsClaim:true,isOwner:true,platformRole:'superadmin'})).toBe(false);
    expect(semLicenca({needsClaim:true,platformRole:'superadmin'})).toBe(false);
    for(const status of ['pending','blocked'])expect(semLicenca({needsClaim:true,platformRole:'user',platformAccess:{status} as any})).toBe(false);
  });
  it('não leva mais a planos mensais e volta ao portal nos endereços antigos',()=>{
    const portal=readFileSync('src/portal.ts','utf8'),main=readFileSync('src/main.ts','utf8');
    expect(portal).not.toMatch(/#planos|plano-cobranca|billing/);
    expect(portal).toContain('href="/sistemas/obra-na-mao/"');
    expect(main).toContain("'#plano-cobranca'].some(route=>location.hash.startsWith(route))){history.replaceState(null,'','#portal')");
  });
});
