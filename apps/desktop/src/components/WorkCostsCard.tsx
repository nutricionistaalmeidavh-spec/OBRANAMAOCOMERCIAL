import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import HelpTip from './HelpTip'
import { Button, Card, Empty, Field, Loading } from './ui'
import { useAsync } from '../hooks/useAsync'
import { brl } from '../utils/format'

const PAGE=50
const plural=(count:number,one:string,many:string)=>count+' '+(count===1?one:many)

/** Custo registrado da obra por etapa e classificação das despesas que ainda não têm etapa. */
export default function WorkCostsCard({obraId,revision=0}:{obraId:number|null;revision?:number}) {
  const [version,setVersion]=useState(0)
  const [open,setOpen]=useState(false)
  const [page,setPage]=useState(0)
  const [selected,setSelected]=useState<number[]>([])
  const [stage,setStage]=useState('')
  const [substage,setSubstage]=useState('')
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  useEffect(()=>{setOpen(false);setPage(0);setSelected([]);setStage('');setSubstage('');setError('');setMessage('')},[obraId])
  const { search }=useLocation(),box=useRef<HTMLDivElement>(null)
  const costs=useAsync(()=>obraId?window.fluxoDre.compras.notas.costs({obra_id:obraId}):Promise.resolve(null),[obraId,revision,version])
  const missing=useAsync(()=>open&&obraId?window.fluxoDre.compras.notas.unclassified({obra_id:obraId,limit:PAGE,offset:page*PAGE}):Promise.resolve(null),[open,obraId,page,version])
  const stages=useAsync(()=>open&&obraId?window.fluxoDre.frentes.list({obra_id:obraId}):Promise.resolve([]),[open,obraId])
  const substages=useAsync(()=>open&&obraId?window.fluxoDre.subfrentes.list({obra_id:obraId}):Promise.resolve([]),[open,obraId])
  // Atalho da tela Obras: abre Compras já nos custos.
  const ready=!!costs.data
  useEffect(()=>{if(ready&&new URLSearchParams(search).get('foco')==='custos')box.current?.scrollIntoView({block:'start'})},[ready,search])
  if(!obraId)return null
  const totals=costs.data?.totais
  const rows=missing.data?.itens||[]
  const allSelected=rows.length>0&&rows.every(item=>selected.includes(item.id))
  async function classify(){
    if(!obraId||!stage||!selected.length||saving)return
    setSaving(true);setError('');setMessage('')
    try{
      const result=await window.fluxoDre.compras.notas.classify({obra_id:obraId,conta_ids:selected,frente_id:Number(stage),subfrente_id:substage?Number(substage):null})
      setMessage(plural(result.atualizadas,'despesa classificada.','despesas classificadas.'))
      setSelected([]);setPage(0);setVersion(value=>value+1)
    }catch(e){setError(e instanceof Error?e.message:'Não foi possível classificar as despesas.')}
    finally{setSaving(false)}
  }
  const goTo=(next:number)=>{setSelected([]);setPage(next)}
  return <div ref={box} style={{scrollMarginTop:16}}><Card style={{marginTop:14}}>
    <div className="card-header">
      <div className="help-heading"><h2>Custos da obra por etapa</h2><HelpTip label="Como o custo é somado" text="Soma as contas a pagar e as notas só documentais. Quando a nota está ligada a uma conta, a compra conta uma vez só. Inclui o que ainda não foi pago."/></div>
      {!!totals?.contas_sem_etapa&&<Button variant="secondary" onClick={()=>setOpen(value=>!value)}>{open?'Fechar classificação':'Classificar '+plural(totals.contas_sem_etapa,'despesa sem etapa','despesas sem etapa')}</Button>}
    </div>
    <div className="card-body">
      {message&&<div className="success-box" role="status">{message}</div>}
      {error&&<p role="alert" style={{color:'#b42318'}}>{error}</p>}
      {open&&!!totals?.contas_sem_etapa&&<section aria-label="Classificar despesas sem etapa" style={{marginBottom:18}}>
        <div className="form-grid">
          <Field label="Etapa"><select value={stage} onChange={e=>{setStage(e.target.value);setSubstage('')}}><option value="">Selecione a etapa</option>{stages.data?.map((item:any)=><option key={item.id} value={item.id}>{item.nome}</option>)}</select></Field>
          <Field label="Subetapa"><select disabled={!stage} value={substage} onChange={e=>setSubstage(e.target.value)}><option value="">Sem subetapa</option>{substages.data?.filter((item:any)=>String(item.frente_id)===stage).map((item:any)=><option key={item.id} value={item.id}>{item.nome}</option>)}</select></Field>
        </div>
        {missing.error&&<p role="alert" style={{color:'#b42318'}}>{missing.error.message}</p>}
        {missing.loading?<Loading/>:rows.length>0&&<div className="table-wrap" style={{marginTop:12}}><table className="data-table">
          <thead><tr><th style={{width:44}}><input type="checkbox" aria-label="Selecionar todas desta página" checked={allSelected} onChange={()=>setSelected(allSelected?[]:rows.map(item=>item.id))}/></th><th>Despesa</th><th>Competência</th><th className="number">Valor</th></tr></thead>
          <tbody>{rows.map(item=><tr key={item.id}>
            <td><input type="checkbox" aria-label={'Selecionar '+item.descricao} checked={selected.includes(item.id)} onChange={e=>setSelected(current=>e.target.checked?[...current,item.id]:current.filter(id=>id!==item.id))}/></td>
            <td>{item.descricao}</td><td>{item.competencia}</td><td className="number">{brl(item.valor_centavos)}</td>
          </tr>)}</tbody>
        </table></div>}
        <div className="row-actions" style={{justifyContent:'flex-start',marginTop:10,flexWrap:'wrap'}}>
          <Button disabled={!stage||!selected.length||saving} onClick={()=>void classify()}>{selected.length?'Classificar '+plural(selected.length,'despesa','despesas'):'Selecione as despesas'}</Button>
          {(missing.data?.total||0)>PAGE&&<><Button variant="secondary" disabled={page===0} onClick={()=>goTo(page-1)}>Anteriores</Button><Button variant="secondary" disabled={(page+1)*PAGE>=(missing.data?.total||0)} onClick={()=>goTo(page+1)}>Próximas</Button></>}
        </div>
      </section>}
      {costs.error?<p role="alert" style={{color:'#b42318'}}>{costs.error.message}</p>:costs.loading&&!costs.data?<Loading/>:costs.data&&totals&&(costs.data.etapas.length?<>
        <div className="summary-strip" style={{gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))'}}>
          <div><span>Custo registrado</span><strong>{brl(totals.custo_centavos)}</strong></div>
          <div><span>Orçado</span><strong>{totals.orcamento_centavos?brl(totals.orcamento_centavos):'Sem orçamento'}</strong></div>
          {!!totals.orcamento_centavos&&<div><span>{totals.desvio_centavos>0?'Acima do orçado':'Dentro do orçado'}</span><strong>{brl(Math.abs(totals.desvio_centavos))}</strong></div>}
        </div>
        <div className="table-wrap" style={{marginTop:12}}><table className="data-table">
          <thead><tr><th>Etapa</th><th>Subetapa</th><th className="number">Orçado</th><th className="number">Custo registrado</th></tr></thead>
          <tbody>{costs.data.etapas.flatMap(item=>{
            const lines=costs.data!.subetapas.filter(line=>line.frente_id===item.frente_id&&line.subfrente_id!==null)
            const over=item.desvio_centavos!==null&&item.desvio_centavos>0
            return [<tr key={'e'+item.frente_id}><td><strong>{item.nome}</strong></td><td>{lines.length?'Total da etapa':'—'}</td><td className="number">{item.orcamento_centavos===null?'—':brl(item.orcamento_centavos)}</td><td className={'number'+(over?' amount-negative':'')}><strong>{brl(item.custo_centavos)}</strong></td></tr>,
              ...lines.map(line=><tr key={'s'+line.subfrente_id}><td></td><td>{line.subetapa_nome}</td><td className="number">{line.orcamento_centavos===null?'—':brl(line.orcamento_centavos)}</td><td className="number">{brl(line.custo_centavos)}</td></tr>)]
          })}</tbody>
        </table></div>
        {!!totals.notas_sem_conta&&<p role="status" style={{fontSize:13,marginTop:10}}>{plural(totals.notas_sem_conta,'nota não está ligada a uma conta','notas não estão ligadas a uma conta')} ({brl(totals.notas_sem_conta_centavos)}). Se a compra também foi lançada em Contas, edite a nota e escolha a conta para não somar em dobro.</p>}
        {!!costs.data.divergencias.length&&<p role="status" style={{fontSize:13,marginTop:10}}>{plural(costs.data.divergencias.length,'conta tem','contas têm')} valor diferente das notas ligadas a ela.</p>}
      </>:<Empty title="Nenhum custo registrado" description="Lance contas a pagar ou notas recebidas nesta obra."/>)}
    </div>
  </Card></div>
}
