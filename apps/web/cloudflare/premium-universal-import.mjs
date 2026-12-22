import {createHash} from 'node:crypto';
import {createUniversalImportCore} from '../../desktop/electron/services/universal-import-core.mjs';
import {AREAS} from '../../desktop/electron/services/universal-import-areas.mjs';
import domainCore from '../../../packages/domain-core/index.cjs';
import {VersionedRepository} from '../../lan-server/src/versioned-repository.mjs';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const universalAreas=Object.freeze({financeiro:['finance','core'],obras:['core'],orcamento:['planning','core','operation'],funcionarios:['rh','core'],compras:['finance','core','operation'],contratos:['finance','core','operation'],aditivos:['finance'],medicoes:['planning','finance','core','operation'],ponto:['rh'],documentos:['documents','core','operation','rh'],estoque:['finance','core','operation']});
const {UniversalImportCore}=createUniversalImportCore({
 validateStockMovement:domainCore.validateStockMovement,
 sheetRows:sheet=>sheet.rows,
 rowsAsObjects:(rows,index)=>rows.slice(index+1).map(row=>Object.fromEntries(rows[index].map((header,i)=>[header,row[i]??'']))),
 parseExcelDate:()=>null
});
const positive=value=>Number.isSafeInteger(Number(value))&&Number(value)>0;
export function validateUniversalImport(body){
 if(!body||!Object.hasOwn(universalAreas,body.area)||!positive(body.companyId)||typeof body.sheet!=='string'||!body.sheet.trim()||body.sheet.length>100||!Array.isArray(body.rows)||body.rows.length<2||body.rows.length>1001)throw Error('Planilha ou escopo de importação inválido.');
 const headers=body.rows[0];
 if(!Array.isArray(headers)||!headers.length||headers.length>64||headers.some(x=>typeof x!=='string'||!x.trim()||x.length>100||['__proto__','constructor','prototype'].includes(x.trim()))||new Set(headers.map(x=>x.trim())).size!==headers.length)throw Error('Cabeçalhos inválidos.');
 const rows=body.rows.map((row,i)=>{
  if(!Array.isArray(row)||row.length>headers.length||row.some(x=>x!==null&&typeof x!=='string'&&!(typeof x==='number'&&Number.isFinite(x))))throw Error('Linha '+(i+1)+' inválida.');
  if(row.some(x=>String(x??'').length>2000))throw Error('Campo de planilha excede limite.');
  return row.map(x=>x??'');
 });
 rows[0]=headers.map(x=>x.trim());
 if(body.mapping!==undefined&&(!body.mapping||typeof body.mapping!=='object'||Array.isArray(body.mapping)||Object.keys(body.mapping).some(k=>!AREAS[body.area].fields.includes(k))))throw Error('Mapeamento inválido.');
 return {rows,headers:rows[0]};
}
export function runUniversalImport(repo,db,body,mode,services,requestId){
 const {rows,headers}=validateUniversalImport(body),versioned=new VersionedRepository({repository:repo});
 let serial=0;const key=()=>hash([requestId,++serial]);
 const central={
  purchase:(order,item)=>services.procurement.createOrder({...order,itens:[item],requestId:key()}),
  point:(employee,mark)=>{
   if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(mark.competencia)||!/^\d{4}-\d{2}-\d{2}$/.test(mark.data)||!mark.data.startsWith(mark.competencia+'-')||![mark.entrada,mark.saida].every(x=>/^([01]\d|2[0-3]):[0-5]\d$/.test(x)))throw Error('Ponto exige competência, data e horários reais válidos.');
   const date=new Date(mark.data+'T00:00:00Z');if(Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==mark.data)throw Error('Data inválida.');
   const input={funcionario_id:employee.id,competencia:mark.competencia};
   const existing=services.time.get(input);
   if(existing.marks.some(row=>row.data===mark.data))throw Error('Já existe marcação nesta data. Edite no módulo de ponto.');
   const saved=services.time.save({...input,expectedRevision:existing.point.revision,marks:[{...mark,tipo:'trabalho'}]});
   return saved.marks.find(row=>row.data===mark.data);
  }
 };
 const save=(table,data)=>{
  if(table==='contratos_obra')return services.contracts.create({...data,requestId:key()});
  if(table==='contrato_aditivos'){
   const current=versioned.decorate('contratos_obra',repo.get('contratos_obra',data.contrato_id));
   return services.contracts.addendum({...data,expectedContractRevision:current.revision,requestId:key()});
  }
  if(table==='medicoes')return services.measurements.save({...data,requestId:key()});
  if(table==='movimentacoes_estoque')return services.procurement.moveStock({...data,requestId:key()});
  if(table==='importacoes'||table==='documentos')return repo.save(table,data);
  return versioned.create(table,data);
 };
 // The enclosing Durable Object transaction is the single atomic boundary.
 const importer=new UniversalImportCore({db:{db:{prepare:db.prepare,transaction:fn=>()=>fn()},save},central});
 const token='normalized';
 importer.pending.set(token,{hash:hash(rows),filePath:String(body.fileName||'planilha').replace(/[\\/]/g,'_').slice(0,120),workbook:{getWorksheet:()=>({rows})},sheets:[{name:body.sheet,headers,headerIndex:0,area:body.area}]});
 const options={sheet:body.sheet,area:body.area,companyId:Number(body.companyId),workId:body.workId,mapping:body.mapping,page:body.page,pageSize:body.pageSize};
 return mode==='preview'?importer.previewSync(token,options):importer.commitSync(token,options);
}
