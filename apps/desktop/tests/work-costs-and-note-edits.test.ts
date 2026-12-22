import { createRequire } from 'node:module'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require=createRequire(import.meta.url)
const { DatabaseService }=require('../electron/services/database.cjs')
const { createReceivedNotesService }=require('../../../packages/domain-core/index.cjs')

let f:any
beforeEach(()=>{
  const dir=mkdtempSync(join(tmpdir(),'obranamao-custos-'))
  const db=new DatabaseService({dataDir:dir,migrationsDir:resolve(import.meta.dirname,'../database/migrations')})
  db.open()
  const company=db.save('empresas',{razao_social:'Empresa QA fictícia'})
  const work=db.save('obras',{empresa_id:company.id,nome:'Obra A'}),other=db.save('obras',{empresa_id:company.id,nome:'Obra B'})
  const supplier=db.save('fornecedores',{empresa_id:company.id,nome:'Fornecedor A'})
  const stage=db.save('frentes_obra',{obra_id:work.id,nome:'Hidráulica'}),second=db.save('frentes_obra',{obra_id:work.id,nome:'Elétrica'}),foreign=db.save('frentes_obra',{obra_id:other.id,nome:'Etapa externa'})
  const sub=db.save('subfrentes_obra',{obra_id:work.id,frente_id:stage.id,nome:'Prumadas'})
  const notes=createReceivedNotesService(db.db,{audit:(...entry:any[])=>db.audit(...entry)})
  const bill=(descricao:string,valor:number,extra:any={})=>db.save('contas',{empresa_id:company.id,obra_id:work.id,tipo:'pagar',descricao,competencia:'2026-12',vencimento:'2026-12-20',valor_centavos:valor,valor_bruto_centavos:valor,status:'pendente',...extra})
  const payload=(numero:string,itens:any[],extra:any={})=>({empresa_id:company.id,obra_id:work.id,fornecedor_id:supplier.id,numero,emissao:'2026-12-10',itens:itens.map(([valor,frente_id,subfrente_id,id])=>({...(id?{id}:{}),descricao:'Item '+valor,quantidade:1,unidade:'un',valor_unitario_centavos:valor,frente_id,subfrente_id})),...extra})
  f={dir,db,company,work,other,supplier,stage,second,foreign,sub,notes,bill,payload}
})
afterEach(()=>{f.db.close();rmSync(f.dir,{recursive:true,force:true})})

describe('custos da obra por etapa',()=>{
  it('soma contas e notas sem contar duas vezes a compra ligada à conta',()=>{
    f.bill('Aluguel de andaime',3000,{frente_id:f.second.id})
    const linked=f.bill('Material hidráulico',10000)
    f.bill('Cancelada',99999,{status:'cancelado',frente_id:f.stage.id})
    f.bill('Recebimento',77777,{tipo:'receber'})
    f.notes.create(f.payload('1',[[6000,f.stage.id,f.sub.id],[1500,f.second.id,null]],{conta_id:linked.id}))
    f.notes.create(f.payload('2',[[2000,f.stage.id,null]]))
    f.db.save('itens_orcamentarios',{obra_id:f.work.id,frente_id:f.stage.id,descricao:'Previsto',unidade:'un',quantidade:2,valor_unitario_centavos:2500,tipo:'material'})
    const result=f.notes.costs({obra_id:f.work.id})
    expect(result.totais).toMatchObject({custo_centavos:15000,orcamento_centavos:5000,contas_centavos:5500,notas_centavos:9500,contas_sem_etapa:1,contas_sem_etapa_centavos:10000,notas_sem_conta:1,notas_sem_conta_centavos:2000})
    expect(result.etapas.map((item:any)=>[item.nome,item.custo_centavos,item.desvio_centavos])).toEqual([['Elétrica',4500,null],['Hidráulica',8000,3000],['Sem etapa',2500,null]])
    expect(result.divergencias).toEqual([{conta_id:linked.id,conta_centavos:10000,notas_centavos:7500}])
    expect(f.notes.costs({obra_id:f.other.id}).totais.custo_centavos).toBe(0)
  })
  it('classifica em lote sem mexer em valor ou pagamento e recusa tudo se uma conta não servir',()=>{
    const first=f.bill('Tubos',4000),second=f.bill('Conexões',1000),outside=f.bill('De outra obra',500,{obra_id:f.other.id})
    f.db.accountPayment?.(first.id,{valor_centavos:1000,data:'2026-12-15'})
    expect(f.notes.unclassified({obra_id:f.work.id})).toMatchObject({total:2})
    expect(()=>f.notes.classify({obra_id:f.work.id,frente_id:f.stage.id,conta_ids:[first.id,outside.id]})).toThrow(/Atualize a lista/)
    expect(f.db.get('contas',first.id).frente_id).toBeNull()
    expect(()=>f.notes.classify({obra_id:f.work.id,frente_id:f.foreign.id,conta_ids:[first.id]})).toThrow(/mesma obra/)
    expect(()=>f.notes.classify({obra_id:f.work.id,frente_id:f.second.id,subfrente_id:f.sub.id,conta_ids:[first.id]})).toThrow(/subetapa/)
    const before=f.db.get('contas',first.id)
    expect(f.notes.classify({obra_id:f.work.id,frente_id:f.stage.id,subfrente_id:f.sub.id,conta_ids:[first.id,second.id]})).toEqual({atualizadas:2})
    expect({...f.db.get('contas',first.id),updated_at:null}).toEqual({...before,frente_id:f.stage.id,subfrente_id:f.sub.id,updated_at:null})
    expect(f.notes.unclassified({obra_id:f.work.id}).total).toBe(0)
    expect(f.db.db.prepare("SELECT COUNT(*) n FROM auditoria WHERE entidade='contas' AND acao='classificar'").get().n).toBe(2)
    expect(f.notes.report({obra_id:f.work.id}).financeiro_por_destino).toMatchObject([{etapa_nome:'Hidráulica',subetapa_nome:'Prumadas',comprometido_atual_centavos:5000}])
  })
  it('a conta só aceita etapa da própria obra e subetapa da própria etapa',()=>{
    const bill=f.bill('Fios',100)
    expect(()=>f.db.save('contas',{id:bill.id,frente_id:f.foreign.id})).toThrow(/mesma obra/)
    expect(()=>f.db.save('contas',{id:bill.id,frente_id:f.second.id,subfrente_id:f.sub.id})).toThrow(/subetapa/)
    f.db.save('contas',{id:bill.id,frente_id:f.stage.id,subfrente_id:f.sub.id})
    expect(()=>f.db.save('contas',{id:bill.id,obra_id:f.other.id})).toThrow(/mesma obra/)
    f.db.remove('frentes_obra',f.stage.id)
    expect(f.db.save('contas',{id:bill.id,descricao:'Fios 2,5 mm'}).descricao).toBe('Fios 2,5 mm')
  })
})

