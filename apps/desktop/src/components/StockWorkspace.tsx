import {canAct,teamAccess} from '../utils/teamAccess'
import HelpTip from './HelpTip'
import { useEffect, useState, useRef, memo } from 'react'
import { Link } from 'react-router-dom'
import { Button, Card, Empty, Field, FormActions, Loading, Modal, SearchInput, Segmented } from './ui'
import { useStockRevision } from '../hooks/useStockRevision'
import { statusLabel } from '../utils/ux'
import { useAsync } from '../hooks/useAsync'
import { today, brDate, brl } from '../utils/format'
type Scope={companyId?:string;workId?:string;revision?:number}
type Draft={material_id?:number;obra_id:number;obra_destino_id?:number;frente_id:number|null;descricao:string;unidade:string;tipo:string;quantidade:string;data:string;motivo?:string;observacoes?:string}
function StockWorkspace({companyId='',workId='',revision=0}:Scope){
  const [mode,setMode]=useState<'saldo'|'historico'>('saldo')
  const [search,setSearch]=useState('')
  const [query,setQuery]=useState('')
  const [page,setPage]=useState(0)
  const [stage,setStage]=useState('')
  const [draft,setDraft]=useState<Draft|null>(null)
  const [error,setError]=useState('')
  const [exportMessage,setExportMessage]=useState('')
  const [exporting,setExporting]=useState(false)
  const [saving,setSaving]=useState(false)
  const savingRef=useRef(false)
  const {version,unavailable}=useStockRevision(companyId,workId)
  const scope=companyId+':'+workId
  const [priorScope,setPriorScope]=useState(scope)
  if(priorScope!==scope){setPriorScope(scope);setPage(0);setStage('');setDraft(null);setError('')}
  useEffect(()=>{const timer=setTimeout(()=>{setQuery(search.trim());setPage(0)},250);return()=>clearTimeout(timer)},[search])
  const stages=useAsync(()=>workId?window.fluxoDre.frentes.list({obra_id:Number(workId)}):Promise.resolve([]),[workId])
  const works=useAsync(()=>window.fluxoDre.obras.list(),[])
  const storage=useAsync(()=>window.fluxoDre.storage.moduleState('finance'),[])
  const result=useAsync(async()=>{
    const data=await window.fluxoDre.compras.stockPage({...(companyId?{empresa_id:Number(companyId)}:{}),...(workId?{obra_id:Number(workId)}:{}),...(stage?{frente_id:Number(stage)}:{}),q:query,history:mode==='historico',limit:50,offset:page*50})
    return {scope,mode,page,query,stage,data}
  },[scope,stage,query,mode,page,revision,version])
  const current=result.data?.scope===scope&&result.data?.mode===mode&&result.data?.page===page&&result.data?.query===query&&result.data?.stage===stage?result.data.data:null
  const open=(row:any)=>{setError('');setDraft({...(row.material_id?{material_id:Number(row.material_id)}:{}),obra_id:Number(row.obra_id),frente_id:row.frente_id?Number(row.frente_id):null,descricao:String(row.descricao),unidade:String(row.unidade),tipo:'saida',motivo:'Consumo na obra',quantidade:'1',data:today()})}
  const save=async(e:React.FormEvent)=>{e.preventDefault();if(!draft||savingRef.current)return;savingRef.current=true;setSaving(true);setError('')
    try{if(draft.tipo==='transferencia'&&!draft.obra_destino_id)throw new Error('Escolha a obra de destino.');const {motivo,...rest}=draft;const obs=[draft.tipo==='saida'&&motivo?'Motivo: '+motivo:'',(draft.observacoes||'').trim()].filter(Boolean).join(' — ');if(draft.tipo==='saida'&&(motivo==='Perda'||motivo==='Quebra/avaria'||motivo==='Outro')&&!(draft.observacoes||'').trim())throw new Error('Descreva o que aconteceu para registrar '+motivo.toLowerCase()+'.');await window.fluxoDre.compras.moveStock({...rest,...(obs?{observacoes:obs}:{}),quantidade:Number(draft.quantidade)});setDraft(null);if(!window.fluxoDre.compras.stockRevision)void result.reload()}
    catch(e){setError(e instanceof Error?e.message:'Não foi possível movimentar o estoque.')}
    finally{savingRef.current=false;setSaving(false)}
  }
  const sameMaterial=(r:any)=>draft&&(draft.material_id?Number(r.material_id)===draft.material_id:!r.material_id&&String(r.descricao).trim().toLowerCase()===draft.descricao.trim().toLowerCase()&&String(r.unidade).trim().toLowerCase()===draft.unidade.trim().toLowerCase())
  const balances=useAsync(async()=>{
    if(!draft||!draft.descricao.trim())return []
    const data=await window.fluxoDre.compras.stockPage({...(companyId?{empresa_id:Number(companyId)}:{}),q:draft.descricao.trim(),history:false,limit:100,offset:0})
    return (data?.rows||[]).filter(sameMaterial)
  },[draft?.material_id,draft?.descricao,draft?.unidade,companyId,version,revision])
  const balanceRows:any[]=balances.data||[]
  const hereRow=balanceRows.find(r=>Number(r.obra_id)===draft?.obra_id)
  const hereBalance=Number(hereRow?.saldo??0)
  const otherWorks=balanceRows.filter(r=>Number(r.obra_id)!==draft?.obra_id&&Number(r.saldo)>0)
  const insufficient=(draft?.tipo==='saida'||draft?.tipo==='transferencia')&&!balances.loading&&!balances.error&&Number(draft.quantidade)>hereBalance+1e-9
  const workName=hereRow?.obra_nome||current?.rows.find((r:any)=>Number(r.obra_id)===draft?.obra_id)?.obra_nome||''
  const [transferring,setTransferring]=useState(0)
  const pullFrom=async(row:any)=>{if(!draft||savingRef.current)return;const need=Number(draft.quantidade)-Math.max(hereBalance,0);const qty=Math.min(Number(row.saldo),need>0?need:Number(draft.quantidade));savingRef.current=true;setTransferring(Number(row.obra_id));setError('')
    try{await window.fluxoDre.compras.moveStock({...(draft.material_id?{material_id:draft.material_id}:{}),descricao:draft.descricao,unidade:draft.unidade,tipo:'transferencia',obra_id:Number(row.obra_id),obra_destino_id:draft.obra_id,quantidade:qty,data:draft.data});void balances.reload();if(!window.fluxoDre.compras.stockRevision)void result.reload()}
    catch(e){setError(e instanceof Error?e.message:'Não foi possível transferir.')}
    finally{savingRef.current=false;setTransferring(0)}}
  const companyOf=(id?:number)=>(works.data||[]).find((w:any)=>Number(w.id)===id)?.empresa_id
  const destinations=(works.data||[]).filter((w:any)=>Number(w.id)!==draft?.obra_id&&!w.deleted_at&&String(w.empresa_id)===String(companyOf(draft?.obra_id)))
  // A coluna só aparece quando distingue uma linha da outra.
  const showStage=mode==='historico'||!!stage
  const canImport=!teamAccess()&&storage.data?.state==='local'
  const template=async()=>{try{const saved=await window.fluxoDre.importadorUniversal.template('estoque');if(saved?.path)setExportMessage('Modelo salvo.')}catch(e){setExportMessage(e instanceof Error?e.message:'Falha ao gerar modelo.')}}
  const exportPage=async(format:'xlsx'|'csv')=>{if(!current||exporting)return;setExporting(true);setExportMessage('');try{const out=await window.fluxoDre.compras.stockExport({format,filters:{...(companyId?{empresa_id:Number(companyId)}:{}),...(workId?{obra_id:Number(workId)}:{}),...(stage?{frente_id:Number(stage)}:{}),q:query,history:mode==='historico'}});if(out?.path)setExportMessage('Exportação concluída: '+(out.rows??'')+' registros.')}catch(e){setExportMessage(e instanceof Error?e.message:'Não foi possível exportar.')}finally{setExporting(false)}}
  return <Card className="stock-available">
    <div className="card-header"><div className="help-heading"><h2>Materiais e movimentações</h2><HelpTip label="Como o saldo é calculado" text="O saldo físico é calculado por obra. Etapas classificam as movimentações da obra."/></div><div className="row-actions">
      {canImport&&<Link className="button button-secondary" to={'/importacao?'+new URLSearchParams({area:'estoque',...(companyId?{empresa:companyId}:{})})}>Importar planilha</Link>}
      {canImport&&<Button variant="secondary" onClick={()=>void template()}>Modelo</Button>}
      <Button variant="secondary" disabled={!current?.rows.length||exporting||result.loading} onClick={()=>void exportPage('xlsx')}>Excel</Button>
      <Button variant="secondary" disabled={!current?.rows.length||exporting||result.loading} onClick={()=>void exportPage('csv')}>CSV</Button>
      {workId&&canAct("finance","edit",workId)&&<Button disabled={saving||stages.loading||!!stages.error} onClick={()=>open({obra_id:workId,descricao:'',unidade:'un'})}>Movimentar estoque</Button>}
    </div></div>
    <div className="stock-toolbar">
      <Segmented options={[{value:'saldo',label:'Saldos'},{value:'historico',label:'Histórico'}]} value={mode} onChange={value=>{setMode(value as 'saldo'|'historico');setPage(0)}}/>
      <SearchInput label="Pesquisar material" placeholder="Material, unidade, obra ou etapa" value={search} onChange={setSearch}/>
      {search&&<Button variant="secondary" onClick={()=>{setSearch('');setQuery('');setPage(0)}}>Limpar</Button>}
      {workId&&<Field label="Etapa"><select disabled={stages.loading||!!stages.error} value={stage} onChange={e=>{setStage(e.target.value);setPage(0)}}><option value="">Todas</option>{stages.data?.map((s:any)=><option key={s.id} value={s.id}>{s.nome}</option>)}</select></Field>}
      <Button variant="secondary" onClick={()=>void result.reload()}>Atualizar</Button>
    </div>
    {unavailable&&<p className="card-body" role="status">Não foi possível confirmar a atualização do estoque. Os dados exibidos podem estar desatualizados.</p>}
    {exportMessage&&<p role="status" className="card-body">{exportMessage}</p>}
    {result.loading||!current&&!result.error?<Loading label="Consultando estoque..."/>:result.error?<div className="card-body" role="alert">Não foi possível consultar o estoque. <Button onClick={()=>void result.reload()}>Tentar novamente</Button></div>:current?.rows.length?<div className="table-wrap"><table className="data-table"><thead><tr><th>Material</th>{!workId&&!companyId&&<th>Empresa</th>}{!workId&&<th>Obra</th>}{showStage&&<th>Etapa</th>}<th>Unidade</th>{mode==='saldo'?<><th>Entradas</th><th>Saídas</th>{stage&&<th>Líquido da etapa</th>}<th>Saldo da obra</th><th>Custo médio</th><th>Valor estimado</th><th/></>:<><th>Tipo</th><th>Quantidade</th><th>Data</th></>}</tr></thead><tbody>{current.rows.map(r=><tr key={r.id}><td><strong>{r.descricao}</strong></td>{!workId&&!companyId&&<td>{r.empresa_nome}</td>}{!workId&&<td>{r.obra_nome}</td>}{showStage&&<td>{r.etapa_nome}</td>}<td>{r.unidade}</td>{mode==='saldo'?<><td>{r.entradas}</td><td>{r.saidas}</td>{stage&&<td>{r.liquido_etapa}</td>}<td className="stock-quantity">{r.saldo}</td><td>{r.custo_medio_centavos===null?'—':brl(r.custo_medio_centavos)}</td><td>{r.saldo_estimado_centavos===null?'—':brl(r.saldo_estimado_centavos)}</td><td>{workId?(canAct("finance","edit",workId)&&<Button variant="secondary" onClick={()=>open(r)}>Movimentar</Button>):<Link to={'/estoque?'+new URLSearchParams({empresa:String(r.empresa_id),obra:String(r.obra_id)})}>Abrir obra</Link>}</td></>:<><td>{statusLabel(r.tipo)}</td><td>{r.quantidade}</td><td>{brDate(r.data)}</td></>}</tr>)}</tbody></table></div>:<Empty title="Nenhum material nesta seleção" description="Altere os filtros ou importe os materiais."/>}
    {!!current?.total&&<div className="stock-pager"><span>{current.total} {current.total===1?'registro':'registros'}</span><Button variant="secondary" disabled={!page||result.loading} onClick={()=>setPage(p=>Math.max(0,p-1))}>Anterior</Button><Button variant="secondary" disabled={result.loading||(page+1)*50>=current.total} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>}
    <Modal open={!!draft} title="Movimentar estoque" onClose={()=>{if(!saving)setDraft(null)}}><form onSubmit={save}><div className="modal-body form-grid">
    {error&&<div role="alert" className="notice field-wide">{error}</div>}
    {draft&&<div className="notice stock-move-context field-wide">
      <strong>Obra:</strong> {workName||'obra selecionada no filtro'}
      {draft.descricao.trim()&&<> · <strong>Saldo nesta obra:</strong> {balances.loading?'consultando…':balances.error?'não foi possível consultar':hereBalance+' '+draft.unidade}</>}
    </div>}
    {insufficient&&<div role="alert" className="notice field-wide">
      Saldo insuficiente nesta obra para essa saída.
      {otherWorks.length?<> Este material tem saldo em outras obras — transfira para esta obra e depois registre a saída:
        <ul className="stock-transfer-list">{otherWorks.map((r:any)=><li key={r.obra_id}><Link to={'/estoque?'+new URLSearchParams({empresa:String(r.empresa_id),obra:String(r.obra_id)})} onClick={()=>setDraft(null)}>{r.obra_nome}</Link>: {r.saldo} {r.unidade} {canAct("finance","edit",r.obra_id)&&<Button type="button" variant="secondary" disabled={saving||!!transferring} onClick={()=>void pullFrom(r)}>{transferring===Number(r.obra_id)?'Transferindo…':'Trazer '+Math.min(Number(r.saldo),Math.max(Number(draft?.quantidade)-Math.max(hereBalance,0),0)||Number(draft?.quantidade))+' para esta obra'}</Button>}</li>)}</ul></>:<> Nenhuma obra tem saldo deste material. Confira se a nota foi importada com o recebimento confirmado, ou registre uma entrada.</>}
    </div>}
    <Field label="Material"><input readOnly={!!draft?.material_id} required value={draft?.descricao||''} onChange={e=>setDraft(d=>d?{...d,descricao:e.target.value}:d)}/></Field>
    <Field label="Unidade"><input readOnly={!!draft?.material_id} required value={draft?.unidade||''} onChange={e=>setDraft(d=>d?{...d,unidade:e.target.value}:d)}/></Field>
    <Field label="Tipo"><select value={draft?.tipo||'saida'} onChange={e=>setDraft(d=>d?{...d,tipo:e.target.value}:d)}><option value="entrada">Entrada</option><option value="saida">Saída</option><option value="ajuste">Ajuste positivo</option><option value="transferencia">Transferir para outra obra</option></select></Field>
    {draft?.tipo==='transferencia'&&<Field label="Obra de destino"><select required value={draft.obra_destino_id||''} onChange={e=>setDraft(d=>d?{...d,obra_destino_id:Number(e.target.value)||undefined}:d)}><option value="">Selecione…</option>{destinations.map((w:any)=><option key={w.id} value={w.id}>{w.nome}</option>)}</select></Field>}
    {draft?.tipo==='saida'&&<Field label="Motivo da saída"><select value={draft.motivo||'Consumo na obra'} onChange={e=>setDraft(d=>d?{...d,motivo:e.target.value}:d)}>{['Consumo na obra','Devolução ao fornecedor','Perda','Quebra/avaria','Outro'].map(m=><option key={m}>{m}</option>)}</select></Field>}
    <Field label="Quantidade"><input required type="number" min="0.000001" step="any" value={draft?.quantidade||''} onChange={e=>setDraft(d=>d?{...d,quantidade:e.target.value}:d)}/></Field>
    <Field label="Data"><input required type="date" value={draft?.data||''} onChange={e=>setDraft(d=>d?{...d,data:e.target.value}:d)}/></Field>
    <Field label="Observações"><input value={draft?.observacoes||''} placeholder={draft?.tipo==='saida'&&draft?.motivo&&draft.motivo!=='Consumo na obra'?'Obrigatório: descreva o ocorrido':'Opcional'} onChange={e=>setDraft(d=>d?{...d,observacoes:e.target.value}:d)}/></Field>
    {workId&&<Field label="Etapa"><select value={draft?.frente_id||''} onChange={e=>setDraft(d=>d?{...d,frente_id:Number(e.target.value)||null}:d)}><option value="">Obra geral</option>{stages.data?.map((s:any)=><option key={s.id} value={s.id}>{s.nome}</option>)}</select></Field>}
    </div><FormActions loading={saving} submitLabel="Registrar movimentação" onCancel={()=>{if(!saving)setDraft(null)}}/></form></Modal>
  </Card>
}

export default memo(StockWorkspace)
