import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import {assertDocumentWork,saveDocumentWithLinks} from './document-metadata-core.mjs'

const SERVER_URI=/^server:\/\/file\/([a-zA-Z0-9._-]+)$/
const safeName=value=>String(value||'arquivo').replace(/[<>:"/\\|?*\x00-\x1F]/g,'-').replace(/[. ]+$/g,'').slice(0,120)||'arquivo'
const sha256=buffer=>createHash('sha256').update(buffer).digest('hex')

export class DocumentStorageService {
  constructor({repository,filesDir,maxBytes=25*1024*1024}={}){
    if(!repository?.connection||!repository?.save)throw new Error('Repositório documental central indisponível.')
    if(!filesDir)throw new Error('Diretório documental central não informado.')
    this.repository=repository;this.filesDir=path.resolve(filesDir);this.maxBytes=maxBytes
    fs.mkdirSync(this.filesDir,{recursive:true})
  }
  get db(){return this.repository.connection()}
  bytes(contentBase64){
    if(typeof contentBase64!=='string'||!contentBase64)throw new Error('Conteúdo do arquivo não informado.')
    const value=Buffer.from(contentBase64,'base64')
    if(!value.length)throw new Error('Arquivo vazio não pode ser armazenado.')
    if(value.length>this.maxBytes)throw new Error('Arquivo excede o limite de 25 MB do servidor local.')
    return value
  }
  assertWork(document){return assertDocumentWork(this.repository,document)}
  storeFileRecord(data,contentBase64){
    const bytes=this.bytes(contentBase64)
    const extension=String(data?.extensao||path.extname(String(data?.nome_original||''))||'').toLowerCase().slice(0,20)
    const storageName=`${randomUUID()}${extension}`
    const destination=path.join(this.filesDir,storageName)
    fs.writeFileSync(destination,bytes,{flag:'wx'})
    try{
      let saved=this.repository.save('arquivos',{
        nome_original:safeName(data?.nome_original||storageName),
        nome_armazenado:storageName,
        caminho:`pending://${storageName}`,
        tamanho:bytes.length,
        extensao:extension||null,
        mime_type:data?.mime_type||null,
        hash:sha256(bytes),
        origem:data?.origem||'importado'
      })
      saved=this.repository.save('arquivos',{...saved,id:saved.id,caminho:`server://file/${saved.id}`})
      return saved
    }catch(error){try{fs.unlinkSync(destination)}catch{};throw error}
  }
  storeMissingFileRecord(data){
    const saved=this.repository.save('arquivos',{
      nome_original:safeName(data?.nome_original),nome_armazenado:randomUUID(),
      caminho:'missing://file/pending',tamanho:data?.tamanho||0,extensao:data?.extensao||null,
      mime_type:data?.mime_type||null,hash:data?.hash||null,origem:data?.origem||'importado'
    })
    return this.repository.save('arquivos',{...saved,caminho:`missing://file/${saved.id}`})
  }
  pendingFiles(){
    return this.db.prepare("SELECT id,nome_original,tamanho,hash FROM arquivos WHERE caminho LIKE 'missing://file/%' ORDER BY id").all()
  }
  recoverFile(id,contentBase64){
    const bytes=this.bytes(contentBase64)
    this.db.exec('BEGIN IMMEDIATE')
    let destination
    try{
      const file=this.repository.get('arquivos',Number(id))
      if(!file||file.deleted_at||!String(file.caminho).startsWith('missing://file/'))throw new Error('Somente arquivos históricos pendentes podem ser recuperados.')
      if(!/^[a-f0-9]{64}$/i.test(String(file.hash||''))||sha256(bytes)!==String(file.hash).toLowerCase())throw new Error('O conteúdo não corresponde ao documento histórico. Nenhum arquivo foi substituído.')
      const extension=path.extname(safeName(file.nome_original)).slice(0,20)
      const storageName=`${randomUUID()}${extension}`
      destination=path.join(this.filesDir,storageName)
      fs.writeFileSync(destination,bytes,{flag:'wx'})
      const saved=this.repository.save('arquivos',{...file,nome_armazenado:storageName,caminho:`server://file/${file.id}`,tamanho:bytes.length})
      this.db.exec('COMMIT')
      return saved
    }catch(error){try{this.db.exec('ROLLBACK')}catch{};if(destination)try{fs.unlinkSync(destination)}catch{};throw error}
  }
  store({file,document}={}){
    this.assertWork(document||{})
    const bytes=this.bytes(file?.contentBase64)
    const extension=String(path.extname(String(file?.name||''))||'').toLowerCase().slice(0,20)
    const storageName=`${randomUUID()}${extension}`
    const destination=path.join(this.filesDir,storageName)
    fs.writeFileSync(destination,bytes,{flag:'wx'})
    this.db.exec('BEGIN IMMEDIATE')
    try{
      let savedFile=this.repository.save('arquivos',{
        nome_original:safeName(file?.name||storageName),nome_armazenado:storageName,caminho:`pending://${storageName}`,
        tamanho:bytes.length,extensao:extension||null,mime_type:file?.mimeType||null,hash:sha256(bytes),origem:file?.origin||'importado'
      })
      savedFile=this.repository.save('arquivos',{...savedFile,id:savedFile.id,caminho:`server://file/${savedFile.id}`})
      const savedDocument=saveDocumentWithLinks(this.repository,savedFile,document)
      this.db.exec('COMMIT')
      return{file:savedFile,document:savedDocument}
    }catch(error){try{this.db.exec('ROLLBACK')}catch{};try{fs.unlinkSync(destination)}catch{};throw error}
  }
  pathFor(file){
    if(String(file?.caminho||'').startsWith('missing://file/'))throw new Error('Documento histórico pendente: recupere o arquivo por backup na Central de documentos.')
    const stored=String(file?.nome_armazenado||'')
    if(!stored||stored!==path.basename(stored))throw new Error('Arquivo central inválido.')
    const target=path.resolve(this.filesDir,stored)
    if(path.dirname(target)!==this.filesDir||!fs.existsSync(target))throw new Error('Arquivo central não encontrado.')
    return target
  }
  read(id){
    const file=this.repository.get('arquivos',Number(id))
    if(!file)throw new Error('Arquivo central não encontrado.')
    return{file,bytes:fs.readFileSync(this.pathFor(file))}
  }
  removeFile(id){
    const file=this.repository.get('arquivos',Number(id))
    if(!file)return false
    try{fs.unlinkSync(this.pathFor(file))}catch{}
    return this.repository.remove('arquivos',Number(id))
  }
  deleteDocument(id,{deletePhysical=false}={}){
    const document=this.repository.get('documentos',Number(id))
    if(!document)return true
    const fileId=Number(document.arquivo_id||0)
    this.db.exec('BEGIN IMMEDIATE')
    try{
      for(const [table,column] of [['rdo_anexos','documento_id'],['medicao_anexos','documento_id'],['contrato_anexos','documento_id'],['pedido_compra_anexos','documento_id']]){
        try{this.db.prepare(`DELETE FROM ${table} WHERE ${column}=?`).run(Number(id))}catch{}
      }
      this.repository.remove('documentos',Number(id))
      this.db.exec('COMMIT')
    }catch(error){try{this.db.exec('ROLLBACK')}catch{};throw error}
    if(fileId&&deletePhysical){
      const refs=Number(this.db.prepare('SELECT COUNT(*) n FROM documentos WHERE arquivo_id=? AND deleted_at IS NULL').get(fileId)?.n||0)
      if(!refs)this.removeFile(fileId)
    }
    return true
  }
}

export function fileIdFromServerUri(value){
  const match=String(value||'').match(SERVER_URI)
  return match?match[1]:null
}
