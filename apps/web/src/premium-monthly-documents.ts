import {PDFDocument,StandardFonts,rgb,type PDFFont,type PDFPage} from 'pdf-lib';
import {employeeIdentityIssues,formatCnpj,formatCpf} from '../../desktop/electron/services/employee-identity.mjs';
import {admissionOf,beforeAdmission} from '../../desktop/src/utils/admission';
import {locationTree} from '../../desktop/electron/services/location-pdf-core.mjs';
type Row=Record<string,any>;
export type MonthlyContext={employee:Row;company:Row;cargo:Row|null;point:Row;marks:Row[];benefits:Row[]};
const MONTHS=['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
export const competenceTitle=(value:string)=>{const [year,month]=value.split('-');return MONTHS[Number(month)-1]+'/'+year};
export const brl=(cents:unknown)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format((Number(cents)||0)/100).replace(/\u00a0/g,' ');
const clean=(value:unknown)=>String(value??'').replace(/[–—]/g,'-').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[\r\n\t]+/g,' ').replace(/[^\x20-\xff]/g,'?');
const ink=rgb(.07,.07,.07),line=rgb(.27,.27,.27),shade=rgb(.93,.945,.96);
function wrap(value:unknown,font:PDFFont,size:number,width:number){
 const lines:string[]=[];let current='';
 for(let word of clean(value).split(' ')){
  while(font.widthOfTextAtSize(word,size)>width){let cut=word.length;while(cut>1&&font.widthOfTextAtSize(word.slice(0,cut),size)>width)cut--;if(current){lines.push(current);current=''}lines.push(word.slice(0,cut));word=word.slice(cut)}
  const next=current?current+' '+word:word;
  if(font.widthOfTextAtSize(next,size)<=width)current=next;else{lines.push(current);current=word}
 }
 lines.push(current);return lines;
}
function cell(page:PDFPage,text:unknown,x:number,top:number,width:number,height:number,font:PDFFont,size:number,options:{fill?:boolean;center?:boolean}={}){
 page.drawRectangle({x,y:top-height,width,height,borderColor:line,borderWidth:.6,...(options.fill?{color:shade}:{})});
 const lines=wrap(text,font,size,width-8);let y=top-(height-lines.length*(size+2))/2-size;
 for(const item of lines){page.drawText(item,{x:options.center?x+(width-font.widthOfTextAtSize(item,size))/2:x+4,y,size,font,color:ink});y-=size+2}
}
export function assertMonthlyIdentity({employee,company,cargo}:MonthlyContext){
 const issues=employeeIdentityIssues(employee,company);if(!String(cargo?.nome||'').trim())issues.push('cargo/função');
 if(issues.length)throw Error('Complete o cadastro de '+String(employee.nome||'funcionário')+' antes de gerar documentos mensais: '+issues.join(', ')+'.');
}
/** Ficha de ponto no layout do Desktop. Só imprime marcações registradas; não cria horários. */
export async function buildPointPdf(context:MonthlyContext){
 const {employee,company,cargo,point}=context,marks=context.marks.filter(row=>!beforeAdmission(employee,row.data));if(!marks.length)throw Error('Registre as marcações antes de gerar a ficha de ponto.');
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),page=doc.addPage([841.89,595.28]),margin=26,width=841.89-margin*2,title=competenceTitle(point.competencia);
 const heading='FICHA DE PONTO - '+title;page.drawText(clean(heading),{x:(841.89-bold.widthOfTextAtSize(clean(heading),16))/2,y:553,size:16,font:bold,color:ink});
 const meta=[['Empregador: '+company.razao_social,'CNPJ: '+formatCnpj(company.cnpj),'Empregado: '+employee.nome,'CPF: '+formatCpf(employee.cpf)],['Função: '+cargo?.nome,'Nº ordem: '+(employee.matricula||employee.id),'Horário: '+point.jornada_inicio+' às '+point.jornada_fim,'Intervalo: '+point.intervalo_inicio+' às '+point.intervalo_fim]],shares=[.32,.18,.32,.18];
 let top=540;for(const row of meta){let x=margin;row.forEach((text,i)=>{cell(page,text,x,top,width*shares[i],24,font,8);x+=width*shares[i]});top-=24}
 top-=8;const half=(width-10)/2,cols=[.08,.15,.15,.15,.15,.32],heads=['Dia','Manhã entrada','Manhã saída','Tarde entrada','Tarde saída','Observação'],height=22.5;
 [marks.slice(0,16),marks.slice(16)].forEach((rows,side)=>{
  const left=margin+side*(half+10);let y=top;const draw=(values:unknown[],face:PDFFont,fill=false)=>{let x=left;values.forEach((value,i)=>{cell(page,value,x,y,half*cols[i],height,face,7.5,{center:true,fill});x+=half*cols[i]});y-=height};
  draw(heads,bold,true);for(const row of rows)draw([Number(String(row.data).slice(-2)),row.entrada,row.intervalo_saida,row.intervalo_entrada,row.saida,row.tipo==='trabalho'?row.observacoes:String(row.tipo).toUpperCase()],font);
 });
 for(const [text,x] of [['Assinatura do empregado',margin+60],['Assinatura do empregador',841.89-margin-300]] as const){page.drawLine({start:{x,y:46},end:{x:x+240,y:46},thickness:.7,color:ink});page.drawText(text,{x:x+120-font.widthOfTextAtSize(text,8)/2,y:36,size:8,font,color:ink})}
 const note='Declaro que as marcações acima correspondem à jornada realizada no período.';page.drawText(note,{x:(841.89-font.widthOfTextAtSize(note,7.5))/2,y:18,size:7.5,font,color:line});
 return doc.save();
}
/** Um recibo por benefício, com os mesmos campos do Desktop (data no dia 5 da competência, ou na admissão se ela for depois). */
export async function buildReceiptPdf(context:MonthlyContext){
 const {employee,company,cargo,point,benefits}=context;if(!benefits.length)return null;
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),margin=40,width=595.28-margin*2,title=competenceTitle(point.competencia),date=(admissionOf(employee)>point.competencia+'-05'?admissionOf(employee):point.competencia+'-05').split('-').reverse().join('/'),block=208;
 let page!:PDFPage,top=0;const start=()=>{page=doc.addPage([595.28,841.89]);const heading=clean('RECIBOS DE BENEFÍCIOS - '+title);page.drawText(heading,{x:(595.28-bold.widthOfTextAtSize(heading,14))/2,y:795,size:14,font:bold,color:ink});top=778};
 start();
 for(const item of benefits){
  if(top-block<margin)start();
  page.drawRectangle({x:margin,y:top-block+12,width,height:block-12,borderColor:line,borderWidth:1.2});
  let y=top;const row=(values:unknown[],shares:number[],height=22,face:PDFFont=font,fill=false)=>{let x=margin;values.forEach((value,i)=>{cell(page,value,x,y,width*shares[i],height,i===0&&fill?bold:face,9,{fill});x+=width*shares[i]});y-=height};
  row([employee.nome,cargo?.nome,'Competência: '+title],[.46,.24,.3],26,font,true);
  row(['Benefício','Valor'],[.7,.3],20,bold,true);row([item.descricao,brl(item.valor_centavos)],[.7,.3]);
  row(['Empregador: '+company.razao_social,'CNPJ: '+formatCnpj(company.cnpj)],[.6,.4],24);row(['Empregado: '+employee.nome,'CPF: '+formatCpf(employee.cpf)],[.6,.4],24);
  row(['Data: '+date,'Função: '+(cargo?.nome||'')],[.6,.4]);row(['Declaro ter recebido o valor acima referente a '+item.descricao+' da competência '+title+'.'],[1],26);
  const sign=clean(employee.nome+' - assinatura');page.drawLine({start:{x:margin+width*.5,y:y-16},end:{x:margin+width-12,y:y-16},thickness:.7,color:ink});page.drawText(sign.slice(0,60),{x:margin+width*.5,y:y-26,size:8,font,color:ink});
  top-=block;
 }
 return doc.save();
}
export async function mergePdfs(files:Uint8Array[]){
 const merged=await PDFDocument.create();
 for(const bytes of files){const source=await PDFDocument.load(bytes);for(const page of await merged.copyPages(source,source.getPageIndices()))merged.addPage(page)}
 return merged.save();
}
/** Mapa de pavimentos e locais, com pendências e progresso, igual ao do Desktop. */
export async function buildLocationsPdf({work,rows,counts,progress}:{work:Row;rows:Row[];counts:any;progress:Record<string,number>|null}){
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),margin=34,columns=locationTree(rows) as {root:Row|null;items:{row:Row;depth:number}[]}[],perPage=6,gap=8,width=(841.89-margin*2-gap*(perPage-1))/perPage;
 const total=(id:unknown)=>counts?.byLocal?.[String(id)]?.total||0,start=()=>{const page=doc.addPage([841.89,595.28]);page.drawText(clean('Locais da obra - '+work.nome).slice(0,90),{x:margin,y:548,size:15,font:bold,color:rgb(.09,.19,.37)});page.drawText(clean(rows.length+' locais · '+(counts?.open??0)+' pendências abertas na obra · Gerado em '+new Date().toLocaleString('pt-BR')),{x:margin,y:533,size:8.5,font,color:line});return page};
 let page=start();if(!columns.length)page.drawText('Nenhum local cadastrado.',{x:margin,y:500,size:10,font});
 let slot=0;
 const place=()=>{if(slot===perPage){page=start();slot=0}return margin+slot++*(width+gap)};
 for(const {root,items} of columns){
  let x=place(),y=515;const label=root?root.nome:'Direto na obra',pct=root?progress?.[String(root.nivel)]:undefined;
  const head=()=>{page.drawRectangle({x,y:y-36,width,height:36,color:rgb(.933,.929,.996),borderColor:rgb(.5,.47,.87),borderWidth:.8});page.drawText(wrap(label+(root&&total(root.id)?' ('+total(root.id)+')':''),bold,8.5,width-10)[0],{x:x+5,y:y-13,size:8.5,font:bold});if(root)page.drawText(clean('Pavimento '+root.nivel+(pct===undefined||pct===null?'':' · '+Math.round(pct)+'% concluído')),{x:x+5,y:y-27,size:7,font,color:line});y-=48};
  head();
  for(const {row,depth} of items){
   const indent=Math.min(depth,5)*7,lines=wrap(row.nome+(total(row.id)?' ('+total(row.id)+')':''),font,8,width-10-indent);
   if(y-lines.length*10<margin){x=place();y=515;head()}
   for(const text of lines){page.drawText(text,{x:x+5+indent,y,size:8,font,color:total(row.id)?rgb(.64,.15,.11):ink});y-=10}y-=3;
  }
 }
 return doc.save();
}
