const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { createRequire } = require('node:module')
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
  const m=/^(\d{2})[./-](\d{2})[./-](\d{4})$/.exec(value||'')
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
    const address=lookup('ENDERE[ÇC]O\\b|LOGRADOURO\\b',/[^\n]+/)
    const m=address.match(/^(.+?),\s*(\d+[A-Za-z]?)(?:\s|$)/)
    if(m){put('endereco_logradouro',m[1].trim());put('endereco_numero',m[2])}else put('endereco_logradouro',address)
    put('endereco_bairro',lookup('BAIRRO\\b',/^[\p{L} .'-]{2,80}$/u))
    put('endereco_cidade',lookup('CIDADE\\b|MUNIC[ÍI]PIO\\b',/^[\p{L} .'-]{2,80}$/u))
    put('endereco_uf',lookup('UF\\b',/^[A-Z]{2}$/))
    return fields
  }
  if(!['RG','CIN','CNH','CTPS'].includes(category))return fields
  put('nome',lookup('NOME COMPLETO\\b|NOME\\b',/^[\p{L}][\p{L} .'-]{3,100}$/u))
  const cpf=lookup('CPF\\b',/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/)
  if(validCpf(cpf))put('cpf',cpf.replace(/\D/g,''))
  put('data_nascimento',isoDate(lookup('DATA DE NASCIMENTO\\b|NASCIMENTO\\b',/\b\d{2}[./-]\d{2}[./-]\d{4}\b/)))
  put('rg',lookup('RG\\b|REGISTRO GERAL\\b',/^[0-9.Xx-]{5,16}$/))
  put('rg_orgao',lookup('[ÓO]RG[ÃA]O EXPEDIDOR\\b|[ÓO]RG[ÃA]O EMISSOR\\b',/^[\p{L} /-]{2,30}$/u))
  put('mae',lookup('NOME DA M[ÃA]E\\b|M[ÃA]E\\b',/^[\p{L}][\p{L} .'-]{3,100}$/u))
  put('pai',lookup('NOME DO PAI\\b|PAI\\b',/^[\p{L}][\p{L} .'-]{3,100}$/u))
  if(category==='CNH'){
    put('cnh',lookup('N[ÚU]MERO DE REGISTRO\\b|N[º°] REGISTRO\\b|CNH\\b',/^\d{11}$/))
    put('cnh_categoria',lookup('CATEGORIA\\b|CAT\\. HAB\\.',/^[ABCDE]{1,2}$/))
  }
  if(category==='CTPS')put('ctps',lookup('CTPS\\b|N[ÚU]MERO DA CTPS\\b',/^\d{5,11}$/))
  return fields
}
async function recognizeLocal(images){
  const packaged=process.resourcesPath&&path.join(process.resourcesPath,'rh-ocr','package.json')
  const req=packaged&&fs.existsSync(packaged)?createRequire(packaged):require
  const {createWorker,OEM}=req('tesseract.js')
  const langPath=path.join(path.dirname(req.resolve('@tesseract.js-data/por/package.json')),'4.0.0_best_int')
  if(!fs.existsSync(path.join(langPath,'por.traineddata.gz')))throw new Error('O idioma português do OCR não está instalado com o aplicativo.')
  const worker=await createWorker('por',OEM.LSTM_ONLY,{langPath,cacheMethod:'none',gzip:true})
  try{
    const parts=[]
    for(const image of images){
      if(typeof image!=='string'||image.length>16*1024*1024||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image))throw new Error('Imagem OCR inválida.')
      const bytes=Buffer.from(image.slice(image.indexOf(',')+1),'base64')
      if(bytes.length>LIMIT)throw new Error('Imagem OCR excede o limite.')
      const result=await worker.recognize(bytes)
      parts.push(String(result.data.text||'').slice(0,65536))
    }
    return parts.join('\n')
  }finally{await worker.terminate()}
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
    const token=crypto.randomUUID()
    for(const [key,item] of this.pending)if(Date.now()-item.created>3600000)this.pending.delete(key)
    if(this.pending.size>=12)throw new Error('Limite de documentos pendentes. Confirme ou descarte os anteriores.')
    this.pending.set(token,{file,hash,category,created:Date.now()})
    const mime=ext==='.pdf'?'application/pdf':ext==='.png'?'image/png':ext==='.webp'?'image/webp':'image/jpeg'
    return {token,category,name:path.basename(file),preview:ext==='.pdf'?null:'data:'+mime+';base64,'+bytes.toString('base64'),pdf:ext==='.pdf'?bytes.toString('base64'):null,fields:{},warning:''}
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
  async recognize({token,images=[],directText=''}){
    const item=this.pending.get(token)
    if(!item||Date.now()-item.created>3600000)throw new Error('Seleção expirada.')
    if(!Array.isArray(images)||images.length>3||typeof directText!=='string'||directText.length>200000)throw new Error('Conteúdo de OCR inválido.')
    if(this.recognitionBusy)throw new Error('Aguarde a leitura em andamento.')
    this.recognitionBusy=true
    try{const text=images.length?await recognizeLocal(images):'';return extractFields(item.category,directText+'\n'+text)}
    finally{this.recognitionBusy=false}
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
module.exports={AdmissionIntake,extractFields,validCpf,isoDate,recognizeLocal}
