import { createRequire } from 'node:module'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'

const require=createRequire(import.meta.url)
// Fora do Electron, o pacote devolve só o caminho do executável; o serviço não abre janela neste fluxo.
const { FileService }=require('../electron/services/file-service.cjs')
const { DatabaseService }=require('../electron/services/database.cjs')
let dir:string,db:any,work:any
beforeEach(()=>{
  dir=mkdtempSync(join(tmpdir(),'obranamao-anexo-'))
  db=new DatabaseService({dataDir:dir,migrationsDir:resolve(import.meta.dirname,'../database/migrations')});db.open()
  work=db.save('obras',{empresa_id:db.save('empresas',{razao_social:'Empresa QA'}).id,nome:'Obra A'})
})
afterEach(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
const write=(name:string,content:string|Buffer)=>{const file=join(dir,name);writeFileSync(file,content);return file}

it('guarda o PDF escolhido no formulário e recusa o que não é PDF nem imagem',async()=>{
  const files=new FileService({documentsDir:join(dir,'documentos'),db})
  const document=await files.uploadWorkDocument({obra_id:work.id,categoria:'nota_fiscal',title:'Nota recebida 1'},write('nota.pdf','%PDF-1.4 teste'))
  const saved=db.get('arquivos',document.arquivo_id)
  expect(document).toMatchObject({obra_id:work.id,categoria:'nota_fiscal',titulo:'Nota recebida 1'})
  expect(existsSync(saved.caminho)&&readFileSync(saved.caminho,'utf8')).toBe('%PDF-1.4 teste')
  for(const file of [write('falso.pdf','texto comum'),write('nota.txt','%PDF-1.4'),write('vazio.pdf',''),join(dir,'nao-existe.pdf'),'nota.pdf',dir])
    await expect(files.uploadWorkDocument({obra_id:work.id},file)).rejects.toThrow()
  expect(db.list('documentos')).toHaveLength(1)
})
it('no modo servidor, envia o mesmo arquivo para o servidor da empresa',async()=>{
  const sent:any[]=[],central={documentRoute:()=>'remote'}
  const files=Object.assign(new FileService({documentsDir:join(dir,'documentos'),db,dataAccess:{get:async()=>work},lanClient:{uploadDocument:async(payload:any)=>{sent.push(payload);return {document:{id:9}}}}}),central)
  expect(await files.uploadWorkDocument({obra_id:work.id,categoria:'nota_fiscal',title:'Nota 2'},write('foto.png',Buffer.from('89504e470d0a1a0a00','hex')))).toEqual({id:9})
  expect(sent[0]).toMatchObject({file:{name:'foto.png'},document:{obra_id:work.id,titulo:'Nota 2'}})
})
