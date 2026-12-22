import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { nodeSqlitePort,durableSqlitePort,initializeTenant } from './sqlite-port.mjs';
function withPorts(fn){
  const local=new DatabaseSync(':memory:'),remote=new DatabaseSync(':memory:');
  try{
    // Real SQLite on both sides; adapter emulates DO transaction/cursor shape, not workerd.
    const storage={sql:{exec(sql,...params){const st=remote.prepare(sql);if(/^SELECT/i.test(sql))return {toArray:()=>st.all(...params)};st.run(...params);return {toArray:()=>[]};}},transactionSync(callback){remote.exec('BEGIN IMMEDIATE');try{const result=callback();remote.exec('COMMIT');return result}catch(e){remote.exec('ROLLBACK');throw e}}};
    for(const port of [nodeSqlitePort(local),durableSqlitePort(storage)])fn(port);
  }finally{local.close();remote.close()}
}
test('both adapters provision idempotently and reject tenant substitution',()=>withPorts(port=>{
  assert.deepEqual(initializeTenant(port,'company-a'),{companyId:'company-a',schemaVersion:1});
  assert.deepEqual(initializeTenant(port,'company-a'),{companyId:'company-a',schemaVersion:1});
  assert.throws(()=>initializeTenant(port,'company-b'),/divergente/);
  assert.equal(port.rows('SELECT company_id FROM premium_tenant').length,1);
}));
test('both adapters roll back failed operation',()=>withPorts(port=>{
  initializeTenant(port,'company-a');
  assert.throws(()=>port.transaction(()=>{port.run('UPDATE premium_tenant SET schema_version=?',2);throw Error('rollback')}));
  assert.equal(port.rows('SELECT schema_version FROM premium_tenant')[0].schema_version,1);
}));
