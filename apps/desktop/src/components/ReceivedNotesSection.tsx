import HelpTip from './HelpTip'
import { Edit3, FilePlus, History, Plus, Trash2, FileSpreadsheet } from 'lucide-react'
import OperationalSheetGrid, { type SheetColumn, type SheetRow } from './OperationalSheetGrid'
import {parseBrDecimal,requirePositiveQuantity} from '../utils/operational-sheet'
import NfeIntegratedDetails from './NfeIntegratedDetails'
import NfeCommitPanel from './NfeCommitPanel'
import type {ManualNoteSource,IntegrationPreview} from '../utils/nfe-preview'
import ReceivedCostsReport from './ReceivedCostsReport'
import WorkCostsCard from './WorkCostsCard'
import { FormEvent, useMemo, useState } from 'react'
import { Button, Card, Empty, Field, FormActions, Loading, Modal } from './ui'
import { useAsync } from '../hooks/useAsync'
import { brDate, brl, toCents, today } from '../utils/format'

type NoteItem = { id?:number; descricao:string; quantidade:string; unidade:string; valor_unitario:string; frente_id:string; subfrente_id:string; pedido_item_id:string; material_id?:string; material_label?:string; servico?:boolean }
type NoteForm = { id?:number; revision?:number; documento_id?:number|null; fornecedor_id:string; numero:string; serie:string; emissao:string; data_recebimento:string; pedido_compra_id:string; conta_id:string; observacoes:string; itens:NoteItem[] }
const emptyItem=():NoteItem=>({descricao:'',quantidade:'1',unidade:'un',valor_unitario:'',frente_id:'',subfrente_id:'',pedido_item_id:''})
const blank=():NoteForm=>({fornecedor_id:'',numero:'',serie:'',emissao:today(),data_recebimento:today(),pedido_compra_id:'',conta_id:'',observacoes:'',itens:[emptyItem()]})

