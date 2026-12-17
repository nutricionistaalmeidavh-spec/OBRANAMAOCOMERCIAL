import * as React from 'react';
import type {PremiumContractClient} from './premium-contract-client';
import {buildReportPdf,buildScanPdf,bytesToBase64,downloadBytes,toUpload} from './premium-browser-files';
type Row=Record<string,any>;
export function PremiumDocuments({client}:{client:PremiumContractClient}){
 const [works,setWorks]=React.useState<Row[]>([]),[companies,setCompanies]=React.useState<Row[]>([]),[docs,setDocs]=React.useState<Row[]>([]),[company,setCompany]=React.useState(''),[work,setWork]=React.useState(''),[category,setCategory]=React.useState('documento_obra'),[search,setSearch]=React.useState(''),[file,setFile]=React.useState<File|null>(null),[images,setImages]=React.useState<File[]>([]),[title,setTitle]=React.useState(''),[busy,setBusy]=React.useState(false),[error,setError]=React.useState(''),[notice,setNotice]=React.useState(''),[revision,setRevision]=React.useState(0),[remove,setRemove]=React.useState<Row|null>(null);
 const [signedTarget,setSignedTarget]=React.useState<Row|null>(null),[signedConflict,setSignedConflict]=React.useState(false);
 const requestId=React.useRef(crypto.randomUUID());
 const scanCache=React.useRef<{images:File[];pdf:Promise<Uint8Array>}|null>(null);
 function scanPdf(){if(scanCache.current?.images!==images)scanCache.current={images,pdf:Promise.all(images.map(async image=>({bytes:new Uint8Array(await image.arrayBuffer()),mime:image.type}))).then(buildScanPdf)};return scanCache.current.pdf;}
 React.useEffect(()=>{requestId.current=crypto.randomUUID()},[company,work,category,title,file,images,signedTarget]);
 React.useEffect(()=>{let active=true;Promise.all([client.list('empresas',{limit:200}),client.list('obras',{limit:200})]).then(([a,b])=>{if(active){setCompanies(a);setWorks(b)}}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[client]);
 React.useEffect(()=>{let active=true;setDocs([]);if(company)client.list('documentos',{empresa_id:Number(company),...(work?{obra_id:Number(work)}:{}),limit:200}).then(data=>{if(active)setDocs(data)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[client,company,work,revision]);
 const filtered=docs.filter(d=>!search||String(d.titulo||'').toLowerCase().includes(search.toLowerCase())||String(d.categoria||'').toLowerCase().includes(search.toLowerCase()));
 const run=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);setError('');setNotice('');try{await fn()}catch(e){setError((e as Error).message)}finally{setBusy(false)}};
 async function upload(){
  if(!company||!title.trim()||(!file&&!images.length))throw Error('Informe empresa, título e conteúdo.');
  const selected=images.length?new File([new Uint8Array(await scanPdf())],'digitalizacao.pdf',{type:'application/pdf'}):file!;
  const body={file:await toUpload(selected),document:{empresa_id:Number(company),obra_id:work?Number(work):null,categoria:category,titulo:title.trim()}};
  await client.request('POST','/api/v1/documents/upload',{body,requestId:requestId.current});
  setFile(null);setImages([]);setTitle('');setRevision(v=>v+1);setNotice('Documento vinculado com sucesso.');
 }
 async function saveSigned(replace=false){
  if(!signedTarget||!images.length)throw Error('Selecione as páginas digitalizadas.');
  const pdf=await scanPdf();
  const result=await client.request('POST','/api/v1/documents/'+signedTarget.id+'/signed',{body:{contentBase64:bytesToBase64(pdf),replace},requestId:requestId.current});
  if(result.conflict){setSignedConflict(true);return}
  setSignedTarget(null);setSignedConflict(false);setImages([]);setRevision(v=>v+1);setNotice('Versão assinada '+result.version+' registrada. O original foi preservado.');
 }
 async function download(doc:Row){const metadata=await client.get('arquivos',doc.arquivo_id);const bytes=await client.downloadFile(doc.arquivo_id);downloadBytes(bytes,metadata.nome_original||'documento',metadata.mime_type||'application/octet-stream');}
 function addImages(list:FileList|null){
  const selected=Array.from(list||[]);
  if(selected.some(item=>!['image/jpeg','image/png'].includes(item.type))){setError('Use JPEG ou PNG.');return}
  if(images.length+selected.length>12||[...images,...selected].reduce((sum,image)=>sum+image.size,0)>4*1024*1024){setError('Até 12 imagens e 4 MiB no total.');return}
  setFile(null);setImages(previous=>[...previous,...selected]);setError('');
 }
 return <section className="premium-tools"><h1>Central de documentos</h1><p>Arquivos gerenciados por empresa e obra. Não acessa pastas privadas do computador.</p>
  <div className="premium-tool-fields"><label>Empresa<select aria-label="Empresa" value={company} onChange={e=>{setCompany(e.target.value);setWork('');setSignedTarget(null);setSignedConflict(false);setImages([])}}><option value="">Selecione</option>{companies.map(c=><option key={c.id} value={c.id}>{c.nome_fantasia||c.razao_social}</option>)}</select></label><label>Obra<select aria-label="Obra" value={work} onChange={e=>{setWork(e.target.value);setSignedTarget(null);setSignedConflict(false);setImages([])}}><option value="">Todas / sem obra</option>{works.filter(w=>String(w.empresa_id)===company).map(w=><option key={w.id} value={w.id}>{w.nome}</option>)}</select></label><label>Buscar<input value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  <div className="premium-tool-fields"><label>Título<input value={title} onChange={e=>setTitle(e.target.value)}/></label><label>Categoria<select value={category} onChange={e=>setCategory(e.target.value)}>{['documento_obra','contrato','medicao','compra','rdo','geral'].map(v=><option key={v}>{v}</option>)}</select></label><label>Arquivo<input type="file" onChange={e=>{setFile(e.target.files?.[0]||null);setImages([])}}/></label><label>Capturar página pela câmera<input type="file" accept="image/jpeg,image/png" capture="environment" onChange={e=>{addImages(e.target.files);e.target.value=''}}/></label><label>Selecionar páginas digitalizadas<input type="file" accept="image/jpeg,image/png" multiple onChange={e=>{addImages(e.target.files);e.target.value=''}}/></label></div>
  {file&&<p>{file.name}</p>}{images.length>0&&<ol>{images.map((image,i)=><li key={i}>{image.name} <button type="button" disabled={busy||i===0} onClick={()=>setImages(old=>{const next=[...old];[next[i-1],next[i]]=[next[i],next[i-1]];return next})}>Subir</button> <button type="button" disabled={busy} onClick={()=>setImages(old=>old.filter((_,j)=>j!==i))}>Remover</button></li>)}</ol>}
  {signedTarget?<div><p>Digitalizando versão assinada de <strong>{signedTarget.titulo}</strong>. O documento original e as versões anteriores serão preservados.</p><button type="button" disabled={busy||!images.length} onClick={()=>void run(()=>saveSigned(false))}>Salvar versão assinada</button><button type="button" disabled={busy} onClick={()=>{setSignedTarget(null);setSignedConflict(false);setImages([])}}>Cancelar digitalização</button>{signedConflict&&<div role="alertdialog" aria-label="Confirmar nova versão"><p>Já existe versão assinada. Criar nova versão sem excluir a anterior?</p><button type="button" disabled={busy} onClick={()=>void run(()=>saveSigned(true))}>Criar nova versão</button></div>}</div>:<button type="button" disabled={busy||!company||!title||(!file&&!images.length)} onClick={()=>void run(upload)}>{busy?'Processando…':images.length?'Gerar PDF e enviar':'Enviar documento'}</button>}
  <button type="button" disabled={busy||!filtered.length} onClick={()=>void run(async()=>{downloadBytes(await buildReportPdf('Documentos da empresa',['Título','Categoria','Obra'],filtered.map(d=>[d.titulo,d.categoria,works.find(w=>w.id===d.obra_id)?.nome||'—'])),'documentos.pdf','application/pdf')})}>Exportar relação em PDF</button>
  <p>Até 200 documentos por consulta. Use os filtros de empresa e obra.</p>
  <div className="table-wrap"><table className="data-table"><thead><tr><th>Documento</th><th>Categoria</th><th>Ações</th></tr></thead><tbody>{filtered.map(doc=><tr key={doc.id}><td>{doc.titulo}</td><td>{doc.categoria}{doc.status_assinatura==='assinado'?' · Assinado v'+doc.versao:''}</td><td><button type="button" disabled={busy||!doc.arquivo_id} onClick={()=>void run(()=>download(doc))}>Baixar</button> {doc.funcionario_id&&doc.status_assinatura!=='assinado'&&<button type="button" disabled={busy} onClick={()=>{setSignedTarget(doc);setSignedConflict(false);setImages([]);setFile(null)}}>Digitalizar assinado</button>} <button type="button" disabled={busy} onClick={()=>setRemove(doc)}>Excluir registro</button></td></tr>)}</tbody></table></div>
  {remove&&<div role="alertdialog" aria-label="Confirmar exclusão"><p>Excluir {remove.titulo}? O arquivo permanece retido nos backups.</p><button type="button" disabled={busy} onClick={()=>void run(async()=>{await client.deleteDocument(remove.id,{deletePhysical:false});setRemove(null);setRevision(v=>v+1)})}>Confirmar</button><button type="button" onClick={()=>setRemove(null)}>Cancelar</button></div>}
 </section>
}
