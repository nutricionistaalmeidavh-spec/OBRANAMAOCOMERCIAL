import {captureOperationalSnapshot,restoreEmptyOperationalSnapshot} from './premium-operational-schema.mjs';
const maxFile=12*1024*1024,maxFiles=24,maxFileTotal=24*1024*1024,maxSnapshot=2*1024*1024;
const tenant=id=>{if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id))throw Error('Empresa inválida');return 'premium/'+id+'/'};
const validSha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const digest=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
const fileKey=(companyId,hash)=>tenant(companyId)+'files/'+hash;
export async function stagePremiumFile(bucket,companyId,bytes){
  if(!(bytes instanceof Uint8Array)||bytes.byteLength>maxFile)throw Error('Arquivo inválido ou limite excedido');
  const hash=await digest(bytes),key=fileKey(companyId,hash);
  await bucket.put(key,bytes,{customMetadata:{companyId,sha256:hash}});
  // The business transaction must persist these exact metadata values. Uncommitted objects are harmless orphans.
  return {caminho:key,hash,tamanho:bytes.byteLength};
}
async function verifyFiles(bucket,snapshot){
  const rows=snapshot.tables.find(table=>table.name==='arquivos')?.rows;
  if(!Array.isArray(rows)||rows.length>maxFiles||rows.reduce((sum,row)=>sum+Number(row.tamanho),0)>maxFileTotal)throw Error('Manifesto de arquivos acima do limite do piloto');
  for(const row of rows){
    if(!validSha(row.hash)||row.caminho!==fileKey(snapshot.companyId,row.hash)||!Number.isSafeInteger(row.tamanho)||row.tamanho<0||row.tamanho>maxFile)throw Error('Arquivo ainda não vinculado ao armazenamento R2');
    const object=await bucket.get(row.caminho);
    if(!object||object.size!==row.tamanho||await digest(await object.arrayBuffer())!==row.hash)throw Error('Arquivo R2 ausente ou checksum divergente');
  }
}
export async function writePremiumBackup(port,bucket,companyId,stamp=new Date()){
  const inventory=await bucket.list({prefix:tenant(companyId)+'backups/',limit:31});
  if(inventory.truncated||inventory.objects.length>=30)throw Error('Limite de 30 backups do piloto atingido; retenção exige decisão administrativa.');
  const snapshot=captureOperationalSnapshot(port,companyId);
  await verifyFiles(bucket,snapshot);
  const data=new TextEncoder().encode(JSON.stringify(snapshot));
  if(data.byteLength>maxSnapshot)throw Error('Snapshot excede limite');
  const sha256=await digest(data),id=stamp.toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomUUID();
  await bucket.put(tenant(companyId)+'backups/'+id+'.json',data,{customMetadata:{companyId,sha256},httpMetadata:{contentType:'application/json'}});
  return {id,sha256,bytes:data.byteLength,schemaVersion:snapshot.version};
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
