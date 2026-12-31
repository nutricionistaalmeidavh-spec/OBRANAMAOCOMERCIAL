import {ADMISSION_DOCUMENTS} from '../../desktop/electron/services/admission-documents.mjs';

const categories=[...ADMISSION_DOCUMENTS.map(item=>item.key),'dossie_admissao','admissao','admissão','admissional','rh','funcionario','funcionário','documento_funcionario','rg','cpf','cnh','foto 3x4','comprovante de residência','esocial','nr06','nr12','nr18','nr35','holerite','recibo_beneficios','recibo','recibos','folha','folha_ponto','folha_pagamento','ponto','contracheque','atestado','aso','recursos humanos'];
const keys=categories.map(key=>"'"+key.replaceAll("'","''")+"'").join(',');
const sensitive=(employee,category)=>{
  const value='lower(trim(coalesce('+category+",'')))";
  return '('+employee+' IS NOT NULL OR '+value+' IN ('+keys+') OR '+value+" GLOB 'rh[_ -]*' OR "+value+" LIKE '%admiss%' OR "+value+" GLOB '*[_ -]rh')";
};
export const protectedRow=sensitive('d.funcionario_id','d.categoria');
const hrTables=new Set(['empresa_documentos_admissionais','modelos_documento_rh']);
const linked=new Set(['documentos_editaveis','medicao_anexos','contrato_anexos','pedido_compra_anexos','rdo_anexos']);
const hasRh=(scope,action)=>scope.principal===true||scope.permissions?.rh?.includes(action)===true;

export function filePredicate(scope,action){
  if(scope.principal===true)return '1';
  const link='FROM documentos d WHERE d.arquivo_id=arquivos.id';
  return 'EXISTS (SELECT 1 '+link+' AND d.deleted_at IS NULL)'+
    (hasRh(scope,action)?'':' AND NOT EXISTS (SELECT 1 '+link+' AND '+protectedRow+')');
}

export function authorizeDocument(db,op,scope,fail){
  if(scope.principal===true)return;
  const rh=hasRh(scope,op.action);
  const missing=()=>fail('Registro não encontrado',404);
  const denied=()=>fail('Acesso não autorizado',403,'forbidden');
  if(['read','recover'].includes(op.kind)){
    if(!db.prepare('SELECT 1 FROM arquivos WHERE id=? AND '+filePredicate(scope,op.action)).get(op.id))missing();
  }
  if(hrTables.has(op.table)||op.kind==='admission'||op.kind==='signed'){
    if(!rh)denied();
  }
  if(op.service?.attach&&!scope.permissions?.documents?.includes('edit'))denied();
  if(rh)return;
  const visible=id=>db.prepare('SELECT 1 FROM documentos d WHERE id=? AND NOT '+protectedRow).get(id);
  if(op.service?.attach&&!visible(op.body.documento_id??null))missing();
  if(op.kind==='delete'&&!visible(op.id))missing();
  if(op.kind==='upload'){
    const doc=op.body.document;
    if(doc&&db.prepare('SELECT 1 FROM (SELECT ? AS employee, ? AS category) WHERE '+sensitive('employee','category')).get(doc.funcionario_id??null,doc.categoria??null))denied();
    if(doc?.documento_origem_id!=null&&!visible(doc.documento_origem_id))missing();
  }
  if(op.table==='documentos_editaveis'&&op.method!=='GET'){
    if(op.id&&!visible(db.prepare('SELECT documento_id FROM documentos_editaveis WHERE id=?').get(op.id)?.documento_id??null))missing();
    const data=op.method==='POST'?op.body:op.body.data;
    if((op.method==='POST'||data&&'documento_id' in data)&&!visible(data.documento_id??null))missing();
  }
}

// Only parsed CRUD filters (validated against TABLE_FIELDS) reach this query.
export function scopedDocumentRows(db,op,scope){
  if(scope.principal===true)return null;
  const table=op.table,rh=hasRh(scope,'view');
  let predicate;
  if(table==='arquivos')predicate=filePredicate(scope,'view');
  else if(!rh&&table==='documentos')predicate='deleted_at IS NULL AND NOT '+protectedRow;
  else if(!rh&&linked.has(table))predicate='EXISTS (SELECT 1 FROM documentos d WHERE d.id='+table+'.documento_id AND d.deleted_at IS NULL AND NOT '+protectedRow+')';
  else return null;
  const filters=op.id===null?op.filters:{id:op.id};
  const conditions=Object.keys(filters).map(key=>' AND '+key+'=?').join('');
  const order=table==='documentos'?'created_at DESC,id DESC':'id DESC';
  return db.prepare('SELECT * FROM '+table+(table==='documentos'?' d':'')+' WHERE '+predicate+conditions+' ORDER BY '+order+' LIMIT ? OFFSET ?')
    .all(...Object.values(filters),op.options.limit,op.options.offset);
}
