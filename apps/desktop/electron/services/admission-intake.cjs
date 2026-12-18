const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { promisify } = require('node:util')
const { execFile } = require('node:child_process')
const execute = promisify(execFile)
const LIMIT = 12 * 1024 * 1024
const types = ['RG','CIN','CNH','Comprovante de residência','CTPS','Outro']
function validCpf(value) {
  const n=String(value).replace(/\D/g,'')
  if(n.length!==11||/^(\d)\1+$/.test(n))return false
  for(let len=9;len<=10;len++){
    const sum=Array.from(n.slice(0,len)).reduce((s,d,i)=>s+Number(d)*(len+1-i),0)
    if(((sum*10)%11)%10!==Number(n[len]))return false
  }
  return true
}
function isoDate(value){
  const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value||'')
  if(!m)return ''
  const [,d,month,y]=m, iso=y+'-'+month+'-'+d, date=new Date(iso+'T12:00:00Z')
  return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===iso?iso:''
}
function extractFields(category,text){
  const fields={}, lines=String(text||'').replace(/\r/g,'').split('\n')
  const lookup=(labels,pattern)=>{for(let i=0;i<lines.length;i++){
    const m=lines[i].match(new RegExp('^\\s*(?:'+labels+')\\s*[:\\-]?\\s*(.*)$','iu'))
    if(!m)continue
    const value=(m[1].trim()||lines[i+1]||'').match(pattern)?.[0]?.trim()
    if(value)return value
  }return ''}
  const put=(k,v)=>{if(v)fields[k]=v}
  if(category==='Comprovante de residência'){
    put('cep',lookup('CEP\\b',/\b\d{5}-?\d{3}\b/).replace(/\D/g,''))
    const address=lookup('ENDEREÇO\\b|LOGRADOURO\\b',/[^\n]+/)
    const m=address.match(/^(.+?),\s*(\d+[A-Za-z]?)(?:\s|$)/)
    if(m){put('endereco_logradouro',m[1].trim());put('endereco_numero',m[2])}else put('endereco_logradouro',address)
    put('endereco_bairro',lookup('BAIRRO\\b',/^[\p{L} .'-]{2,80}$/u))
    put('endereco_cidade',lookup('CIDADE\\b|MUNICÍPIO\\b',/^[\p{L} .'-]{2,80}$/u))
    put('endereco_uf',lookup('UF\\b',/^[A-Z]{2}$/))
    return fields
  }
  if(!['RG','CIN','CNH','CTPS'].includes(category))return fields
  put('nome',lookup('NOME COMPLETO\\b|NOME\\b',/^[\p{L}][\p{L} .'-]{3,100}$/u))
  const cpf=lookup('CPF\\b',/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/)
  if(validCpf(cpf))put('cpf',cpf.replace(/\D/g,''))
  put('data_nascimento',isoDate(lookup('DATA DE NASCIMENTO\\b|NASCIMENTO\\b',/\b\d{2}\/\d{2}\/\d{4}\b/)))
  put('rg',lookup('RG\\b|REGISTRO GERAL\\b',/^[0-9.Xx-]{5,16}$/))
  put('rg_orgao',lookup('ÓRGÃO EXPEDIDOR\\b|ÓRGÃO EMISSOR\\b',/^[\p{L} /-]{2,30}$/u))
  put('mae',lookup('NOME DA MÃE\\b|MÃE\\b',/^[\p{L}][\p{L} .'-]{3,100}$/u))
  put('pai',lookup('NOME DO PAI\\b|PAI\\b',/^[\p{L}][\p{L} .'-]{3,100}$/u))
  if(category==='CNH'){
    put('cnh',lookup('N[ÚU]MERO DE REGISTRO\\b|N[º°] REGISTRO\\b|CNH\\b',/^\d{11}$/))
    put('cnh_categoria',lookup('CATEGORIA\\b|CAT\\. HAB\\.',/^[ABCDE]{1,2}$/))
  }
  if(category==='CTPS')put('ctps',lookup('CTPS\\b|N[ÚU]MERO DA CTPS\\b',/^\d{5,11}$/))
  return fields
}
function executable(name){
  const bundled=process.resourcesPath&&path.join(process.resourcesPath,'ocr',process.platform==='win32'?name+'.exe':name)
  return bundled&&fs.existsSync(bundled)?bundled:name
}
async function run(name,args){
  try{return (await execute(executable(name),args,{timeout:45000,maxBuffer:1024*1024,windowsHide:true,encoding:'utf8'})).stdout}
  catch(error){
    if(error.code==='ENOENT')throw new Error('Ferramenta OCR local indisponível: '+name+'. Instale explicitamente Tesseract (idioma português) e Poppler para PDFs. Nenhum arquivo foi enviado.')
    throw new Error('Não foi possível ler o documento com '+name+'. Verifique o arquivo e os componentes locais.')
  }
}
async function readOcr(file){
  const ext=path.extname(file).toLowerCase()
  if(ext!=='.pdf')return run('tesseract',[file,'stdout','-l','por','--psm','6'])
  let direct=''
  try{direct=await run('pdftotext',['-f','1','-l','3','-layout',file,'-'])}catch{}
  if(direct.replace(/\s/g,'').length>=40)return direct
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'obra-ocr-'))
  try{
    await run('pdftoppm',['-f','1','-l','3','-r','180','-png',file,path.join(temp,'pagina')])
    const parts=[]
    for(const page of fs.readdirSync(temp).filter(n=>n.endsWith('.png')).sort())parts.push(await run('tesseract',[path.join(temp,page),'stdout','-l','por','--psm','6']))
    return parts.join('\n')
  }finally{fs.rmSync(temp,{recursive:true,force:true})}
}
class AdmissionIntake {
  constructor({dialog,fileService,dataDir,safeStorage}){
    this.dialog=dialog;this.fileService=fileService;this.dataDir=dataDir;this.safeStorage=safeStorage;this.pending=new Map()
  }
  async choose({category}){
    if(!types.includes(category))throw new Error('Categoria inválida.')
    const result=await this.dialog.showOpenDialog({title:'Selecionar documento pessoal',properties:['openFile'],filters:[{name:'Documentos',extensions:['pdf','jpg','jpeg','png','webp']}]})
    if(result.canceled||!result.filePaths[0])return null
    const file=result.filePaths[0],stat=fs.statSync(file),ext=path.extname(file).toLowerCase()
    if(!stat.isFile()||!['.pdf','.jpg','.jpeg','.png','.webp'].includes(ext)||stat.size<1||stat.size>LIMIT)throw new Error('Selecione um PDF ou imagem de até 12 MB.')
    const bytes=fs.readFileSync(file)
    const hash=crypto.createHash('sha256').update(bytes).digest('hex')
    let text='',warning=''
    try{text=await readOcr(file)}catch(error){warning=error.message}
    const token=crypto.randomUUID()
    for(const [key,item] of this.pending)if(Date.now()-item.created>3600000)this.pending.delete(key)
    if(this.pending.size>=12)throw new Error('Limite de documentos pendentes. Confirme ou descarte os anteriores.')
    this.pending.set(token,{file,hash,category,created:Date.now()})
    const mime=ext==='.pdf'?'application/pdf':ext==='.png'?'image/png':ext==='.webp'?'image/webp':'image/jpeg'
    return {token,category,name:path.basename(file),preview:ext==='.pdf'?null:'data:'+mime+';base64,'+bytes.toString('base64'),fields:extractFields(category,text),warning}
  }
  discard({token}){this.pending.delete(token);return true}
  async attach({token,employeeId}){
    const item=this.pending.get(token)
    if(!item||Date.now()-item.created>3600000)throw new Error('Seleção expirada. Importe o documento novamente.')
    if(!Number.isInteger(Number(employeeId))||Number(employeeId)<1)throw new Error('Funcionário inválido.')
    const bytes=fs.readFileSync(item.file)
    if(bytes.length>LIMIT||crypto.createHash('sha256').update(bytes).digest('hex')!==item.hash)throw new Error('O arquivo original mudou. Importe novamente.')
    const result=await this.fileService.importForEmployee({funcionario_id:Number(employeeId),categoria:item.category,title:item.category,status_assinatura:'geral'},item.file)
    if(result)this.pending.delete(token)
    return result
  }
  async pdfPage({pdf,page}){
    if(typeof pdf!=='string'||pdf.length>1400000||!Number.isInteger(page)||page<0||page>=30)throw new Error('Prévia PDF inválida.')
    const bytes=Buffer.from(pdf,'base64')
    if(bytes.length>1024*1024||bytes.subarray(0,5).toString()!=='%PDF-')throw new Error('Prévia PDF inválida.')
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'obra-pdf-preview-'))
    try{
      const input=path.join(dir,'source.pdf'),output=path.join(dir,'preview')
      fs.writeFileSync(input,bytes,{mode:0o600})
      await run('pdftoppm',['-f',String(page+1),'-l',String(page+1),'-scale-to','1200','-singlefile','-png',input,output])
      const image=fs.readFileSync(output+'.png')
      return 'data:image/png;base64,'+image.toString('base64')
    }finally{fs.rmSync(dir,{recursive:true,force:true})}
  }
  draftPath(key){
    if(!/^(new|\d+)$/.test(String(key)))throw new Error('Rascunho inválido.')
    return path.join(this.dataDir,'rh-admission-draft-'+key+'.enc')
  }
  requireEncryption(){
    if(!this.safeStorage?.isEncryptionAvailable()||this.safeStorage.getSelectedStorageBackend?.()==='basic_text')throw new Error('Criptografia segura indisponível; rascunho não será salvo.')
  }
  saveDraft({key,form,step}){
    this.requireEncryption()
    const value=JSON.stringify({form,step})
    if(value.length>128*1024)throw new Error('Rascunho excede o tamanho permitido.')
    const dest=this.draftPath(key),temp=dest+'.tmp'
    fs.writeFileSync(temp,this.safeStorage.encryptString(value),{mode:0o600})
    fs.renameSync(temp,dest);return true
  }
  readDraft({key}){
    const file=this.draftPath(key)
    if(!fs.existsSync(file))return null
    this.requireEncryption()
    return JSON.parse(this.safeStorage.decryptString(fs.readFileSync(file)))
  }
  clearDraft({key}){fs.rmSync(this.draftPath(key),{force:true});return true}
}
module.exports={AdmissionIntake,extractFields,validCpf,isoDate}
