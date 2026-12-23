import {PDFDocument,PDFName,PDFTextField,StandardFonts} from 'pdf-lib'
import {employeeAddress} from '../../desktop/electron/services/commercial-admission-templates.mjs'
import {localDate} from '../../desktop/src/utils/format'
import {bytesToBase64} from './premium-browser-files'

export type PdfTemplateSpec={version:1;pdf:string;pages:{width:number;height:number;rotation:number}[];fields:string[];mappings:Array<{field:string;target?:string;page?:number;x?:number;y?:number;size?:number}>}
const PDF_PREFIX='<!--OBRA_PDF_TEMPLATE:',PDF_SUFFIX='-->',PDF_LIMIT=1024*1024
const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!))
const money=(cents:unknown)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format((Number(cents)||0)/100)
const dateBR=(iso:unknown)=>iso?String(iso).split('-').reverse().join('/'):'____/____/________'

export function decodePdfTemplate(value:string):PdfTemplateSpec|null{
 if(!value.startsWith(PDF_PREFIX)||!value.endsWith(PDF_SUFFIX)||value.length>2*PDF_LIMIT)return null
 try{const spec=JSON.parse(value.slice(PDF_PREFIX.length,-PDF_SUFFIX.length));return spec?.version===1&&Array.isArray(spec.pages)&&Array.isArray(spec.fields)&&Array.isArray(spec.mappings)?spec:null}catch{return null}
}
export const encodePdfTemplate=(spec:PdfTemplateSpec)=>PDF_PREFIX+JSON.stringify(spec).replace(/-->/g,'\\u002d\\u002d>')+PDF_SUFFIX

export async function importPdfTemplate(file:File){
 if(!file.size||file.size>PDF_LIMIT)throw Error('Selecione um PDF de até 1 MB.')
 const bytes=new Uint8Array(await file.arrayBuffer()),pdf=await PDFDocument.load(bytes,{ignoreEncryption:false})
 const pages=pdf.getPages().map(page=>({width:page.getWidth(),height:page.getHeight(),rotation:page.getRotation().angle}))
 if(!pages.length||pages.length>30)throw Error('Selecione um PDF com até 30 páginas.')
 const fields=pdf.getForm().getFields().filter(field=>field instanceof PDFTextField).map(field=>field.getName())
 return {version:1 as const,pdf:bytesToBase64(bytes),pages,fields,mappings:[]}
}

