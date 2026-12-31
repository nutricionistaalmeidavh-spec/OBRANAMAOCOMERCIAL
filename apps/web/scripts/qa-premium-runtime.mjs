import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
const server=createServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const port=server.address().port;
await new Promise(resolve=>server.close(resolve));
const folder=await mkdtemp(join(tmpdir(),'obra-premium-'));
const child=spawn(process.execPath,['node_modules/wrangler/bin/wrangler.js','dev','--local','--ip','127.0.0.1','--port',String(port),'--persist-to',folder,'--config','wrangler.premium-qa.jsonc'],{stdio:['ignore','pipe','pipe'],env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
let logs='';child.stdout.on('data',chunk=>{logs+=chunk});child.stderr.on('data',chunk=>{logs+=chunk});
const base='http://127.0.0.1:'+port;
async function call(path){
  const res=await fetch(base+path,{signal:AbortSignal.timeout(60000)});
  const raw=await res.text();
  assert.equal(res.status,200,path+': '+raw.slice(0,1500));
  return JSON.parse(raw);
}
try{
  let ready=false;
  for(let i=0;i<60;i++){
    if(child.exitCode!==null)throw Error('Wrangler terminou: '+child.exitCode);
    try{ready=(await fetch(base+'/health',{signal:AbortSignal.timeout(1000)})).ok}catch{}
    if(ready)break;await sleep(1000);
  }
  assert.equal(ready,true,'workerd local não iniciou');
  assert.equal((await call('/license-check')).licenseAtomic,true);
  const a=await call('/initialize/company-a'),b=await call('/initialize/company-b');
  assert.equal(a.companyId,'company-a');assert.equal(b.companyId,'company-b');
  assert.ok(a.operational.version>=51);
  assert.equal(a.operational.hash,b.operational.hash);
  assert.deepEqual(await call('/initialize/company-a'),a);
  assert.deepEqual(await call('/transport/company-a'),[]);
  for(const suffix of ['missing','restricted'])assert.equal((await fetch(base+'/transport/company-a/'+suffix)).status,403);
  assert.equal((await fetch(base+'/transport/company-a/unknown')).status,404);
  const p2=await call('/p2');
  for(const key of ['crud','revision','idempotency','finance','procurement','contracts','measurement','payroll','time','rdo','bank','nfe','documents','registryImport'])assert.equal(p2[key],true,'P2 '+key);
  assert.ok(p2.receipts>=20);
  console.log('PASS P2: CRUD, revisões, idempotência, financeiro, compras, contratos, medições, RH, ponto, RDO, bancos, NF-e e documentos');
  const {exerciseSync,exerciseWebFirst}=await import('./qa-premium-sync.mjs');
  await exerciseSync(base,fileURLToPath(new URL('../../desktop/database/migrations',import.meta.url)));
  await exerciseWebFirst(base,fileURLToPath(new URL('../../desktop/database/migrations',import.meta.url)));
  console.log('PASS cliente novo: começa pela web e o Desktop vinculado depois recebe tudo');
  console.log('PASS P4: carga inicial, conferência, incremental nos dois sentidos, arquivos, conflito e dono único');
  const result=await call('/exercise/company-a');
  assert.equal(result.companyId,'company-a');
  assert.equal(result.foreignRejected,true);
  assert.equal(result.rollback,true);
  assert.equal(result.isolated,true);
  assert.equal(result.backupVerified,true);
  assert.equal(result.readParity,true);
  assert.equal(result.readDenied,true);
  assert.equal(result.volumeVerified,true);
  assert.deepEqual(await call('/transport/company-a'),[]);
  const other=await call('/exercise/company-b');
  assert.equal(other.companyId,'company-b');
  assert.equal(other.initialCount,0);
  assert.equal(other.volumeVerified,true);
  assert.deepEqual(await call('/transport/company-a'),[]);
  const actual=await call('/ops/backup/company-a');
  assert.equal((await call('/ops/health/company-a')).backup.backup.id,actual.backup.id);
  assert.equal((await call('/ops/restore-check/company-a?backupId='+actual.backup.id)).verified,true);
  assert.equal((await call('/revoke/company-a')).revoked,true);
  assert.equal((await fetch(base+'/ops/health/company-a')).status,403);
  assert.equal((await fetch(base+'/transport/company-a')).status,403);
  console.log('PASS: workerd SQLite real, isolamento, CRUD LAN, rollback e backup R2 local');
}catch(e){console.error(logs.slice(-15000));throw e}
finally{child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),sleep(5000)]);if(child.exitCode===null)child.kill('SIGKILL');await rm(folder,{recursive:true,force:true})}
