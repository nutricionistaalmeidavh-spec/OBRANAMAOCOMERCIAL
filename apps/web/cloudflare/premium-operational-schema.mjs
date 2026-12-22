import currentSchema from './premium-schema.generated.json' with {type:'json'};
import core from '../../../packages/domain-core/tenant-sync.cjs';
const schema=currentSchema;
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
/** Separa um arquivo de migração em comandos, respeitando textos, comentários e corpos de gatilho. */
export function splitSql(text){
  const out=[];let current='',quote=null,depth=0;
  for(let i=0;i<text.length;i++){
    const char=text[i];
    if(!quote&&char==='-'&&text[i+1]==='-'){while(i<text.length&&text[i]!=='\n')i++;current+='\n';continue}
    if(!quote&&char==='/'&&text[i+1]==='*'){i=text.indexOf('*/',i+2)+1;if(!i)break;continue}
    if(quote){if(char===quote)quote=null}else if(char==="'"||char==='"'||char==='`')quote=char;
    else if(/[a-zA-Z_]/.test(char)&&!/[a-zA-Z_0-9]/.test(text[i-1]||' ')){
      const word=/^[a-zA-Z_0-9]+/.exec(text.slice(i))[0],upper=word.toUpperCase();
      if(/^\s*CREATE\s+(TEMP\w*\s+)?TRIGGER\b/i.test(current)&&(upper==='BEGIN'||upper==='CASE'))depth++;
      else if(upper==='END'&&depth)depth--;
      current+=word;i+=word.length-1;continue;
    }
    if(char===';'&&!quote&&!depth){if(current.trim())out.push(current.trim());current='';continue}
    current+=char;
  }
  if(current.trim())out.push(current.trim());
  return out;
}
const flat=sql=>String(sql).replace(/\s+/g,' ').trim();
/** Sobe uma empresa já criada para a versão atual. Se o resultado não for idêntico ao esperado, nada muda. */
function upgradeOperationalSchema(port,from){
  const steps=(schema.upgrades||[]).filter(step=>step.version>from);
  if(from<52||steps.length!==schema.version-from)throw Error('Atualização operacional exige migração validada.');
  port.run('PRAGMA defer_foreign_keys=ON');
  for(const step of steps)for(const sql of splitSql(step.sql))if(!/^PRAGMA\b/i.test(sql))port.run(sql);
  const actual=new Map(port.rows("SELECT name,sql FROM sqlite_master WHERE sql IS NOT NULL").map(row=>[row.name,flat(row.sql)]));
  for(const entry of schema.entries)if(actual.get(entry.name)!==flat(entry.sql))throw Error('Atualização operacional divergente: '+entry.name);
  if(port.rows('PRAGMA foreign_key_check').length)throw Error('Atualização operacional com vínculos inválidos');
  port.run('UPDATE premium_schema SET version=?,hash=? WHERE singleton=1',schema.version,schema.hash);
  if(core.syncMeta(port))core.ensureChangeTracking(port,'');
}
/** Aplica a atualização pendente quando a empresa já existe. */
export function ensureOperationalSchema(port){
  if(port.rows("SELECT name FROM sqlite_master WHERE type='table' AND name='premium_schema'").length)initializeOperationalSchema(port);
}
export function initializeOperationalSchema(port){
  return port.transaction(()=>{
    if(port.rows("SELECT name FROM sqlite_master WHERE type='table' AND name='premium_schema'").length){
      const [existing]=port.rows('SELECT version,hash FROM premium_schema WHERE singleton=1');
      if(existing&&existing.version<schema.version)upgradeOperationalSchema(port,existing.version);
      else if(!existing||existing.version!==schema.version||existing.hash!==schema.hash)throw Error('Atualização operacional exige migração validada.');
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
/**
 * Volta os dados da empresa para uma cópia, sem recriar a base. Cada diferença entra como
 * alteração comum, então o Desktop recebe a volta na próxima sincronização.
 */
export function restoreSnapshotOver(port,snapshot,companyId){
  if(!snapshot||snapshot.companyId!==companyId||!(snapshot.version>=52&&snapshot.version<=schema.version))throw Error('Cópia incompatível com esta versão.');
  if(!core.syncMeta(port))throw Error('Esta empresa ainda não tem dados na web.');
  const saved=new Map(snapshot.tables.map(item=>[item.name,item.rows])),order=core.TABLES.filter(name=>tables.includes(name));
  const local=['field_rdo_pendencias','field_rdo_evidencias','field_rdo_links','obra360_locais_seed'].filter(name=>tables.includes(name)&&saved.has(name));
  const plain=row=>JSON.stringify(Object.entries(row).map(([key,value])=>[key,scalar(value)]).sort(([a],[b])=>a<b?-1:1));
  const put=(name,row,allowed)=>{const keys=Object.keys(row).filter(key=>allowed.includes(key));port.run('INSERT INTO '+quote(name)+' ('+keys.map(quote).join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')',...keys.map(key=>isBlob(row[key])?Buffer.from(row[key].$b64,'base64'):scalar(row[key])))};
  return core.withExactCopy(port,()=>{
    const changes=[];
    for(const name of order){
      const meta=core.tableMeta(port,name),now=new Map(port.rows('SELECT * FROM '+quote(name)).map(row=>[core.keyOf(meta,row),row])),then=new Map((saved.get(name)||[]).map(row=>[core.keyOf(meta,row),row]));
      for(const [key,row] of then){const current=now.get(key);if(!current||plain(Object.fromEntries(Object.keys(row).map(column=>[column,current[column]??null])))!==plain(row))changes.push([name,key,false])}
      for(const key of now.keys())if(!then.has(key))changes.push([name,key,true]);
    }
    for(const name of [...local,...[...order].reverse()])port.run('DELETE FROM '+quote(name));
    for(const name of [...order,...[...local].reverse()]){const allowed=columns(port,name);for(const row of saved.get(name)||[])put(name,row,allowed)}
    for(const [name,key,deleted] of changes){
      core.markState(port,name,key,deleted);
      port.run(deleted?'DELETE FROM record_revisions WHERE resource_type=? AND resource_id=?':'UPDATE record_revisions SET revision=revision+1 WHERE resource_type=? AND resource_id=?',name,key);
    }
    core.setInfo(port,{verifiedAt:null,verifiedSeq:null,restoredAt:new Date().toISOString()});
    if(port.rows('PRAGMA foreign_key_check').length)throw Error('A cópia tem vínculos inválidos. Nada foi alterado.');
    return {changed:changes.filter(item=>!item[2]).length,removed:changes.filter(item=>item[2]).length};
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
