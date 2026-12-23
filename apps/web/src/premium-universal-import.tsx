import * as React from 'react';
import type {PremiumContractClient} from './premium-contract-client';
import {AREAS} from '../../desktop/electron/services/universal-import-areas.mjs';
import {Download,FileSpreadsheet} from 'lucide-react';
import {Button,Field,PageHeader} from '../../desktop/src/components/ui';
import {columnLabel,Feedback,FileDrop,Step} from './premium-ui';
import {downloadBytes,readBrowserSpreadsheet,exportBrowserSpreadsheet,type Sheet} from './premium-browser-files';
type Area=keyof typeof AREAS;
type Row=Record<string,any>;
export function PremiumUniversalImport({client,initialArea,initialCompany=''}:{client:PremiumContractClient;initialArea?:string;initialCompany?:string}){
 const [area,setArea]=React.useState<Area>(initialArea&&Object.hasOwn(AREAS,initialArea)?initialArea as Area:'financeiro'),[company,setCompany]=React.useState(initialCompany),[companies,setCompanies]=React.useState<Row[]>([]),[works,setWorks]=React.useState<Row[]>([]),[work,setWork]=React.useState(''),[fileName,setFileName]=React.useState(''),[sheets,setSheets]=React.useState<Sheet[]>([]),[sheet,setSheet]=React.useState(0),[header,setHeader]=React.useState(0),[mapping,setMapping]=React.useState<Record<string,string>|null>(null),[preview,setPreview]=React.useState<Row|null>(null),[reviewed,setReviewed]=React.useState(false),[busy,setBusy]=React.useState(false),[error,setError]=React.useState(''),[message,setMessage]=React.useState('');
 const requestId=React.useRef(crypto.randomUUID());
 React.useEffect(()=>{let active=true;Promise.all([client.list('empresas',{limit:200}),client.list('obras',{limit:200})]).then(([a,b])=>{if(active){setCompanies(a);setWorks(b);if(a.length===1)setCompany(old=>old||String(a[0].id))}}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[client]);
 React.useEffect(()=>{setMapping(null);setPreview(null);setReviewed(false);requestId.current=crypto.randomUUID()},[area,company,work,sheets,sheet,header]);
 const fields=(AREAS[area]?.fields||[]) as string[],rows=sheets[sheet]?.rows.slice(header)||[],headers=rows[0]||[];
 const run=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);setError('');setMessage('');try{await fn()}catch(e){setError((e as Error).message)}finally{setBusy(false)}};
 const load=async(file:File)=>run(async()=>{setSheets([]);setFileName(file.name);setSheets(await readBrowserSpreadsheet(file,{universal:true}));setSheet(0);setHeader(0)});
 const payload=()=>({area,companyId:Number(company),sheet:sheets[sheet]?.name,fileName,rows,...(['orcamento','financeiro'].includes(area)&&work?{workId:Number(work)}:{}),...(mapping?{mapping}:{})});
 const check=(page=1)=>run(async()=>{const result=await client.request('POST','/api/v1/import/universal/preview',{body:{...payload(),page,pageSize:25}});setPreview(result);setMapping(result.mapping);setReviewed(false)});
 const commit=()=>run(async()=>{if(!preview||!reviewed||preview.invalid||preview.missing?.length||preview.alreadyImported)throw Error('Revise a prévia antes de confirmar.');const result=await client.request('POST','/api/v1/import/universal/commit',{body:payload(),requestId:requestId.current});setSheets([]);setPreview(null);setMapping(null);setMessage(result.imported+' linhas importadas e '+result.created+' cadastros criados.');});
 const takesWork=['orcamento','financeiro'].includes(area),blocked=!preview?.importable||!!preview?.invalid||!!preview?.missing?.length||!!preview?.alreadyImported;
 return <section className="premium-page">
  <PageHeader title="Importador universal" description="Traga lançamentos, orçamento, funcionários e outras áreas de uma planilha, com conferência antes de gravar." actions={<Button variant="secondary" icon={<Download size={16}/>} disabled={busy} onClick={()=>downloadBytes('\ufeff'+fields.join(';')+'\r\n',area+'.csv','text/csv;charset=utf-8')}>Baixar modelo</Button>}/>
  <Feedback error={error} message={message}/>
  <Step number={1} title="O que você vai importar" done={!!company}><div className="supply-filters">
   <Field label="Área"><select aria-label="Área" disabled={busy} value={area} onChange={e=>setArea(e.target.value as Area)}>{Object.entries(AREAS).map(([key,value])=><option key={key} value={key}>{value.label}</option>)}</select></Field>
   <Field label="Empresa"><select aria-label="Empresa" disabled={busy} value={company} onChange={e=>{setCompany(e.target.value);setWork('')}}><option value="">Selecione</option>{companies.map(row=><option key={row.id} value={row.id}>{row.nome_fantasia||row.razao_social}</option>)}</select></Field>
   {takesWork&&<Field label="Obra de destino"><select disabled={busy} value={work} onChange={e=>setWork(e.target.value)}><option value="">Usar a obra da planilha</option>{works.filter(row=>String(row.empresa_id)===company).map(row=><option value={row.id} key={row.id}>{row.nome}</option>)}</select></Field>}
  </div></Step>
  <Step number={2} title="Envie a planilha" description={sheets.length?undefined:'Aceita Excel (.xlsx) e CSV. As colunas não precisam estar na ordem do modelo.'} done={sheets.length>0}>
   {sheets.length?<div className="premium-step-row"><span className="premium-file"><FileSpreadsheet size={18}/><strong>{fileName}</strong></span>
    {sheets.length>1&&<Field label="Aba"><select value={sheet} disabled={busy} onChange={e=>{setSheet(Number(e.target.value));setHeader(0)}}>{sheets.map((x,i)=><option key={i} value={i}>{x.name}</option>)}</select></Field>}
    <Field label="Linha do cabeçalho"><select value={header} disabled={busy} onChange={e=>setHeader(Number(e.target.value))}>{sheets[sheet].rows.slice(0,20).map((_,i)=><option key={i} value={i}>{i+1}</option>)}</select></Field>
    <Button variant="secondary" disabled={busy} onClick={()=>setSheets([])}>Trocar planilha</Button></div>
   :<FileDrop label="Planilha universal" hint="Arraste para cá ou clique para escolher" accept=".xlsx,.csv" disabled={busy} onFiles={([selected])=>void load(selected)}/>}
  </Step>
  <Step number={3} title="Confira e importe" description={mapping?undefined:!company?'Escolha a empresa primeiro.':rows.length<2?'Aparece depois que você enviar uma planilha com ao menos uma linha.':'O sistema sugere as colunas. Nada é gravado antes da sua confirmação.'} locked={!company||rows.length<2}>
   {mapping&&<><h3>Colunas da planilha</h3><div className="premium-mapping">{fields.map(field=><Field key={field} label={columnLabel(field)}><select value={mapping[field]||''} disabled={busy} onChange={e=>{setMapping({...mapping,[field]:e.target.value});setPreview(null);setReviewed(false);requestId.current=crypto.randomUUID()}}><option value="">Não importar</option>{headers.map((name,i)=><option key={i} value={name}>{name}</option>)}</select></Field>)}</div></>}
   {!preview&&<Button disabled={busy} onClick={()=>void check()}>{busy?'Conferindo…':'Conferir prévia universal'}</Button>}
   {preview&&<>
    <p className="premium-step-summary"><strong>{preview.importable} {preview.importable===1?'linha pronta':'linhas prontas'}</strong>{preview.invalid>0&&<span className="danger-text"> · {preview.invalid} com erro</span>} de {preview.total}</p>
    {preview.missing?.length>0&&<Feedback error={'Falta indicar a coluna de: '+preview.missing.map(columnLabel).join(', ')+'.'}/>}
    {preview.alreadyImported&&<Feedback error="Esta aba já foi importada nesta empresa."/>}
    {preview.createMissing?.length>0&&<p>Cadastros que ainda não existem e serão criados: {preview.createMissing.map(columnLabel).join(', ')}.</p>}
    <div className="table-wrap premium-preview"><table className="data-table"><thead><tr><th>Linha</th>{headers.map((key,i)=><th key={i}>{key}</th>)}<th>Conferência</th></tr></thead><tbody>{preview.rows.map((row:Row,i:number)=>{const problems=preview.rowErrors[i]||[],notes=preview.rowWarnings[i]||[];return <tr key={i}><td>{preview.rowNumbers[i]}</td>{headers.map((key,j)=><td key={j}>{String(row[key]??'')}</td>)}<td className={problems.length?'danger-text':''}>{[...problems,...notes].join('; ')||'Certo'}</td></tr>})}</tbody></table></div>
    {preview.pages>1&&<div className="stock-pager"><span>Página {preview.page} de {preview.pages}</span><Button variant="secondary" disabled={busy||preview.page<=1} onClick={()=>void check(preview.page-1)}>Anterior</Button><Button variant="secondary" disabled={busy||preview.page>=preview.pages} onClick={()=>void check(preview.page+1)}>Próxima</Button></div>}
    <label className="premium-check"><input type="checkbox" checked={reviewed} disabled={busy||blocked} onChange={e=>setReviewed(e.target.checked)}/><span>Conferi as linhas e quero criar estes registros.</span></label>
    <Button disabled={busy||!reviewed||blocked} onClick={()=>void commit()}>{busy?'Importando…':'Confirmar importação universal'}</Button>
   </>}
  </Step>
 </section>
}