export function customValues(employee:any,company:any,context:any={}){
 return {nome_funcionario:employee.nome||'',cpf:employee.cpf||'',rg:employee.rg||'',rg_emissao:dateBR(employee.rg_emissao),rg_orgao:employee.rg_orgao||'',ctps:employee.ctps||'',ctps_serie:employee.ctps_serie||'',ctps_uf:employee.ctps_uf||'',ctps_expedicao:dateBR(employee.ctps_expedicao),pis:employee.pis||'',cargo:employee.cargo_nome||'',cbo:employee.cbo||'',admissao:dateBR(employee.admissao),salario:money(employee.salario_centavos),data_nascimento:dateBR(employee.data_nascimento),naturalidade:employee.naturalidade||'',nacionalidade:employee.nacionalidade||'',estado_civil:employee.estado_civil||'',pai:employee.pai||'',mae:employee.mae||'',cnh:employee.cnh||'',cnh_categoria:employee.cnh_categoria||'',telefone:employee.telefone||'',email:employee.email||'',experiencia_dias:employee.experiencia_dias??'',experiencia_fim:dateBR(employee.experiencia_fim),jornada_inicio:employee.jornada_inicio||'',jornada_fim:employee.jornada_fim||'',intervalo_inicio:employee.intervalo_inicio||'',intervalo_fim:employee.intervalo_fim||'',departamento:employee.departamento||'',matricula:employee.matricula||'',matricula_esocial:employee.matricula_esocial||'',fgts_opcao_em:dateBR(employee.fgts_opcao_em),endereco_funcionario:employeeAddress(employee),endereco_logradouro:employee.endereco_logradouro||'',endereco_numero:employee.endereco_numero||'',endereco_complemento:employee.endereco_complemento||'',endereco_bairro:employee.endereco_bairro||'',endereco_cidade:employee.endereco_cidade||'',endereco_uf:employee.endereco_uf||'',cep:employee.cep||'',empresa:company?.razao_social||company?.nome_fantasia||'',cnpj:company?.cnpj||'',endereco_empresa:company?.endereco||'',responsavel_empresa:company?.responsavel||company?.representante_legal||'',data_hoje:dateBR(employee.admissao||localDate()),obra:context.work?.nome||'',endereco_obra:context.work?.endereco||'',cno:context.work?.cno||'',beneficios:context.benefits||'',epis:(context.epis||[]).map((epi:any)=>[epi.nome,epi.ca?'CA '+epi.ca:'',epi.quantidade_texto||epi.quantidade||''].filter(Boolean).join(' · ')).join('; '),vale_transporte:Number(employee.vale_transporte_opcao)===1?'Opta pelo benefício':Number(employee.vale_transporte_opcao)===0&&employee.vale_transporte_opcao!=null?'Não opta':'',trajeto_vale_transporte:employee.vale_transporte_detalhes||'',atividades:context.config?.atividades||'',riscos:context.config?.riscos||'',medidas_preventivas:context.config?.medidas||'',treinamentos:context.config?.treinamentos||'',assinatura_funcionario:'____________________________',assinatura_responsavel:'____________________________'}
}
export function sanitizeTemplateHtml(content:string){return String(content||'').replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'').replace(/<\/?(?:iframe|object|embed|base)\b[^>]*>/gi,'').replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,'')}
export function renderCustomTemplate(content:string,employee:any,company:any,title:string,context:any={}){
 const values=customValues(employee,company,context),manual=(label:string)=>`<span style="display:inline-block;min-width:145px;padding:2px 5px;border:1px dashed #8a6500">PREENCHER: ${esc(label)}</span>`
 const replaced=sanitizeTemplateHtml(content).replace(/\{\{manual:([^}]+)\}\}/gi,(_match,label)=>Object.hasOwn(context.manualValues||{},String(label).trim().toLowerCase())?esc(String(context.manualValues[String(label).trim().toLowerCase()]).slice(0,4000)):manual(String(label).trim()||'campo')).replace(/\{\{([a-z_]+)\}\}/gi,(_match,key)=>String((values as any)[key.toLowerCase()]||'').trim()?esc((values as any)[key.toLowerCase()]):manual(key.replaceAll('_',' ')))
 return /<html/i.test(replaced)?replaced:`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:16mm}body{font-family:Arial,sans-serif;color:#111;font-size:10pt}h1{text-align:center;font-size:15pt}</style></head><body><h1>${esc(title)}</h1>${replaced}</body></html>`
}
export async function fillPdfTemplate(spec:PdfTemplateSpec,values:Record<string,unknown>){
 const bytes=Uint8Array.from(atob(spec.pdf),char=>char.charCodeAt(0));if(bytes.length>PDF_LIMIT||!spec.mappings.length||spec.mappings.length>300)throw Error('Configure os campos do PDF antes de emitir.')
 const pdf=await PDFDocument.load(bytes,{ignoreEncryption:false}),form=pdf.getForm(),font=await pdf.embedFont(StandardFonts.Helvetica),pages=pdf.getPages(),seen=new Set<string>()
 for(const mapping of spec.mappings){const raw=values[mapping.field];if(raw==null||!String(raw).trim())throw Error('Variável sem valor: '+mapping.field);const value=String(raw)
  if(mapping.target){if(seen.has(mapping.target))throw Error('Campo PDF duplicado.');seen.add(mapping.target);form.getTextField(mapping.target).setText(value)}else{const {page,x,y,size}=mapping;if(!Number.isInteger(page)||!pages[page!]||![x,y,size].every(Number.isFinite)||x!<0||x!>=1||y!<=0||y!>1||size!<6||size!>36)throw Error('Posição do campo PDF inválida.');const target=pages[page!];if(target.getRotation().angle!==0)throw Error('Posicionamento em página rotacionada não suportado.');if(font.widthOfTextAtSize(value,size!)>target.getWidth()*(1-x!))throw Error('O valor não cabe no espaço definido: '+mapping.field);target.drawText(value,{x:x!*target.getWidth(),y:(1-y!)*target.getHeight(),size:size!,font})}}
 if(form.getFields().length){form.updateFieldAppearances(font);form.flatten()}
 for(const page of pages){page.node.delete(PDFName.of('AA'));page.node.delete(PDFName.of('Annots'))}pdf.catalog.delete(PDFName.of('OpenAction'));pdf.catalog.delete(PDFName.of('AA'));pdf.catalog.delete(PDFName.of('Names'));return pdf.save()
}
