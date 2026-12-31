import {expect,it} from 'vitest';
import {executePremiumDocumentOperation} from './premium-document-service.mjs';
import {executePremiumOperation} from './premium-operation-service.mjs';

function fixture(){
  const {DatabaseSync}=(process as any).getBuiltinModule('node:sqlite');
  const db=new DatabaseSync(':memory:');
  db.exec("CREATE TABLE record_revisions(resource_type,resource_id,revision,updated_at,PRIMARY KEY(resource_type,resource_id))");
  db.exec(`CREATE TABLE premium_tenant(singleton,company_id);
    INSERT INTO premium_tenant VALUES(1,'empresa-a');
    CREATE TABLE arquivos(id INTEGER PRIMARY KEY,nome_original,tamanho,hash,caminho);
    CREATE TABLE documentos(id INTEGER PRIMARY KEY,arquivo_id,funcionario_id,categoria,created_at,deleted_at);
    CREATE TABLE documentos_editaveis(id INTEGER PRIMARY KEY,documento_id);
    INSERT INTO documentos VALUES(1,1,NULL,'obra',1,NULL),(2,2,15,'obra',2,NULL),(3,3,NULL,'ficha_registro',3,NULL),(4,2,NULL,'RH',4,NULL),(5,1,NULL,'obra',5,NULL);
    INSERT INTO documentos_editaveis VALUES(1,1),(2,2);
    INSERT INTO arquivos VALUES(1,'obra',1,'a','missing://file/a'),(2,'equipe',1,'b','missing://file/b'),(3,'ficha',1,'c','missing://file/c'),(4,'antigo',1,'d','missing://file/d');`);
  const storage={sql:{exec:(sql:string,...args:any[])=>({toArray:()=>db.prepare(sql).all(...args)})},transactionSync:(fn:any)=>fn()};
  const scope={role:'admin',companyAdmin:true,actorId:'web:qa',permissions:{documents:['view','create','edit','delete'],rh:[] as string[]}};
  const crud=(path:string,query={},method='GET',body={})=>executePremiumOperation(storage,{method,path:'/api/v1/'+path,query,body,requestId:'teste-01'},scope,{allowWrites:true});
  const file=(path:string,method='GET',body={},actor=scope,company='empresa-a')=>executePremiumDocumentOperation(storage,{},company,{method,path:'/api/v1/'+path,body,requestId:'teste-02'},actor,{allowWrites:true});
  return {crud,file,scope,db};
}
it('consulta documentos, arquivos e conteúdo editável antes de paginar',()=>{
  const {crud,db,scope}=fixture();
  expect(crud('documentos',{offset:1,limit:1})).toMatchObject([{id:1}]);
  expect(crud('documentos',{funcionario_id:15})).toEqual([]);
  expect(crud('documentos_editaveis')).toMatchObject([{id:1}]);
  for(const path of ['documentos/2','documentos/3','documentos/4','arquivos/2','arquivos/4','documentos_editaveis/2'])expect(()=>crud(path)).toThrow(/não encontrado/);
  for(const table of ['empresa_documentos_admissionais','modelos_documento_rh'])expect(()=>crud(table)).toThrow(/autorizado/);
  scope.permissions.rh=['view'];
  expect(crud('documentos')).toHaveLength(5);
  expect(crud('arquivos')).toHaveLength(3);
  db.close();
});
it('autoriza por ação e por empresa, inclusive antes do recibo',async()=>{
  const {file,scope,db,crud}=fixture();
  db.exec("INSERT INTO documentos VALUES(6,2,NULL,'obra',6,NULL)");
  expect(await file('documents/pending-files')).toMatchObject([{id:1}]);
  expect(await file('documents/pending-files','GET',{},Object.assign({},scope,{principal:true}))).toHaveLength(4);
  await expect(file('documents/pending-files','GET',{},scope,'empresa-b')).rejects.toMatchObject({status:403});
  await expect(file('files/2/content')).rejects.toMatchObject({status:404});
  scope.permissions.rh=['view'];
  expect(await file('documents/pending-files')).toHaveLength(3);
  await expect(file('files/4/content')).rejects.toMatchObject({status:404});
  await expect(file('files/2/recover','POST')).rejects.toMatchObject({status:404});
  await expect(file('documents/2','DELETE')).rejects.toMatchObject({status:404});
  for(const path of ['documents/2/signed','documents/admission-batch'])await expect(file(path,'POST')).rejects.toMatchObject({status:403});
  for(const document of [{funcionario_id:15},{categoria:'ficha_epi'},{categoria:'RH'}])await expect(file('documents/upload','POST',{document})).rejects.toMatchObject({status:403});
  expect(()=>crud('documentos_editaveis/1',{},'PUT',{expectedRevision:1,data:{documento_id:2}})).toThrow(/não encontrado/);
  db.close();
});
it.each(['recibo_beneficios','recibo','recibos'])('trata %s como documento de RH mesmo sem funcionário',categoria=>{
  const {db,crud,scope}=fixture();
  db.prepare('INSERT INTO documentos VALUES(6,1,NULL,?,6,NULL)').run(categoria);
  expect(crud('documentos',{categoria})).toEqual([]);
  expect(()=>crud('documentos/6')).toThrow(/não encontrado/);
  expect(()=>crud('arquivos/1')).toThrow(/não encontrado/);
  scope.permissions.rh=['view'];
  expect(crud('documentos/6')).toMatchObject({categoria});
  db.close();
});
