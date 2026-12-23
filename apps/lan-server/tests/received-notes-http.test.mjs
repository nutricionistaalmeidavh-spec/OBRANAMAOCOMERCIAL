import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import path from 'node:path'
import test from 'node:test'
import { LanRepository } from '../src/repository.mjs'
import { createLanServer } from '../src/server.mjs'

const TOKEN='test-received-notes-token'
const hash=value=>createHash('sha256').update(value).digest('hex')
const migrationsDir=path.resolve(import.meta.dirname,'../migrations')

function security(modules=['finance','obra360']){
  return {
    serverState(){return {claimed:true,companyId:'tenant-test'}},
    deviceByTokenHash(value){return value===hash(TOKEN)?{id:'device-test',memberId:'member-test',status:'active'}:null},
    member(id){return id==='member-test'?{memberId:id,role:'foreman',modules,channels:['desktop'],status:'active'}:null},
    touchDevice(){}
  }
}
async function fixture(modules){
  const repository=new LanRepository({filename:':memory:'})
  repository.applyMigrations(migrationsDir)
  const company=repository.save('empresas',{razao_social:'Construtora Exemplo'})
  const work=repository.save('obras',{empresa_id:company.id,nome:'Obra de homologação'})
  const supplier=repository.save('fornecedores',{empresa_id:company.id,nome:'Fornecedor Teste'})
  const stage=repository.save('frentes_obra',{obra_id:work.id,nome:'Hidráulica'})
  const substage=repository.save('subfrentes_obra',{obra_id:work.id,frente_id:stage.id,nome:'Prumadas'})
  const server=createLanServer({repository,security:security(modules),serverVersion:'test'})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  return {repository,server,base,company,work,supplier,stage,substage,async close(){server.close();await once(server,'close');repository.close()}}
}
function headers(){return {'authorization':'Bearer '+TOKEN,'content-type':'application/json'}}
function input(f){
  return {empresa_id:f.company.id,obra_id:f.work.id,fornecedor_id:f.supplier.id,numero:'REC-0001',serie:'1',emissao:'2026-11-16',requestId:'http-request-001',
    itens:[{descricao:'Tubo de teste',quantidade:2,unidade:'un',valor_unitario_centavos:1500,frente_id:f.stage.id,subfrente_id:f.substage.id},
      {descricao:'Registro teste',quantidade:1,unidade:'un',valor_unitario_centavos:2500,frente_id:f.stage.id}]}
}

test('servidor próprio: nota recebida com itens, classificação, resumo, idempotência e nenhuma conta/estoque automático',async()=>{
  const f=await fixture()
  try{
    const endpoint=f.base+'/api/v1/received-notes'
    const created=await fetch(endpoint,{method:'POST',headers:headers(),body:JSON.stringify(input(f))})
    assert.equal(created.status,201,await created.clone().text())
    const note=await created.json()
    assert.equal(note.valor_total_centavos,5500)
    assert.equal(note.itens.length,2)
    const replay=await fetch(endpoint,{method:'POST',headers:headers(),body:JSON.stringify(input(f))})
    assert.equal(replay.status,201)
    assert.equal((await replay.json()).id,note.id)
    const list=await fetch(endpoint+'?obra_id='+f.work.id,{headers:headers()})
    assert.equal(list.status,200)
    assert.equal((await list.json()).length,1)
    const detail=await fetch(endpoint+'/'+note.id,{headers:headers()})
    assert.equal(detail.status,200)
    assert.equal((await detail.json()).itens.length,2)
    const summary=await fetch(endpoint+'/summary?obra_id='+f.work.id,{headers:headers()})
    assert.equal(summary.status,200)
    assert.equal((await summary.json()).etapas[0].valor_centavos,5500)
    assert.equal(f.repository.connection().prepare('SELECT COUNT(*) n FROM contas').get().n,0)
    assert.equal(f.repository.connection().prepare('SELECT COUNT(*) n FROM movimentacoes_estoque').get().n,0)
    assert.deepEqual(f.repository.connection().prepare('PRAGMA foreign_key_check').all(),[])
  }finally{await f.close()}
})
test('servidor próprio: exige autenticação e módulo financeiro autorizado',async()=>{
  const f=await fixture(['obra360'])
  try{
    const url=f.base+'/api/v1/received-notes?obra_id='+f.work.id
    const without=await fetch(url)
    assert.equal(without.status,401)
    const denied=await fetch(url,{headers:headers()})
    assert.equal(denied.status,403)
    const rejected=await fetch(f.base+'/api/v1/received-notes',{method:'POST',headers:headers(),body:JSON.stringify(input(f))})
    assert.equal(rejected.status,403)
    assert.equal(f.repository.connection().prepare('SELECT COUNT(*) n FROM notas_recebidas').get().n,0)
  }finally{await f.close()}
})

