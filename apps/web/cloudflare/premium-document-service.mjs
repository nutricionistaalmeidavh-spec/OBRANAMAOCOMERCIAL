import {createHash,randomUUID} from 'node:crypto';
import {LanRepositoryCore} from '../../lan-server/src/repository-core.mjs';
import {assertDocumentWork,saveDocumentWithLinks} from '../../lan-server/src/document-metadata-core.mjs';
import {withDurableRepositoryTransaction,durableRepositoryConnection} from './premium-repository-connection.mjs';
import {stagePremiumFile} from './premium-backup.mjs';
import {PremiumOperationError,assertPremiumPermission,executeIdempotentReceipt,readIdempotentReceipt} from './premium-operation-service.mjs';
const maxFile=4*1024*1024;
const fail=(message,status=400,code='invalid_document')=>{throw new PremiumOperationError(message,status,code)};
const safeName=value=>String(value||'arquivo').replace(/[<>:"/\\|?*\x00-\x1F]/g,'-').replace(/[. ]+$/g,'').slice(0,120)||'arquivo';
const idOf=value=>{if(!/^\d+$/.test(String(value))||!Number.isSafeInteger(Number(value))||Number(value)<1)fail('Identificador inválido');return Number(value)};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const prefix=id=>{if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id))fail('Empresa inválida');return 'premium/'+id+'/files/'};
function bytes(value){
  if(typeof value!=='string'||!value||value.length>Math.ceil(maxFile/3)*4||!(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)))fail('Arquivo inválido ou superior a 4 MiB',413);
  const data=Buffer.from(value,'base64');if(!data.length||data.length>maxFile||data.toString('base64')!==value)fail('Conteúdo base64 inválido');return data;
}
function tenant(storage,companyId){
  const [row]=storage.sql.exec('SELECT company_id FROM premium_tenant WHERE singleton=1').toArray();
  if(row?.company_id!==companyId)fail('Empresa divergente',403,'tenant_mismatch');
}
export function parsePremiumDocumentOperation(input){
  const method=input?.method,path=input?.path,body=input?.body??{},query=input?.query??{};
  if(!body||typeof body!=='object'||Array.isArray(body)||!query||typeof query!=='object'||Array.isArray(query))fail('Corpo documental inválido');
  let action,id=null,kind;
  if(method==='POST'&&path==='/api/v1/documents/upload'){action='create';kind='upload'}
  else if(method==='GET'&&path==='/api/v1/documents/pending-files'){action='view';kind='pending'}
  else if(typeof path==='string'){
    const m=path.match(/^\/api\/v1\/files\/(\d+)\/(content|recover)$/),d=path.match(/^\/api\/v1\/documents\/(\d+)$/);
    if(m&&method==='GET'&&m[2]==='content'){action='view';kind='read';id=idOf(m[1])}
    if(m&&method==='POST'&&m[2]==='recover'){action='edit';kind='recover';id=idOf(m[1])}
    if(d&&method==='DELETE'){action='delete';kind='delete';id=idOf(d[1])}
  }
  if(!kind)fail('Rota documental não homologada',404);
  const requestId=method==='GET'?null:input.requestId;
  if(method!=='GET'&&(typeof requestId!=='string'||!/^[-_a-zA-Z0-9]{6,128}$/.test(requestId)))fail('Identificador idempotente obrigatório');
  return {method,path,body,query,id,kind,domain:'documents',action,requestId};
}
export function isPremiumDocumentOperation(input){
  const path=input?.path;
  return typeof path==='string'&&(path==='/api/v1/documents/upload'||path==='/api/v1/documents/pending-files'||/^\/api\/v1\/files\/\d+\/(content|recover)$/.test(path)||(input.method==='DELETE'&&/^\/api\/v1\/documents\/\d+$/.test(path)));
}
export async function executePremiumDocumentOperation(storage,bucket,companyId,input,scope,{allowWrites=false}={}){
  const op=parsePremiumDocumentOperation(input);assertPremiumPermission(op,scope,allowWrites);tenant(storage,companyId);
  const repo=new LanRepositoryCore(durableRepositoryConnection(storage));
  if(op.kind==='pending')return repo.connection().prepare("SELECT id,nome_original,tamanho,hash FROM arquivos WHERE caminho LIKE 'missing://file/%' ORDER BY id LIMIT 200").all();
  if(op.kind==='read'){
    const file=repo.get('arquivos',op.id);
    if(!file||!String(file.caminho||'').startsWith(prefix(companyId))||file.caminho!==prefix(companyId)+file.hash)fail('Arquivo indisponível',404);
    const object=await bucket.get(file.caminho);
    if(!object||object.size!==file.tamanho||object.size>maxFile)fail('Arquivo ausente ou divergente',404);
    const data=Buffer.from(await object.arrayBuffer());
    if(hash(data)!==file.hash)fail('Checksum do arquivo divergente',409);
    return {file,contentBase64:data.toString('base64')};
  }
  const existing=readIdempotentReceipt(repo.connection(),op,scope);
  if(existing.found)return existing.result;
  if(op.kind==='delete'){
    // Immutable R2 bytes remain available to existing verified backups. No
    // physical deletion until the retention/reference collector is implemented.
    return withDurableRepositoryTransaction(storage,db=>executeIdempotentReceipt(db,op,scope,()=>{
      const current=new LanRepositoryCore(db),document=current.get('documentos',op.id);
      if(!document||document.deleted_at)return {ok:true,physicalRetained:true};
      for(const table of ['rdo_anexos','medicao_anexos','contrato_anexos','pedido_compra_anexos'])db.prepare('DELETE FROM '+table+' WHERE documento_id=?').run(op.id);
      current.remove('documentos',op.id);return {ok:true,physicalRetained:true};
    }));
  }
  if(op.kind==='upload'){
    const doc=op.body.document,file=op.body.file;
    if(!doc||typeof doc!=='object'||Array.isArray(doc)||!file||typeof file!=='object'||doc.id!==undefined||doc.arquivo_id!==undefined)fail('Metadados documentais inválidos');
    assertDocumentWork(repo,doc);
    const data=bytes(file.contentBase64),metadata=await stagePremiumFile(bucket,companyId,data);
    const name=safeName(file.name),extension=(name.match(/\.[a-zA-Z0-9]{1,18}$/)?.[0]||'').toLowerCase();
    return withDurableRepositoryTransaction(storage,db=>executeIdempotentReceipt(db,op,scope,()=>{
      const current=new LanRepositoryCore(db);
      assertDocumentWork(current,doc);
      const savedFile=current.save('arquivos',{...metadata,nome_original:name,nome_armazenado:randomUUID()+extension,extensao:extension||null,mime_type:typeof file.mimeType==='string'?file.mimeType.slice(0,120):null,origem:'importado'});
      const savedDocument=saveDocumentWithLinks(current,savedFile,doc);
      return {file:savedFile,document:savedDocument};
    }));
  }
  const file=repo.get('arquivos',op.id),data=bytes(op.body.contentBase64);
  if(!file||!String(file.caminho).startsWith('missing://file/')||hash(data)!==String(file.hash||'').toLowerCase())fail('Arquivo histórico não corresponde ao checksum',409);
  const metadata=await stagePremiumFile(bucket,companyId,data);
  return withDurableRepositoryTransaction(storage,db=>executeIdempotentReceipt(db,op,scope,()=>{
    const current=new LanRepositoryCore(db),latest=current.get('arquivos',op.id);
    if(!latest||!String(latest.caminho).startsWith('missing://file/')||String(latest.hash).toLowerCase()!==metadata.hash)fail('Arquivo histórico mudou',409);
    return current.save('arquivos',{...latest,...metadata,id:op.id});
  }));
}
