import {captureOperationalSnapshot,restoreEmptyOperationalSnapshot,restoreSnapshotOver} from './premium-operational-schema.mjs';
// 25 MiB por arquivo é o limite que o Desktop já aplica. R2 não limita quantidade nem total.
const maxFile=25*1024*1024,maxManifest=4*1024*1024,partBytes=4*1024*1024,maxParts=64;
const retainedBackups=30;
const tenant=id=>{if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id))throw Error('Empresa inválida');return 'premium/'+id+'/'};
const validSha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const digest=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
const fileKey=(companyId,hash)=>tenant(companyId)+'files/'+hash;
// A legacy content-addressed key remains valid; each new file record can
// have its own immutable identity to respect UNIQUE(arquivos.caminho).
export function premiumFileKeyMatches(companyId,sha,key){
  if(!validSha(sha)||typeof key!=='string')return false;
  const base=fileKey(companyId,sha);
  return key===base||(key.startsWith(base+'/')&&/^[a-f0-9]{64}$/.test(key.slice(base.length+1)));
}
export async function stagePremiumFile(bucket,companyId,bytes,objectId){
  if(!(bytes instanceof Uint8Array)||bytes.byteLength>maxFile)throw Error('Arquivo inválido ou limite excedido');
  if(objectId!==undefined&&!validSha(objectId))throw Error('Identificador de arquivo inválido');
  const hash=await digest(bytes),key=fileKey(companyId,hash)+(objectId===undefined?'':'/'+objectId);
  await bucket.put(key,bytes,{customMetadata:{companyId,sha256:hash}});
  // The business transaction must persist these exact metadata values. Uncommitted objects are harmless orphans.
  return {caminho:key,hash,tamanho:bytes.byteLength};
}
// O conteúdo foi conferido na gravação e nunca é sobrescrito: o inventário basta
// para a cópia diária, sem baixar todos os arquivos da empresa todo dia.
async function fileInventory(bucket,companyId){
  const found=new Map();let cursor;
  do{
    const page=await bucket.list({prefix:tenant(companyId)+'files/',include:['customMetadata'],limit:1000,cursor});
    for(const object of page.objects)found.set(object.key,object);
    cursor=page.truncated?page.cursor:undefined;
  }while(cursor);
  return found;
}
async function verifyFiles(bucket,snapshot){
  const rows=snapshot.tables.find(table=>table.name==='arquivos')?.rows;
  if(!Array.isArray(rows))throw Error('Manifesto de arquivos ausente');
  const pending=rows.filter(row=>!String(row.caminho).startsWith('missing://file/'));
  if(!pending.length)return;
  const inventory=await fileInventory(bucket,snapshot.companyId);
  for(const row of pending){
    if(!premiumFileKeyMatches(snapshot.companyId,row.hash,row.caminho)||!Number.isSafeInteger(row.tamanho)||row.tamanho<0||row.tamanho>maxFile)throw Error('Arquivo ainda não vinculado ao armazenamento R2');
    const object=inventory.get(row.caminho);
    if(!object||object.size!==row.tamanho||object.customMetadata?.sha256!==row.hash)throw Error('Arquivo R2 ausente ou checksum divergente');
  }
}
const partKey=(companyId,id,index)=>tenant(companyId)+'backup-parts/'+id+'/'+String(index).padStart(3,'0')+'.json';
/** Divide as linhas em blocos de ~4 MiB; cada bloco é [[tabela, linhas], ...]. */
function splitSnapshot(snapshot){
  const texts=[];let current=[],size=0;
  const flush=()=>{if(current.length){texts.push('['+current.map(([name,rows])=>'['+JSON.stringify(name)+',['+rows.join(',')+']]').join(',')+']');current=[];size=0}};
  for(const {name,rows} of snapshot.tables)for(const row of rows){
    const text=JSON.stringify(row);
    if(size&&size+text.length>partBytes)flush();
    if(!current.length||current.at(-1)[0]!==name)current.push([name,[]]);
    current.at(-1)[1].push(text);size+=text.length;
  }
  flush();
  if(texts.length>maxParts)throw Error('Cópia de segurança com partes demais');
  return texts;
}
async function putVerified(bucket,key,data,companyId,sha256){
  await bucket.put(key,data,{customMetadata:{companyId,sha256},httpMetadata:{contentType:'application/json'}});
  const verified=await bucket.get(key);
  if(!verified||verified.size!==data.byteLength||await digest(await verified.arrayBuffer())!==sha256)throw Error('Backup recém gravado não passou na verificação');
}
export async function writePremiumBackup(port,bucket,companyId,stamp=new Date()){
  const snapshot=captureOperationalSnapshot(port,companyId);
  await verifyFiles(bucket,snapshot);
  const id=stamp.toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomUUID();
  const parts=[];let bytes=0;
  for(const [index,text] of splitSnapshot(snapshot).entries()){
    const data=new TextEncoder().encode(text),sha256=await digest(data),key=partKey(companyId,id,index);
    await putVerified(bucket,key,data,companyId,sha256);
    parts.push({key,sha256,bytes:data.byteLength});bytes+=data.byteLength;
  }
  const {tables,...header}=snapshot;
  const manifest=new TextEncoder().encode(JSON.stringify({...header,format:2,tableNames:tables.map(table=>table.name),parts}));
  const sha256=await digest(manifest),key=tenant(companyId)+'backups/'+id+'.json';
  await putVerified(bucket,key,manifest,companyId,sha256);
  // Only after the new manifest was read back and verified. File objects are never deleted.
  let retentionPending=false;
  try{await retainPremiumBackups(bucket,companyId,key)}catch{retentionPending=true}
  return {id,sha256,bytes:bytes+manifest.byteLength,parts:parts.length,schemaVersion:snapshot.version,retentionPending};
}
export async function readVerifiedPremiumBackup(bucket,companyId,id){
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]{20,120}$/.test(id))throw Error('Identificador inválido');
  const object=await bucket.get(tenant(companyId)+'backups/'+id+'.json');
  if(!object||object.size>maxManifest*2||object.customMetadata?.companyId!==companyId)throw Error('Backup ausente ou divergente');
  const data=await object.arrayBuffer();
  if(!validSha(object.customMetadata?.sha256)||await digest(data)!==object.customMetadata.sha256)throw Error('Checksum do backup divergente');
  let snapshot=JSON.parse(new TextDecoder().decode(data));
  if(snapshot.companyId!==companyId)throw Error('Backup de outra empresa');
  if(snapshot.format===2){
    const {parts,tableNames,...header}=snapshot,rows=new Map(tableNames.map(name=>[name,[]]));
    if(!Array.isArray(parts)||parts.length>maxParts)throw Error('Partes do backup inválidas');
    for(const [index,part] of parts.entries()){
      if(part.key!==partKey(companyId,id,index)||!validSha(part.sha256))throw Error('Parte do backup divergente');
      const stored=await bucket.get(part.key),bytes=stored&&await stored.arrayBuffer();
      if(!bytes||bytes.byteLength!==part.bytes||await digest(bytes)!==part.sha256)throw Error('Parte do backup ausente ou corrompida');
      for(const [name,items] of JSON.parse(new TextDecoder().decode(bytes))){if(!rows.has(name))throw Error('Tabela desconhecida no backup');for(const item of items)rows.get(name).push(item)}
    }
    snapshot={...header,format:1,tables:tableNames.map(name=>({name,rows:rows.get(name)}))};
  }
  await verifyFiles(bucket,snapshot);return snapshot;
}
/** Cópias disponíveis, da mais nova para a mais antiga. */
export async function listPremiumBackups(bucket,companyId){
  const prefix=tenant(companyId)+'backups/',page=await bucket.list({prefix,limit:100});
  return page.objects.map(object=>object.key.slice(prefix.length,-5)).map(id=>{const m=/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z-/.exec(id);return m?{id,createdAt:`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`}:null}).filter(Boolean).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
}
export async function restorePremiumBackupOver(port,bucket,companyId,id){
  const snapshot=await readVerifiedPremiumBackup(bucket,companyId,id);
  // A situação atual também vira uma cópia: a restauração pode ser desfeita.
  const before=port.rows('SELECT seq FROM tenant_sync_meta WHERE singleton=1')[0]?.seq,safety=await writePremiumBackup(port,bucket,companyId);
  if(port.rows('SELECT seq FROM tenant_sync_meta WHERE singleton=1')[0]?.seq!==before)throw Error('Os dados mudaram durante a cópia de segurança. Tente de novo.');
  return {...restoreSnapshotOver(port,snapshot,companyId),safetyBackupId:safety.id};
}
export async function restorePremiumBackupToEmpty(port,bucket,companyId,id){
  return restoreEmptyOperationalSnapshot(port,await readVerifiedPremiumBackup(bucket,companyId,id),companyId);
}

