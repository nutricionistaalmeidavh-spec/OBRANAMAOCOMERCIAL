import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import JSZip from 'jszip';
import {createEmployeeReportCore} from '../../desktop/electron/services/employee-report-core.mjs';
import {createPayrollImportFileCore} from '../../desktop/electron/services/payroll-import-file-core.mjs';
import {ADMISSION_DOCUMENTS} from '../../desktop/electron/services/admission-documents.mjs';
import {buildAdmissionPlan,validateAdmissionDocuments,admissionDocumentFilename} from '../../desktop/electron/services/admission-policy.mjs';
import {renderCommercialAdmissionTemplate} from '../../desktop/electron/services/commercial-admission-templates.mjs';
import {bytesToBase64,downloadBytes,readBrowserSpreadsheet,renderTemplatePdf,buildReportPdf,exportBrowserSpreadsheet,toUpload,type Sheet} from './premium-browser-files';
import type {PremiumContractClient} from './premium-contract-client';
import {createAdmissionIntake} from './premium-admission-intake';
import {docxTemplates,resolveNativeText} from './premium-docx-templates';
import {customValues,decodePdfTemplate,encodePdfTemplate,fillPdfTemplate,importPdfTemplate,renderCustomTemplate,sanitizeTemplateHtml} from './premium-admission-template';
const parser=createPayrollImportFileCore({sheetRows:(sheet:any)=>sheet.rows,rowsAsObjects:(rows:any[][],index:number)=>rows.slice(index+1).map(row=>Object.fromEntries(rows[index].map((header,i)=>[String(header||'Coluna '+(i+1)).trim(),row[i]??''])))});
const mime:Record<string,string>={xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',csv:'text/csv;charset=utf-8',pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
export function createRhAdapters(client:PremiumContractClient,base:any,listAll:(table:string,filters:Record<string,unknown>)=>Promise<any[]>,pickFile:(options?:{accept?:string})=>Promise<File|null>,scopeKey:string){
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
 const templates=async()=>{
  const [profiles,kits,custom,companies,epis,cargos]=await Promise.all([listAll('empresa_documentos_admissionais',{}),listAll('cargo_epi_kits',{}),listAll('modelos_documento_rh',{}),listAll('empresas',{}),listAll('epis',{}),listAll('cargos',{})]);
  const companyById=new Map((companies||[]).map(row=>[Number(row.id),row])),epiById=new Map((epis||[]).map(row=>[Number(row.id),row])),cargoById=new Map((cargos||[]).map(row=>[Number(row.id),row]));
  return {companyProfiles:(profiles||[]).map(row=>{const company=companyById.get(Number(row.empresa_id));return{...row,razao_social:company?.razao_social,nome_fantasia:company?.nome_fantasia,configuracao:row.configuracao_json?JSON.parse(row.configuracao_json):{}}}),epiKits:(kits||[]).filter(row=>Number(row.ativo)!==0).map(row=>({...row,epi_nome:epiById.get(Number(row.epi_id))?.nome,ca:epiById.get(Number(row.epi_id))?.ca,cargo_nome:cargoById.get(Number(row.cargo_id))?.nome})),templates:[
   ...ADMISSION_DOCUMENTS.map(doc=>({id:'padrao:'+doc.key,chave:doc.key,nome:doc.title+' (padrão comercial v2)',ativo:1,origem:'padrao',selecionado:true,campos:Object.keys(customValues({},{}))})),
   ...(custom||[]).map(row=>({...row,origem:'personalizado',selecionado:false}))
  ],documents:ADMISSION_DOCUMENTS,source:'central-web',allowGlobalDefault:false};
 };
 const saveTemplate=async(data:any)=>{
  if(data?.kind==='company-profile'){
   const existing=(await listAll('empresa_documentos_admissionais',{empresa_id:Number(data.empresa_id),documento_key:String(data.documento_key)}))[0];
   return client.save('empresa_documentos_admissionais',{...(existing||{}),empresa_id:Number(data.empresa_id),documento_key:String(data.documento_key),ativo:data.ativo===0?0:1,obrigatorio:data.obrigatorio?1:0,modelo_id:data.modelo_id?String(data.modelo_id):null,titulo_customizado:String(data.titulo_customizado||'').trim()||null,configuracao_json:JSON.stringify(data.configuracao&&typeof data.configuracao==='object'?data.configuracao:{})});
  }
  if(data?.kind==='epi-kit'||data?.kind==='epi-kit-remove'){
   const filter={empresa_id:Number(data.empresa_id),cargo_id:Number(data.cargo_id),epi_id:Number(data.epi_id)},existing=(await listAll('cargo_epi_kits',filter))[0];
   return client.save('cargo_epi_kits',{...(existing||{}),...filter,quantidade_texto:String(data.quantidade_texto||existing?.quantidade_texto||'01').trim()||'01',ativo:data.kind==='epi-kit-remove'||data.ativo===0?0:1});
  }
  if(!ADMISSION_DOCUMENTS.some(doc=>doc.key===data.chave)||!String(data.nome||'').trim()||!String(data.conteudo_html||'').trim())throw Error('Informe um modelo admissional válido.');
  return client.save('modelos_documento_rh',{...data,nome:String(data.nome).trim(),conteudo_html:String(data.conteudo_html),ativo:Number(data.ativo)===0?0:1});
 };
 const chooseLocalTemplate=async()=>{const file=await pickFile({accept:'.html,.htm,.txt,.pdf,.docx'});if(!file)return null;if(file.size>2*1024*1024)throw Error('O modelo deve ter até 2 MB.');const name=file.name.replace(/\.[^.]+$/,'');if(/\.docx$/i.test(file.name)){if(file.size>1024*1024)throw Error('O modelo Word deve ter até 1 MB.');return{nome:name,conteudo_html:await docxTemplates.importDocxBytes(new Uint8Array(await file.arrayBuffer())),arquivo_origem:file.name}}if(/\.pdf$/i.test(file.name))return{nome:name,conteudo_html:encodePdfTemplate(await importPdfTemplate(file)),arquivo_origem:file.name};if(!/\.(?:html?|txt)$/i.test(file.name))throw Error('Na Web, importe Word (.docx), PDF, HTML, HTM ou TXT.');const source=await file.text();if(!source.trim())throw Error('O arquivo está vazio.');const content=/\.txt$/i.test(file.name)?'<pre>'+source.replace(/[&<>]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[char]!))+'</pre>':sanitizeTemplateHtml(source);return{nome:name,conteudo_html:content,arquivo_origem:file.name}};
 const previewTemplate=async({conteudo_html,employeeId}:{conteudo_html:string;employeeId?:number})=>{const employee=employeeId?await client.get('funcionarios',employeeId):{nome:'Maria da Silva',cpf:'12345678909',admissao:'2026-12-19',salario_centavos:250000,cargo_nome:'Profissional de obra'},company=employee.empresa_id?await client.get('empresas',employee.empresa_id):{razao_social:'Empresa de demonstração',cnpj:'00.000.000/0001-00'},cargo=employee.cargo_id?await client.get('cargos',employee.cargo_id):null;Object.assign(employee,{cargo_nome:cargo?.nome||employee.cargo_nome,cbo:cargo?.cbo||employee.cbo});const spec=decodePdfTemplate(conteudo_html);if(spec)return{kind:'pdf',pdf:bytesToBase64(await fillPdfTemplate(spec,customValues(employee,company)))};if(docxTemplates.hasNativeDocx(conteudo_html))await docxTemplates.fillNativeDocx(conteudo_html,(value:string)=>resolveNativeText(value,employee,company));return{kind:'html',html:renderCustomTemplate(docxTemplates.stripNativeDocx(conteudo_html),employee,company,'Prévia do modelo')}};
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
  const [deliveries,epis,customModels,benefits,benefitLinks,benefitOverrides]=await Promise.all([listAll('funcionario_epis',{funcionario_id:employee.id}),listAll('epis',{empresa_id:company.id}),listAll('modelos_documento_rh',{}),listAll('beneficios',{empresa_id:company.id}),listAll('cargo_beneficios',{cargo_id:employee.cargo_id}),listAll('funcionario_beneficios',{funcionario_id:employee.id})]);
  const epiRows=deliveries.map(row=>({...epis.find(item=>item.id===row.epi_id),...row}));
  const benefitById=new Map(benefits.filter(row=>Number(row.ativo)!==0).map(row=>[Number(row.id),row])),chosen=new Map(benefitLinks.filter(row=>Number(row.ativo)!==0&&benefitById.has(Number(row.beneficio_id))).map(row=>[Number(row.beneficio_id),row]));
  for(const row of benefitOverrides.filter(row=>Number(row.ativo)!==0&&benefitById.has(Number(row.beneficio_id))))chosen.set(Number(row.beneficio_id),row);
  const benefitText=[...chosen].map(([id,row])=>benefitById.get(id).nome+': '+new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format((Number(row.valor_centavos)||0)/100)).join('; ');
  const words:{name:string;title:string;category:string;bytes:Uint8Array}[]=[];
  const documents:any[]=[],merged=await PDFDocument.create();
  for(let index=0;index<plan.length;index++){
   const doc=plan[index],profile=profiles.find(row=>row.documento_key===doc.key);
   const config=profile?.configuracao_json?JSON.parse(profile.configuracao_json):{};
   const modelId=config.modelos_por_cargo?.[String(employee.cargo_id)]||profile?.modelo_id||doc.modelId,custom=customModels.find(row=>String(row.id)===String(modelId)&&row.chave===doc.key&&Number(row.ativo)!==0);
   if(modelId&&!String(modelId).startsWith('padrao:')&&!custom)throw Error('O modelo personalizado de '+doc.title+' não está ativo ou não existe.');
   const enriched={...employee,cargo_nome:cargo.nome,cbo:cargo.cbo},context={epis:epiRows,benefits:benefitText,config,manualValues:payload.manualValues||{}};
   let bytes:Uint8Array;const spec=custom?decodePdfTemplate(custom.conteudo_html):null;
   if(spec)bytes=await fillPdfTemplate(spec,customValues(enriched,company,context));else{const html=custom?renderCustomTemplate(docxTemplates.stripNativeDocx(custom.conteudo_html),enriched,company,doc.title,context):renderCommercialAdmissionTemplate(doc.key,enriched,company,epiRows,null,config);bytes=await renderTemplatePdf(html,doc.title)}
   if(custom&&docxTemplates.hasNativeDocx(custom.conteudo_html)){const word=await docxTemplates.fillNativeDocx(custom.conteudo_html,(value:string)=>resolveNativeText(value,enriched,company,context));words.push({name:admissionDocumentFilename(index,doc.title).replace(/\.pdf$/i,'.docx'),title:doc.title+' · Word editável',category:doc.key+'_editavel',bytes:word!})}
   const source=await PDFDocument.load(bytes);
   for(const page of await merged.copyPages(source,source.getPageIndices()))merged.addPage(page);
   documents.push({category:doc.key,title:doc.title,name:admissionDocumentFilename(index,doc.title),contentBase64:bytesToBase64(bytes)});
  }
  const dossier=await merged.save();
  documents.push({category:'dossie_admissao',title:'Dossiê de admissão',name:'00_Dossie_Admissao.pdf',contentBase64:bytesToBase64(dossier)});
  const result=await client.request('POST','/api/v1/documents/admission-batch',{body:{funcionario_id:employee.id,expectedRevision:employee.revision,documents}});
  // O Word preenchido fica junto dos documentos do funcionário, como no Desktop, e também é baixado.
  for(const word of words){
   await client.uploadDocument({file:{name:word.name,mimeType:mime.docx,contentBase64:bytesToBase64(word.bytes)},document:{empresa_id:company.id,obra_id:employee.obra_atual_id||null,funcionario_id:employee.id,categoria:word.category,titulo:word.title,status_assinatura:'nao_assinado'}});
   downloadBytes(word.bytes,word.name,mime.docx);
  }
  return {generated:result.documents.filter((doc:any)=>doc.categoria!=='dossie_admissao'),dossier:'server://file/'+result.documents.find((doc:any)=>doc.categoria==='dossie_admissao').arquivo_id,source:'central',storage:'central'};
 };
 const admission=createAdmissionIntake(client,pickFile,scopeKey);
 const importForEmployee=async(data:any)=>{const file=await pickFile();if(!file)return null;const employee=await client.get('funcionarios',Number(data.funcionario_id));if(!employee?.empresa_id)throw Error('Funcionário inválido.');return client.uploadDocument({file:await toUpload(file),document:{empresa_id:Number(employee.empresa_id),obra_id:employee.obra_atual_id?Number(employee.obra_atual_id):null,funcionario_id:Number(employee.id),categoria:String(data.categoria||'documento_funcionario'),titulo:String(data.title||data.titulo||file.name),status_assinatura:String(data.status_assinatura||'geral')}})};
 return {catalogo:{...base.catalogo,list:catalog,saveBenefit,deactivate},funcionarios:{...base.funcionarios,exportReport:exportEmployee},
 importacaoFolha:{...base.importacaoFolha,choose,filePreview:async(token:string,options:any)=>parser.normalizePayrollFile(files.get(token),options),release:async(token:string)=>{files.delete(token);return true},template:async()=>({path:downloadBytes('\ufeff'+parser.TEMPLATE_HEADERS.join(';')+'\r\n','folha.csv','text/csv;charset=utf-8')})},
 admission,generateAdmission,admissionTemplates:templates,admissionDocuments:{templates,saveTemplate,chooseLocalTemplate,previewTemplate,setDefaultTemplate:async()=>{throw Error('Na Web, selecione o modelo na política de cada empresa.')},importForEmployee}};
}
