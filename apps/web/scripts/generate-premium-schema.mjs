import { LanRepository } from '../../lan-server/src/repository.mjs';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// Build-time only: use the real LAN migration engine, never replay ALTER/DROP on workerd.
const db=new LanRepository({filename:':memory:'});
try {
  const result=db.applyMigrations(fileURLToPath(new URL('../../lan-server/migrations',import.meta.url)));
  const sql=db.connection();
  const entries=sql.prepare("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END, name").all();
  if(!entries.length||!result.version)throw Error('Schema LAN indisponível');
  if(sql.prepare('PRAGMA foreign_key_check').all().length)throw Error('Integridade do schema LAN inválida');
  // No customer data is read. Initial records in migrations are not silently dropped.
  const seeds=[];
  for(const table of entries.filter(x=>x.type==='table')){
    if(!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(table.name))throw Error('Nome de tabela inesperado');
    const rows=sql.prepare('SELECT * FROM "'+table.name+'"').all();
    if(rows.length)seeds.push({table:table.name,rows});
  }
  // Apply seed tables in foreign-key dependency order; cyclic seeds need an explicit migration.
  const remaining=new Map(seeds.map(seed=>[seed.table,seed]));
  const ordered=[];
  while(remaining.size){
    const ready=[...remaining.values()].filter(seed=>sql.prepare('PRAGMA foreign_key_list("'+seed.table+'")').all().every(fk=>fk.table===seed.table||!remaining.has(fk.table)));
    if(!ready.length)throw Error('Dependência cíclica entre seeds LAN');
    for(const seed of ready){ordered.push(seed);remaining.delete(seed.table)}
  }
  // Empresas já criadas sobem de versão com as mesmas migrações do servidor. 52 foi a primeira versão da web.
  const folder=fileURLToPath(new URL('../../lan-server/migrations',import.meta.url));
  const upgrades=readdirSync(folder).filter(name=>/^\d+.*\.sql$/.test(name)&&parseInt(name,10)>52).sort().map(name=>({version:parseInt(name,10),sql:readFileSync(folder+'/'+name,'utf8')}));
  const schema={version:result.version,entries,seeds:ordered,upgrades};
  schema.hash=createHash('sha256').update(JSON.stringify({version:result.version,entries})).digest('hex');
  writeFileSync(new URL('../cloudflare/premium-schema.generated.json',import.meta.url),JSON.stringify(schema,null,2)+'\n');
  console.log('Schema LAN validado:',schema.version,entries.length,schema.hash);
} finally {db.close()}
