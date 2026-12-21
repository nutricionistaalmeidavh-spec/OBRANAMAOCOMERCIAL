import schema from './premium-schema.generated.json' with {type:'json'};
const quote=name=>{if(!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(name))throw Error('Identificador inválido');return '"'+name+'"'};
const tables=schema.entries.filter(x=>x.type==='table').map(x=>x.name);
// A Cloudflare aceita 10 GB por Durable Object. O teto abaixo protege só a memória
// (128 MB) usada enquanto a cópia de segurança é montada; não limita o banco.
const maxBytes=64*1024*1024;
const byteSize=value=>new TextEncoder().encode(JSON.stringify(value)).length;
const columns=(port,name)=>port.rows('PRAGMA table_info('+quote(name)+')').map(row=>row.name);
function scalar(value){
  if(value===null||typeof value==='string'||(typeof value==='number'&&Number.isFinite(value)&&(!Number.isInteger(value)||Number.isSafeInteger(value))))return value;
  if(value instanceof ArrayBuffer||ArrayBuffer.isView(value)){const bytes=value instanceof ArrayBuffer?new Uint8Array(value):new Uint8Array(value.buffer,value.byteOffset,value.byteLength);return {$b64:Buffer.from(bytes).toString('base64')}}
  throw Error('Tipo SQLite não suportado pelo snapshot; nenhuma cópia parcial será criada.');
}
const isBlob=value=>!!value&&typeof value==='object'&&typeof value.$b64==='string';
function insert(port,name,row,allowed){
  const keys=Object.keys(row||{});
  if(keys.length!==allowed.length||!keys.every(key=>allowed.includes(key)))throw Error('Colunas divergentes: '+name);
  port.run('INSERT INTO '+quote(name)+' ('+keys.map(quote).join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')',...keys.map(key=>isBlob(row[key])?Buffer.from(row[key].$b64,'base64'):scalar(row[key])));
}
function startSchema(port){
  const existing=new Set(port.rows("SELECT name FROM sqlite_master WHERE type='table'").map(row=>row.name));
  if(existing.has('premium_schema')||tables.some(name=>existing.has(name)))throw Error('Destino não está vazio');
  port.run('CREATE TABLE premium_schema (singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL, hash TEXT NOT NULL)');
  for(const entry of schema.entries.filter(x=>x.type==='table'))port.run(entry.sql);
  port.run('PRAGMA defer_foreign_keys=ON');
}
function finishSchema(port){
  for(const entry of schema.entries.filter(x=>x.type!=='table'))port.run(entry.sql);
  if(port.rows('PRAGMA foreign_key_check').length)throw Error('Schema operacional com vínculos inválidos');
  port.run('INSERT INTO premium_schema(singleton,version,hash) VALUES(1,?,?)',schema.version,schema.hash);
}
export function initializeOperationalSchema(port){
  return port.transaction(()=>{
    if(port.rows("SELECT name FROM sqlite_master WHERE type='table' AND name='premium_schema'").length){
      const [existing]=port.rows('SELECT version,hash FROM premium_schema WHERE singleton=1');
      if(!existing||existing.version!==schema.version||existing.hash!==schema.hash)throw Error('Atualização operacional exige migração validada.');
    }else{
      startSchema(port);
      for(const seed of schema.seeds||[])for(const row of seed.rows)insert(port,seed.table,row,columns(port,seed.table));
      finishSchema(port);
    }
    return {version:schema.version,hash:schema.hash};
  });
}
export function operationalSchemaInfo(){return {version:schema.version,hash:schema.hash,tableCount:tables.length}}
function assertCompany(port,companyId){
  const [tenant]=port.rows('SELECT company_id FROM premium_tenant WHERE singleton=1');
  if(tenant?.company_id!==companyId)throw Error('Empresa divergente');
}
export function captureOperationalSnapshot(port,companyId){
  return port.transaction(()=>{
    assertCompany(port,companyId);
    const [meta]=port.rows('SELECT version,hash FROM premium_schema WHERE singleton=1');
    if(meta?.version!==schema.version||meta?.hash!==schema.hash)throw Error('Schema não validado');
    let bytes=0;
    const data=tables.map(name=>{
      const raw=port.rows('SELECT * FROM '+quote(name));
      const rows=raw.map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,scalar(value)])));
      bytes+=byteSize(rows);
      if(bytes>maxBytes)throw Error('Cópia de segurança excede a memória disponível');
      return {name,rows};
    });
    const sequences=port.rows('SELECT name,seq FROM sqlite_sequence ORDER BY name').filter(row=>tables.includes(row.name));
    const snapshot={format:1,companyId,version:schema.version,hash:schema.hash,tables:data,sequences};
    return snapshot;
  });
}
export function restoreEmptyOperationalSnapshot(port,snapshot,companyId){
  if(!snapshot||snapshot.format!==1||snapshot.companyId!==companyId||snapshot.version!==schema.version||snapshot.hash!==schema.hash)throw Error('Snapshot incompatível');
  if(!Array.isArray(snapshot.tables)||snapshot.tables.length!==tables.length||!Array.isArray(snapshot.sequences))throw Error('Manifesto inválido');
  const data=new Map(snapshot.tables.map(item=>[item.name,item.rows]));
  if(data.size!==tables.length||!tables.every(name=>Array.isArray(data.get(name))))throw Error('Manifesto divergente');
  const total=[...data.values()].reduce((sum,rows)=>sum+rows.length,0);
  return port.transaction(()=>{
    assertCompany(port,companyId);startSchema(port);
    for(const name of tables){
      const allowed=columns(port,name);
      for(const row of data.get(name))insert(port,name,row,allowed);
    }
    const seen=new Set();
    for(const seq of snapshot.sequences){
      if(!tables.includes(seq.name)||seen.has(seq.name)||!Number.isSafeInteger(seq.seq)||seq.seq<0)throw Error('Sequência inválida');
      seen.add(seq.name);
      const [actual]=port.rows('SELECT seq FROM sqlite_sequence WHERE name=?',seq.name);
      if(actual&&actual.seq>seq.seq)throw Error('Sequência menor que o identificador existente');
      port.run('DELETE FROM sqlite_sequence WHERE name=?',seq.name);
      port.run('INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)',seq.name,seq.seq);
    }
    finishSchema(port);return {version:schema.version,hash:schema.hash,rows:total};
  });
}
