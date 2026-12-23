// Mapa de medição e matriz mensal do ponto. Usado pelo Desktop e pela web.
export const MAX_BATCH=500
const POINT_TYPES=['trabalho','falta','ferias','feriado','folga','afastado','sabado','domingo']
export function validDate(raw,allowEmpty=true){
  if((raw===null||raw===undefined||raw==='')&&allowEmpty)return null
  if(typeof raw!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(raw))throw new Error('Data inválida (AAAA-MM-DD).')
  const date=new Date(raw+'T00:00:00.000Z')
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==raw)throw new Error('Data inexistente.')
  return raw
}
export function validCompetence(raw){
  if(typeof raw!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(raw))throw new Error('Competência inválida.')
  return raw
}
export function requireWork(obraId) {
  const id=Number(obraId)
  if(!Number.isSafeInteger(id)||id<=0)throw new Error('Selecione uma obra válida.')
  return id
}
export function formattedError(index,error) {
  return new Error('Linha '+(index+1)+': '+(error instanceof Error?error.message:String(error)))
}
export function minutes(raw){
  if(raw===null||raw===undefined||raw==='')return null
  if(typeof raw!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(raw))throw new Error('Horário inválido: '+String(raw)+'.')
  const [h,m]=raw.split(':').map(Number)
  return h*60+m
}
export function hoursWorked(mark){
  if(mark.tipo!=='trabalho')return null
  const items=[mark.entrada,mark.intervalo_saida,mark.intervalo_entrada,mark.saida].map(minutes)
  if(items.some(x=>x===null))return null
  if(items[1]<items[0]||items[2]<items[1]||items[3]<items[2])return null
  return Number(((items[1]-items[0]+items[3]-items[2])/60).toFixed(2))
}

