const { z } = require('zod')
const { parseDecimal } = require('./operational-sheet-service.cjs')

const { OperationalP1Core, MAX_BATCH, hoursWorked, validDate, validCompetence, requireWork, formattedError } = require('./operational-p1-core.mjs')

const STATUSES = Object.freeze({
  cronograma:['pendente','em_andamento','concluida','atrasada'],
  etapas:['ativa','pausada','concluida'],
  subetapas:['ativa','pausada','concluida']
})
const positive=z.number().int().positive()
const text=z.string().trim().min(1).max(255)
const percentage=z.coerce.number().min(0).max(100).finite()

function requireLocal(moduleStorage,domain){
  const state=moduleStorage?.state?.(domain)?.state
  if(state!=='local'&&state!=='migration-required')throw new Error('Planilha em lote indisponível no servidor ou sem domínio local ativo. Nenhum dado foi gravado.')
}
function checkRevision(old,row){
  if(row.updated_at && old.updated_at && String(row.updated_at)!==String(old.updated_at))
    throw new Error('Registro alterado desde a abertura da planilha. Atualize os dados antes de salvar.')
}
function percent(value,field) {
  const n=parseDecimal(value)
  if(n===null||n<0||n>100)throw new Error(field+' deve estar entre 0 e 100.')
  return n
}
function nonnegativeMoney(value,field){
  const n=Number(value)
  if(!Number.isSafeInteger(n)||n<0)throw new Error(field+' inválido em centavos.')
  return n
}
function normalizedStatus(area,value,defaultStatus){
  const state=String(value??defaultStatus)
  if(!STATUSES[area].includes(state))throw new Error('Status inválido.')
  return state
}
function cleanRow(area,input,old,obraId){
  const row=input||{}
  if(area==='cronograma'){
    const nome=text.parse(row.nome??old?.nome)
    const frente=Number(row.frente_id??old?.frente_id)
    if(!Number.isSafeInteger(frente)||frente<=0)throw new Error('Vincule a programação a uma etapa válida.')
    const start=validDate(row.previsto_inicio??old?.previsto_inicio)
    const end=validDate(row.previsto_fim??old?.previsto_fim)
    if(start&&end&&start>end)throw new Error('Data de início deve ser anterior ou igual ao fim.')
    return {nome,frente_id:frente,responsavel:String(row.responsavel??old?.responsavel??'').slice(0,200),
      previsto_inicio:start,previsto_fim:end,
      percentual_previsto:percent(row.percentual_previsto??old?.percentual_previsto??0,'% previsto'),
      percentual_realizado:percent(row.percentual_realizado??old?.percentual_realizado??0,'% realizado'),
      custo_planejado_centavos:nonnegativeMoney(row.custo_planejado_centavos??old?.custo_planejado_centavos??0,'Custo planejado'),
      custo_realizado_centavos:nonnegativeMoney(row.custo_realizado_centavos??old?.custo_realizado_centavos??0,'Custo realizado'),
      status:normalizedStatus(area,row.status,old?.status||'pendente')}
  }
  if(area==='etapas'){
    const order=Number(row.ordem??old?.ordem??0)
    if(!Number.isSafeInteger(order)||order<0)throw new Error('Ordem inválida.')
    return {nome:text.parse(row.nome??old?.nome),codigo:String(row.codigo??old?.codigo??'').slice(0,80),
      ordem:order,status:normalizedStatus(area,row.status,old?.status||'ativa'),
      observacoes:String(row.observacoes??old?.observacoes??'').slice(0,1000)}
  }
  const frente=Number(row.frente_id??old?.frente_id)
  if(!Number.isSafeInteger(frente)||frente<=0)throw new Error('Subetapa exige uma etapa de origem.')
  if(old && Number(old.frente_id)!==frente)throw new Error('Não altere a etapa de origem de uma subetapa já vinculada. Abra o cadastro para revisar dependências.')
  const order=Number(row.ordem??old?.ordem??0)
  if(!Number.isSafeInteger(order)||order<0)throw new Error('Ordem inválida.')
  return {nome:text.parse(row.nome??old?.nome),frente_id:frente,
    codigo:String(row.codigo??old?.codigo??'').slice(0,80),
    pavimento:String(row.pavimento??old?.pavimento??'').slice(0,120),
    escopo:String(row.escopo??old?.escopo??'').slice(0,1000),
    ordem:order,status:normalizedStatus(area,row.status,old?.status||'ativa'),
    observacoes:String(row.observacoes??old?.observacoes??'').slice(0,1000)}
}
class OperationalSheetP1Service extends OperationalP1Core {
  constructor({db,moduleStorage,timeService}){
    super({db,timeService});this.moduleStorage=moduleStorage
  }
  requireDomain(domain){requireLocal(this.moduleStorage,domain)}
  commit(payload={}) {
    const area=String(payload.area||'')
    if(!['cronograma','etapas','subetapas'].includes(area))throw new Error('Área não aceita edição de estrutura em lote.')
    requireLocal(this.moduleStorage,area==='cronograma'?'planning':'operation')
    const obraId=requireWork(payload.obraId)
    const rows=payload.rows
    if(!Array.isArray(rows)||!rows.length||rows.length>MAX_BATCH)throw new Error('Informe de 1 a 500 linhas.')
    const table={cronograma:'cronograma_etapas',etapas:'frentes_obra',subetapas:'subfrentes_obra'}[area]
    return this.db.db.transaction(()=>{
      const ids=[]
      const duplicates=new Set()
      for(let i=0;i<rows.length;i++){
        try{
          const row=rows[i],id=row.id===null||row.id===undefined||row.id===''?null:Number(row.id)
          if(area==='cronograma'&&!id)throw new Error('A programação deve existir antes da edição em lote.')
          if(id!==null&&(!Number.isSafeInteger(id)||id<=0))throw new Error('ID inválido.')
          if(id && duplicates.has(id))throw new Error('ID repetido no lote.')
          if(id)duplicates.add(id)
          const old=id?this.db.get(table,id):null
          if(id&&(!old||old.deleted_at))throw new Error('Registro não encontrado ou excluído.')
          if(old&&Number(old.obra_id)!==obraId)throw new Error('Registro pertence a outra obra.')
          checkRevision(old||{},row)
          const patch=cleanRow(area,row,old,obraId)
          if(area==='cronograma'&&old&&Number(old.frente_id||0)!==Number(patch.frente_id)){
            throw new Error('A etapa vinculada ao cronograma deve ser alterada no formulário individual para preservar o planejamento.')
          }
          if(area==='cronograma'||area==='subetapas'){
            const front=this.db.get('frentes_obra',patch.frente_id)
            if(!front||front.deleted_at||Number(front.obra_id)!==obraId)throw new Error('Etapa vinculada não pertence à obra selecionada.')
          }
          ids.push(this.db.save(table,{...(id?{id}:{}),obra_id:obraId,...patch}).id)
        }catch(err){throw formattedError(i,err)}
      }
      return {updated:rows.length,ids}
    })()
  }
}
module.exports={OperationalSheetP1Service,hoursWorked,validDate,validCompetence}
