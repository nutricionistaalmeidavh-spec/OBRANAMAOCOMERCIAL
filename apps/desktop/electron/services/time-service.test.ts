import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'

const require=createRequire(import.meta.url)
const {DatabaseService}=require('./database.cjs')
const {TimeService,buildPrintBatchHtml,filterBenefitsByPolicy}=require('./time-service.cjs')
const {PDFDocument}=require('pdf-lib')
const {parseEmployeeIdentity}=require('./import-service.cjs')
const created:Array<{dir:string,db:any}>=[]

function setup(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'obra-comercial-ponto-'))
  const db=new DatabaseService({dataDir:dir,migrationsDir:path.resolve(import.meta.dirname,'../../database/migrations')})
  db.open();created.push({dir,db})
  const company=db.save('empresas',{razao_social:'Empresa Teste LTDA',cnpj:'50.733.669/0001-60',status:'ativa'})
  const cargo=db.save('cargos',{nome:'Cargo Teste Mensal',salario_base_centavos:250000,ativo:1})
  const employee=db.save('funcionarios',{empresa_id:company.id,cargo_id:cargo.id,nome:'Pessoa Teste Completa',cpf:'123.456.789-01',status:'ativo',jornada_inicio:'07:00',intervalo_inicio:'11:00',intervalo_fim:'12:00',jornada_fim:'17:00'})
  const base=path.join(dir,'docs','Pessoa Teste Completa - 12345678901')
  const fileService={employeeFolders:()=>({base}),documentsDir:path.join(dir,'docs')}
  const time=new TimeService({db,fileService})
  return {dir,db,company,cargo,employee,base,time}
}

afterEach(()=>{for(const item of created.splice(0)){item.db.close();fs.rmSync(item.dir,{recursive:true,force:true})}})

