import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import JSZip from 'jszip';
import {createEmployeeReportCore} from '../../desktop/electron/services/employee-report-core.mjs';
import {createPayrollImportFileCore} from '../../desktop/electron/services/payroll-import-file-core.mjs';
import {ADMISSION_DOCUMENTS} from '../../desktop/electron/services/admission-documents.mjs';
import {buildAdmissionPlan,validateAdmissionDocuments,admissionDocumentFilename} from '../../desktop/electron/services/admission-policy.mjs';
import {renderCommercialAdmissionTemplate} from '../../desktop/electron/services/commercial-admission-templates.mjs';
import {bytesToBase64,downloadBytes,readBrowserSpreadsheet,renderTemplatePdf,buildReportPdf,exportBrowserSpreadsheet,type Sheet} from './premium-browser-files';
import type {PremiumContractClient} from './premium-contract-client';
const parser=createPayrollImportFileCore({sheetRows:(sheet:any)=>sheet.rows,rowsAsObjects:(rows:any[][],index:number)=>rows.slice(index+1).map(row=>Object.fromEntries(rows[index].map((header,i)=>[String(header||'Coluna '+(i+1)).trim(),row[i]??''])))});
const mime:Record<string,string>={xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',csv:'text/csv;charset=utf-8',pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
export function createRhAdapters(client:PremiumContractClient,base:any,listAll:(table:string,filters:Record<string,unknown>)=>Promise<any[]>,pickFile:()=>Promise<File|null>){
 const files=new Map<string,any>();
 const catalog=async()=>{const [cargos,beneficios,links]=await Promise.all([base.cargos.list(),base.beneficios.list(),listAll('cargo_beneficios',{})]);return {cargos,beneficios,links}};
 const saveBenefit=async(data:any)=>base.beneficios.save(data);
 const deactivate=async(type:string,id:number)=>{
  if(!['cargo','beneficio'].includes(type))throw Error('Tipo inválido.');
  const table=type==='cargo'?base.cargos:base.beneficios,row=await table.get(id);
  return table.save({...row,ativo:0});
 };
 const exportEmployee=async(payload:any)=>{
  if(!Array.isArray(payload.ids)||!payload.ids.length||payload.ids.length>5000||payload.ids.some((id:any)=>!Number.isSafeInteger(id)||id<1)||!Array.isArray(payload.campos)||!payload.campos.length||!/^\d{4}-(0[1-9]|1[0-2])$/.test(payload.competencia)||!mime[payload.formato])throw Error('Seleção inválida.');
  const excel=(await import('exceljs/dist/exceljs.min.js')).default;
  const core=createEmployeeReportCore({ExcelJS:excel,JSZip,PDFDocument,StandardFonts,rgb});
  if(payload.campos.some((field:string)=>!Object.hasOwn(core.fields,field)))throw Error('Campo inválido.');
  const report=await core.buildReport({list:listAll},payload);
  return downloadBytes(await core.render[payload.formato](report),'funcionarios-'+payload.competencia+'.'+payload.formato,mime[payload.formato]);
 };
 const choose=async()=>{
  const file=await pickFile();if(!file)return null;
  const sheets=await readBrowserSpreadsheet(file,{universal:true});
  const descriptions=sheets.filter(s=>s.rows.some(row=>row.some(Boolean))).map(s=>{
   const headerIndex=parser.findHeaderIndex(s.rows),headers=s.rows[headerIndex].map((value,i)=>String(value||'Coluna '+(i+1)).trim());
   if(new Set(headers).size!==headers.length)throw Error('Cabeçalhos duplicados na folha.');
   return {name:s.name,headers,headerIndex,rows:s.rows.length-headerIndex-1,suggestedMapping:parser.detectMapping(headers),templateScore:parser.TEMPLATE_HEADERS.filter(h=>headers.some(x=>parser.norm(h)===parser.norm(x))).length};
  });
  if(!descriptions.length)throw Error('Planilha vazia.');
  const token=crypto.randomUUID(),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
  files.clear();files.set(token,{filePath:file.name,hash,sheets:descriptions,workbook:{getWorksheet:(name:string)=>sheets.find(s=>s.name===name)}});
  return {token,file:file.name,hash,sheets:descriptions};
 };
 // The shared admission wizard now reads the same company policy and EPI
 // kits as the desktop. Native intake and encrypted drafts are desktop-only.
 const templates=async()=>{
  const [profiles,kits,custom]=await Promise.all([listAll('empresa_documentos_admissionais',{}),listAll('cargo_epi_kits',{}),listAll('modelos_documento_rh',{})]);
  return {companyProfiles:profiles.map(row=>({...row,configuracao:row.configuracao_json?JSON.parse(row.configuracao_json):{}})),epiKits:kits.filter(row=>Number(row.ativo)!==0),templates:[
   ...ADMISSION_DOCUMENTS.map(doc=>({id:'padrao:'+doc.key,chave:doc.key,nome:doc.title,selecionado:true})),
   ...custom.map(row=>({...row,selecionado:false}))
  ]};
 };
 const generateAdmission=async(payload:any)=>{
  const employee=await client.get('funcionarios',Number(payload.funcionario_id)),company=await client.get('empresas',employee.empresa_id),cargo=await client.get('cargos',employee.cargo_id);
  if(!employee||!company||!cargo)throw Error('Cadastro admissional incompleto.');
  const profiles=await listAll('empresa_documentos_admissionais',{empresa_id:company.id});
  const selected=Array.isArray(payload.selected)?payload.selected:[];
  if(!selected.length)throw Error('Selecione os documentos.');
  const plan=buildAdmissionPlan({...employee,cargo_nome:cargo.nome},payload.includeCarta===true,profiles).filter((doc:any)=>selected.includes(doc.key));
  if(!plan.length)throw Error('Nenhum documento ativo selecionado.');
  const validation=validateAdmissionDocuments(employee,plan.map((doc:any)=>doc.key));
  if(!validation.ok)throw Error('Campos obrigatórios: '+Object.entries(validation.byDocument).map(([key,fields]:any)=>key+': '+fields.join(', ')).join(' | '));
  const [deliveries,epis]=await Promise.all([listAll('funcionario_epis',{funcionario_id:employee.id}),listAll('epis',{empresa_id:company.id})]);
  const epiRows=deliveries.map(row=>({...epis.find(item=>item.id===row.epi_id),...row}));
  const documents:any[]=[],merged=await PDFDocument.create();
  for(let index=0;index<plan.length;index++){
   const doc=plan[index],profile=profiles.find(row=>row.documento_key===doc.key);
   const config=profile?.configuracao_json?JSON.parse(profile.configuracao_json):{};
   const modelId=config.modelos_por_cargo?.[String(employee.cargo_id)]||doc.modelId;
   if(modelId&&!String(modelId).startsWith('padrao:'))throw Error('Modelo personalizado requer homologação do renderizador Web: '+doc.title);
   const html=renderCommercialAdmissionTemplate(doc.key,{...employee,cargo_nome:cargo.nome,cbo:cargo.cbo},company,epiRows,null,config);
   const bytes=await renderTemplatePdf(html,doc.title),source=await PDFDocument.load(bytes);
   for(const page of await merged.copyPages(source,source.getPageIndices()))merged.addPage(page);
   documents.push({category:doc.key,title:doc.title,name:admissionDocumentFilename(index,doc.title),contentBase64:bytesToBase64(bytes)});
  }
  const dossier=await merged.save();
  documents.push({category:'dossie_admissao',title:'Dossiê de admissão',name:'00_Dossie_Admissao.pdf',contentBase64:bytesToBase64(dossier)});
  const result=await client.request('POST','/api/v1/documents/admission-batch',{body:{funcionario_id:employee.id,expectedRevision:employee.revision,documents}});
  return {generated:result.documents.filter((doc:any)=>doc.categoria!=='dossie_admissao'),dossier:'server://file/'+result.documents.find((doc:any)=>doc.categoria==='dossie_admissao').arquivo_id,source:'central',storage:'central'};
 };
 return {catalogo:{...base.catalogo,list:catalog,saveBenefit,deactivate},funcionarios:{...base.funcionarios,exportReport:exportEmployee},
 importacaoFolha:{...base.importacaoFolha,choose,filePreview:async(token:string,options:any)=>parser.normalizePayrollFile(files.get(token),options),release:async(token:string)=>{files.delete(token);return true},template:async()=>({path:downloadBytes('\ufeff'+parser.TEMPLATE_HEADERS.join(';')+'\r\n','folha.csv','text/csv;charset=utf-8')})},
 admission:generateAdmission,admissionTemplates:templates};
}
