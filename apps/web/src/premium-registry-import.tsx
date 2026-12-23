import * as React from 'react';
import type {PremiumContractClient} from './premium-contract-client';
import type {RegistryKind} from '../../desktop/src/components/RegistryFields';
import {Download,FileSpreadsheet} from 'lucide-react';
import {Button,Field,PageHeader} from '../../desktop/src/components/ui';
import {columnLabel,Feedback,FileDrop,Step} from './premium-ui';
import {downloadBytes,readBrowserSpreadsheet,registryTemplate,validateRegistryRows,type Sheet} from './premium-browser-files';
const labels:Record<RegistryKind,string>={clientes:'Clientes',fornecedores:'Fornecedores',empresas:'Empresas'} as Record<RegistryKind,string>;
export function PremiumRegistryImport({client}:{client:PremiumContractClient}){
 const [kind,setKind]=React.useState<RegistryKind>('clientes'),[company,setCompany]=React.useState(''),[companies,setCompanies]=React.useState<any[]>([]),[sheets,setSheets]=React.useState<Sheet[]>([]),[index,setIndex]=React.useState(0),[preview,setPreview]=React.useState<Record<string,unknown>[]|null>(null),[busy,setBusy]=React.useState(false),[message,setMessage]=React.useState(''),[error,setError]=React.useState(''),[fileName,setFileName]=React.useState('');
 const keys=Object.keys(preview?.[0]||{}).filter(key=>key!=='empresa_id');
 const requestId=React.useRef(crypto.randomUUID());
 React.useEffect(()=>{let active=true;client.list('empresas',{limit:200}).then(rows=>{if(active){setCompanies(rows);if(rows.length===1)setCompany(String(rows[0].id))}}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[client]);
 React.useEffect(()=>{setPreview(null);requestId.current=crypto.randomUUID()},[kind,company,sheets,index]);
 const load=async(file:File)=>{setBusy(true);setMessage('');setError('');setSheets([]);setFileName(file.name);try{setSheets(await readBrowserSpreadsheet(file));setIndex(0)}catch(e){setError((e as Error).message)}finally{setBusy(false)}};
 const check=()=>{setError('');try{setPreview(validateRegistryRows(kind,sheets[index]?.rows||[],Number(company)))}catch(e){setPreview(null);setError((e as Error).message)}};
 const commit=async()=>{if(!preview||busy)return;setBusy(true);setError('');try{
  const result=await client.request('POST','/api/v1/import/registries',{requestId:requestId.current,body:{table:kind,companyId:kind==='empresas'?null:Number(company),rows:preview}});
  setSheets([]);setPreview(null);setMessage(result.imported+(result.imported===1?' registro importado.':' registros importados.'));
 }catch(e){setError((e as Error).message)}finally{setBusy(false)}};
 const ready=kind==='empresas'||!!company,label=labels[kind];
 return <section className="premium-page">
  <PageHeader title="Importação de cadastros" description="Traga empresas, clientes e fornecedores de uma planilha. O que já está cadastrado não muda." actions={<Button variant="secondary" icon={<Download size={16}/>} onClick={()=>downloadBytes('\ufeff'+registryTemplate(kind),kind+'.csv','text/csv;charset=utf-8')}>Baixar modelo</Button>}/>
  <Feedback error={error} message={message}/>
  <Step number={1} title="O que você vai importar" done={ready}><div className="supply-filters">
   <Field label="Cadastro"><select value={kind} disabled={busy} onChange={e=>setKind(e.target.value as RegistryKind)}>{Object.entries(labels).map(([value,text])=><option key={value} value={value}>{text}</option>)}</select></Field>
   {kind!=='empresas'&&<Field label="Empresa"><select aria-label="Empresa" disabled={busy} value={company} onChange={e=>setCompany(e.target.value)}><option value="">Selecione</option>{companies.map(row=><option key={row.id} value={row.id}>{row.nome_fantasia||row.razao_social}</option>)}</select></Field>}
  </div></Step>
  <Step number={2} title="Envie a planilha" description={sheets.length?undefined:'Aceita Excel (.xlsx) e CSV. Use o modelo se ainda não tiver a planilha.'} done={sheets.length>0}>
   {sheets.length?<div className="premium-step-row"><span className="premium-file"><FileSpreadsheet size={18}/><strong>{fileName}</strong></span>{sheets.length>1&&<Field label="Aba"><select value={index} disabled={busy} onChange={e=>setIndex(Number(e.target.value))}>{sheets.map((sheet,i)=><option value={i} key={i}>{sheet.name}</option>)}</select></Field>}<Button variant="secondary" disabled={busy} onClick={()=>setSheets([])}>Trocar planilha</Button></div>
   :<FileDrop label="Planilha" hint="Arraste para cá ou clique para escolher" accept=".csv,.xlsx" disabled={busy} onFiles={([file])=>void load(file)}/>}
  </Step>
  <Step number={3} title="Confira e importe" description={preview?undefined:!ready?'Escolha a empresa primeiro.':!sheets.length?'Aparece depois que você enviar a planilha.':'Nada é gravado antes da sua confirmação.'} locked={!ready||!sheets.length}>
   {!preview?<Button disabled={busy} onClick={check}>Conferir prévia</Button>:<>
    <p className="premium-step-summary"><strong>{preview.length} {preview.length===1?'registro válido':'registros válidos'}</strong> · {label}{kind!=='empresas'&&' de '+(companies.find(row=>String(row.id)===company)?.nome_fantasia||companies.find(row=>String(row.id)===company)?.razao_social||'')}</p>
    <div className="table-wrap premium-preview"><table className="data-table"><thead><tr>{keys.map(key=><th key={key}>{columnLabel(key)}</th>)}</tr></thead><tbody>{preview.slice(0,25).map((row,i)=><tr key={i}>{keys.map(key=><td key={key}>{String(row[key]??'')}</td>)}</tr>)}</tbody></table></div>
    {preview.length>25&&<p>Mostrando as primeiras 25 linhas. Todas foram conferidas.</p>}
    <Button disabled={busy} onClick={()=>void commit()}>{busy?'Importando…':'Confirmar importação de '+preview.length+(preview.length===1?' registro':' registros')}</Button>
   </>}
  </Step>
 </section>
}
