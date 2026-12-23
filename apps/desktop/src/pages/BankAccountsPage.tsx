import { FormEvent, useEffect, useMemo, useState } from 'react'
import { Landmark, FileUp, Plus, RefreshCw } from 'lucide-react'
import { Button, Card, Empty, ErrorState, Field, Loading, PageHeader } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { today } from '../utils/format'
import BankReconciliationPanel from './BankReconciliationPanel'
import BankPeriodAuditPanel from './BankPeriodAuditPanel'
import BankBalancePanel from './BankBalancePanel'
import './BankAccountsPage.css'

type Bank = { id:number; empresa_id:number; nome:string; banco_nome:string; agencia?:string; conta_identificador?:string; tipo_conta:string; saldo_inicial_centavos:number; saldo_referencia_data:string; saldo_manual_data?:string|null; saldo_manual_centavos?:number|null; ativo:number }
type MovementFilter = { status:'all'|'pending'|'partial'|'reconciled'; obraId:string;startDate:string;endDate:string;search:string }
const blankFilter = ():MovementFilter=>({ status:'all',obraId:'',startDate:'',endDate:'',search:'' })
type PreviewRow = { line:number; date:string; description:string; amountCents:number; duplicate:boolean }
type Preview = { obraId?:number|null; previewHash:string; total:number; importable:number; duplicates:number; invalid:number; invalidRows:{line:number;reason:string}[]; preview:PreviewRow[]; headers:string[]; mapping:Record<string,number|string>; duplicatedFile:boolean; coveredByManualBalance?:number; manualBalanceDate?:string|null }
type Result = { duplicateFile:boolean; imported:number; duplicates:number; rejected:number; importId:number }
type Draft = { id?:number; nome:string; bancoNome:string; agencia:string; contaIdentificador:string; tipoConta:string; saldoInicial:string; saldoReferenciaData:string; requestId:string }
const blank = ():Draft => ({ nome:'', bancoNome:'', agencia:'', contaIdentificador:'', tipoConta:'corrente', saldoInicial:'0,00', saldoReferenciaData:today(), requestId:crypto.randomUUID() })
const money = (cents:number) => new Intl.NumberFormat('pt-BR',{ style:'currency',currency:'BRL' }).format(Number(cents||0)/100)
const displayDate = (date:string) => { const [year,month,day]=String(date||'').split('-');return year&&month&&day?day+'/'+month+'/'+year:String(date||'') }
const cents = (value:string) => {
  const trimmed=String(value||'').replace(/R\$/gi,'').replace(/\s/g,'').trim()
  if (!/^-?\d{1,12}(?:\.\d{3})*(?:,\d{1,2})?$/.test(trimmed) && !/^-?\d{1,12}(?:,\d{1,2})?$/.test(trimmed)) throw new Error('Informe o saldo em reais, por exemplo 1500,00.')
  const total=Math.round(Number(trimmed.replace(/\./g,'').replace(',','.'))*100)
  if(!Number.isSafeInteger(total)) throw new Error('Saldo fora do limite permitido.')
  return total
}
const bytesBase64 = (file:File) => new Promise<string>((resolve,reject)=>{
  const reader=new FileReader()
  reader.onload=()=>resolve(String(reader.result||'').split(',')[1]||'')
  reader.onerror=()=>reject(new Error('Não foi possível ler o arquivo.'))
  reader.readAsDataURL(file)
})
const mask = (value:string|undefined) => {
  const s=String(value||'');return s.length>4?'••••'+s.slice(-4):s
}

