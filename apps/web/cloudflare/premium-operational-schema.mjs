import schema from './premium-schema.generated.json' with {type:'json'};
const quote=name=>{if(!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(name))throw Error('Identificador inválido');return '"'+name+'"'};
export function initializeOperationalSchema(port){
  return port.transaction(()=>{
    port.run('CREATE TABLE IF NOT EXISTS premium_schema (singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL, hash TEXT NOT NULL)');
    const [existing]=port.rows('SELECT version,hash FROM premium_schema WHERE singleton=1');
    if(existing){
      if(existing.version!==schema.version||existing.hash!==schema.hash)throw Error('Atualização operacional exige migração validada.');
      return {version:schema.version,hash:schema.hash};
    }
    for(const entry of schema.entries.filter(x=>x.type==='table'))port.run(entry.sql);
    for(const seed of schema.seeds||[]){
      for(const row of seed.rows){
        const keys=Object.keys(row);
        port.run('INSERT INTO '+quote(seed.table)+' ('+keys.map(quote).join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')',...keys.map(key=>row[key]));
      }
    }
    for(const entry of schema.entries.filter(x=>x.type!=='table'))port.run(entry.sql);
    if(port.rows('PRAGMA foreign_key_check').length)throw Error('Schema operacional com vínculos inválidos');
    port.run('INSERT INTO premium_schema(singleton,version,hash) VALUES(1,?,?)',schema.version,schema.hash);
    return {version:schema.version,hash:schema.hash};
  });
}
export function operationalSchemaInfo(){return {version:schema.version,hash:schema.hash,tableCount:schema.entries.filter(x=>x.type==='table').length}}