export async function retainPremiumBackups(bucket,companyId,newKey){
  const prefix=tenant(companyId)+'backups/';
  if(!newKey.startsWith(prefix))throw Error('Backup de outro escopo');
  const inventory=await bucket.list({prefix,include:['customMetadata'],limit:100});
  if(inventory.truncated)throw Error('Inventário de retenção incompleto');
  const entries=inventory.objects;
  if(!entries.some(row=>row.key===newKey))throw Error('Backup novo ausente do inventário');
  if(entries.length<=retainedBackups)return 0;
  // Do not touch unknown or non-owned objects, even under the backup prefix.
  if(entries.some(row=>!row.key.startsWith(prefix)||!/^[A-Za-z0-9_-]{20,120}\.json$/.test(row.key.slice(prefix.length))||row.customMetadata?.companyId!==companyId||!validSha(row.customMetadata?.sha256)))throw Error('Inventário contém objetos não reconhecidos');
  const older=entries.filter(row=>row.key!==newKey).sort((a,b)=>a.key.localeCompare(b.key));
  const remove=older.slice(0,entries.length-retainedBackups);
  for(const row of remove){
    const id=row.key.slice(prefix.length,-5),stored=await bucket.list({prefix:tenant(companyId)+'backup-parts/'+id+'/',limit:maxParts});
    // Manifesto primeiro: uma interrupção deixa partes órfãs, nunca um backup listado sem partes.
    await bucket.delete([row.key]);
    if(stored.objects.length)await bucket.delete(stored.objects.map(part=>part.key));
  }
  return remove.length;
}