export default function BankAccountsPage(){
  const [empresaId,setEmpresaId]=useState('')
  const [tab,setTab]=useState<'contas'|'extratos'|'conciliacao'|'auditoria'>('contas')
  const [version,setVersion]=useState(0)
  const [bankId,setBankId]=useState('')
  const [adding,setAdding]=useState(false)
  const [draft,setDraft]=useState<Draft>(blank)
  const [file,setFile]=useState<File|null>(null)
  const [base64,setBase64]=useState('')
  const [mapping,setMapping]=useState<Record<string,string>>({})
  const [headers,setHeaders]=useState<string[]>([])
  const [delimiter,setDelimiter]=useState(';')
  const [showMapping,setShowMapping]=useState(false)
  const [importWork,setImportWork]=useState('')
  const [preview,setPreview]=useState<Preview|null>(null)
  const [acceptInvalid,setAcceptInvalid]=useState(false)
  const [result,setResult]=useState<Result|null>(null)
  const [working,setWorking]=useState(false)
  const [error,setError]=useState('')
  const [filterDraft,setFilterDraft]=useState<MovementFilter>(blankFilter)
  const [activeFilter,setActiveFilter]=useState<MovementFilter>(blankFilter)
  const [page,setPage]=useState(0)
  const [exporting,setExporting]=useState(false)
  const companies=useAsync<any[]>(()=>window.fluxoDre.empresas.list(),[])
  useEffect(()=>{if(!empresaId&&companies.data?.length)setEmpresaId(String(companies.data[0].id))},[companies.data,empresaId])
  const banks=useAsync<Bank[]>(()=>empresaId?window.fluxoDre.bancos.list(Number(empresaId)):Promise.resolve([]),[empresaId,version])
  useEffect(()=>{
    if(!banks.data?.length){setBankId('');return}
    if(!banks.data.some(item=>String(item.id)===bankId))setBankId(String(banks.data[0].id))
  },[banks.data,bankId])
  const selected=useMemo(()=>banks.data?.find(x=>String(x.id)===bankId),[banks.data,bankId])
  const works=useAsync<{id:number;nome:string}[]>(()=>empresaId?window.fluxoDre.bancos.works({empresaId:Number(empresaId)}):Promise.resolve([]),[empresaId])
  const imports=useAsync<any[]>(()=>empresaId&&bankId?window.fluxoDre.bancos.imports({empresaId:Number(empresaId),contaBancariaId:Number(bankId)}):Promise.resolve([]),[empresaId,bankId,version])
  const transactions=useAsync<any[]>(()=>empresaId&&bankId?window.fluxoDre.bancos.transactions({empresaId:Number(empresaId),contaBancariaId:Number(bankId),status:activeFilter.status,obraId:activeFilter.obraId?Number(activeFilter.obraId):undefined,startDate:activeFilter.startDate||undefined,endDate:activeFilter.endDate||undefined,search:activeFilter.search||undefined,limit:500,offset:page*500}):Promise.resolve([]),[empresaId,bankId,version,activeFilter,page])
  const updateDraft=(field:keyof Draft,value:string)=>setDraft(v=>({...v,[field]:value}))
  const editSelected=()=>{
    if(!selected)return
    setDraft({id:selected.id,nome:selected.nome,bancoNome:selected.banco_nome,agencia:selected.agencia||'',contaIdentificador:selected.conta_identificador||'',tipoConta:selected.tipo_conta,saldoInicial:new Intl.NumberFormat('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(selected.saldo_inicial_centavos/100),saldoReferenciaData:selected.saldo_referencia_data,requestId:crypto.randomUUID()})
    setError('');setAdding(true)
  }
  const toggleSelected=async()=>{
    if(!selected)return
    if(!window.confirm((selected.ativo?'Desativar':'Ativar')+' a conta '+selected.nome+'? O histórico existente será preservado.'))return
    setError('');setWorking(true)
    try{
      await window.fluxoDre.bancos.save({id:selected.id,empresaId:Number(empresaId),nome:selected.nome,bancoNome:selected.banco_nome,agencia:selected.agencia||'',contaIdentificador:selected.conta_identificador||'',tipoConta:selected.tipo_conta,saldoInicialCentavos:selected.saldo_inicial_centavos,saldoReferenciaData:selected.saldo_referencia_data,ativo:!selected.ativo})
      setVersion(v=>v+1)
    }catch(err){setError((err as Error).message)}finally{setWorking(false)}
  }
  const resetFile=()=>{setImportWork('');setFile(null);setBase64('');setPreview(null);setResult(null);setAcceptInvalid(false);setError('');setHeaders([]);setMapping({})}

  const submitBank=async(event:FormEvent)=>{
    event.preventDefault();setError('');setWorking(true)
    try{
      const bank=await window.fluxoDre.bancos.save({id:draft.id,empresaId:Number(empresaId),nome:draft.nome,bancoNome:draft.bancoNome,agencia:draft.agencia,contaIdentificador:draft.contaIdentificador,tipoConta:draft.tipoConta,saldoInicialCentavos:cents(draft.saldoInicial),saldoReferenciaData:draft.saldoReferenciaData,requestId:draft.requestId})
      setAdding(false);setDraft(blank());setVersion(v=>v+1);setBankId(String(bank.id));resetFile()
    }catch(err){setError((err as Error).message)}
    finally{setWorking(false)}
  }
  const chooseFile=async(next:File|null)=>{
    resetFile()
    if(!next)return
    if(next.size>4*1024*1024){setError('Selecione um extrato de até 4 MB.');return}
    if(!/\.(csv|ofx)$/i.test(next.name)){setError('O arquivo precisa ser CSV ou OFX.');return}
    setWorking(true)
    try{
      const raw=await bytesBase64(next)
      setFile(next);setBase64(raw)
      if(/\.csv$/i.test(next.name)){
        const text=(await next.text()).replace(/^\uFEFF/,'')
        const first=text.split(/\r?\n/).find(line=>line.trim())||''
        const sep=first.includes(';')?';':first.includes('\t')?'\t':','
        setDelimiter(sep)
        setHeaders(first.split(sep).map(s=>s.replace(/^"|"$/g,'').trim()))
      }
    }catch(err){setError((err as Error).message)}
    finally{setWorking(false)}
  }
  const workLabel=(id:number)=>works.data?.find(w=>w.id===id)?.nome || 'Obra #'+id
  const uploadPayload=()=>({
    obraId:importWork?Number(importWork):undefined,
    empresaId:Number(empresaId), contaBancariaId:Number(bankId), fileName:file?.name||'',
    format:file?.name.split('.').pop()?.toLowerCase(), contentBase64:base64,
    mapping:{ ...Object.fromEntries(Object.entries(mapping).filter(([,v])=>v!=='').map(([k,v])=>[k,Number(v)])),delimiter }
  })
  const doPreview=async()=>{
    setWorking(true);setError('');setPreview(null);setResult(null)
    try{setPreview(await window.fluxoDre.bancos.preview(uploadPayload()))}
    catch(err){setError((err as Error).message);if(file?.name.toLowerCase().endsWith('.csv'))setShowMapping(true)}
    finally{setWorking(false)}
  }
  const confirm=async()=>{
    if(!preview)return
    setWorking(true);setError('')
    try{
      const saved=await window.fluxoDre.bancos.confirm({...uploadPayload(),previewHash:preview.previewHash,acceptInvalid})
      setResult(saved);setPreview(null);setVersion(v=>v+1)
    }catch(err){setError((err as Error).message)}
    finally{setWorking(false)}
  }
  const changeAccount=(id:string)=>{setBankId(id);resetFile();setActiveFilter(blankFilter());setFilterDraft(blankFilter());setPage(0)}
  const updateFilter=(key:keyof MovementFilter,value:string)=>setFilterDraft(v=>({...v,[key]:value}))
  const exportTransactions=async()=>{
    if(!bankId||!empresaId||exporting)return
    setExporting(true);setError('')
    try{
      const params={empresaId:Number(empresaId),contaBancariaId:Number(bankId),status:activeFilter.status,obraId:activeFilter.obraId?Number(activeFilter.obraId):undefined,startDate:activeFilter.startDate||undefined,endDate:activeFilter.endDate||undefined,search:activeFilter.search||undefined,limit:500}
      const all:any[]=[]
      // Não emitir arquivo parcial: falhar antes de criar o CSV se o volume exceder o limite explícito.
      for(let offset=0;offset<=50000;offset+=500){
        const batch:any[]=await window.fluxoDre.bancos.transactions({...params,offset})
        all.push(...batch)
        if(batch.length<500)break
        if(offset>=50000)throw Error('Mais de 50.000 movimentações. Refine o período para exportar sem corte.')
      }
      if(!all.length)throw Error('Nenhuma movimentação encontrada para exportar.')
      if(new Set(all.map(x=>x.id)).size!==all.length)throw Error('Os extratos foram alterados durante a exportação; tente novamente.')
      const safe=(value:unknown)=>'"'+String(value??'').replace(/"/g,'""')+'"'
      const lines=[['Data','Descrição','Valor (R$)','Conciliado (R$)','Situação'],...all.map(t=>{
        const amount=Number(t.valor_centavos),match=Number(t.conciliado_centavos||0)
        return[t.data,t.descricao,(amount/100).toFixed(2).replace('.',','),(match/100).toFixed(2).replace('.',','),match>=Math.abs(amount)?'Conciliado':match>0?'Parcial':'Pendente']
      })]
      const csv='\uFEFF'+lines.map(x=>x.map(safe).join(';')).join('\r\n')
      const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}))
      const a=document.createElement('a');a.href=url;a.download='extrato-financeiro-'+bankId+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
    }catch(error){setError((error as Error).message)}
    finally{setExporting(false)}
  }
  const setColumn=(name:string,value:string)=>{setMapping(v=>({...v,[name]:value}));setPreview(null)}

  return <div className="bank-finance">
    <PageHeader title="Contas bancárias e extratos" description="Consulte contas, atualize saldos, importe extratos e concilie em etapas separadas." actions={tab==='contas'?<Button icon={<Plus size={16}/>} onClick={()=>{setDraft(blank());setAdding(v=>!v);setError('')}}>{adding?'Fechar cadastro':'Adicionar conta'}</Button>:undefined}/>
    <div className="bank-section">
      <Field label="Empresa">
        <select value={empresaId} onChange={e=>{setEmpresaId(e.target.value);changeAccount('')}}>
          {companies.data?.map(x=><option key={x.id} value={x.id}>{x.nome_fantasia||x.razao_social||'Empresa '+x.id}</option>)}
        </select>
      </Field>
      <Button variant="secondary" disabled={working} icon={<RefreshCw size={15}/>} onClick={()=>setVersion(v=>v+1)}>Atualizar</Button>
    </div>
    {error&&<div className="bank-message bank-error" role="alert">{error}</div>}
    <nav className="bank-finance-tabs" role="tablist" aria-label="Etapas da gestão bancária">
      {([{id:'contas',label:'Contas e saldos'},{id:'extratos',label:'Extratos'},{id:'conciliacao',label:'Conciliação'},{id:'auditoria',label:'Auditoria'}] as const).map(item=><button key={item.id} type="button" role="tab" aria-selected={tab===item.id} className={tab===item.id?'active':''} onClick={()=>setTab(item.id)}>{item.label}</button>)}
    </nav>
    {tab==='contas'&&adding&&<Card className="bank-form-card">
      <h2>{draft.id?'Editar conta bancária':'Adicionar conta bancária'}</h2>
      <p>Esta conta pertence à empresa selecionada. As obras continuarão vinculadas aos lançamentos financeiros.</p>
      <form onSubmit={submitBank} className="bank-form">
        <Field label="Nome da conta" required><input required minLength={2} maxLength={120} value={draft.nome} onChange={e=>updateDraft('nome',e.target.value)} placeholder="Ex.: Conta operacional"/></Field>
        <Field label="Banco" required><input required minLength={2} maxLength={120} value={draft.bancoNome} onChange={e=>updateDraft('bancoNome',e.target.value)} placeholder="Ex.: Banco do Brasil"/></Field>
        <Field label="Agência"><input value={draft.agencia} onChange={e=>updateDraft('agencia',e.target.value)}/></Field>
        <Field label="Identificação da conta"><input value={draft.contaIdentificador} onChange={e=>updateDraft('contaIdentificador',e.target.value)} placeholder="Conta e dígito"/></Field>
        <Field label="Tipo de conta"><select value={draft.tipoConta} onChange={e=>updateDraft('tipoConta',e.target.value)}><option value="corrente">Corrente</option><option value="poupanca">Poupança</option><option value="pagamento">Pagamento</option><option value="outra">Outra</option></select></Field>
        <Field label="Saldo inicial (R$)" required><input required value={draft.saldoInicial} onChange={e=>updateDraft('saldoInicial',e.target.value)} placeholder="0,00"/></Field>
        <Field label="Data de referência do saldo" required><input required type="date" value={draft.saldoReferenciaData} onChange={e=>updateDraft('saldoReferenciaData',e.target.value)}/></Field>
        <div className="bank-form-actions"><Button type="button" variant="secondary" onClick={()=>setAdding(false)}>Cancelar</Button><Button disabled={working||!empresaId} type="submit">{working?'Salvando...':'Salvar conta'}</Button></div>
      </form>
    </Card>}
    {banks.loading?<Loading label="Carregando contas bancárias..."/>:banks.error?<ErrorState error={banks.error} retry={banks.reload}/>:!banks.data?.length?<Card><Empty title="Nenhuma conta bancária cadastrada" description="Adicione a conta usada pela empresa para começar a importar extratos."/></Card>:<>
      <div className="bank-card-grid">
        {banks.data.map(bank=><button type="button" className={'bank-account-card'+(bankId===String(bank.id)?' selected':'')} key={bank.id} onClick={()=>changeAccount(String(bank.id))} aria-pressed={bankId===String(bank.id)}>
          <Landmark size={21}/><strong>{bank.nome}</strong><span>{bank.banco_nome} · {mask(bank.conta_identificador)}</span><small>{bank.saldo_manual_data?'Último saldo conferido: ':'Saldo inicial: '}{money(bank.saldo_manual_data?Number(bank.saldo_manual_centavos):bank.saldo_inicial_centavos)} em {displayDate(bank.saldo_manual_data||bank.saldo_referencia_data)}</small><small>{bank.ativo?'Ativa':'Inativa'}</small>
        </button>)}
      </div>
      {selected&&tab==='contas'&&<div className="bank-card-actions bank-account-actions"><Button variant="secondary" type="button" onClick={editSelected} disabled={working}>Editar conta</Button><Button variant="secondary" type="button" onClick={()=>void toggleSelected()} disabled={working}>{selected.ativo?'Desativar':'Ativar'}</Button></div>}
      {selected&&tab==='contas'&&<BankBalancePanel empresaId={Number(empresaId)} contaBancariaId={selected.id} contaNome={selected.nome} saldoInicialData={selected.saldo_referencia_data} ativo={!!selected.ativo} revision={version} onSaved={balance=>banks.setData(current=>current?.map(item=>item.id===balance.conta_bancaria_id?{...item,saldo_manual_data:balance.data,saldo_manual_centavos:balance.saldo_centavos}:item)||[])}/>}
      {selected&&tab==='extratos'&&<Card className="bank-import-card">
        <div className="bank-card-title"><div><h2>Importar extrato — {selected.nome}</h2><p>Importações não geram baixas automáticas. Lançamentos anteriores ou na data de um saldo manual informado não são somados novamente ao saldo.</p></div><FileUp size={23}/></div>
        <div className="bank-import-grid">
          <Field label="Arquivo OFX ou CSV"><input type="file" accept=".csv,.ofx" onChange={e=>void chooseFile(e.target.files?.[0]||null)}/></Field>
          <Field label="Obra das novas movimentações">
            <select disabled={!file||working} value={importWork} onChange={e=>{setImportWork(e.target.value);setPreview(null);setResult(null)}}>
              <option value="">Definir na conciliação</option>
              {works.data?.map(w=><option key={w.id} value={w.id}>{w.nome} · #{w.id}</option>)}
            </select>
          </Field>
          <div className="bank-import-action"><Button disabled={!base64||working||!selected.ativo} onClick={()=>void doPreview()}>{working?'Processando...':'Conferir prévia'}</Button></div>
        </div>
        {!!file&&<p className="bank-hint">Arquivo selecionado: {file.name} — {(file.size/1024).toFixed(1)} KB.</p>}
        {!!headers.length&&<details open={showMapping} onToggle={e=>setShowMapping(e.currentTarget.open)} className="bank-mapping"><summary>Configurar colunas do CSV (se necessário)</summary>
          <div className="bank-form">
            {(['date','description','amount','credit','debit','id'] as const).map(key=><Field key={key} label={({date:'Data',description:'Descrição',amount:'Valor (com sinal)',credit:'Entrada',debit:'Saída',id:'Identificador'} as Record<string,string>)[key]}><select value={mapping[key]??''} onChange={e=>setColumn(key,e.target.value)}><option value="">Detectar automaticamente</option>{headers.map((h,i)=><option value={String(i)} key={i}>{h}</option>)}</select></Field>)}
            <Field label="Separador"><select value={delimiter} onChange={e=>{setDelimiter(e.target.value);setPreview(null)}}><option value=";">Ponto e vírgula</option><option value=",">Vírgula</option><option value={'\t'}>Tabulação</option></select></Field>
          </div>
        </details>}
        {preview&&<div className="bank-preview" aria-live="polite">
          <h3>Prévia do extrato</h3>
          {preview.obraId && <p>Destino das novas movimentações: <strong>{workLabel(preview.obraId)}</strong>. A conciliação terá prioridade. Duplicadas permanecem inalteradas.</p>}
          {preview.duplicatedFile&&<div className="bank-message">Este arquivo já foi importado nesta conta.</div>}
          {!!preview.coveredByManualBalance&&<div className="bank-message" role="status">{preview.coveredByManualBalance} movimentação(ões) até {displayDate(preview.manualBalanceDate||'')} já cobertas pelo saldo manual: serão preservadas para conferência, mas não somadas novamente ao caixa.</div>}
          <div className="bank-stats"><span><strong>{preview.total}</strong> linhas</span><span><strong>{preview.importable}</strong> novas</span><span><strong>{preview.duplicates}</strong> duplicadas</span><span><strong>{preview.invalid}</strong> inválidas</span></div>
          {preview.invalidRows.length>0&&<div className="bank-invalid"><strong>Linhas que precisam de atenção</strong>{preview.invalidRows.map(x=><div key={x.line}>Linha {x.line}: {x.reason}</div>)}</div>}
          <div className="bank-table"><table><thead><tr><th>Data</th><th>Descrição</th><th>Valor</th><th>Situação</th></tr></thead><tbody>
            {preview.preview.map((tx,i)=><tr key={i}><td>{displayDate(tx.date)}</td><td>{tx.description}</td><td>{money(tx.amountCents)}</td><td>{tx.duplicate?'Já existente':'Nova'}</td></tr>)}
          </tbody></table></div>
          {preview.invalid>0&&<label className="bank-check"><input type="checkbox" checked={acceptInvalid} onChange={e=>setAcceptInvalid(e.target.checked)}/> Estou ciente de que as {preview.invalid} linhas inválidas não serão importadas.</label>}
          <div className="bank-form-actions"><Button variant="secondary" onClick={()=>setPreview(null)}>Voltar</Button><Button onClick={()=>void confirm()} disabled={working||preview.duplicatedFile||preview.importable===0||(preview.invalid>0&&!acceptInvalid)}>{working?'Importando...':'Confirmar importação'}</Button></div>
        </div>}
        {result&&<div className="bank-message bank-success" role="status">{result.duplicateFile?'Este extrato já foi importado.':'Importação concluída.'} {result.imported} movimentações novas, {result.duplicates} duplicadas, {result.rejected} inválidas. Nenhuma baixa financeira foi criada.</div>}
      </Card>}
      {tab==='conciliacao'&&<Card className="bank-import-card">
        <h2>Movimentações e conciliação — filtros</h2>
        <form className="bank-transaction-filters" onSubmit={e=>{e.preventDefault();setPage(0);setActiveFilter({...filterDraft})}}>
          <Field label="Situação"><select value={filterDraft.status} onChange={e=>updateFilter('status',e.target.value)}><option value="all">Todas</option><option value="pending">Pendentes</option><option value="partial">Parciais</option><option value="reconciled">Conciliadas</option></select></Field>
          <Field label="Obra"><select value={filterDraft.obraId} onChange={e=>updateFilter('obraId',e.target.value)}><option value="">Todas (inclui administrativo)</option>{works.data?.map(w=><option value={w.id} key={w.id}>{w.nome}</option>)}</select></Field>
          <Field label="Data inicial"><input type="date" value={filterDraft.startDate} onChange={e=>updateFilter('startDate',e.target.value)}/></Field>
          <Field label="Data final"><input type="date" min={filterDraft.startDate||undefined} value={filterDraft.endDate} onChange={e=>updateFilter('endDate',e.target.value)}/></Field>
          <Field label="Descrição"><input placeholder="Buscar no extrato" value={filterDraft.search} onChange={e=>updateFilter('search',e.target.value)}/></Field>
          <div className="bank-filter-actions"><Button type="submit">Aplicar filtros</Button><Button variant="secondary" type="button" onClick={()=>{setPage(0);setFilterDraft(blankFilter());setActiveFilter(blankFilter())}}>Limpar</Button><Button type="button" variant="secondary" disabled={exporting||!transactions.data?.length} onClick={()=>void exportTransactions()}>{exporting?'Exportando...':'Exportar CSV completo'}</Button></div>
        </form>
        <p>{transactions.data?.length||0} movimentação(ões) nesta página, a partir do registro {page*500+1}. O filtro usa a obra do extrato até a primeira conciliação. Depois, usa as obras dos lançamentos conciliados. O CSV exporta todas as páginas dos filtros atuais.</p>
        <div className="bank-filter-actions"><Button variant="secondary" type="button" disabled={page===0||transactions.loading} onClick={()=>setPage(v=>Math.max(0,v-1))}>Página anterior</Button><span aria-live="polite">Página {page+1}</span><Button variant="secondary" type="button" disabled={transactions.loading||(transactions.data?.length||0)<500} onClick={()=>setPage(v=>v+1)}>Próxima página</Button></div>
      </Card>}
      {selected&&tab==='conciliacao'&&<BankReconciliationPanel empresaId={Number(empresaId)} contaBancariaId={selected.id} movements={transactions.data||[]} onChanged={()=>setVersion(v=>v+1)}/>}
      {tab==='auditoria'&&<BankPeriodAuditPanel empresaId={Number(empresaId)} works={works.data||[]} banks={banks.data||[]}/>} 
      {(tab==='extratos'||tab==='conciliacao')&&<div className="bank-history-grid">
        <Card><h2>Movimentações importadas</h2>{transactions.loading?<Loading/>:transactions.error?<ErrorState error={transactions.error} retry={transactions.reload}/>:!transactions.data?.length?<Empty title="Sem movimentações" description="Importe o primeiro extrato para visualizar seus lançamentos."/>:<div className="bank-table"><table><thead><tr><th>Data</th><th>Descrição</th><th>Obra do extrato</th><th>Valor</th><th>Conciliação</th></tr></thead><tbody>{transactions.data.map(tx=><tr key={tx.id}><td>{displayDate(tx.data)}</td><td>{tx.descricao}</td><td>{tx.obra_importacao_id?workLabel(tx.obra_importacao_id):tx.conciliado_centavos?'Ver conciliação':'—'}</td><td>{money(tx.valor_centavos)}</td><td>{Number(tx.conciliado_centavos||0)>=Math.abs(tx.valor_centavos)?'Conciliado':Number(tx.conciliado_centavos)>0?'Parcial':'Pendente'}</td></tr>)}</tbody></table></div>}</Card>
        {tab==='extratos'&&<Card><h2>Histórico de importações</h2>{imports.loading?<Loading/>:imports.error?<ErrorState error={imports.error} retry={imports.reload}/>:!imports.data?.length?<Empty title="Nenhuma importação" description="O histórico será exibido após a confirmação do primeiro extrato."/>:<div className="bank-table"><table><thead><tr><th>Arquivo</th><th>Novas</th><th>Duplicadas</th></tr></thead><tbody>{imports.data.map(x=><tr key={x.id}><td>{x.nome_arquivo}</td><td>{x.importadas}</td><td>{x.duplicadas}</td></tr>)}</tbody></table></div>}</Card>}
      </div>}
    </>}
  </div>
}
