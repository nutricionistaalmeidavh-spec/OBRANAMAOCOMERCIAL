import {projection} from './premium-money.mjs';
import {LanRepositoryCore} from '../../lan-server/src/repository-core.mjs';
import {domainForTable} from '../../lan-server/src/business-permissions.mjs';
import {operationClass,validScope} from './premium-work-scope.mjs';
import {durableRepositoryConnection} from './premium-repository-connection.mjs';
import {executeService,parsePremiumOperation,PremiumOperationError} from './premium-operation-service.mjs';
import {isPremiumDocumentOperation,parsePremiumDocumentOperation,readPremiumFile} from './premium-document-service.mjs';
import {protectedRow} from './premium-document-access.mjs';

const deny=()=>{throw new PremiumOperationError('Acesso não autorizado.',403)};
const missing=()=>{throw new PremiumOperationError('Registro não encontrado.',404)};
const works=s=>validScope(s)&&s.mode==='works';
export function accessFor(scope,op){
  if(scope?.companyAdmin!==false||scope.principal!==false||!works(scope.workScope)||!Array.isArray(scope.groups))deny();
  const seen=new Set(),allowed=[];
  for(const g of scope.groups){
    if(!works(g?.workScope)||!['admin','employee','foreman'].includes(g.role))deny();
    for(const id of g.workScope.workIds){
      if(seen.has(id)||!scope.workScope.workIds.includes(id))deny();
      seen.add(id);
    }
    if(Array.isArray(g.permissions?.[op.domain])&&g.permissions[op.domain].includes('view'))allowed.push(g);
  }
  if(seen.size!==scope.workScope.workIds.length||!allowed.length)deny();
  if(['/api/v1/planning/measurement-map','/api/v1/finance/works','/api/v1/procurement/material-aliases'].includes(op.path)){
    const q=op.query??{};
    for(const field of ['obra_id','obraId','workId','empresa_id','empresaId','material_id']){
      const value=q[field];
      if(value!=null&&value!==''&&(!/^[1-9]\d*$/.test(String(value))||!Number.isSafeInteger(Number(value))))
        throw new PremiumOperationError('Filtro inválido.',400);
    }
    if(q.competencia&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(q.competencia))throw new PremiumOperationError('Competência inválida.',400);
  }
  const selected=[op.query?.obra_id,op.query?.workId,op.query?.obraId].filter(x=>x!=null&&x!=='').map(Number);
  const ids=(domain,all=false)=>allowed.filter(g=>Array.isArray(g.permissions[domain])&&g.permissions[domain].includes('view'))
    .flatMap(g=>g.workScope.workIds).filter(id=>all||selected.every(x=>x===id));
  if(!ids(op.domain).length)missing();
  return (domain,all)=>ids(domain,all).join(',')||'NULL';
}

const parents={
  rdo_equipe:['rdos','rdo_id'],rdo_equipamentos:['rdos','rdo_id'],rdo_ocorrencias:['rdos','rdo_id'],
  rdo_material_linhas:['rdos','rdo_id'],rdo_material_revisoes:['rdos','rdo_id'],
  medicao_itens:['medicoes','medicao_id'],cotacoes_compra:['solicitacoes_compra','solicitacao_id'],
  pedido_compra_itens:['pedidos_compra','pedido_compra_id'],contrato_aditivos:['contratos_obra','contrato_id'],
  pagamentos_conta:['contas','conta_id'],nota_recebida_itens:['notas_recebidas','nota_id'],
  nota_recebida_contas:['notas_recebidas','nota_id'],nota_recebida_rateios:['notas_recebidas','nota_id'],
  nota_recebida_recebimentos:['notas_recebidas','nota_id'],nota_recebida_xml:['notas_recebidas','nota_id'],
  funcionario_beneficios:['funcionarios','funcionario_id'],funcionario_epis:['funcionarios','funcionario_id'],
  documentos_editaveis:['documentos','documento_id']
};
const shared={
  empresas:'id,nome_fantasia,razao_social,deleted_at',
  clientes:'id,empresa_id,nome,deleted_at',fornecedores:'id,empresa_id,nome,deleted_at',
  categorias_financeiras:'id,nome,natureza,grupo_dre,ativa',
  materiais_estoque:'id,empresa_id,uid,descricao,unidade,atributos_json,updated_at',
  material_fornecedor_equivalencias:'id,empresa_id,fornecedor_id,material_id,codigo,unidade_comercial,descricao_origem,gtin,fator_num,fator_den'
};