export default function ReceivedNotesSection({obraId}:{obraId:number|null}) {
  const [integrated,setIntegrated]=useState<{empresa_id:number;nota_id:number}|null>(null)
  const [form,setForm]=useState<NoteForm|null>(null)
  const [saving,setSaving]=useState(false)
  const [manualMode,setManualMode]=useState(false)
  const [materialQuery,setMaterialQuery]=useState('')
  const [reviewBusy,setReviewBusy]=useState(false)
  const [manualReview,setManualReview]=useState<{source:ManualNoteSource;preview:IntegrationPreview;recognition:Awaited<ReturnType<typeof window.fluxoDre.compras.nfeRecognize>>;scopes:Array<{frente_id:string;subfrente_id:string}>}|null>(null)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [pendingAttachment,setPendingAttachment]=useState<number|null>(null)
  const [reportRevision,setReportRevision]=useState(0)
  const [itemGrid,setItemGrid]=useState(false)
  const [file,setFile]=useState<File|null>(null)
  const [supplier,setSupplier]=useState<{nome:string;documento:string;telefone:string;email:string}|null>(null)
  const [supplierBusy,setSupplierBusy]=useState(false)
  const [supplierError,setSupplierError]=useState('')
  const [history,setHistory]=useState<{numero:string;versions:any[]}|null>(null)
  const [itemImportBusy,setItemImportBusy]=useState(false)
  const works=useAsync(()=>obraId?window.fluxoDre.obras.list():Promise.resolve([]),[obraId])
  const work=works.data?.find((item:any)=>Number(item.id)===obraId)
  const catalog=useAsync(()=>manualMode&&work?.empresa_id?window.fluxoDre.compras.catalogPage({empresa_id:Number(work.empresa_id),q:materialQuery,limit:100}):Promise.resolve({rows:[],total:0}),[manualMode,work?.empresa_id,materialQuery])
  const suppliers=useAsync(()=>window.fluxoDre.fornecedores.list(),[])
  const stages=useAsync(()=>obraId?window.fluxoDre.frentes.list({obra_id:obraId}):Promise.resolve([]),[obraId])
  const substages=useAsync(()=>obraId?window.fluxoDre.subfrentes.list({obra_id:obraId}):Promise.resolve([]),[obraId])
  const orders=useAsync(()=>obraId?window.fluxoDre.compras.pedidos.list({obra_id:obraId}):Promise.resolve([]),[obraId])
  const accounts=useAsync(()=>obraId?window.fluxoDre.contas.list({obra_id:obraId,tipo:'pagar'}):Promise.resolve([]),[obraId])
  const selectedOrderItems=useAsync(()=>form?.pedido_compra_id?window.fluxoDre.compras.itens.list({pedido_compra_id:Number(form.pedido_compra_id)}):Promise.resolve([]),[form?.pedido_compra_id])
  const notes=useAsync(()=>obraId?window.fluxoDre.compras.notas.list(obraId):Promise.resolve([]),[obraId])
  const summary=useAsync(()=>obraId?window.fluxoDre.compras.notas.summary(obraId):Promise.resolve({etapas:[],total_centavos:0}),[obraId])

  const noteCents=(value:unknown)=>Math.round((parseBrDecimal(value)||0)*100)
  const amount=useMemo(()=>(form?.itens||[]).reduce((sum,item)=>sum+Math.round((parseBrDecimal(item.quantidade)||0)*noteCents(item.valor_unitario||'0')),0),[form])
  const sheetRows:SheetRow[]=(form?.itens||[]).map((item,index)=>({id:index+1,...item}))
  const sheetColumns:SheetColumn[]=[
    {key:'descricao',label:'Material ou serviço',edit:true,width:210},
    {key:'quantidade',label:'Quantidade',edit:true,kind:'decimal'},
    {key:'unidade',label:'Unidade',edit:true},
    {key:'valor_unitario',label:'Preço unitário',edit:true,kind:'money'},
    {key:'frente_id',label:'Etapa',edit:true,kind:'select',options:[{value:'',label:'Sem etapa'},...(stages.data||[]).map((r:any)=>({value:String(r.id),label:r.nome}))]},
    {key:'subfrente_id',label:'Subetapa',edit:true,kind:'select',options:[{value:'',label:'Sem subetapa'},...(substages.data||[]).map((r:any)=>({value:String(r.id),label:r.nome}))]},
    {key:'total_linha',label:'Total em reais',value:r=>((parseBrDecimal(r.quantidade)||0)*(parseBrDecimal(r.valor_unitario)||0)).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})}
  ]
  const applySheet=async(changed:SheetRow[])=>{
    const patches=new Map<number,Partial<NoteItem>>()
    for(const row of changed){
      const qty=requirePositiveQuantity(row.quantidade)
      const price=parseBrDecimal(row.valor_unitario)
      if(!String(row.descricao||'').trim()||price===null||price<0)throw new Error('Descrição e preço unitário devem ser válidos.')
      const front=String(row.frente_id||''),sub=String(row.subfrente_id||'')
      if(sub&&!substages.data?.some((value:any)=>String(value.id)===sub&&String(value.frente_id)===front))throw new Error('Subetapa incompatível com a etapa.')
      patches.set(Number(row.id),{descricao:String(row.descricao),quantidade:String(qty),unidade:String(row.unidade||'un'),valor_unitario:String(row.valor_unitario),frente_id:front,subfrente_id:sub})
    }
    setForm(current=>current?{...current,itens:current.itens.map((item,index)=>({...item,...(patches.get(index+1)||{})}))}:null)
  }
  const importItems=async()=>{
    setItemImportBusy(true);setError('')
    try{
      const loaded=await window.fluxoDre.operationalSheet.loadNoteItems()
      if(!loaded?.rows?.length)return
      const newItems:NoteItem[]=loaded.rows.map(row=>({...row,frente_id:'',subfrente_id:'',pedido_item_id:''}))
      setForm(current=>current?{...current,itens:newItems}:null)
      setNotice(newItems.length+' itens importados para revisão; a nota ainda não foi gravada.')
      setItemGrid(true)
    }catch(error){setError(error instanceof Error?error.message:'Não foi possível ler os itens da planilha.')}
    finally{setItemImportBusy(false)}
  }

  function itemChange(index:number,patch:Partial<NoteItem>){
    setForm(current=>{
      if(!current) return null
      const itens=current.itens.map((item,i)=>i===index?{...item,...patch}:item)
      return {...current,itens}
    })
  }
  function open(){
    setItemGrid(false);setManualMode(false);setManualReview(null);setMaterialQuery('');setFile(null)
    setError('')
    setForm(blank())
  }
  async function edit(id:number){
    setError('')
    try{
      const note=await window.fluxoDre.compras.notas.get(id)
      open()
      const text=(value:unknown)=>value===null||value===undefined?'':String(value)
      setForm({
        id:Number(note.id),revision:Number(note.revision),documento_id:note.documento_id||null,fornecedor_id:text(note.fornecedor_id),numero:text(note.numero),serie:text(note.serie),
        emissao:text(note.emissao),data_recebimento:text(note.data_recebimento),pedido_compra_id:text(note.pedido_compra_id),conta_id:text(note.conta_id),observacoes:text(note.observacoes),
        itens:note.itens.map((item:any)=>({id:Number(item.id),descricao:text(item.descricao),quantidade:text(item.quantidade),unidade:text(item.unidade)||'un',
          valor_unitario:(Number(item.valor_unitario_centavos)/100).toFixed(2).replace('.',','),frente_id:text(item.frente_id),subfrente_id:text(item.subfrente_id),pedido_item_id:text(item.pedido_item_id)}))
      })
    }catch(e){setError(e instanceof Error?e.message:'Não foi possível abrir a nota.')}
  }
  async function showHistory(note:any){
    setError('')
    try{setHistory({numero:String(note.numero),versions:await window.fluxoDre.compras.notas.history(Number(note.id))})}
    catch(e){setError(e instanceof Error?e.message:'Não foi possível abrir o histórico.')}
  }
  async function submit(event:FormEvent){
    event.preventDefault()
    if(!form||!obraId||!work||saving)return
    setSaving(true)
    setError('')
    try{
      if(manualMode){
        const source:ManualNoteSource={numero:form.numero.trim(),serie:form.serie.trim(),emissao:form.emissao,observacoes:form.observacoes,itens:form.itens.map((item,index)=>{
          const qty=requirePositiveQuantity(item.quantidade),unit=parseBrDecimal(item.valor_unitario)
          if(unit===null||unit<0||!item.descricao.trim()||!item.unidade.trim())throw new Error('Confira descrição, unidade e preço do item '+(index+1)+'.')
          if(!item.servico&&!item.material_id)throw new Error('Selecione um material do catálogo ou classifique como serviço no item '+(index+1)+'.')
          const cents=Math.round(unit*100)
          return {numero:String(index+1),descricao:item.descricao.trim(),unidade:item.unidade.trim(),quantidade:String(qty),valor_unitario:(cents/100).toFixed(2),valor_produto:(Math.round(qty*cents)/100).toFixed(2),material_id:item.servico?null:Number(item.material_id),servico:!!item.servico}
        })}
        const recognition=await window.fluxoDre.compras.nfeRecognize({obra_id:obraId,empresa_id:Number(work.empresa_id),fornecedor_id:Number(form.fornecedor_id),manual:source})
        if(!recognition.elegivel_compra||!recognition.fiscal)throw new Error('Nota já registrada ou integração indisponível. Confira o histórico.')
        setManualReview({source,preview:recognition.fiscal,recognition,scopes:form.itens.map(item=>({frente_id:item.frente_id,subfrente_id:item.subfrente_id}))})
        return
      }
      const payload={
        empresa_id:Number(work.empresa_id),obra_id:obraId,fornecedor_id:Number(form.fornecedor_id),
        numero:form.numero.trim(),serie:form.serie.trim(),emissao:form.emissao,data_recebimento:form.data_recebimento,
        pedido_compra_id:form.pedido_compra_id?Number(form.pedido_compra_id):null,
        conta_id:form.conta_id?Number(form.conta_id):null,
        observacoes:form.observacoes,valor_total_centavos:Math.round(amount),
        itens:form.itens.map((item,index)=>{
          const unit=parseBrDecimal(item.valor_unitario)
          if(unit===null||unit<0)throw new Error('Preço unitário inválido no item '+(index+1)+'.')
          const description=item.descricao.trim()
          if(!description)throw new Error('Descrição obrigatória no item '+(index+1)+'.')
          return {
            ...(item.id?{id:item.id}:{}),descricao:description,quantidade:requirePositiveQuantity(item.quantidade),unidade:item.unidade.trim(),
            valor_unitario_centavos:Math.round(unit*100),
            frente_id:item.frente_id?Number(item.frente_id):null,
            subfrente_id:item.subfrente_id?Number(item.subfrente_id):null,
            pedido_item_id:item.pedido_item_id?Number(item.pedido_item_id):null
          }
        })
      }
      const created=form.id
        ?await window.fluxoDre.compras.notas.update(form.id,{...payload,revision:form.revision})
        :await window.fluxoDre.compras.notas.create(payload)
      setForm(null)
      setNotice(form.id?'Nota '+created.numero+' corrigida. A versão anterior ficou no histórico.':'Nota '+created.numero+' arquivada com '+created.itens.length+' item(ns). Nenhum pagamento ou movimento de estoque foi criado.')
      notes.reload()
      summary.reload()
      setReportRevision(value=>value+1)
      if(file&&!created.documento_id)await attach(created.id,file)
      else setPendingAttachment(form.id?null:created.id)
    }catch(e){setError(e instanceof Error?e.message:'Não foi possível salvar a nota.')}
    finally{setSaving(false)}
  }
  async function saveSupplier(event:FormEvent){
    event.preventDefault()
    if(!supplier||!work||supplierBusy)return
    const name=supplier.nome.trim(),digits=(value:unknown)=>String(value||'').replace(/\D/g,'')
    const known=suppliers.data?.find((item:any)=>(!item.empresa_id||Number(item.empresa_id)===Number(work.empresa_id))&&(String(item.nome).trim().toLowerCase()===name.toLowerCase()||(digits(supplier.documento)&&digits(item.documento)===digits(supplier.documento))))
    if(known){setSupplierError('Este fornecedor já está cadastrado como '+known.nome+'.');return}
    setSupplierBusy(true);setSupplierError('')
    try{
      const saved=await window.fluxoDre.fornecedores.save({empresa_id:Number(work.empresa_id),nome:name,documento:supplier.documento.trim()||null,telefone:supplier.telefone.trim()||null,email:supplier.email.trim()||null})
      await suppliers.reload()
      setForm(current=>current?{...current,fornecedor_id:String(saved.id),pedido_compra_id:'',conta_id:''}:null)
      setSupplier(null)
    }catch(e){setSupplierError(e instanceof Error?e.message:'Não foi possível cadastrar o fornecedor.')}
    finally{setSupplierBusy(false)}
  }
  async function attach(id:number,chosen:File|null=null){
    if(!obraId||!work)return
    setError('')
    try{
      const note=await window.fluxoDre.compras.notas.get(id)
      const data={
        obra_id:Number(note.obra_id),categoria:'nota_fiscal',title:'Nota recebida '+note.numero,
        frente_id:note.itens.find((item:any)=>item.frente_id&&(!item.obra_id||Number(item.obra_id)===Number(note.obra_id)))?.frente_id||null
      }
      const document=await (chosen?window.fluxoDre.documentos.uploadForWork(data,chosen):window.fluxoDre.documentos.importForWork(data))
      if(!document)return
      await window.fluxoDre.compras.notas.attach(id,document.id)
      setPendingAttachment(null)
      setNotice('Documento anexado à nota recebida. Os dados continuam vinculados ao mesmo registro.')
      notes.reload()
    }catch(e){if(chosen)setPendingAttachment(id);setError((chosen?'A nota foi salva, mas o anexo não entrou. ':'')+(e instanceof Error?e.message:'Não foi possível anexar o arquivo.'))}
  }
  async function openAttachment(documentId:number) {
    setError('')
    try {
      const document=await window.fluxoDre.documentos.get(documentId)
      if (!document?.arquivo_id) throw new Error('O documento não possui arquivo anexado.')
      const file=await window.fluxoDre.arquivos.get(Number(document.arquivo_id))
      if (!file?.caminho) throw new Error('O arquivo deste documento não foi encontrado.')
      await window.fluxoDre.documentos.open(file.caminho)
    } catch(e) { setError(e instanceof Error ? e.message : 'Não foi possível abrir o documento.') }
  }
  return <><Card style={{marginTop:14}}>
    <div className="card-header">
      <div className="help-heading"><h2>Notas recebidas</h2><HelpTip label="Sobre notas recebidas" text="Confira e organize notas dos fornecedores por etapa e subetapa."/></div>
      <Button icon={<Plus size={15}/>} disabled={!obraId} onClick={open}>Cadastrar nota recebida</Button>
    </div>
    {notice&&<div className="success-box" role="status">{notice}{pendingAttachment&&<div style={{marginTop:8}}><Button variant="secondary" icon={<FilePlus size={15}/>} onClick={()=>attach(pendingAttachment)}>Anexar PDF ou imagem agora</Button></div>}</div>}
    {error&&<p role="alert" style={{color:'#b42318',padding:12}}>{error}</p>}
    {notes.loading?<Loading/>:notes.data?.length?<div className="table-wrap"><table className="data-table">
      <thead><tr><th>Nota</th><th>Fornecedor</th><th>Emissão</th><th>Itens</th><th>Valor</th><th>Documento</th><th aria-label="Ações"></th></tr></thead>
      <tbody>{notes.data.map((item:any)=><tr key={item.id}>
        <td><strong>{item.numero}</strong><small>Série {item.serie||'—'} · {item.chave_acesso?'XML':item.status_integracao==='integrada'?'Manual integrada':'Documental'}</small>{item.status_integracao==='integrada'&&<Button variant="secondary" onClick={()=>setIntegrated({empresa_id:Number(item.empresa_id),nota_id:Number(item.id)})}>Recebimentos e estorno</Button>}</td>
        <td>{item.fornecedor_nome}</td><td>{brDate(item.emissao)}</td>
        <td>{item.quantidade_itens}</td><td>{brl(item.valor_total_centavos)}</td>
        <td>{item.documento_id?<Button variant="secondary" onClick={()=>openAttachment(item.documento_id)}>Abrir documento</Button>:<Button variant="secondary" onClick={()=>attach(item.id)}>Anexar</Button>}</td>
        <td><div className="row-actions">{item.editavel&&<button className="icon-button" title="Editar nota" aria-label={'Editar nota '+item.numero} onClick={()=>edit(item.id)}><Edit3 size={16}/></button>}{!!item.revisoes&&<button className="icon-button" title="Ver versões anteriores" aria-label={'Histórico da nota '+item.numero} onClick={()=>showHistory(item)}><History size={16}/></button>}</div></td>
      </tr>)}</tbody>
    </table></div>:<Empty title={obraId?'Nenhuma nota recebida':'Selecione uma obra'} description="Cadastre notas de fornecedores com seus produtos, quantidades e valores. Um documento pode ser anexado depois." action={obraId?<Button onClick={open}>Cadastrar primeira nota</Button>:undefined}/>}
    {!!summary.data?.etapas?.length&&<div className="card-body">
      <h3>Valores documentados por etapa e subetapa</h3>
      <p style={{fontSize:12,color:'#647084'}}>Valores documentados nas notas recebidas, não despesas pagas nem materiais consumidos.</p>
      <div className="stage-list">{summary.data.etapas.map((item:any)=><div key={String(item.frente_id??'geral')}><div><strong>Etapa: {item.nome}</strong></div><strong>{brl(item.valor_centavos)}</strong></div>)}</div>
      <div className="stage-list">{summary.data.subetapas?.map((item:any)=><div key={String(item.frente_id??'geral')+':'+String(item.subfrente_id??'geral')}><div><strong>{item.etapa_nome} / {item.subetapa_nome}</strong><span>{item.quantidade_itens} item(ns) de notas recebidas</span></div><span>{brl(item.valor_centavos)}</span></div>)}</div>
    </div>}
    {integrated&&<NfeIntegratedDetails key={integrated.nota_id} scope={integrated} onClose={()=>setIntegrated(null)} onChanged={()=>{void notes.reload();void summary.reload();setReportRevision(v=>v+1)}}/>}
    <Modal open={!!form&&!manualReview} title={form?.id?'Editar nota recebida':'Cadastrar nota recebida'} onClose={()=>!saving&&setForm(null)} size="lg">
      <form onSubmit={submit}>
        <div className="modal-body form-grid">
          <Field label="Fornecedor" required wide><select required value={form?.fornecedor_id||''} onChange={e=>setForm({...form!,fornecedor_id:e.target.value,pedido_compra_id:'',conta_id:''})}><option value="">Selecione o fornecedor</option>{suppliers.data?.filter((supplier:any)=>!supplier.empresa_id||Number(supplier.empresa_id)===Number(work?.empresa_id)).map((supplier:any)=><option value={supplier.id} key={supplier.id}>{supplier.nome}</option>)}</select></Field>
          <div className="field-wide" style={{marginTop:-6}}><Button type="button" variant="secondary" icon={<Plus size={15}/>} onClick={()=>{setSupplierError('');setSupplier({nome:'',documento:'',telefone:'',email:''})}}>Novo fornecedor</Button></div>
          <Field label="Número da nota" required><input required value={form?.numero||''} onChange={e=>setForm({...form!,numero:e.target.value})}/></Field>
          <Field label="Série"><input value={form?.serie||''} onChange={e=>setForm({...form!,serie:e.target.value})}/></Field>
          <Field label="Emissão" required><input required type="date" value={form?.emissao||''} onChange={e=>setForm({...form!,emissao:e.target.value})}/></Field>
          {!manualMode&&<Field label="Recebimento"><input type="date" value={form?.data_recebimento||''} onChange={e=>setForm({...form!,data_recebimento:e.target.value})}/></Field>}
          {!form?.id&&<Field label="Tipo de cadastro" wide><select value={manualMode?'integrada':'documental'} onChange={e=>{setManualMode(e.target.value==='integrada');setItemGrid(false);setError('')}}><option value="documental">Somente documento — sem movimentos ou contas</option><option value="integrada">Compra integrada — estoque e contas a pagar</option></select></Field>}
          {!manualMode&&<><Field label="Vincular pedido existente"><select value={form?.pedido_compra_id||''} onChange={e=>setForm({...form!,pedido_compra_id:e.target.value,itens:form!.itens.map(item=>({...item,pedido_item_id:''}))})}><option value="">Nenhum — não criar pedido</option>{orders.data?.filter((item:any)=>!item.fornecedor_id||String(item.fornecedor_id)===form?.fornecedor_id).map((item:any)=><option key={item.id} value={item.id}>{item.numero||'#'+item.id} — {item.descricao}</option>)}</select></Field>
          <Field label="Vincular conta existente"><select value={form?.conta_id||''} onChange={e=>setForm({...form!,conta_id:e.target.value})}><option value="">Nenhuma — não gerar conta</option>{accounts.data?.filter((item:any)=>!item.fornecedor_id||String(item.fornecedor_id)===form?.fornecedor_id).map((item:any)=><option key={item.id} value={item.id}>{item.descricao} — {brl(item.valor_centavos)}</option>)}</select></Field></>}
          <div className="field-wide">
            <h3>Itens e classificação</h3>
            <p style={{fontSize:12,color:'#647084'}}>Cada item pode ter sua etapa e subetapa. Sem obrigar vínculo ao cronograma.</p>
            <div className="row-actions" style={{margin:'10px 0',flexWrap:'wrap'}}>
              <Button type="button" variant="secondary" icon={<FileSpreadsheet size={15}/>} onClick={()=>setItemGrid(v=>!v)}>{itemGrid?'Editar por formulário':'Editar em planilha'}</Button>
              <Button type="button" variant="secondary" disabled={itemImportBusy} onClick={()=>void importItems()}>Importar itens XLSX/CSV</Button>
            </div>
            {itemGrid&&<OperationalSheetGrid area="compras" title="Itens da nota — rascunho" rows={sheetRows} columns={sheetColumns} filename={'itens-nota-'+(form?.numero||'nova')} onCommit={applySheet} commitLabel="Aplicar" commitSuccessMessage="Itens aplicados ao formulário. Clique Salvar nota recebida para gravar." showImport={false}/>}
            {manualMode&&<><Field label="Pesquisar material no catálogo" wide><input value={materialQuery} onChange={e=>setMaterialQuery(e.target.value)} placeholder="Nome ou unidade"/></Field>{catalog.error&&<p role="alert">{catalog.error.message}</p>}{(catalog.data?.total||0)>100&&<p>Refine a pesquisa para encontrar outros materiais.</p>}</>}
            {(!itemGrid||manualMode)&&form?.itens.map((item,index)=><div key={index} style={{border:'1px solid #d7dce5',borderRadius:9,padding:12,marginBottom:10}}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:8}}><strong>Item {index+1}</strong><button className="icon-button" type="button" title="Remover item" aria-label={'Remover item '+(index+1)} disabled={form.itens.length===1} onClick={()=>setForm(current=>current?{...current,itens:current.itens.filter((_,i)=>i!==index)}:null)}><Trash2 size={15}/></button></div>
              <div className="form-grid">
                {!manualMode&&!!form?.pedido_compra_id && <Field label="Item do pedido já cadastrado" wide><select value={item.pedido_item_id} onChange={e=>{
                  const selected=selectedOrderItems.data?.find((value:any)=>String(value.id)===e.target.value)
                  if (!selected) return itemChange(index,{pedido_item_id:''})
                  const qty=Number(selected.quantidade_pedida||1)
                  itemChange(index,{
                    pedido_item_id:e.target.value,descricao:selected.descricao||item.descricao,
                    unidade:selected.unidade||item.unidade,quantidade:String(qty),
                    valor_unitario:(Number(selected.valor_centavos||0)/Math.max(qty,0.001)/100).toFixed(2).replace('.',',')
                  })
                }}><option value="">Sem vínculo com item do pedido</option>{selectedOrderItems.data?.map((orderItem:any)=><option value={orderItem.id} key={orderItem.id}>{orderItem.descricao} — {orderItem.quantidade_pedida} {orderItem.unidade}</option>)}</select></Field>}
                {manualMode&&<><Field label="Natureza do item"><select value={item.servico?'servico':'material'} onChange={e=>itemChange(index,{servico:e.target.value==='servico',material_id:'',material_label:''})}><option value="material">Material de estoque</option><option value="servico">Serviço (sem estoque)</option></select></Field>{!item.servico&&<Field label="Material do catálogo" required><select required value={item.material_id||''} onChange={e=>{const m=catalog.data?.rows.find(r=>String(r.id)===e.target.value);itemChange(index,{material_id:e.target.value,material_label:m?m.descricao+' — '+m.unidade:'',unidade:m?.unidade||item.unidade,descricao:item.descricao||m?.descricao||''})}}><option value="">Selecione</option>{item.material_id&&!catalog.data?.rows.some(r=>String(r.id)===item.material_id)&&<option value={item.material_id}>{item.material_label}</option>}{catalog.data?.rows.map(m=><option value={m.id} key={m.id}>{m.descricao} — {m.unidade}</option>)}</select></Field>}</>}
                <Field label="Descrição" required wide><input required value={item.descricao} onChange={e=>itemChange(index,{descricao:e.target.value})}/></Field>
                <Field label="Quantidade" required><input required type="number" min="0.001" step="0.001" value={item.quantidade} onChange={e=>itemChange(index,{quantidade:e.target.value})}/></Field>
                <Field label="Unidade"><input value={item.unidade} onChange={e=>itemChange(index,{unidade:e.target.value})}/></Field>
                <Field label="Preço unitário (R$)" required><input required value={item.valor_unitario} placeholder="0,00" onChange={e=>itemChange(index,{valor_unitario:e.target.value})}/></Field>
                <Field label="Etapa"><select value={item.frente_id} onChange={e=>itemChange(index,{frente_id:e.target.value,subfrente_id:''})}><option value="">Sem etapa</option>{stages.data?.map((stage:any)=><option key={stage.id} value={stage.id}>{stage.nome}</option>)}</select></Field>
                <Field label="Subetapa"><select disabled={!item.frente_id} value={item.subfrente_id} onChange={e=>itemChange(index,{subfrente_id:e.target.value})}><option value="">Sem subetapa</option>{substages.data?.filter((sub:any)=>String(sub.frente_id)===item.frente_id).map((sub:any)=><option key={sub.id} value={sub.id}>{sub.nome}</option>)}</select></Field>
              </div>
            </div>)}
            <Button type="button" variant="secondary" icon={<Plus size={15}/>} onClick={()=>setForm(current=>current?{...current,itens:[...current.itens,emptyItem()]}:null)}>Adicionar item</Button>
          </div>
          {!form?.documento_id&&<Field label="Anexo (PDF ou imagem)" wide hint="Entra junto quando a nota for salva. Até 25 MB."><input type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={e=>setFile(e.target.files?.[0]||null)}/></Field>}
          <Field label="Observações" wide><textarea value={form?.observacoes||''} onChange={e=>setForm({...form!,observacoes:e.target.value})}/></Field>
          <div className="field-wide"><strong>Total da nota: {brl(Math.round(amount))}</strong><p style={{fontSize:12,color:'#647084'}}>{manualMode?'A próxima etapa permite conferir rateio, recebimentos e parcelas. Nenhum registro será criado antes da confirmação.':'Salvar a nota não gera contas ou entrada de estoque. Vincule apenas registros já existentes.'}</p></div>
          {error&&<p role="alert" className="field-wide" style={{color:'#b42318'}}>{error}</p>}
        </div>
        <FormActions onCancel={()=>setForm(null)} submitLabel={manualMode?'Conferir integração':form?.id?'Salvar correção':'Salvar nota recebida'} loading={saving}/>
      </form>
    </Modal>
    {manualReview&&obraId&&<Modal open title="Conferir compra manual integrada" size="lg" onClose={()=>!reviewBusy&&setManualReview(null)}><div className="modal-body"><NfeCommitPanel obraId={obraId} preview={manualReview.preview} recognition={manualReview.recognition} manual={manualReview.source} initialScopes={manualReview.scopes} onBusyChange={setReviewBusy} onImported={result=>{setManualReview(null);setForm(null);setNotice('Nota manual integrada. Recebimentos e contas registrados conforme conferência.');if(file&&result?.nota_id)void attach(result.nota_id,file);else setPendingAttachment(result?.nota_id??null);void notes.reload();void summary.reload();setReportRevision(v=>v+1)}}/></div></Modal>}
    <Modal open={!!supplier} title="Novo fornecedor" onClose={()=>!supplierBusy&&setSupplier(null)}><form onSubmit={saveSupplier}><div className="modal-body form-grid">
      <Field label="Nome" required wide><input required autoFocus value={supplier?.nome||''} onChange={e=>setSupplier({...supplier!,nome:e.target.value})}/></Field>
      <Field label="CPF ou CNPJ"><input value={supplier?.documento||''} onChange={e=>setSupplier({...supplier!,documento:e.target.value})}/></Field>
      <Field label="Telefone"><input value={supplier?.telefone||''} onChange={e=>setSupplier({...supplier!,telefone:e.target.value})}/></Field>
      <Field label="E-mail" wide><input type="email" value={supplier?.email||''} onChange={e=>setSupplier({...supplier!,email:e.target.value})}/></Field>
      {supplierError&&<p role="alert" className="field-wide" style={{color:'#b42318'}}>{supplierError}</p>}
    </div><FormActions onCancel={()=>setSupplier(null)} submitLabel="Cadastrar fornecedor" loading={supplierBusy}/></form></Modal>
    <Modal open={!!history} title={'Versões anteriores da nota '+(history?.numero||'')} onClose={()=>setHistory(null)} size="lg"><div className="modal-body">
      {history?.versions.map((version:any)=><section key={version.revision} style={{marginBottom:18}}>
        <h3>Versão {version.revision} — trocada em {new Date(version.em).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})}</h3>
        <p style={{fontSize:12,color:'#647084'}}>{version.fornecedor||'Sem fornecedor'} · nota {version.numero}{version.serie?' série '+version.serie:''} · emissão {brDate(version.emissao)} · total {brl(version.valor_total_centavos)}</p>
        <div className="table-wrap"><table className="data-table"><thead><tr><th>Item</th><th>Quantidade</th><th>Etapa</th><th className="number">Total</th></tr></thead>
          <tbody>{version.itens.map((item:any,index:number)=><tr key={index}><td>{item.descricao}</td><td>{Number(item.quantidade).toLocaleString('pt-BR')} {item.unidade}</td><td>{item.etapa||'Sem etapa'}{item.subetapa?' / '+item.subetapa:''}</td><td className="number">{brl(item.valor_total_centavos)}</td></tr>)}</tbody></table></div>
      </section>)}
    </div></Modal>
  </Card>
  <WorkCostsCard obraId={obraId} revision={reportRevision}/>
  <ReceivedCostsReport obraId={obraId} revision={reportRevision}/>
  </>
}
