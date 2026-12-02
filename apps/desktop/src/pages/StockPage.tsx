import HelpTip from '../components/HelpTip'
import { useSearchParams, Link, Navigate } from 'react-router-dom'
import { useWorkContext } from '../hooks/useWorkContext'
import { useAsync } from '../hooks/useAsync'
import { Button, Card, Empty, Field, Loading, PageHeader } from '../components/ui'
import StockWorkspace from '../components/StockWorkspace'
import MaterialCatalogPanel from '../components/MaterialCatalogPanel'
import { useEffect } from 'react'
import { useState } from 'react'

type Work = { id: number; nome: string; empresa_id: number }
export default function StockPage(){
  const [params,setParams]=useSearchParams()
  const [section,setSection]=useState<'stock'|'catalog'>('stock')
  const context=useWorkContext()
  const works=useAsync(()=>window.fluxoDre.obras.list(),[])
  const companies=useAsync(()=>window.fluxoDre.empresas.list(),[])
  const selectedWork=params.get('obra')||''
  const companyId=params.get('empresa')??(selectedWork?String(works.data?.find((w:any)=>String(w.id)===selectedWork)?.empresa_id||''):context.empresaId)
  const available=(works.data||[]).filter((work:any)=>!companyId||String(work.empresa_id)===companyId) as Work[]
  const work=available.find(w=>String(w.id)===selectedWork)
  const change=(company:string,obra:string)=>setParams({empresa:company,...(obra?{obra}:{})})
  const pending=works.loading||companies.loading
  const failed=works.error||companies.error
  const incoming=useAsync(async()=>{
    if(!work)return []
    const orders=await window.fluxoDre.compras.pedidos.list({obra_id:work.id})
    const pendingOrders=orders.filter((order:any)=>['emitido','recebido_parcial'].includes(order.status))
    const entries=await Promise.all(pendingOrders.map(async(order:any)=>{
      const items=await window.fluxoDre.compras.itens.list({pedido_compra_id:order.id})
      return items.flatMap((item:any)=>{
        const remaining=Number(item.quantidade_pedida)-Number(item.quantidade_recebida)
        return remaining>1e-9?[{id:item.id,material:item.descricao,unit:item.unidade,remaining,orderId:order.id,orderNumber:order.numero}]:[]
      })
    }))
    return entries.flat()
  },[work?.id])
  useEffect(()=>window.fluxoDre.compras.onStockChanged(event=>{
    if(work&&(!event.obra_id||Number(event.obra_id)===work.id))void incoming.reload()
  }),[work?.id,incoming.reload])
  if(params.get('secao')==='nfe'){
    const target=new URLSearchParams({secao:'notas'})
    if(selectedWork)target.set('obra',selectedWork)
    return <Navigate replace to={'/compras?'+target.toString()}/>
  }
  return <div className="supply-page">
    <PageHeader title="Estoque" help={<HelpTip label="Sobre Estoque" text="Consulte os saldos e as movimentações. Selecione uma obra para registrar movimentações ou ver os pedidos pendentes."/>} actions={<Link className="button button-secondary" to={work?"/compras?obra="+encodeURIComponent(selectedWork):"/compras"}>Compras e notas recebidas</Link>}/>
    <Card><div className="card-body">
      <div className="form-grid">
        <Field label="Empresa"><select value={companyId} disabled={pending||!!failed} onChange={e=>change(e.target.value,'')}><option value="">Todas as empresas disponíveis</option>{companies.data?.map((company:any)=><option key={company.id} value={String(company.id)}>{company.nome_fantasia||company.razao_social}</option>)}</select></Field>
        <Field label="Obra"><select value={work?selectedWork:''} disabled={pending||!!failed} onChange={e=>change(companyId,e.target.value)}><option value="">Todas as obras</option>{available.map(w=><option key={w.id} value={String(w.id)}>{w.nome}</option>)}</select></Field>
      </div>
    </div></Card>
    <div className="row-actions"><Button variant={section==='stock'?'primary':'secondary'} onClick={()=>setSection('stock')}>Estoque por obra</Button><Button variant={section==='catalog'?'primary':'secondary'} onClick={()=>setSection('catalog')}>Catálogo de materiais</Button></div>
    {section==='catalog'?(companyId?<MaterialCatalogPanel key={companyId} companyId={companyId}/>:<Card><Empty title="Selecione uma empresa" description="O catálogo e as equivalências pertencem à empresa."/></Card>):null}
    {section==='stock'&&(pending?<Loading label="Carregando obras..."/>:failed?<Card><div role="alert" className="card-body">Não foi possível carregar as obras ou empresas. <Button onClick={()=>{void works.reload();void companies.reload()}}>Tentar novamente</Button></div></Card>:selectedWork&&!work?<Card><Empty title="Obra indisponível para esta seleção" description="Escolha outra obra ou consulte todas as obras da empresa." action={<Button onClick={()=>change(companyId,'')}>Ver todas as obras</Button>}/></Card>:!available.length?<Card><Empty title="Nenhuma obra disponível" description="Cadastre uma obra ou escolha outra empresa."/></Card>:<>
      <Card className="stock-expected" style={{marginTop:14}}>
        <div className="card-header"><div className="help-heading"><h2>Entradas previstas</h2><HelpTip label="Como funcionam as entradas previstas" text="Itens de pedidos que ainda aguardam recebimento. O saldo disponível muda quando o material é recebido."/></div></div>
        {!work?<p className="card-body">Selecione uma obra para ver os pedidos pendentes de entrega.</p>:incoming.loading?<Loading label="Carregando entradas previstas..."/>:incoming.error?<div className="card-body" role="alert">Não foi possível carregar as entradas previstas. <Button onClick={()=>void incoming.reload()}>Tentar novamente</Button></div>:incoming.data?.length?
          <div className="table-wrap"><table className="data-table"><thead><tr><th>Material</th><th>Quantidade pendente</th><th>Pedido</th></tr></thead><tbody>
            {incoming.data.map(item=><tr key={item.id}><td>{item.material}</td><td className="stock-quantity">{item.remaining.toLocaleString('pt-BR',{maximumFractionDigits:9})} {item.unit}</td><td><Link to={'/compras?'+new URLSearchParams({obra:selectedWork,pedido:String(item.orderId)})}>{item.orderNumber||'#'+item.orderId}</Link></td></tr>)}
          </tbody></table></div>:<p className="card-body">Nenhum item aguardando recebimento nesta obra.</p>}
      </Card>
      <StockWorkspace companyId={companyId} workId={work?selectedWork:''}/>
    </>)}
  </div>
}
