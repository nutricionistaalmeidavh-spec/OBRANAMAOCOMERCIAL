import {captureOperationalSnapshot,restoreEmptyOperationalSnapshot} from './premium-operational-schema.mjs';
const maxFile=16*1024*1024,maxFiles=40,maxFileTotal=64*1024*1024,maxSnapshot=8*1024*1024;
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
async function verifyFiles(bucket,snapshot){
  const rows=snapshot.tables.find(table=>table.name==='arquivos')?.rows;
  if(!Array.isArray(rows)||rows.length>maxFiles||rows.reduce((sum,row)=>sum+Number(row.tamanho),0)>maxFileTotal)throw Error('Manifesto de arquivos acima do limite do piloto');
  for(const row of rows){
    if(!premiumFileKeyMatches(snapshot.companyId,row.hash,row.caminho)||!Number.isSafeInteger(row.tamanho)||row.tamanho<0||row.tamanho>maxFile)throw Error('Arquivo ainda não vinculado ao armazenamento R2');
    const object=await bucket.get(row.caminho);
    if(!object||object.size!==row.tamanho||await digest(await object.arrayBuffer())!==row.hash)throw Error('Arquivo R2 ausente ou checksum divergente');
  }
}
export async function writePremiumBackup(port,bucket,companyId,stamp=new Date()){
  const snapshot=captureOperationalSnapshot(port,companyId);
  await verifyFiles(bucket,snapshot);
  const data=new TextEncoder().encode(JSON.stringify(snapshot));
  if(data.byteLength>maxSnapshot)throw Error('Snapshot excede limite');
  const sha256=await digest(data),id=stamp.toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomUUID();
  await bucket.put(tenant(companyId)+'backups/'+id+'.json',data,{customMetadata:{companyId,sha256},httpMetadata:{contentType:'application/json'}});
  const key=tenant(companyId)+'backups/'+id+'.json';
  const verified=await bucket.get(key);
  if(!verified||verified.size!==data.byteLength||await digest(await verified.arrayBuffer())!==sha256)throw Error('Backup recém gravado não passou na verificação');
  // Only after the new manifest was read back and verified. File objects are never deleted.
  let retentionPending=false;
  try{await retainPremiumBackups(bucket,companyId,key)}catch{retentionPending=true}
  return {id,sha256,bytes:data.byteLength,schemaVersion:snapshot.version,retentionPending};
}
export async function readVerifiedPremiumBackup(bucket,companyId,id){
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]{20,120}$/.test(id))throw Error('Identificador inválido');
  const object=await bucket.get(tenant(companyId)+'backups/'+id+'.json');
  if(!object||object.size>maxSnapshot||object.customMetadata?.companyId!==companyId)throw Error('Backup ausente ou divergente');
  const data=await object.arrayBuffer();
  if(!validSha(object.customMetadata?.sha256)||await digest(data)!==object.customMetadata.sha256)throw Error('Checksum do backup divergente');
  const snapshot=JSON.parse(new TextDecoder().decode(data));
  if(snapshot.companyId!==companyId)throw Error('Backup de outra empresa');
  await verifyFiles(bucket,snapshot);return snapshot;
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
  if(remove.length)await bucket.delete(remove.map(row=>row.key));
  return remove.length;
}