describe('folha de ponto mensal comercial',()=>{
  it('data o recibo no dia 05 da competência mesmo quando gerado em outro mês',()=>{
    const {time,employee,company,cargo}=setup()
    for(const competencia of ['2026-09','2027-01']){
      const html=time.receiptHtml({employee,point:{competencia}},company,cargo,[{descricao:'Café',valor_centavos:18000}],'2026-11-10')
      const [year,month]=competencia.split('-')
      expect(html).toContain(`Data: 05/${month}/${year}`)
      expect(html).not.toContain('Data: 10/11/2026')
    }
  })
  it('preserva os estilos originais isolados e a orientação de cada documento do lote',()=>{
    const html=buildPrintBatchHtml([{ok:true,pointHtml:'<html><head><style>@page{size:A4 landscape;margin:9mm}body{font-size:9px}.sign{display:grid}</style></head><body><div class="sign">PONTO</div></body></html>',receiptHtml:'<html><head><style>@page{size:A4;margin:14mm}body{font-size:17px}section{border:1.4px solid #333}.signature{width:45%}</style></head><body><section>RECIBO</section></body></html>'}],{point:true,receipts:true})
    expect(html).toContain('font-size:17px')
    expect(html).toContain('section{border:1.4px solid #333}')
    expect(html).toContain('@scope (.print-document-0)')
    expect(html).toContain('@scope (.print-document-1)')
    expect(html).toContain('@page documentPage0{size:A4 landscape;margin:9mm}')
    expect(html).toContain('@page documentPage1{size:A4;margin:14mm}')
  })

  it('preenche todos os dias com variações estáveis e preserva fins de semana',()=>{
    const {employee,time}=setup()
    const first=time.autoFill({funcionario_id:employee.id,competencia:'2026-08'})
    const second=time.autoFill({funcionario_id:employee.id,competencia:'2026-08'})
    expect(first.marks).toHaveLength(31)
    expect(second.marks.map((x:any)=>x.entrada)).toEqual(first.marks.map((x:any)=>x.entrada))
    expect(first.marks.filter((x:any)=>/sabado|domingo/.test(x.tipo)).every((x:any)=>!x.entrada&&!x.saida)).toBe(true)
  })

  it('registra atestado sem horários e o imprime na ficha, separado de falta',()=>{
    const {employee,time,company,cargo}=setup()
    const data=time.save({funcionario_id:employee.id,competencia:'2026-08',marks:[{data:'2026-08-03',tipo:'atestado',entrada:'07:00',saida:'17:00'}]})
    expect(data.marks[0]).toMatchObject({tipo:'atestado',entrada:null,saida:null})
    const html=time.pointHtml(data,company,cargo)
    expect(html).toContain('<td>ATESTADO</td>')
    expect(html).not.toContain('FALTA')
  })

  it('identifica cargo no nome da planilha sem mantê-lo no nome do funcionário',()=>{
    expect(parseEmployeeIdentity('Adenir encanador')).toEqual({name:'Adenir',roleHint:'Encanador'})
    expect(parseEmployeeIdentity('Carlos - ajudante')).toEqual({name:'Carlos',roleHint:'Ajudante de Encanador'})
  })

  it('filtra benefícios pela política específica da empresa sem valores hardcoded',()=>{
    const rows=[
      {descricao:'Vale-alimentação',valor_centavos:43750},
      {descricao:'Vale-transporte',valor_centavos:21990},
      {descricao:'Auxílio combustível',valor_centavos:35000},
    ]
    expect(filterBenefitsByPolicy(rows,'Vale-alimentação, Auxílio combustível')).toEqual([
      {descricao:'Vale-alimentação',valor_centavos:43750},
      {descricao:'Auxílio combustível',valor_centavos:35000},
    ])
    expect(filterBenefitsByPolicy(rows,'')).toEqual(rows)
  })

  it('preserva um recibo e uma assinatura por benefício, respeitando a política da empresa',async()=>{
    const {db,company,employee,time}=setup()
    db.save('empresas',{...company,politica_recibos:'Café, Vale-alimentação'})
    time.autoFill({funcionario_id:employee.id,competencia:'2026-08'})
    const folha=db.save('folhas_pagamento',{empresa_id:employee.empresa_id,competencia:'2026-08',status:'aberta'})
    db.save('folha_lancamentos',{folha_id:folha.id,funcionario_id:employee.id,tipo:'beneficio_cafe',descricao:'Café',natureza:'credito',quinzena:1,valor_centavos:18000})
    db.save('folha_lancamentos',{folha_id:folha.id,funcionario_id:employee.id,tipo:'beneficio_vale_alimentacao',descricao:'Vale-alimentação',natureza:'credito',quinzena:1,valor_centavos:51000})
    db.save('folha_lancamentos',{folha_id:folha.id,funcionario_id:employee.id,tipo:'beneficio_vale_transporte',descricao:'Vale-transporte',natureza:'credito',quinzena:1,valor_centavos:22000})
    time.printHtml=async(html:string,destination:string)=>{fs.mkdirSync(path.dirname(destination),{recursive:true});fs.writeFileSync(destination,html,'utf8')}
    const result=await time.generateDocuments({funcionario_id:employee.id,competencia:'2026-08',paymentDate:'2026-08-15',point:false,receipts:true})
    expect(result.point).toBeUndefined()
    expect(result.receipt?.path).toBeTruthy()
    expect(result.receipt.path).toContain(path.join('08 - agosto','Não assinados'))
    expect(fs.existsSync(result.signedFolder)).toBe(true)
    const receipt=fs.readFileSync(result.receipt.path,'utf8')
    expect(receipt).toContain('Café')
    expect(receipt).toContain('Vale-alimentação')
    expect(receipt).not.toContain('Vale-transporte')
    expect((receipt.match(/assinatura/g)||[]).length).toBe(2)
    expect((receipt.match(/<section>/g)||[]).length).toBe(2)
  })

  it('gera somente o tipo de documento selecionado',async()=>{
    const {employee,time}=setup()
    time.autoFill({funcionario_id:employee.id,competencia:'2026-08'})
    time.printHtml=async(html:string,destination:string)=>{fs.mkdirSync(path.dirname(destination),{recursive:true});fs.writeFileSync(destination,html,'utf8')}
    const result=await time.generateDocuments({funcionario_id:employee.id,competencia:'2026-08',paymentDate:'2026-08-15',point:true,receipts:false})
    expect(result.point?.path).toBeTruthy()
    expect(result.point.path).toContain(path.join('08 - agosto','Não assinados'))
    expect(result.unsignedFolder).toContain(path.join('08 - agosto','Não assinados'))
    expect(result.signedFolder).toContain(path.join('08 - agosto','Assinados'))
    expect(result.receipt).toBeUndefined()
  })

  it('consolida os PDFs reais em ordem e recupera o último lote da competência',async()=>{
    const {time,dir}=setup()
    const widths=[800,410,810,420]
    const files=await Promise.all(widths.map(async(width,index)=>{
      const pdf=await PDFDocument.create()
      pdf.addPage([width,600])
      const file=path.join(dir,index+'.pdf')
      fs.writeFileSync(file,await pdf.save())
      return file
    }))
    const entries=[
      {ok:true,documents:{point:{path:files[0]},receipt:{localPath:files[1]}}},
      {ok:true,documents:{point:{path:files[2]},receipt:{localPath:files[3]}}},
    ]
    const result=await time.previewGeneratedBatch(entries,'2026-10')
    const merged=await PDFDocument.load(fs.readFileSync(result.batchPdfPath))
    expect(merged.getPages().map((page:any)=>page.getWidth())).toEqual(widths)
    expect(result.documents).toBe(4)
    expect(time.latestBatch('2026-10')?.pdf).toBe(result.batchPdfPath)
    expect(time.latestBatch('2026-11')).toBeNull()
  })

  it('monta HTML imprimível real em vez de imprimir visualizador PDF oculto',()=>{
    const html=buildPrintBatchHtml([
      {ok:true,nome:'A',pointHtml:'<html><body><div>FICHA A</div></body></html>',receiptHtml:'<html><body><div>RECIBO A</div></body></html>'},
      {ok:true,nome:'B',pointHtml:'<html><body><div>FICHA B</div></body></html>',receiptHtml:null},
    ],{point:true,receipts:true})
    expect(html).toContain('FICHA A')
    expect(html).toContain('RECIBO A')
    expect(html).toContain('FICHA B')
    expect(html.indexOf('FICHA A')).toBeLessThan(html.indexOf('RECIBO A'))
    expect(html.indexOf('RECIBO A')).toBeLessThan(html.indexOf('FICHA B'))
    expect(html).not.toContain('<embed')
    expect(html).not.toContain('<iframe')
  })
})