describe('correção de nota documental',()=>{
  it('guarda a versão anterior, mantém os itens existentes e recusa edição sobre versão velha',()=>{
    const note=f.notes.create(f.payload('10',[[1000,f.stage.id,f.sub.id],[500,null,null]]))
    expect(note).toMatchObject({revision:1,editavel:true})
    expect(note).not.toHaveProperty('revisoes_json')
    const kept=note.itens[0].id
    const edited=f.notes.update(note.id,f.payload('10-A',[[1200,f.second.id,null,kept],[300,null,null]],{revision:1}))
    expect(edited).toMatchObject({numero:'10-A',valor_total_centavos:1500,revision:2})
    expect(edited.itens.map((item:any)=>item.valor_total_centavos)).toEqual([1200,300])
    expect(edited.itens[0].id).toBe(kept)
    expect(()=>f.notes.update(note.id,f.payload('10-B',[[1,null,null]],{revision:1}))).toThrow(/alterada em outro lugar/)
    f.notes.update(note.id,f.payload('10-C',[[900,null,null]],{revision:2}))
    const history=f.notes.history(note.id)
    expect(history.map((version:any)=>[version.revision,version.numero,version.valor_total_centavos])).toEqual([[2,'10-A',1500],[1,'10',1500]])
    expect(history[1].itens[0]).toMatchObject({etapa:'Hidráulica',subetapa:'Prumadas'})
    expect(f.notes.list(f.work.id)[0]).toMatchObject({revisoes:2,editavel:true})
    expect(f.notes.list(f.work.id)[0]).not.toHaveProperty('revisoes_json')
  })
  it('recusa troca de obra, número repetido, item de outra nota e nota integrada, sem gravar nada',()=>{
    const first=f.notes.create(f.payload('1',[[100,null,null]])),second=f.notes.create(f.payload('2',[[200,null,null]]))
    expect(()=>f.notes.update(second.id,{...f.payload('2',[[200,null,null]],{revision:1}),obra_id:f.other.id})).toThrow(/não podem ser trocadas/)
    expect(()=>f.notes.update(second.id,f.payload('1',[[200,null,null]],{revision:1}))).toThrow(/mesmo número/)
    expect(()=>f.notes.update(second.id,f.payload('2',[[200,null,null,first.itens[0].id]],{revision:1}))).toThrow(/itens da nota mudaram/)
    f.db.db.prepare("UPDATE notas_recebidas SET status_integracao='integrada' WHERE id=?").run(second.id)
    expect(()=>f.notes.update(second.id,f.payload('2',[[250,null,null]],{revision:1}))).toThrow(/estorno/)
    expect(f.notes.read(second.id)).toMatchObject({valor_total_centavos:200,revision:1,editavel:false})
  })
  it('descarta as versões mais antigas quando o histórico cresce demais, sem reiniciar a contagem',()=>{
    let note=f.notes.create(f.payload('99',Array.from({length:500},(_,index)=>[index+1,null,null])))
    for(let round=0;round<9;round++)note=f.notes.update(note.id,{...f.payload('99',note.itens.map((item:any)=>[item.valor_total_centavos,null,null,item.id]),{revision:note.revision}),observacoes:'Rodada '+round})
    expect(note.revision).toBe(10)
    const kept=f.notes.history(note.id)
    expect(kept.length).toBeLessThan(9)
    expect(kept[0].revision).toBe(9)
  })
})