test('P2 API de relatórios mantém valores canônicos por etapa, filtro de emissão e histórico paginado',async()=>{
  const f=await fixture()
  try{
    f.repository.save('itens_orcamentarios',{
      obra_id:f.work.id,frente_id:f.stage.id,descricao:'Orçamento fictício',
      unidade:'un',quantidade:2,valor_unitario_centavos:3000,tipo:'material'
    })
    const endpoint=f.base+'/api/v1/received-notes'
    const body=input(f)
    body.itens[0].valor_unitario_centavos=1500
    body.itens[1].valor_unitario_centavos=2500
    const saved=await fetch(endpoint,{method:'POST',headers:headers(),body:JSON.stringify(body)})
    assert.equal(saved.status,201)
    const report=await fetch(endpoint+'/report?obra_id='+f.work.id+'&data_inicio=2026-11-01&data_fim=2026-11-30&limit=1',{headers:headers()})
    assert.equal(report.status,200,await report.clone().text())
    const payload=await report.json()
    assert.equal(payload.indicadores.orcamento_total_centavos,6000)
    assert.equal(payload.indicadores.documentado_periodo_centavos,5500)
    assert.equal(payload.indicadores.documentado_ate_fim_centavos,5500)
    assert.equal(payload.etapas[0].alerta,'dentro_do_orcamento')
    assert.equal(payload.subetapas.find(item=>item.subfrente_id===f.substage.id).documentado_periodo_centavos,3000)
    assert.equal(payload.historico_total,2)
    assert.equal(payload.historico.length,1)
    assert.equal(payload.paginacao.has_more,true)
    assert.equal((await fetch(endpoint+'/report?obra_id='+f.work.id+'&limit=1000',{headers:headers()})).status,400)
    assert.equal((await fetch(endpoint+'/report?obra_id='+f.work.id)).status,401)
  }finally{await f.close()}
})

test('servidor próprio: custo por etapa, classificação em lote e correção de nota com histórico',async()=>{
  const f=await fixture()
  try{
    const endpoint=f.base+'/api/v1/received-notes'
    const call=async(method,path,body)=>{const response=await fetch(endpoint+path,{method,headers:headers(),...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()}}
    const bill=await (await fetch(f.base+'/api/v1/contas',{method:'POST',headers:headers(),body:JSON.stringify({empresa_id:f.company.id,obra_id:f.work.id,tipo:'pagar',descricao:'Despesa importada',competencia:'2026-12',vencimento:'2026-12-20',valor_centavos:9000,valor_bruto_centavos:9000})})).json()
    assert.equal((await call('GET','/unclassified?obra_id='+f.work.id)).data.total,1)
    const classified=await call('POST','/classify',{obra_id:f.work.id,conta_ids:[bill.id],frente_id:f.stage.id,subfrente_id:f.substage.id})
    assert.deepEqual(classified,{status:200,data:{atualizadas:1}})
    assert.deepEqual({...f.repository.connection().prepare('SELECT conta_id,frente_id,subfrente_id,ator FROM conta_classificacoes').get()},{conta_id:bill.id,frente_id:f.stage.id,subfrente_id:f.substage.id,ator:'member-test'})
    // Quem estava com a conta aberta não pode apagar a etapa ao salvar por cima.
    const stale=await fetch(f.base+'/api/v1/contas/'+bill.id,{method:'PUT',headers:headers(),body:JSON.stringify({expectedRevision:bill.revision,data:{frente_id:null,subfrente_id:null}})})
    assert.equal(stale.status,409)
    const note=(await call('POST','',input(f))).data
    const edited=await call('PUT','/'+note.id,{...input(f),revision:note.revision,itens:[{...input(f).itens[0],id:note.itens[0].id}]})
    assert.equal(edited.status,200,JSON.stringify(edited.data))
    assert.equal(edited.data.valor_total_centavos,3000)
    assert.equal((await call('PUT','/'+note.id,{...input(f),revision:note.revision})).status,400)
    assert.equal((await call('GET','/'+note.id+'/history')).data[0].valor_total_centavos,5500)
    const costs=(await call('GET','/costs?obra_id='+f.work.id)).data
    assert.equal(costs.totais.custo_centavos,12000)
    assert.equal(costs.totais.contas_sem_etapa,0)
    assert.equal((await call('POST','/costs')).status,405)
  }finally{await f.close()}
})
test('servidor próprio: sem Financeiro não vê custos, não classifica e não corrige nota',async()=>{
  const f=await fixture(['obra360'])
  try{
    for(const [method,path] of [['GET','/costs?obra_id='+f.work.id],['GET','/unclassified?obra_id='+f.work.id],['POST','/classify'],['PUT','/1'],['GET','/1/history']]){
      const response=await fetch(f.base+'/api/v1/received-notes'+path,{method,headers:headers(),...(method==='GET'?{}:{body:'{}'})})
      assert.equal(response.status,403,method+' '+path)
    }
  }finally{await f.close()}
})
