// Only trusted, application-owned SQL may be supplied to this port.
const sync=callback=>{const result=callback();if(result&&typeof result.then==='function')throw new Error('Transação deve ser síncrona');return result};
export function nodeSqlitePort(db){
  return {
    rows:(sql,...args)=>db.prepare(sql).all(...args),
    run:(sql,...args)=>{db.prepare(sql).run(...args)},
    transaction(callback){
      db.exec('BEGIN IMMEDIATE');
      try{const result=sync(callback);db.exec('COMMIT');return result}catch(error){db.exec('ROLLBACK');throw error}
    }
  }
}
export function durableSqlitePort(storage){
  return {
    rows:(sql,...args)=>storage.sql.exec(sql,...args).toArray(),
    run:(sql,...args)=>{storage.sql.exec(sql,...args).toArray()},
    transaction:callback=>storage.transactionSync(()=>sync(callback))
  }
}
export function initializeTenant(port,companyId){
  if(typeof companyId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(companyId))throw Error('Empresa inválida');
  return port.transaction(()=>{
    port.run('CREATE TABLE IF NOT EXISTS premium_tenant (singleton INTEGER PRIMARY KEY CHECK(singleton=1), company_id TEXT NOT NULL, schema_version INTEGER NOT NULL)');
    port.run('INSERT INTO premium_tenant(singleton,company_id,schema_version) VALUES (1,?,1) ON CONFLICT(singleton) DO NOTHING',companyId);
    const [row]=port.rows('SELECT company_id,schema_version FROM premium_tenant WHERE singleton=1');
    if(row?.company_id!==companyId)throw Error('Empresa divergente');
    return {companyId:row.company_id,schemaVersion:row.schema_version};
  });
}
