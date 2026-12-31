import {authorizeDocument,filePredicate} from './premium-document-access.mjs';
import {ADMISSION_DOCUMENTS} from '../../desktop/electron/services/admission-documents.mjs';
import {validateAdmissionDocuments} from '../../desktop/electron/services/admission-policy.mjs';
import {ConcurrencyService} from '../../lan-server/src/concurrency-service.mjs';
import {PDFDocument} from 'pdf-lib';
import {createHash,randomUUID} from 'node:crypto';
import {LanRepositoryCore} from '../../lan-server/src/repository-core.mjs';
import {assertDocumentWork,saveDocumentWithLinks} from '../../lan-server/src/document-metadata-core.mjs';
import {withDurableRepositoryTransaction,durableRepositoryConnection} from './premium-repository-connection.mjs';
import {stagePremiumFile,premiumFileKeyMatches} from './premium-backup.mjs';
import {PremiumOperationError,assertPremiumPermission,executeIdempotentReceipt,readIdempotentReceipt} from './premium-operation-service.mjs';
const maxFile=25*1024*1024;
const fail=(message,status=400,code='invalid_document')=>{throw new PremiumOperationError(message,status,code)};
const safeName=value=>String(value||'arquivo').replace(/[<>:"/\\|?*\x00-\x1F]/g,'-').replace(/[. ]+$/g,'').slice(0,120)||'arquivo';
const idOf=value=>{if(!/^\d+$/.test(String(value))||!Number.isSafeInteger(Number(value))||Number(value)<1)fail('Identificador inválido');return Number(value)};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function bytes(value){
  if(typeof value!=='string'||!value||value.length>Math.ceil(maxFile/3)*4||!(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)))fail('Arquivo inválido ou superior a 25 MB',413);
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
  if(method==='POST'&&path==='/api/v1/documents/admission-batch'){action='create';kind='admission'}
  else if(method==='POST'&&path==='/api/v1/documents/upload'){action='create';kind='upload'}
  else if(method==='GET'&&path==='/api/v1/documents/pending-files'){action='view';kind='pending'}
  else if(typeof path==='string'){
    const m=path.match(/^\/api\/v1\/files\/(\d+)\/(content|recover)$/),d=path.match(/^\/api\/v1\/documents\/(\d+)$/),s=path.match(/^\/api\/v1\/documents\/(\d+)\/signed$/);
    if(m&&method==='GET'&&m[2]==='content'){action='view';kind='read';id=idOf(m[1])}
    if(m&&method==='POST'&&m[2]==='recover'){action='edit';kind='recover';id=idOf(m[1])}
    if(d&&method==='DELETE'){action='delete';kind='delete';id=idOf(d[1])}
    if(s&&method==='POST'){action='create';kind='signed';id=idOf(s[1])}
  }
  if(!kind)fail('Rota documental não homologada',404);
  const requestId=method==='GET'?null:input.requestId;
  if(method!=='GET'&&(typeof requestId!=='string'||!/^[-_a-zA-Z0-9]{6,128}$/.test(requestId)))fail('Identificador idempotente obrigatório');
  return {method,path,body,query,id,kind,domain:'documents',action,requestId};
}
export function isPremiumDocumentOperation(input){
  const path=input?.path;
  return typeof path==='string'&&(path==='/api/v1/documents/admission-batch'||path==='/api/v1/documents/upload'||path==='/api/v1/documents/pending-files'||/^\/api\/v1\/documents\/\d+\/signed$/.test(path)||/^\/api\/v1\/files\/\d+\/(content|recover)$/.test(path)||(input.method==='DELETE'&&/^\/api\/v1\/documents\/\d+$/.test(path)));
}
export async function executePremiumDocumentOperation(storage,bucket,companyId,input,scope,{allowWrites=false,check}={}){
  const op=parsePremiumDocumentOperation(input);if(check)check();else assertPremiumPermission(op,scope,allowWrites);tenant(storage,companyId);
  const repo=new LanRepositoryCore(durableRepositoryConnection(storage));
  authorizeDocument(repo.connection(),op,scope,fail);
  if(op.kind==='pending')return repo.connection().prepare("SELECT id,nome_original,tamanho,hash FROM arquivos WHERE caminho LIKE 'missing://file/%' AND "+filePredicate(scope,op.action)+" ORDER BY id LIMIT 200").all();
  if(op.kind==='read'){
    return readPremiumFile(repo,bucket,companyId,op);
  }
  const existing=readIdempotentReceipt(repo.connection(),op,scope);
  if(existing.found)return existing.result;
  if(op.kind==='admission'){

    const employeeId=idOf(op.body.funcionario_id),documents=op.body.documents;
    if(!Array.isArray(documents)||documents.length<2||documents.length>7)fail('Lote admissional inválido');
    const keys=documents.map(row=>row?.category),allowed=new Set(ADMISSION_DOCUMENTS.map(row=>row.key));
    if(new Set(keys).size!==keys.length||!keys.includes('dossie_admissao')||keys.some(key=>key!=='dossie_admissao'&&!allowed.has(key)))fail('Categorias admissionais inválidas');
    const employee=repo.get('funcionarios',employeeId);
    if(!employee||employee.deleted_at||!validateAdmissionDocuments(employee,keys.filter(key=>key!=='dossie_admissao')).ok)fail('Cadastro admissional incompleto');
    const staged=[];let total=0;
    for(const document of documents){
      const data=bytes(document.contentBase64);total+=data.length;if(total>maxFile)fail('Dossiê excede limite',413);
      let pdf;try{pdf=await PDFDocument.load(data,{updateMetadata:false})}catch{fail('PDF admissional inválido')}
      if(!pdf.getPageCount()||pdf.getPageCount()>60)fail('PDF admissional fora do limite');
      staged.push({document,metadata:await stagePremiumFile(bucket,companyId,data,hash(Buffer.from(scope.actorId+':'+op.requestId+':'+document.category)))});
    }
    return withDurableRepositoryTransaction(storage,db=>executeIdempotentReceipt(db,op,scope,()=>{
      const current=new LanRepositoryCore(db),latest=current.get('funcionarios',employeeId);
      if(!latest||latest.deleted_at)fail('Funcionário não encontrado',404);
      new ConcurrencyService({db}).assertExpected('funcionarios',employeeId,op.body.expectedRevision,latest);
      return {documents:staged.map(({document,metadata})=>{
        const profile=current.list('empresa_documentos_admissionais',{empresa_id:latest.empresa_id,documento_key:document.category})[0];
        if(profile?.ativo===0)fail('Documento inativo',409);
        const version=Number(db.prepare('SELECT COALESCE(MAX(versao),0)+1 AS version FROM documentos WHERE funcionario_id=? AND categoria=?').get(employeeId,document.category).version);
        const file=current.save('arquivos',{...metadata,nome_original:safeName(document.name),nome_armazenado:randomUUID()+'.pdf',extensao:'.pdf',mime_type:'application/pdf',origem:'gerado_admissional_web'});
        return current.save('documentos',{arquivo_id:file.id,empresa_id:latest.empresa_id,obra_id:latest.obra_atual_id||null,funcionario_id:employeeId,categoria:document.category,titulo:String(document.title||document.category).slice(0,160),status_assinatura:'nao_assinado',versao:version});
      })};
    }));
  }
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
  if(op.kind==='signed'){
    const original=repo.get('documentos',op.id);
    if(!original||original.deleted_at||original.status_assinatura==='assinado'||!original.arquivo_id||!original.funcionario_id)fail('Documento de funcionário inválido para digitalização',409);
    const source=repo.get('arquivos',Number(original.arquivo_id));
    if(!source||source.deleted_at||!premiumFileKeyMatches(companyId,source.hash,source.caminho)||!(await bucket.head(source.caminho)))fail('Arquivo original indisponível',409);
    if(op.body.replace!==undefined&&typeof op.body.replace!=='boolean')fail('Confirmação de nova versão inválida');
    const latest=(current)=>current.connection().prepare("SELECT id,versao FROM documentos WHERE documento_origem_id=? AND status_assinatura='assinado' AND deleted_at IS NULL ORDER BY versao DESC,id DESC LIMIT 1").get(op.id);
    const previous=latest(repo);
    if(previous&&!op.body.replace)return {conflict:true,existingDocumentId:previous.id,version:previous.versao};
    const data=bytes(op.body.contentBase64);
    if(data.subarray(0,5).toString('ascii')!=='%PDF-')fail('Digitalização deve ser um PDF válido');
    let pdf;try{pdf=await PDFDocument.load(data,{updateMetadata:false})}catch{fail('Digitalização PDF inválida ou criptografada')}
    if(pdf.getPageCount()<1||pdf.getPageCount()>12)fail('Digitalização deve conter de 1 a 12 páginas');
    const metadata=await stagePremiumFile(bucket,companyId,data,hash(Buffer.from(scope.actorId+':'+op.requestId)));
    return withDurableRepositoryTransaction(storage,db=>{
      const current=new LanRepositoryCore(db);
      const replay=readIdempotentReceipt(db,op,scope);if(replay.found)return replay.result;
      check?.();
      const originalNow=current.get('documentos',op.id);
      if(!originalNow||originalNow.deleted_at||originalNow.arquivo_id!==original.arquivo_id||originalNow.funcionario_id!==original.funcionario_id)fail('Documento original alterado',409);
      const active=latest(current);
      if(active&&!op.body.replace)return {conflict:true,existingDocumentId:active.id,version:active.versao};
      return executeIdempotentReceipt(db,op,scope,()=>{
        const version=Number(active?.versao||0)+1;
        const savedFile=current.save('arquivos',{...metadata,nome_original:'documento-assinado-v'+version+'.pdf',nome_armazenado:randomUUID()+'.pdf',extensao:'.pdf',mime_type:'application/pdf',origem:'digitalizado_web'});
        const signedDocument=current.save('documentos',{arquivo_id:savedFile.id,empresa_id:originalNow.empresa_id,obra_id:originalNow.obra_id||null,frente_id:originalNow.frente_id||null,funcionario_id:originalNow.funcionario_id,categoria:originalNow.categoria,titulo:originalNow.titulo,status_assinatura:'assinado',documento_origem_id:originalNow.id,versao:version,observacoes:'Versão assinada digitalizada pelo navegador. A imagem não constitui assinatura digital certificada.'});
        return {conflict:false,document:signedDocument,file:savedFile,version};
      });
    });
  }
  if(op.kind==='upload'){
    const doc=op.body.document,file=op.body.file;
    if(!doc||typeof doc!=='object'||Array.isArray(doc)||!file||typeof file!=='object'||doc.id!==undefined||doc.arquivo_id!==undefined)fail('Metadados documentais inválidos');
    assertDocumentWork(repo,doc);
    const data=bytes(file.contentBase64),metadata=await stagePremiumFile(bucket,companyId,data,hash(Buffer.from(scope.actorId+':'+op.requestId)));
    const name=safeName(file.name),extension=(name.match(/\.[a-zA-Z0-9]{1,18}$/)?.[0]||'').toLowerCase();
    return withDurableRepositoryTransaction(storage,db=>executeIdempotentReceipt(db,op,scope,()=>{
      const current=new LanRepositoryCore(db);
      check?.();
      assertDocumentWork(current,doc);
      const savedFile=current.save('arquivos',{...metadata,nome_original:name,nome_armazenado:randomUUID()+extension,extensao:extension||null,mime_type:typeof file.mimeType==='string'?file.mimeType.slice(0,120):null,origem:'importado'});
      const savedDocument=saveDocumentWithLinks(current,savedFile,doc);
      return {file:savedFile,document:savedDocument};
    }));
  }
  const file=repo.get('arquivos',op.id),data=bytes(op.body.contentBase64);
  if(!file||!String(file.caminho).startsWith('missing://file/')||hash(data)!==String(file.hash||'').toLowerCase())fail('Arquivo histórico não corresponde ao checksum',409);
  const metadata=await stagePremiumFile(bucket,companyId,data,hash(Buffer.from(scope.actorId+':'+op.requestId)));
  return withDurableRepositoryTransaction(storage,db=>executeIdempotentReceipt(db,op,scope,()=>{
    check?.();
    authorizeDocument(db,op,scope,fail);
    const current=new LanRepositoryCore(db),latest=current.get('arquivos',op.id);
    if(!latest||!String(latest.caminho).startsWith('missing://file/')||String(latest.hash).toLowerCase()!==metadata.hash)fail('Arquivo histórico mudou',409);
    return current.save('arquivos',{...latest,...metadata,id:op.id});
  }));
}

export async function readPremiumFile(repo,bucket,companyId,op){
    const file=repo.get('arquivos',op.id);
    if(!file||!premiumFileKeyMatches(companyId,file.hash,file.caminho))fail('Arquivo indisponível',404);
    const object=await bucket.get(file.caminho);
    if(!object||object.size!==file.tamanho||object.size>maxFile)fail('Arquivo ausente ou divergente',404);
    const data=Buffer.from(await object.arrayBuffer());
    if(hash(data)!==file.hash)fail('Checksum do arquivo divergente',409);
    return {file,contentBase64:data.toString('base64')};
}
