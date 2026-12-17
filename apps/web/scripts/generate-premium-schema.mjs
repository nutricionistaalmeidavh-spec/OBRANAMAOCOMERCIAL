import { LanRepository } from '../../lan-server/src/repository.mjs';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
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
  // Seed rows require separate explicit handling, never silently initialize an incomplete schema.
  if(seeds.length)throw Error('Schema contém seeds; revisar inicialização: '+seeds.map(x=>x.table).join(', '));
  const schema={version:result.version,entries};
  schema.hash=createHash('sha256').update(JSON.stringify(schema)).digest('hex');
  writeFileSync(new URL('../cloudflare/premium-schema.generated.json',import.meta.url),JSON.stringify(schema,null,2)+'\n');
  console.log('Schema LAN validado:',schema.version,entries.length,schema.hash);
} finally {db.close()}
