import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import type {PremiumContractClient} from './premium-contract-client';
import {downloadBytes,readBrowserSpreadsheet,safeDownloadName} from './premium-browser-files';
import {createPayrollExportCore} from '../../desktop/electron/services/payroll-export-core.mjs';
import {readNoteItems} from '../../desktop/electron/services/note-items-core.mjs';
import {floorProgress} from '../../desktop/electron/services/location-pdf-core.mjs';
import {buildLocationsPdf} from './premium-monthly-documents';
type Row=Record<string,any>;
const xlsx='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export type ReceiptPolicy={benefitIds:number[]|null;legacy:string;point:boolean;receipts:boolean};
export function readReceiptPolicy(value:unknown):ReceiptPolicy{
 const text=String(value||'').trim();if(!text.startsWith('{'))return {benefitIds:null,legacy:text,point:true,receipts:true};
 let policy:any;try{policy=JSON.parse(text)}catch{policy=null}
 if(policy?.version!==1||!Array.isArray(policy.benefitIds)||policy.benefitIds.some((id:unknown)=>!Number.isSafeInteger(id)||Number(id)<=0))throw Error('Preferência de recibos inválida. Revise a seleção da empresa.');
 return {benefitIds:[...new Set<number>(policy.benefitIds)],legacy:'',point:policy.point!==false,receipts:policy.receipts!==false};
}
const key=(value:unknown)=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function filterBenefits(benefits:Row[],policy:unknown){
 const selected=readReceiptPolicy(policy);
 if(selected.benefitIds){const ids=new Set(selected.benefitIds);return benefits.filter(item=>ids.has(Number(item.beneficio_id??item.id)))}
 const configured=selected.legacy.split(',').map(key).filter(Boolean);
 return configured.length?benefits.filter(item=>configured.some(name=>key(item.descricao).includes(name)||name.includes(key(item.descricao)))):benefits;
}
/** Funções de escritório que no Desktop gravam em disco e na web geram download. */
export function createOfficeAdapters(client:PremiumContractClient,base:any,pickFile:(options?:{accept?:string})=>Promise<File|null>){
 const exportOverview=async(payload:any)=>{
  if(!['xlsx','pdf'].includes(payload.format))throw Error('Formato de exportação inválido.');
  const overview:any=await client.payrollOverview({competencia:payload.competencia,empresa_id:payload.empresa_id||null,obra_id:payload.obra_id||null});
  const module=payload.format==='xlsx'?await import('exceljs/dist/exceljs.min.js'):null,ExcelJS=module&&(module.default||module);
  const core=createPayrollExportCore({ExcelJS,PDFDocument,StandardFonts,rgb,columns:overview.columns});
  const name='visao-geral-folha-'+core.safeBaseName(payload.competencia)+'.'+payload.format;
  downloadBytes(payload.format==='xlsx'?await core.excel(payload,overview):await core.pdf(payload,overview),name,payload.format==='xlsx'?xlsx:'application/pdf');
  return {canceled:false,format:payload.format,path:name,employees:(overview.employees||[]).length,expenses:(overview.company_expenses||[]).length};
 };
 const sheet=(path:string)=>(body:any)=>client.request('POST','/api/v1/'+path,{body});
 const commit=(payload:any)=>sheet(payload.area==='financeiro'?'finance/sheet':'planning/sheet')(payload);
 const p1Commit=(payload:any)=>sheet(payload.area==='cronograma'?'planning/sheet':'operation/sheet')(payload);
 const loadNoteItems=async()=>{const file=await pickFile({accept:'.xlsx,.csv'});if(!file)return null;const sheets=await readBrowserSpreadsheet(file);return {rows:readNoteItems(sheets.map(item=>item.rows)),file:file.name}};
 const receiptPolicy=async()=>{
  const [companies,benefits]:Row[][]=await Promise.all([base.empresas.list(),base.beneficios.list()]);
  return companies.filter(row=>!row.deleted_at).map(company=>{const available=benefits.filter(row=>row.ativo&&!row.deleted_at&&Number(row.empresa_id)===Number(company.id)),saved=readReceiptPolicy(company.politica_recibos);
   return {companyId:company.id,companyName:company.nome_fantasia||company.razao_social,revision:company.revision,point:saved.point,receipts:saved.receipts,benefits:available.map(row=>({id:row.id,name:row.nome})),benefitIds:filterBenefits(available.map(row=>({...row,descricao:row.nome})),company.politica_recibos).map(row=>row.id)}});
 };
 const saveReceiptPolicy=async(payload:any)=>{
  const company=await base.empresas.get(Number(payload.companyId)),benefits:Row[]=await base.beneficios.list();
  if(!company||company.deleted_at)throw Error('Empresa não encontrada.');
  if(!Array.isArray(payload.benefitIds)||payload.benefitIds.some((id:number)=>!benefits.some(row=>row.id===id&&row.ativo&&Number(row.empresa_id)===Number(company.id))))throw Error('Benefício inválido para esta empresa.');
  await base.empresas.save({...company,revision:payload.revision??company.revision,politica_recibos:JSON.stringify({version:1,benefitIds:[...new Set(payload.benefitIds)],point:payload.point!==false,receipts:payload.receipts!==false})});
  return receiptPolicy();
 };
 const progress=(workId:number)=>client.request('GET','/api/v1/field/obra360/progress',{query:{workId}});
 const exportPdf=async(workId:number,heat=false)=>{
  const [work,rows,counts,list]=await Promise.all([client.get('obras',workId),base.locais.list({obra_id:workId}),base.locais.counts(workId),heat?progress(workId):null]);
  if(!work)throw Error('Obra não encontrada.');
  const name=safeDownloadName('Locais da obra - '+work.nome+'.pdf');downloadBytes(await buildLocationsPdf({work,rows,counts,progress:heat?floorProgress(list as any):null}),name,'application/pdf');return {path:name};
 };
 return {folha:{exportOverview},ponto:{receiptPolicy,saveReceiptPolicy},sheets:{commit,p1Commit,loadNoteItems,p1Measurements:(query:any)=>client.request('GET','/api/v1/planning/measurement-map',{query}),p1TimeMatrix:(query:any)=>client.request('GET','/api/v1/rh/time/matrix',{query}),p1TimeCommit:sheet('rh/time/matrix')},locais:{exportPdf},online:{
  fieldInbox:()=>client.request('GET','/api/v1/rh/field-inbox',{}),
  applyFieldInbox:(id:number,funcionarioId?:number,overwrite=false)=>client.request('POST','/api/v1/rh/field-inbox/apply',{body:{id,funcionarioId,overwrite}}),
  dismissFieldInbox:(id:number)=>client.request('POST','/api/v1/rh/field-inbox/dismiss',{body:{id}}),
  obra360Progress:progress,
  obra360History:(query:any)=>client.request('GET','/api/v1/field/obra360/history',{query}),
  saveObra360Progress:(body:any)=>client.request('POST','/api/v1/field/obra360/progress',{body})
 }};
}