// Only application SQL reaches prepare. Shadow physical tables with scoped relations
// so existing service joins, aggregates, subqueries and LIMIT see the same rows.
export function readConnection(storage,op,ids){
  const raw=durableRepositoryConnection(storage);
  const physical=new Set(raw.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view')").all().map(r=>r.name.toLowerCase()));
  if(!physical.has('obras'))deny();
  const relations=new Map();
  const define=(name,query)=>relations.set(name,query);
  const inWorks=domain=>' IN (SELECT id FROM obras WHERE id IN ('+ids(domain)+'))';
  const financialWorks=" IN (SELECT id FROM main.obras WHERE deleted_at IS NULL AND status='ativa' AND id IN ("+ids('finance',true)+'))';
  const direct=['dashboard','dre'].includes(op.service?.fn);
  define('obras',"SELECT "+projection("obras",ids)+" FROM main.obras WHERE deleted_at IS NULL AND status='ativa' AND id IN ("+ids(op.domain)+')');
  for(const name of physical){
    if(operationClass({method:'GET',path:'/api/v1/'+name})==='work'&&name!=='obras')
      define(name,'SELECT '+projection(name,ids)+' FROM main.'+name+' WHERE obra_id'+inWorks(domainForTable(name)??op.domain));
  }
  for(const [name,columns] of Object.entries(shared))define(name,'SELECT '+columns+' FROM main.'+name);
  if(op.service?.fn==='nfeRecognize'){
    define('empresas','SELECT id,cnpj,status,deleted_at FROM main.empresas');
    define('fornecedores','SELECT id,empresa_id,nome,documento,deleted_at FROM main.fornecedores');
  }
  define('empresas',relations.get('empresas')+' WHERE deleted_at IS NULL AND id IN (SELECT empresa_id FROM obras)');
  for(const [name,[parent,fk]] of Object.entries(parents))
    define(name,'SELECT '+projection(name,ids,[parent,fk])+' FROM main.'+name+' WHERE '+fk+' IN (SELECT id FROM '+parent+')');
  for(const name of ['obra360_andamento','obra360_historico'])
    define(name,'SELECT * FROM main.'+name+' WHERE obra_id'+inWorks('operation'));
  // Keep structured field data only when it contains no monetary keys.
  const cleanJson=column=>`NOT EXISTS (SELECT 1 FROM json_tree(${column}) j WHERE lower(j.key) GLOB '*_centavos' OR lower(j.key) IN ('valor','custo','salario','preco'))`;
  define('obra360_andamento',relations.get('obra360_andamento')+' AND '+cleanJson('checklist_json'));
  define('field_inbox',`SELECT i.* FROM main.field_inbox i WHERE i.work_id${inWorks('rh')}
    AND ${cleanJson('i.payload_json')} AND i.kind IN ('attendance','compensation') AND EXISTS (SELECT 1 FROM funcionario_obras f
      WHERE f.obra_id=i.work_id AND f.funcionario_id=json_extract(i.payload_json,'$.funcionarioId'))`);
  define('funcionario_obras',relations.get('funcionario_obras')+" AND date(inicio)<=date('now') AND (fim IS NULL OR date(fim)>=date('now'))");
  define('funcionarios','SELECT id,empresa_id,nome,matricula,status,cargo_id,admissao,(SELECT min(obra_id) FROM funcionario_obras WHERE funcionario_id=funcionarios.id) obra_atual_id,deleted_at FROM main.funcionarios WHERE deleted_at IS NULL AND id IN (SELECT funcionario_id FROM funcionario_obras)');
  define('documentos',`SELECT d.* FROM main.documentos d WHERE d.deleted_at IS NULL
    AND lower(trim(coalesce(d.categoria,''))) NOT IN ('folha','folha_pagamento','contracheque','holerite','recibo','recibos','recibo_beneficios') AND d.obra_id${inWorks('documents')}
    AND (NOT ${protectedRow} OR (d.obra_id${inWorks('rh')} AND (d.funcionario_id IS NULL OR EXISTS
      (SELECT 1 FROM funcionario_obras f WHERE f.funcionario_id=d.funcionario_id AND f.obra_id=d.obra_id))))`);
  define('arquivos',`SELECT a.* FROM main.arquivos a WHERE EXISTS (SELECT 1 FROM documentos d WHERE d.arquivo_id=a.id)
    AND NOT EXISTS (SELECT 1 FROM main.documentos x WHERE x.arquivo_id=a.id AND x.id NOT IN (SELECT id FROM documentos))`);
  for(const [name,parent,key] of [['medicao','medicoes','medicao'],['pedido_compra','pedidos_compra','pedido_compra'],['contrato','contratos_obra','contrato'],['rdo','rdos','rdo']])
    define(name+'_anexos',`SELECT a.* FROM main.${name}_anexos a JOIN ${parent} p ON p.id=a.${key}_id JOIN documentos d ON d.id=a.documento_id AND d.obra_id=p.obra_id`);
  define('notas_recebidas',`SELECT n.id,n.empresa_id,n.obra_id,n.fornecedor_id,n.numero,n.serie,n.emissao,n.data_recebimento,n.valor_total_centavos,n.pedido_compra_id,n.conta_id,n.documento_id,n.observacoes,n.created_at,n.updated_at,n.deleted_at,n.chave_acesso,n.status_integracao,n.total_produtos_centavos,n.revisoes_json
    FROM main.notas_recebidas n WHERE n.deleted_at IS NULL AND n.obra_id${inWorks('finance')}
    AND NOT EXISTS (SELECT 1 FROM main.nota_recebida_rateios r WHERE r.nota_id=n.id AND (r.obra_id IS NULL OR NOT (r.obra_id${financialWorks})))
    AND NOT EXISTS (SELECT 1 FROM main.nota_recebida_itens i WHERE i.nota_id=n.id AND i.obra_id IS NOT NULL AND NOT (i.obra_id${financialWorks}))`);
  // Bank reconciliation and payroll stay outside this projection.
  define('reconciliacao_alocacoes','SELECT NULL pagamento_id,NULL lote_id WHERE 0');
  define('reconciliacao_lotes','SELECT NULL id,NULL status WHERE 0');
  define('pagamento_conta_estornos','SELECT id,conta_id,valor_centavos,data,forma_pagamento,observacoes,motivo,operador,created_at FROM main.pagamento_conta_estornos WHERE conta_id IN (SELECT id FROM contas)');
  define('contas',relations.get('contas')+` AND lower(coalesce(origem_tipo,'')) NOT IN ('folha_pagamento','payroll_import_line','folha')
    AND NOT EXISTS (SELECT 1 FROM main.categorias_financeiras cat WHERE cat.id=contas.categoria_id AND lower(cat.nome)='folha de pagamento')
    AND NOT EXISTS (SELECT 1 FROM main.nota_recebida_rateios r WHERE r.conta_id=contas.id AND r.nota_id NOT IN (SELECT id FROM notas_recebidas))
    AND NOT EXISTS (SELECT 1 FROM main.nota_recebida_contas nc WHERE nc.conta_id=contas.id AND nc.nota_id NOT IN (SELECT id FROM notas_recebidas))`+
    (direct?' AND id NOT IN (SELECT conta_id FROM main.nota_recebida_rateios WHERE conta_id IS NOT NULL)':''));
  define('v_financeiro_apropriacoes','SELECT c.*,coalesce((SELECT sum(p.valor_centavos) FROM pagamentos_conta p WHERE p.conta_id=c.id),0) paid_cents FROM contas c');
  define('material_reclassificacoes','SELECT origem_id,destino_id FROM main.material_reclassificacoes');
  define('field_rdo_pendencias','SELECT * FROM main.field_rdo_pendencias WHERE rdo_id IN (SELECT id FROM rdos) AND '+cleanJson('payload_json'));
  define('nota_recebida_estornos','SELECT * FROM main.nota_recebida_estornos WHERE nota_id IN (SELECT id FROM notas_recebidas)');
  define('nota_recebida_estorno_movimentos','SELECT * FROM main.nota_recebida_estorno_movimentos WHERE estorno_id IN (SELECT id FROM nota_recebida_estornos)');
  define('v_financeiro_pagamentos_apropriados','SELECT * FROM main.v_financeiro_pagamentos_apropriados WHERE obra_id IN (SELECT id FROM obras) AND conta_id IN (SELECT id FROM contas)');
  if(op.service?.fn==='timeMatrix'){
    define('pontos_mensais','SELECT * FROM main.pontos_mensais WHERE funcionario_id IN (SELECT id FROM funcionarios)');
    define('ponto_marcacoes','SELECT * FROM main.ponto_marcacoes WHERE ponto_mensal_id IN (SELECT id FROM pontos_mensais)');
  }
  return {exec:deny,prepare(sql){
    if(/^SELECT 1 FROM sqlite_master WHERE type='table' AND name='[a-z_]+'$/.test(sql))return raw.prepare(sql);
    if(!/^\s*(SELECT|WITH)\b/i.test(sql)||/;|\b(main|temp|sqlite_master|sqlite_schema|insert|delete|update|replace into|pragma)\b/i.test(sql))deny();
    const needed=new Set();
    function collect(query){
      for(const name of query.toLowerCase().match(/\b[a-z_][a-z_0-9]*\b/g)??[]){
        if(needed.has(name)||(!physical.has(name)&&!relations.has(name)))continue;
        if(!relations.has(name))deny();
        needed.add(name);
        collect(relations.get(name).replace(/main\.\w+/g,''));
      }
    }
    collect(sql);
    const prefix=[...needed].map(name=>name+' AS ('+relations.get(name)+')').join(',');
    const statement=raw.prepare(prefix?'WITH '+prefix+(/^\s*WITH\b/i.test(sql)?','+sql.replace(/^\s*WITH\b/i,''):' '+sql):sql);
    return {get:statement.get,all:statement.all};
  }};
}

export async function scopedRead(storage,bucket,input,scope,companyId){
  const kind=operationClass(input);
  if(!kind||kind==='company-only'||input.method!=='GET'||Object.keys(input.body??{}).length)deny();
  const op=isPremiumDocumentOperation(input)?parsePremiumDocumentOperation(input):parsePremiumOperation(input);
  const ids=accessFor(scope,op);
  const db=readConnection(storage,op,ids),repo=new LanRepositoryCore(db);
  if(op.table==='empresas'){
    const sql='SELECT id,razao_social,nome_fantasia FROM empresas';
    if(op.id)return db.prepare(sql+' WHERE id=?').get(op.id)??missing();
    if(Object.keys(op.filters).length)deny();
    return db.prepare(sql+' ORDER BY id LIMIT ? OFFSET ?').all(op.options.limit,op.options.offset);
  }
  if(op.kind==='pending')return db.prepare("SELECT id,nome_original,tamanho,hash FROM arquivos WHERE caminho LIKE 'missing://file/%' ORDER BY id LIMIT 200").all();
  if(op.kind==='read')return readPremiumFile(repo,bucket,companyId,op);
  if(op.service){
    if(op.id&&!repo.get(op.service.service==='notes'?'notas_recebidas':'contas',op.id))missing();
    if(op.service.queryId==='rdo_id'&&!repo.get('rdos',op.query.rdo_id))missing();
    if(op.service.fn==='stockRevision'){
      const rows=db.prepare('SELECT obra_id,count(*) total,max(id) last FROM movimentacoes_estoque GROUP BY obra_id ORDER BY obra_id').all();
      return {revision:JSON.stringify(rows)};
    }
    const result=executeService(op,scope,repo,db);
    // Single-work planning services coerce empty sums to zero in the shared core.
    if(op.domain==='planning'&&ids('finance')==='NULL'){
      for(const row of [result,...(result.curve??[]),...(result.fronts??[]),...(result.items??[]),...(result.contracts??[])])
        for(const key of Object.keys(row))if(key.endsWith('_centavos'))row[key]=null;
    }
    return result;
  }
  if(op.id===null&&['notas_recebidas','nota_recebida_itens'].includes(op.table)){
    const filters=Object.keys(op.filters).map(key=>key+'=?');
    const where=filters.length?' WHERE '+filters.join(' AND '):'';
    return db.prepare('SELECT * FROM '+op.table+where+' ORDER BY id DESC LIMIT ? OFFSET ?').all(...Object.values(op.filters),op.options.limit,op.options.offset);
  }
  const rows=op.id===null?repo.list(op.table,op.filters,op.options):[repo.get(op.table,op.id)];
  if(op.id!==null&&(!rows[0]||rows[0].deleted_at))missing();
  const revisions=new Map();
  for(let i=0;i<rows.length;i+=99){
    const ids=rows.slice(i,i+99).map(r=>String(r.id));
    const statement='SELECT resource_id,revision FROM record_revisions WHERE resource_type=? AND resource_id IN ('+ids.map(()=>'?').join(',')+')';
    for(const r of durableRepositoryConnection(storage).prepare(statement).all(op.table,...ids))revisions.set(String(r.resource_id),r.revision);
  }
  const result=rows.map(row=>({...row,revision:revisions.get(String(row.id))??1}));
  return op.id===null?result:result[0];
}
