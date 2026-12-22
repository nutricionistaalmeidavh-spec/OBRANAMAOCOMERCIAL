import * as React from 'react';
import type {PremiumContractClient} from './premium-contract-client';
import type {RegistryKind} from '../../desktop/src/components/RegistryFields';
import {downloadBytes,readBrowserSpreadsheet,registryTemplate,validateRegistryRows,type Sheet} from './premium-browser-files';
export function PremiumRegistryImport({client}:{client:PremiumContractClient}){
 const [kind,setKind]=React.useState<RegistryKind>('clientes'),[company,setCompany]=React.useState(''),[companies,setCompanies]=React.useState<any[]>([]),[sheets,setSheets]=React.useState<Sheet[]>([]),[index,setIndex]=React.useState(0),[preview,setPreview]=React.useState<Record<string,unknown>[]|null>(null),[busy,setBusy]=React.useState(false),[message,setMessage]=React.useState(''),[error,setError]=React.useState('');
 const requestId=React.useRef(crypto.randomUUID());
 React.useEffect(()=>{let active=true;client.list('empresas',{limit:200}).then(rows=>{if(active)setCompanies(rows)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[client]);
 React.useEffect(()=>{setPreview(null);requestId.current=crypto.randomUUID()},[kind,company,sheets,index]);
 const load=async(file:File)=>{setBusy(true);setMessage('');setError('');setSheets([]);try{setSheets(await readBrowserSpreadsheet(file));setIndex(0)}catch(e){setError((e as Error).message)}finally{setBusy(false)}};
 const check=()=>{setError('');try{setPreview(validateRegistryRows(kind,sheets[index]?.rows||[],Number(company)))}catch(e){setPreview(null);setError((e as Error).message)}};
 const commit=async()=>{if(!preview||busy)return;setBusy(true);setError('');try{
  const result=await client.request('POST','/api/v1/import/registries',{requestId:requestId.current,body:{table:kind,companyId:kind==='empresas'?null:Number(company),rows:preview}});
  setSheets([]);setPreview(null);setMessage(result.imported+' registros importados.');
 }catch(e){setError((e as Error).message)}finally{setBusy(false)}};
 return <section className="premium-tools"><h1>Importação de cadastros</h1><p>CSV ou XLSX, com prévia e confirmação. A importação é atômica e não altera cadastros existentes.</p>
 <div className="premium-tool-fields"><label>Área<select value={kind} disabled={busy} onChange={e=>setKind(e.target.value as RegistryKind)}><option value="empresas">Empresas</option><option value="clientes">Clientes</option><option value="fornecedores">Fornecedores</option></select></label>{kind!=='empresas'&&<label>Empresa<select aria-label="Empresa" disabled={busy} value={company} onChange={e=>setCompany(e.target.value)}><option value="">Selecione</option>{companies.map(row=><option key={row.id} value={row.id}>{row.nome_fantasia||row.razao_social}</option>)}</select></label>}<label>Planilha<input type="file" disabled={busy} accept=".csv,.xlsx" onChange={e=>{const file=e.target.files?.[0];if(file){const input=e.currentTarget;void load(file).finally(()=>{input.value=''})}}}/></label>{sheets.length>0&&<label>Aba<select value={index} disabled={busy} onChange={e=>setIndex(Number(e.target.value))}>{sheets.map((sheet,i)=><option value={i} key={i}>{sheet.name}</option>)}</select></label>}</div>
 <button type="button" onClick={()=>downloadBytes('\ufeff'+registryTemplate(kind),kind+'.csv','text/csv;charset=utf-8')}>Baixar modelo</button><button type="button" disabled={busy||!sheets.length||(kind!=='empresas'&&!company)} onClick={check}>Conferir prévia</button>
 {kind!=='empresas'&&company&&<p>Empresa selecionada: {companies.find(row=>String(row.id)===company)?.nome_fantasia||companies.find(row=>String(row.id)===company)?.razao_social}</p>}{sheets.length>0&&<p role="status">{sheets.length} aba(s) carregada(s).</p>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 {preview&&<><h2>{preview.length} registros válidos</h2><div className="table-wrap"><table className="data-table"><thead><tr>{Object.keys(preview[0]).map(key=><th key={key}>{key}</th>)}</tr></thead><tbody>{preview.slice(0,25).map((row,i)=><tr key={i}>{Object.keys(preview[0]).map(key=><td key={key}>{String(row[key]??'')}</td>)}</tr>)}</tbody></table></div><p>Exibindo até 25 linhas. A validação inclui todas as linhas.</p><button type="button" disabled={busy} onClick={()=>void commit()}>Confirmar importação de {preview.length} registros</button></>}
 </section>
}
