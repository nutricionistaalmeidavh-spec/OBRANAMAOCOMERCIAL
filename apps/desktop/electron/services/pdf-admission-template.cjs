const {PDFDocument,PDFTextField,StandardFonts,PDFName}=require('pdf-lib')
const LIMIT=1024*1024
const PREFIX='<!--OBRA_PDF_TEMPLATE:'
const SUFFIX='-->'
function encodePdfTemplate(spec){return PREFIX+JSON.stringify(spec).replace(/-->/g,'\\u002d\\u002d>')+SUFFIX}
function decodePdfTemplate(html){
  if(typeof html!=='string'||!html.startsWith(PREFIX))return null
  if(!html.endsWith(SUFFIX)||html.length>2*LIMIT)throw new Error('Modelo PDF inválido.')
  const value=JSON.parse(html.slice(PREFIX.length,-SUFFIX.length))
  if(value?.version!==1||typeof value.pdf!=='string'||!Array.isArray(value.mappings)||value.mappings.length>300)throw new Error('Modelo PDF inválido.')
  return value
}
async function importPdfTemplate(bytes){
  if(bytes.length>LIMIT||bytes.length<5)throw new Error('Selecione um PDF de até 1 MB.')
  const pdf=await PDFDocument.load(bytes,{ignoreEncryption:false})
  const pages=pdf.getPages().map(page=>({width:page.getWidth(),height:page.getHeight(),rotation:page.getRotation().angle}))
  if(!pages.length||pages.length>30)throw new Error('Selecione um PDF com até 30 páginas.')
  const fields=pdf.getForm().getFields().filter(field=>field instanceof PDFTextField).map(field=>field.getName())
  return {version:1,pdf:Buffer.from(bytes).toString('base64'),pages,fields,mappings:[]}
}
function valueFor(mapping,values){
  if(!mapping||typeof mapping.field!=='string'||!Object.hasOwn(values,mapping.field)||values[mapping.field]===null||values[mapping.field]===undefined||String(values[mapping.field]).trim()==='')throw new Error('Variável sem valor: '+String(mapping?.field||''))
  return String(values[mapping.field])
}
async function fillPdfTemplate(spec,values){
  const bytes=Buffer.from(spec.pdf,'base64')
  if(bytes.length>LIMIT||!Array.isArray(spec.mappings)||!spec.mappings.length||spec.mappings.length>300)throw new Error('Configure os campos do PDF antes de emitir.')
  const pdf=await PDFDocument.load(bytes,{ignoreEncryption:false}),form=pdf.getForm(),font=await pdf.embedFont(StandardFonts.Helvetica),pages=pdf.getPages()
  const seen=new Set()
  for(const mapping of spec.mappings){
    const value=valueFor(mapping,values)
    if(typeof mapping.target==='string'){
      if(seen.has(mapping.target))throw new Error('Campo PDF duplicado.')
      seen.add(mapping.target)
      form.getTextField(mapping.target).setText(value)
    }else{
      const {page,x,y,size}=mapping
      if(!Number.isInteger(page)||!pages[page]||![x,y,size].every(Number.isFinite)||x<0||x>=1||y<=0||y>1||size<6||size>36)throw new Error('Posição do campo PDF inválida.')
      const p=pages[page]
      if(p.getRotation().angle!==0)throw new Error('Posicionamento em página rotacionada não suportado. Normalize a rotação no modelo.')
      if(font.widthOfTextAtSize(value,size)>p.getWidth()*(1-x))throw new Error('O valor não cabe no espaço definido: '+mapping.field)
      p.drawText(value,{x:x*p.getWidth(),y:(1-y)*p.getHeight(),size,font})
    }
  }
  if(form.getFields().length){form.updateFieldAppearances(font);form.flatten()}
  for(const page of pages){page.node.delete(PDFName.of('AA'));page.node.delete(PDFName.of('Annots'))}
  pdf.catalog.delete(PDFName.of('OpenAction'));pdf.catalog.delete(PDFName.of('AA'));pdf.catalog.delete(PDFName.of('Names'))
  return pdf.save()
}
module.exports={encodePdfTemplate,decodePdfTemplate,importPdfTemplate,fillPdfTemplate}
