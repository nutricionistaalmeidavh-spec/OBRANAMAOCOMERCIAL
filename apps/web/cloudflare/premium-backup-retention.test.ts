import {describe,it,expect,vi} from 'vitest';
import {retainPremiumBackups} from '../cloudflare/premium-backup.mjs';
const prefix='premium/company-a/backups/';
const entry=(index:number)=>({key:prefix+'2026-12-'+String(index+1).padStart(2,'0')+'T00-00-00-000Z-qa-backup.json',customMetadata:{companyId:'company-a',sha256:'a'.repeat(64)}});
describe('retenção segura de backups premium',()=>{
  it('mantém os 30 mais recentes e nunca apaga o snapshot recém verificado',async()=>{
    const objects=Array.from({length:31},(_,i)=>entry(i));
    const bucket={list:vi.fn(async()=>({objects,truncated:false})),delete:vi.fn(async()=>{})};
    expect(await retainPremiumBackups(bucket,'company-a',objects[30].key)).toBe(1);
    expect(bucket.delete).toHaveBeenCalledWith([objects[0].key]);
    expect(bucket.list).toHaveBeenCalledWith(expect.objectContaining({prefix}));
  });
  it('não exclui nada em inventário incompleto ou com propriedade divergente',async()=>{
    const objects=Array.from({length:31},(_,i)=>entry(i));
    objects[0].customMetadata.companyId='company-b';
    const bucket={list:vi.fn(async()=>({objects,truncated:false})),delete:vi.fn()};
    await expect(retainPremiumBackups(bucket,'company-a',objects[30].key)).rejects.toThrow();
    expect(bucket.delete).not.toHaveBeenCalled();
  });
});
