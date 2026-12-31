import {LanRepositoryCore} from '../../lan-server/src/repository-core.mjs';
import {createFinanceServiceClass} from '../../lan-server/src/finance-service-core.mjs';
import {createPlanningServiceClass} from '../../lan-server/src/planning-service-core.mjs';
import domainCore from '../../../packages/domain-core/index.cjs';
import {durableRepositoryConnection} from './premium-repository-connection.mjs';
const FinanceService=createFinanceServiceClass(domainCore),PlanningService=createPlanningServiceClass(domainCore);
const routes={
  empresas:{domain:'core',filters:['status']},
  clientes:{domain:'core',filters:['empresa_id']},
  obras:{domain:'core',filters:['empresa_id','cliente_id','status']},
  fornecedores:{domain:'finance',filters:['empresa_id']},
  frentes_obra:{domain:'operation',filters:['obra_id','status']},
  locais_obra:{domain:'operation',filters:['obra_id','local_pai_id']},
  tarefas_obra:{domain:'operation',filters:['obra_id','status']},
  etapas_obra:{domain:'planning',filters:['obra_id']},
  cronograma_etapas:{domain:'planning',filters:['obra_id']},
  itens_orcamentarios:{domain:'planning',filters:['obra_id','etapa_id','frente_id']}
};
const specialized={
  '/api/v1/planning/overview':{domain:'planning',service:'planning',method:'overview',filters:['obra_id']},
  '/api/v1/finance/dre':{domain:'finance',service:'finance',method:'dre',filters:['empresa_id','obra_id','competencia','ano']},
  '/api/v1/finance/dashboard':{domain:'finance',service:'finance',method:'dashboard',filters:['empresa_id','competencia']}
};
export class PremiumReadError extends Error{
  constructor(message,status=400){super(message);this.status=status;}
}
const invalid=message=>{throw new PremiumReadError(message)};
const integer=(value,min,max)=>{if(!/^[0-9]+$/.test(String(value)))invalid('Número inválido');const n=Number(value);if(!Number.isSafeInteger(n)||n<min||n>max)invalid('Número fora do limite');return n};
function filterValue(key,value){
  if(key.endsWith('_id'))return integer(value,1,Number.MAX_SAFE_INTEGER);
  if(typeof value!=='string'||!value||value.length>100)invalid('Filtro inválido');
  if(key==='competencia'&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(value))invalid('Competência inválida');
  if(key==='ano'&&!/^\d{4}$/.test(value))invalid('Ano inválido');
  return value;
}
export function premiumReadCatalog(){return [...Object.keys(routes).map(name=>"/api/v1/"+name),...Object.keys(specialized)]}
export function parsePremiumRead(input){
  if(!input||input.method!=='GET'||typeof input.path!=='string')invalid('Piloto somente leitura');
  const path=input.path,query=input.query??{};
  if(typeof query!=='object'||Array.isArray(query)||Object.keys(query).length>10)invalid('Consulta inválida');
  const special=Object.hasOwn(specialized,path)?specialized[path]:null;
  const match=path.match(/^\/api\/v1\/([a-z_]+)(?:\/([0-9]+))?$/);
  const table=match?.[1],route=table&&Object.hasOwn(routes,table)?routes[table]:null;
  if(!special&&!route)throw new PremiumReadError('Rota ainda não homologada para Web premium',404);
  const id=match?.[2]?integer(match[2],1,Number.MAX_SAFE_INTEGER):null;
  const allowed=special?.filters||route.filters;
  const filters={};
  for(const [key,value] of Object.entries(query)){
    if(!special&&!id&&['limit','offset'].includes(key))continue;
    if(id||!allowed.includes(key))invalid('Filtro não suportado: '+key);
    filters[key]=filterValue(key,value);
  }
  if(special?.service==='planning'&&!filters.obra_id)invalid('Obra obrigatória');
  return {table,id,special,domain:(special||route).domain,filters,options:{limit:integer(query.limit??100,1,200),offset:integer(query.offset??0,0,100000)}};
}
export function executePremiumRead(req,scope,repo,services){
  if(scope?.role!=='admin'||(scope.principal!==true&&scope.companyAdmin!==true)||!scope.permissions?.[req.domain]?.includes('view'))throw new PremiumReadError('Acesso não autorizado',403);
  if(req.special){
    const method=services[req.special.service][req.special.method].bind(services[req.special.service]);
    return method(req.special.service==='planning'?req.filters.obra_id:req.filters);
  }
  if(req.id!==null){
    const row=repo.get(req.table,req.id);
    if(!row||row.deleted_at)throw new PremiumReadError('Registro não encontrado',404);
    return row;
  }
  return repo.list(req.table,req.filters,req.options);
}
export function readPremiumData(storage,input,scope){
  const repo=new LanRepositoryCore(durableRepositoryConnection(storage));
  return executePremiumRead(parsePremiumRead(input),scope,repo,{finance:new FinanceService({repository:repo}),planning:new PlanningService({repository:repo})});
}
