import {canAct,teamAccess} from '../../desktop/src/utils/teamAccess';
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import {registryFields,type RegistryKind} from '../../desktop/src/components/RegistryFields';

const MAX_UPLOAD=25*1024*1024,MAX_ROWS=1000,MAX_COLS=64,MAX_SHEET_BYTES=5*1024*1024;
export function safeDownloadName(name:string){return String(name||'arquivo').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,120)||'arquivo'}
export function downloadBytes(data:Uint8Array|string,name:string,type='application/octet-stream'){
 const blob=new Blob([typeof data==='string'?data:new Uint8Array(data)],{type});
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=safeDownloadName(name);document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
 return a.download;
}
export function bytesToBase64(bytes:Uint8Array){
 let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(binary);
}
export async function toUpload(file:File){
 if(!file.size||file.size>MAX_UPLOAD)throw Error('Selecione um arquivo de até 25 MB.');
 return {name:safeDownloadName(file.name),mimeType:file.type||'application/octet-stream',contentBase64:bytesToBase64(new Uint8Array(await file.arrayBuffer()))};
}
function csvDelimiter(text:string){
 let quoted=false,semi=0,comma=0,tab=0;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){i++;continue}quoted=!quoted}else if(!quoted){if(c==='\r'||c==='\n')break;if(c===';')semi++;if(c===',')comma++;if(c==='\t')tab++}}
 return tab>Math.max(semi,comma)?'\t':semi>=comma?';':',';
}
export function parseCsv(raw:string):string[][]{
 const text=raw.replace(/^\ufeff/,'');if(!text.trim())throw Error('Planilha vazia.');
 const sep=csvDelimiter(text),rows:string[][]=[];let row:string[]=[],field='',quoted=false,closed=false;
 const addField=()=>{row.push(field);field='';closed=false;if(row.length>MAX_COLS)throw Error('Colunas acima do limite.');};
 const addRow=()=>{addField();rows.push(row);row=[];if(rows.length>MAX_ROWS+1)throw Error('Mais de 1.000 linhas por importação.');};
 for(let i=0;i<text.length;i++){const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++}else{quoted=false;closed=true}}else field+=c;continue}
  if(c===sep){addField();continue}
  if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;addRow();continue}
  if(closed)throw Error('CSV inválido após campo entre aspas.');
  if(c==='"'){if(field)throw Error('Aspas inválidas no CSV.');quoted=true;continue}
  field+=c;
 }
 if(quoted)throw Error('CSV com aspas não fechadas.');
 if(field||row.length||closed)addRow();
 return rows;
}
// Inspect ZIP central directory before ExcelJS decompresses XLSX. Reject ZIP64,
// excessive expansion and malformed archives instead of processing arbitrary ZIPs.
function assertSafeWorkbook(bytes:Uint8Array){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1;
 for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(view.getUint32(i,true)===0x06054b50&&i+22+view.getUint16(i+20,true)===bytes.length){end=i;break}
 if(end<0)throw Error('Arquivo XLSX inválido.');
 const count=view.getUint16(end+10,true),offset=view.getUint32(end+16,true),size=view.getUint32(end+12,true);
 if(view.getUint16(end+4,true)||view.getUint16(end+6,true)||count>2000||offset+size>end)throw Error('Arquivo XLSX excede os limites.');
 let pos=offset,total=0;
 for(let i=0;i<count;i++){
  if(pos+46>offset+size||view.getUint32(pos,true)!==0x02014b50)throw Error('Diretório XLSX inválido.');
  const compressed=view.getUint32(pos+20,true),expanded=view.getUint32(pos+24,true);
  total+=expanded;if(total>40*1024*1024||expanded>20*1024*1024||expanded>Math.max(1024*1024,compressed*200))throw Error('Expansão XLSX acima do limite.');
  pos+=46+view.getUint16(pos+28,true)+view.getUint16(pos+30,true)+view.getUint16(pos+32,true);
 }
 if(pos!==offset+size)throw Error('Diretório XLSX divergente.');
}
export type Sheet={name:string;rows:string[][]};
export async function readBrowserSpreadsheet(file:File,options:{universal?:boolean}={}):Promise<Sheet[]>{
 if(!file.size||file.size>MAX_SHEET_BYTES)throw Error('Planilha vazia ou acima de 5 MiB.');
 if(/\.csv$/i.test(file.name))return [{name:'CSV',rows:parseCsv(await file.text())}];
 if(!/\.xlsx$/i.test(file.name))throw Error('Selecione CSV ou XLSX sem macros.');
 const bytes=new Uint8Array(await file.arrayBuffer());assertSafeWorkbook(bytes);
 const module=await import('exceljs/dist/exceljs.min.js');const ExcelJS=module.default||module;
 const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(bytes);
 if(workbook.worksheets.length>20)throw Error('Mais de 20 abas.');
 return workbook.worksheets.map((sheet:any)=>{
  if(sheet.rowCount>MAX_ROWS+1||sheet.columnCount>MAX_COLS)throw Error('Aba excede os limites de linhas ou colunas.');
  const rows:string[][]=[];
  for(let r=1;r<=sheet.rowCount;r++){
   const row=sheet.getRow(r),values:string[]=[];
   for(let c=1;c<=sheet.columnCount;c++){const cell=row.getCell(c);if(cell.formula)throw Error('Converta fórmulas em valores antes de importar.');values.push(options.universal&&typeof cell.value==='number'?String(cell.value).replace('.',','):options.universal&&cell.value instanceof Date?cell.value.toISOString().slice(0,10):String(cell.text??''))}
   rows.push(values);
  }
  return {name:String(sheet.name),rows};
 });
}
export function registryTemplate(kind:RegistryKind){return registryFields[kind].join(';')+'\r\n'}
export function validateRegistryRows(kind:RegistryKind,rows:string[][],companyId?:number){
 const fields=registryFields[kind] as readonly string[],required=kind==='empresas'?'razao_social':'nome';
 if(!fields||rows.length<2||rows.length>MAX_ROWS+1)throw Error('Nenhuma linha válida ou limite excedido.');
 if(kind!=='empresas'&&(!Number.isSafeInteger(companyId)||Number(companyId)<1))throw Error('Selecione a empresa de destino.');
 const headers=rows[0].map(value=>value.trim().toLowerCase());
 if(new Set(headers).size!==headers.length||headers.some(value=>!fields.includes(value))||!headers.includes(required))throw Error('Cabeçalhos inválidos. Use o modelo da área.');
 return rows.slice(1).map((row,index)=>{
  if(row.length>headers.length||!String(row[headers.indexOf(required)]||'').trim())throw Error('Linha '+(index+2)+': campo obrigatório ausente ou colunas adicionais.');
  const data=Object.fromEntries(headers.map((key,i)=>[key,String(row[i]??'').trim()]));
  if(Object.values(data).some(value=>value.length>2000))throw Error('Linha '+(index+2)+': campo excede limite.');
  return {...(kind==='empresas'?{}:{empresa_id:companyId}),...data};
 });
}
const cleanText=(value:unknown)=>String(value??'').replace(/[\r\n\t]/g,' ').replace(/[^\x20-\xff]/g,'?');
function fit(text:string,font:any,size:number,max:number){
 let result=cleanText(text);while(result.length&&font.widthOfTextAtSize(result,size)>max)result=result.slice(0,-1);
 return result;
}
// Export adapters also receive computed values from the shared renderer.
export function reportCell(value:unknown,column:string,work?:unknown){
 if(!teamAccess()||!/(?:_centavos|R\$|\b(?:valor|unitário|custo|preço|orçado|contratado|bruto|líquido|descontos|retenções)\b)/i.test(column))return value;
 if(value==null||!canAct('finance','view',work)||/custo.*(?:equipe|pessoal)/i.test(column)&&!canAct('rh','view',work))return 'Sem acesso';
 return value;
}
export async function buildReportPdf(title:string,headers:string[],rows:unknown[][]){
 if(!headers.length||headers.length>12||rows.length>5000)throw Error('Relatório excede os limites.');
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
 const width=841.89,height=595.28,margin=32,col=(width-2*margin)/headers.length;
 let page=doc.addPage([width,height]),y=0;
 const header=()=>{page.drawText(fit(title,bold,16,width-margin*2),{x:margin,y:height-36,size:16,font:bold,color:rgb(.08,.17,.29)});
  headers.forEach((name,i)=>page.drawText(fit(name,bold,10,col-8),{x:margin+i*col,y:height-64,size:10,font:bold}));y=height-84;};
 header();
 for(const row of rows){if(y<margin+18){page=doc.addPage([width,height]);header()}
  const cells=headers.map((_,i)=>{
    let remaining=cleanText(reportCell(row[i],headers[i])),lines:string[]=[];
    while(remaining.length){const line=fit(remaining,font,9,col-8);if(!line)throw Error('Coluna estreita demais.');lines.push(line);remaining=remaining.slice(line.length)}
    return lines.length?lines:[''];
  });
  const heightLines=Math.max(...cells.map(cell=>cell.length));
  for(let line=0;line<heightLines;line++){
    if(y<margin+18){page=doc.addPage([width,height]);header()}
    cells.forEach((cell,i)=>page.drawText(cell[line]||'',{x:margin+i*col,y,size:9,font}));y-=12;
  }
  y-=6;
 }
 const pages=doc.getPages();pages.forEach((p,i)=>p.drawText('Página '+(i+1)+' / '+pages.length,{x:margin,y:16,font,size:8}));
 return doc.save();
}
export type ScanImage={bytes:Uint8Array;mime:string};
export async function buildScanPdf(images:ScanImage[]){
 if(!images.length||images.length>12||images.reduce((sum,item)=>sum+item.bytes.length,0)>MAX_UPLOAD)throw Error('Selecione até 12 páginas, no máximo 25 MB no total.');
 const doc=await PDFDocument.create();
 for(const image of images){if(!['image/png','image/jpeg'].includes(image.mime))throw Error('Use apenas imagens PNG ou JPEG.');
  const embedded=image.mime==='image/png'?await doc.embedPng(image.bytes):await doc.embedJpg(image.bytes);
  if(embedded.width*embedded.height>32_000_000)throw Error('Imagem acima do limite de resolução.');
  const page=doc.addPage([595.28,841.89]),scale=Math.min((595.28-36)/embedded.width,(841.89-36)/embedded.height),w=embedded.width*scale,h=embedded.height*scale;
  page.drawImage(embedded,{x:(595.28-w)/2,y:(841.89-h)/2,width:w,height:h});
 }
 const pdf=await doc.save();if(pdf.length>MAX_UPLOAD)throw Error('PDF excede 25 MB; reduza a resolução das imagens.');return pdf;
}