export class OperationalP1Core {
  // db: {get, db:{prepare,transaction}}
  constructor({db,timeService}){this.db=db;this.timeService=timeService}
  requireDomain(){}
  measurementOverview(payload={}) {
    this.requireDomain('planning')
    const obraId=requireWork(payload.obraId)
    const competencia=validCompetence(payload.competencia)
    const items=this.db.db.prepare(`
      SELECT b.id AS item_orcamentario_id, b.descricao, b.unidade, b.frente_id,
        b.quantidade AS quantidade_prevista, b.valor_unitario_centavos,
        COALESCE(SUM(CASE WHEN m.id IS NOT NULL AND m.status!='cancelada'
          AND m.competencia=? THEN mi.quantidade_periodo ELSE 0 END),0) AS quantidade_periodo,
        COALESCE(SUM(CASE WHEN m.id IS NOT NULL AND m.status!='cancelada'
          THEN mi.quantidade_periodo ELSE 0 END),0) AS quantidade_acumulada,
        COALESCE(SUM(CASE WHEN m.id IS NOT NULL AND m.status='aprovada'
          THEN mi.valor_periodo_centavos ELSE 0 END),0) AS valor_a_faturar_centavos
      FROM itens_orcamentarios b
      LEFT JOIN medicao_itens mi ON mi.item_orcamentario_id=b.id
      LEFT JOIN medicoes m ON m.id=mi.medicao_id AND m.obra_id=b.obra_id AND m.deleted_at IS NULL
      WHERE b.obra_id=? AND b.deleted_at IS NULL
      GROUP BY b.id ORDER BY b.frente_id,b.descricao
    `).all(competencia,obraId).map(row=>({
      ...row,id:row.item_orcamentario_id,
      saldo_a_medir:Number((row.quantidade_prevista-row.quantidade_acumulada).toFixed(3)),
      saldo_contratual:null
    }))
    const contracts=this.db.db.prepare(`
      SELECT c.id AS contrato_id,c.numero,c.valor_centavos AS valor_original_centavos,
        COALESCE((SELECT SUM(a.valor_centavos) FROM contrato_aditivos a
          WHERE a.contrato_id=c.id AND a.status IN ('aprovado','aprovada')),0) AS aditivos_centavos,
        COALESCE((SELECT SUM(m.valor_bruto_centavos) FROM medicoes m
          WHERE m.contrato_id=c.id AND m.obra_id=c.obra_id AND m.deleted_at IS NULL
            AND m.status IN ('faturada','recebida')),0) AS faturado_centavos,
        COALESCE((SELECT SUM(m.valor_bruto_centavos) FROM medicoes m
          WHERE m.contrato_id=c.id AND m.obra_id=c.obra_id AND m.deleted_at IS NULL
            AND m.status='aprovada'),0) AS aprovado_a_faturar_centavos
      FROM contratos_obra c
      WHERE c.obra_id=? AND c.deleted_at IS NULL AND c.status!='cancelado'
      ORDER BY c.id
    `).all(obraId).map(row=>{
      const total=Number(row.valor_original_centavos)+Number(row.aditivos_centavos)
      return {...row,total_contratado_centavos:total,
        saldo_contratual_centavos:total-Number(row.faturado_centavos)}
    })
    return {items,contracts,competencia,obraId}
  }
  // Matriz e lançamento em lote só consideram dias a partir da admissão.
  timeMatrix(payload={}) {
    this.requireDomain('rh')
    const competencia=validCompetence(payload.competencia)
    const obraId=payload.obraId?requireWork(payload.obraId):null
    const empresaId=payload.empresaId?Number(payload.empresaId):null
    if(empresaId!==null&&(!Number.isSafeInteger(empresaId)||empresaId<=0))throw new Error('Empresa inválida.')
    const conditions=["e.deleted_at IS NULL","LOWER(TRIM(COALESCE(e.status,'')))='ativo'","substr(COALESCE(e.admissao,''),1,7)<=?"]
    const args=[competencia]
    if(obraId){conditions.push('e.obra_atual_id=?');args.push(obraId)}
    if(empresaId){conditions.push('e.empresa_id=?');args.push(empresaId)}
    const employees=this.db.db.prepare(`SELECT e.id,e.nome,e.empresa_id,e.obra_atual_id,substr(COALESCE(e.admissao,''),1,10) AS admissao
      FROM funcionarios e WHERE ${conditions.join(' AND ')} ORDER BY e.nome,e.id LIMIT 61`).all(...args)
    const truncated=employees.length>60
    const chosen=employees.slice(0,60)
    const [year,month]=competencia.split('-').map(Number)
    const lastDay=new Date(Date.UTC(year,month,0)).getUTCDate()
    // Restrinja a consulta aos funcionários efetivamente selecionados.
    const selectedIds=chosen.map(employee=>employee.id)
    const marks=selectedIds.length?this.db.db.prepare(`
      SELECT p.funcionario_id,p.status AS ponto_status,m.data,m.tipo,
        m.entrada,m.intervalo_saida,m.intervalo_entrada,m.saida,m.observacoes,m.updated_at
      FROM pontos_mensais p JOIN ponto_marcacoes m ON m.ponto_mensal_id=p.id
      WHERE p.competencia=? AND p.funcionario_id IN (${selectedIds.map(()=>'?').join(',')})
        AND m.data BETWEEN ? AND ?
    `).all(competencia,...selectedIds,competencia+'-01',competencia+'-'+String(lastDay).padStart(2,'0')):[]
    const index=new Map(marks.map(row=>[row.funcionario_id+'|'+row.data,row]))
    const points=selectedIds.length?this.db.db.prepare(`
      SELECT funcionario_id,status FROM pontos_mensais WHERE competencia=?
      AND funcionario_id IN (${selectedIds.map(()=>'?').join(',')})
    `).all(competencia,...selectedIds):[]
    const pointStatus=new Map(points.map(row=>[row.funcionario_id,row.status]))
    const rows=[]
    for(const employee of chosen){
      for(let day=1;day<=lastDay;day++){
        const data=competencia+'-'+String(day).padStart(2,'0')
        if(data<employee.admissao)continue
        const mark=index.get(employee.id+'|'+data)
        const current={id:employee.id+'|'+data,funcionario_id:employee.id,
          funcionario_nome:employee.nome,empresa_id:employee.empresa_id,obra_atual_id:employee.obra_atual_id,
          competencia,data,tipo:mark?.tipo||'',entrada:mark?.entrada||'',
          intervalo_saida:mark?.intervalo_saida||'',intervalo_entrada:mark?.intervalo_entrada||'',
          saida:mark?.saida||'',observacoes:mark?.observacoes||'',
          updated_at:mark?.updated_at||'',ponto_status:pointStatus.get(employee.id)||'sem_ficha'}
        current.horas=hoursWorked(current)
        rows.push(current)
      }
    }
    return {competencia,rows,employeeCount:chosen.length,truncated}
  }
  commitTime(payload={}){
    this.requireDomain('rh')
    const competencia=validCompetence(payload.competencia)
    const obraId=payload.obraId?requireWork(payload.obraId):null
    const empresaId=payload.empresaId?Number(payload.empresaId):null
    const rows=payload.rows
    if(!Array.isArray(rows)||!rows.length||rows.length>MAX_BATCH)throw new Error('Selecione de 1 a 500 marcações para salvar.')
    const unique=new Set()
    const grouped=new Map()
    const validated=rows.map((row,i)=>{
      try{
        const id=Number(row.funcionario_id)
        if(!Number.isSafeInteger(id)||id<=0)throw new Error('Funcionário inválido.')
        const data=validDate(row.data,false)
        if(!data.startsWith(competencia+'-'))throw new Error('A data não pertence à competência.')
        const key=id+'|'+data
        if(unique.has(key))throw new Error('Dia duplicado no lote.')
        unique.add(key)
        const tipo=String(row.tipo||'')
        if(!POINT_TYPES.includes(tipo))throw new Error('Selecione o tipo de dia.')
        const values=tipo==='trabalho'
          ?[row.entrada,row.intervalo_saida,row.intervalo_entrada,row.saida].map(v=>v===null||v===undefined?'':String(v))
          :['','','','']
        const valuesInMinutes=values.map(minutes)
        if(tipo==='trabalho' && (valuesInMinutes.some(v=>v===null) ||
          valuesInMinutes[1]<valuesInMinutes[0] || valuesInMinutes[2]<valuesInMinutes[1] ||
          valuesInMinutes[3]<valuesInMinutes[2]))throw new Error('Informe quatro horários cronológicos para um dia trabalhado.')
        return {funcionario_id:id,data,tipo,entrada:values[0],intervalo_saida:values[1],
          intervalo_entrada:values[2],saida:values[3],
          observacoes:String(row.observacoes||'').slice(0,500),updated_at:String(row.updated_at||'')}
      }catch(e){throw formattedError(i,e)}
    })
    return this.db.db.transaction(()=>{
      for(let i=0;i<validated.length;i++){
        const row=validated[i]
        try{
          const employee=this.db.get('funcionarios',row.funcionario_id)
          if(!employee||employee.deleted_at||employee.status!=='ativo')throw new Error('Funcionário inativo ou inexistente.')
          if(row.data<String(employee.admissao||'').slice(0,10))throw new Error('Dia anterior à admissão do funcionário.')
          if(obraId&&Number(employee.obra_atual_id)!==obraId)throw new Error('Funcionário não pertence à obra selecionada.')
          if(empresaId&&Number(employee.empresa_id)!==empresaId)throw new Error('Funcionário não pertence à empresa selecionada.')
          const point=this.db.db.prepare('SELECT * FROM pontos_mensais WHERE funcionario_id=? AND competencia=?').get(row.funcionario_id,competencia)
          if(point && !['rascunho','preenchido'].includes(String(point.status)))throw new Error('Ficha de ponto já gerada, confirmada ou bloqueada. Não altere por lote.')
          const paid=this.db.db.prepare("SELECT COUNT(*) AS total FROM pagamentos_funcionario WHERE funcionario_id=? AND competencia=? AND status='pago'").get(row.funcionario_id,competencia)
          if(Number(paid?.total||0)>0)throw new Error('Funcionário possui pagamento confirmado na competência.')
          if(point){
            const old=this.db.db.prepare('SELECT updated_at FROM ponto_marcacoes WHERE ponto_mensal_id=? AND data=?').get(point.id,row.data)
            if(row.updated_at && old?.updated_at && old.updated_at!==row.updated_at)throw new Error('Marcação alterada desde a consulta.')
          }
          if(!grouped.has(row.funcionario_id))grouped.set(row.funcionario_id,[])
          grouped.get(row.funcionario_id).push(row)
        }catch(e){throw formattedError(i,e)}
      }
      for(const [funcionario_id,marks] of grouped){
        this.timeService.save({funcionario_id,competencia,marks})
      }
      return {updated:validated.length,employees:grouped.size}
    })()
  }
}
