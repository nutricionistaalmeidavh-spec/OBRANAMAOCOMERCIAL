import server from '../../../packages/domain-core/tenant-sync-server.cjs';
import core from '../../../packages/domain-core/tenant-sync.cjs';
import {createHash} from 'node:crypto';
import {stagePremiumFile,premiumFileKeyMatches} from './premium-backup.mjs';
export class PremiumSyncError extends Error{constructor(message,status=400,code='sync_error'){super(message);this.status=status;this.code=code}}
const fail=(message,status,code)=>{throw new PremiumSyncError(message,status,code)};
const maxFile=25*1024*1024;
const sha=value=>createHash('sha256').update(value).digest('hex');
// A conferência já bateu uma vez: a carga está completa. O que o Desktop enviar depois segue pela sincronização
// comum, que pergunta em vez de sobrescrever. Restaurar uma cópia ou trocar a base do computador apaga essa marca.
const loadVerified=info=>Number.isSafeInteger(info.verifiedSeq);
/** Estado da sincronização desta empresa; null enquanto nenhum Desktop enviou dados. */
export function premiumSyncInfo(port){
  const meta=core.syncMeta(port);
  if(!meta)return {mode:'desktop'};
  const [schema]=port.rows("SELECT name FROM sqlite_master WHERE type='table' AND name='premium_schema'").length?port.rows('SELECT version FROM premium_schema WHERE singleton=1'):[];
  return {schemaVersion:schema?.version||null,mode:meta.info.mode||'desktop',canOpenEditing:meta.info.mode==='mirror'&&loadVerified(meta.info),edition:meta.info.edition||null,epoch:meta.uid,seq:meta.seq,verifiedAt:meta.info.verifiedAt||null,lastSyncAt:meta.info.lastSyncAt||null};
}
/** Empresa que começa pela web, sem Desktop. Um computador vinculado depois recebe estes dados. */
export function startPremiumWeb(port,edition){
  if(!['empreiteira','construtora'].includes(edition))fail('Escolha construtora ou empreiteira.');
  server.ensureServer(port,crypto.randomUUID());
  const info=core.syncMeta(port).info;
  if(info.client)fail('Os dados desta empresa já vêm do Desktop.',409,'sync_owner');
  if(!info.mode)core.setInfo(port,{mode:'bidirectional',edition,startedOnWeb:true});
  return premiumSyncInfo(port);
}
/** A web pode abrir a edição sem o computador? Falta de conferência continua bloqueando. */
export function assertWebEditingReady(port){
  const info=core.syncMeta(port)?.info||{};
  if(!info.mode)fail('Os dados desta empresa ainda não estão na web.',409,'sync_not_started');
  if(info.mode!=='bidirectional'&&!loadVerified(info))fail('Os dados do computador ainda não foram conferidos por completo com a web. No computador, abra Configurações e use "Conferir os dados".',409,'verify_required');
}
export function openWebEditing(port){
  assertWebEditingReady(port);
  core.setInfo(port,{mode:'bidirectional'});
  return premiumSyncInfo(port);
}
const assertOwner=(port,client)=>{
  const info=core.syncMeta(port)?.info||{};
  // Um único Desktop sincroniza a empresa: dois computadores com bases diferentes misturariam os dados.
  if(info.client&&info.client!==client)fail('Outro computador já sincroniza esta empresa. Conclua ou desligue a sincronização nele antes.',409,'sync_owner');
};
export async function executePremiumSync(port,bucket,companyId,input){
  if(!input||typeof input!=='object'||typeof input.op!=='string')fail('Operação inválida.');
  const client=String(input.client||'');
  if(!/^[A-Za-z0-9_-]{8,80}$/.test(client))fail('Identidade do Desktop inválida.');
  if(input.op==='hello'){
    server.ensureServer(port,crypto.randomUUID());
    if(input.replaces){
      const info=core.syncMeta(port).info;
      // Base restaurada de backup: o mesmo computador troca de identidade, informando a anterior.
      if(info.client===String(input.replaces))core.setInfo(port,{client:null,verifiedAt:null,verifiedSeq:null});
    }
    assertOwner(port,client);
    return premiumSyncInfo(port);
  }
  if(!core.syncMeta(port))fail('Sincronização ainda não iniciada.',409,'sync_not_started');
  assertOwner(port,client);
  if(input.op==='start'){
    if(!['empreiteira','construtora'].includes(input.edition))fail('Edição inválida.');
    const info=core.syncMeta(port).info;
    core.setInfo(port,{client,edition:input.edition,mode:info.mode||'mirror'});
    return premiumSyncInfo(port);
  }
  if(!core.syncMeta(port).info.client)fail('Sincronização ainda não iniciada.',409,'sync_not_started');
  if(input.op==='file-put'){
    const name=String(input.localKey||''),raw=input.contentBase64;
    if(!name||name.length>40||typeof raw!=='string'||raw.length>Math.ceil(maxFile/3)*4)fail('Arquivo inválido.');
    const bytes=Buffer.from(raw,'base64');
    if(bytes.toString('base64')!==raw||sha(bytes)!==input.sha256)fail('Arquivo corrompido no envio.',409);
    return stagePremiumFile(bucket,companyId,new Uint8Array(bytes),sha(client+':'+name));
  }
  if(input.op==='file-get'){
    const [row]=port.rows('SELECT caminho,hash,tamanho FROM arquivos WHERE id=?',Number(input.key));
    if(!row||!premiumFileKeyMatches(companyId,row.hash,row.caminho))fail('Arquivo indisponível na web.',404,'file_missing');
    const object=await bucket.get(row.caminho);
    if(!object||object.size!==row.tamanho||object.size>maxFile)fail('Arquivo ausente na web.',404,'file_missing');
    const bytes=Buffer.from(await object.arrayBuffer());
    if(sha(bytes)!==row.hash)fail('Arquivo corrompido na web.',409);
    return {sha256:row.hash,contentBase64:bytes.toString('base64')};
  }
  if(input.op==='push'){
    const files=(Array.isArray(input.changes)?input.changes:[]).filter(change=>change?.table==='arquivos'&&change.op==='upsert');
    for(const change of files){
      const key=String(change.row?.caminho||'');
      if(key.startsWith('missing://file/'))continue;
      if(!premiumFileKeyMatches(companyId,change.row?.hash,key)||!(await bucket.head(key)))fail('Envie o arquivo antes do cadastro dele.',409,'file_required');
    }
    const result=server.applyPush(port,{client,changes:input.changes,since:Number.isSafeInteger(input.since)&&input.since>=0?input.since:0});
    core.setInfo(port,{lastSyncAt:new Date().toISOString(),verifiedAt:null});
    return result;
  }
  if(input.op==='pull')return server.pull(port,{since:Number(input.since),limit:input.limit});
  if(input.op==='columns')return server.columnValues(port,input);
  if(input.op==='manifest')return server.manifest(port,input);
  if(input.op==='verified'){
    // O Desktop conferiu registro a registro. Uma mudança posterior invalida a conferência.
    if(Number(input.seq)!==core.syncMeta(port).seq)fail('Os dados mudaram durante a conferência. Confira novamente.',409,'verify_stale');
    core.setInfo(port,{verifiedAt:new Date().toISOString(),verifiedSeq:Number(input.seq)});
    return premiumSyncInfo(port);
  }
  if(input.op==='mode'){
    const info=core.syncMeta(port).info;
    if(!['mirror','bidirectional'].includes(input.mode))fail('Modo inválido.');
    // Já aberta pela web: o computador só acompanha.
    if(input.mode==='bidirectional'&&info.mode!=='bidirectional'&&(!info.verifiedAt||info.verifiedSeq!==core.syncMeta(port).seq))fail('Faça a conferência dos dados antes de liberar a edição na web.',409,'verify_required');
    core.setInfo(port,{mode:input.mode});
    return premiumSyncInfo(port);
  }
  fail('Operação desconhecida.',404);
}
