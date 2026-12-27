import {expect,it,vi} from 'vitest';
const steps:string[]=[];
vi.mock('./premium-operational-schema.mjs',()=>({initializeOperationalSchema:vi.fn(),ensureOperationalSchema:()=>{steps.push('atualiza')}}));
vi.mock('./premium-backup.mjs',()=>({writePremiumBackup:async()=>{steps.push('copia');if(steps[0]!=='atualiza')throw Error('Schema não validado');return{id:'copia-1',schemaVersion:2,bytes:1}},restorePremiumBackupToEmpty:vi.fn(),listPremiumBackups:vi.fn(),restorePremiumBackupOver:vi.fn(),stagePremiumFile:vi.fn(),premiumFileKeyMatches:vi.fn()}));
vi.mock('../../../packages/domain-core/sqlite-port.mjs',()=>({durableSqlitePort:()=>({rows:()=>[{company_id:'company-a'}]}),initializeTenant:vi.fn()}));
import {PremiumTenant} from './premium-tenant';
it('a cópia diária atualiza a empresa antes, mesmo que ninguém tenha aberto o sistema',async()=>{
  const saved=new Map<string,any>(),storage={get:async(key:string)=>saved.get(key),put:async(key:string,value:any)=>{saved.set(key,value)},setAlarm:vi.fn()};
  const company=JSON.stringify({licenseId:'owner',webAccess:{enabled:true,expiresAt:null}});
  const DB:any={prepare:()=>({bind:()=>({first:async()=>({record_json:company})})})};
  await new PremiumTenant({storage},{WEB_PREMIUM_PILOT_ENABLED:'true',DB,FILES:{} as any}).alarm();
  expect(steps).toEqual(['atualiza','copia']);expect(saved.get('backupHealth')).toMatchObject({lastError:null});
  expect(storage.setAlarm.mock.calls[0][0]-Date.now()).toBeGreaterThan(23*3600000);
});