export async function exportBrowserSpreadsheet(payload:{format?:string;filename?:string;columns:{key:string;label:string}[];rows:Record<string,unknown>[]}){
 const format=payload.format||'xlsx',columns=payload.columns,rows=payload.rows;
 if(!['csv','xlsx'].includes(format)||!Array.isArray(columns)||!columns.length||columns.length>35||!Array.isArray(rows)||rows.length>10000)throw Error('Exportação excede os limites.');
 if(columns.some(column=>typeof column.key!=='string'||!/^[\w.]+$/.test(column.key)||typeof column.label!=='string'||column.label.length>100))throw Error('Coluna inválida.');
 const safe=(value:unknown)=>{if(typeof value==='number'&&Number.isFinite(value))return value;const s=String(value??'');return /^[\t\r\n]/.test(s)||/^[=+@]/.test(s.trimStart())||(/^\s*-/.test(s)&&!/^\s*-\d+(?:[.,]\d+)?\s*$/.test(s))?"'"+s:s};
 const data=[columns.map(column=>column.label),...rows.map(row=>columns.map(column=>safe(reportCell(row[column.key],column.label+' '+column.key,row.obra_id))))];
 const filename=safeDownloadName((payload.filename||'planilha')+'.'+format);
 if(format==='csv'){const csv='\ufeff'+data.map(row=>row.map(value=>'"'+String(value).replace(/"/g,'""')+'"').join(';')).join('\r\n');downloadBytes(csv,filename,'text/csv;charset=utf-8')}
 else{
  const module=await import('exceljs/dist/exceljs.min.js'),ExcelJS=module.default||module,workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet('Dados');
  data.forEach(row=>sheet.addRow(row));sheet.getRow(1).font={bold:true};sheet.views=[{state:'frozen',ySplit:1}];
  downloadBytes(new Uint8Array(await workbook.xlsx.writeBuffer()),filename,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
 }
 return {path:filename,rows:rows.length,format,canceled:false};
}

/** Render the actual shared admission templates as a portable PDF. HTML stays
 * inert (template content is never mounted); styles are not executed. */
export async function renderTemplatePdf(html:string,title:string){
 const holder=document.createElement('template');holder.innerHTML=html;
 holder.content.querySelectorAll('script,style,head,iframe,object,embed,link,meta,svg,video,audio,img').forEach(node=>node.remove());
 const blocks:string[]=[];
 const collect=(node:Node)=>{
  if(node.nodeType===Node.TEXT_NODE){const value=node.textContent?.trim();if(value)blocks.push(value);return}
  if(node.nodeType!==Node.ELEMENT_NODE&&node.nodeType!==Node.DOCUMENT_FRAGMENT_NODE)return;
  const element=node as HTMLElement;
  if(['H1','H2','H3','P','LI','TR'].includes(element.tagName)){
   const value=element.tagName==='TR'?Array.from(element.children).map(child=>child.textContent?.trim()||'').join(' | '):element.textContent?.trim();
   if(value)blocks.push(value);return;
  }
  if(element.classList?.contains('signature')||element.classList?.contains('sign'))blocks.push('________________________________________');
  for(const child of Array.from(node.childNodes))collect(child);
 };
 collect(holder.content);
 if(!blocks.length)throw Error('Modelo sem conteúdo textual.');
 return buildReportPdf(title,['Documento'],blocks.map(text=>[text]));
}
