import {canAct,teamAccess} from '../../desktop/src/utils/teamAccess'
import * as React from 'react';
import {ArrowUp,Camera,Download,FileText,Images,Plus,ScanLine,Trash2,X} from 'lucide-react';
import {Button,Card,Confirm,Empty,Field,Loading,Modal,PageHeader,SearchInput} from '../../desktop/src/components/ui';
import type {PremiumContractClient} from './premium-contract-client';
import {buildReportPdf,buildScanPdf,bytesToBase64,downloadBytes,toUpload} from './premium-browser-files';
import {Feedback,FileDrop} from './premium-ui';
type Row=Record<string,any>;
const categories:Record<string,string>={documento_obra:'Documento da obra',contrato:'Contrato',medicao:'Medição',compra:'Compra',rdo:'Diário de obra',geral:'Geral'};
const archived:Record<string,string>={...categories,ponto:'Ficha de ponto',folha_ponto:'Folha de ponto',dossie_admissao:'Dossiê de admissão',esocial:'eSocial',nota_fiscal:'Nota fiscal',ordem_servico:'Ordem de serviço',recibo_beneficios:'Recibo de benefícios',admissao:'Admissão'};
export const categoryLabel=(value:unknown)=>{const key=String(value||'');const text=key.replaceAll('_',' ');return archived[key]||(text?text.charAt(0).toLocaleUpperCase('pt-BR')+text.slice(1):'—')};
const companyLabel=(row?:Row)=>row?.nome_fantasia||row?.razao_social||'';
export function PremiumDocuments({client}:{client:PremiumContractClient}){
 const [works,setWorks]=React.useState<Row[]>([]),[companies,setCompanies]=React.useState<Row[]>([]),[docs,setDocs]=React.useState<Row[]|null>(null),[company,setCompany]=React.useState(''),[work,setWork]=React.useState(String(teamAccess()?.selected||'')),[category,setCategory]=React.useState('documento_obra'),[search,setSearch]=React.useState(''),[file,setFile]=React.useState<File|null>(null),[images,setImages]=React.useState<File[]>([]),[title,setTitle]=React.useState(''),[busy,setBusy]=React.useState(false),[error,setError]=React.useState(''),[notice,setNotice]=React.useState(''),[revision,setRevision]=React.useState(0),[remove,setRemove]=React.useState<Row|null>(null),[adding,setAdding]=React.useState(false);
 const [signedTarget,setSignedTarget]=React.useState<Row|null>(null),[signedConflict,setSignedConflict]=React.useState(false);
 const requestId=React.useRef(crypto.randomUUID());
 const scanCache=React.useRef<{images:File[];pdf:Promise<Uint8Array>}|null>(null);
 function scanPdf(){if(scanCache.current?.images!==images)scanCache.current={images,pdf:Promise.all(images.map(async image=>({bytes:new Uint8Array(await image.arrayBuffer()),mime:image.type}))).then(buildScanPdf)};return scanCache.current.pdf;}
 React.useEffect(()=>{requestId.current=crypto.randomUUID()},[company,work,category,title,file,images,signedTarget]);
 // Com uma empresa só, não há o que escolher.
 React.useEffect(()=>{let active=true;Promise.all([client.list('empresas',{limit:200}),client.list('obras',{limit:200})]).then(([a,b])=>{if(active){setCompanies(a);setWorks(b);if(a.length===1)setCompany(String(a[0].id))}}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[client]);
 React.useEffect(()=>{let active=true;setDocs(null);if(company)client.list('documentos',{empresa_id:Number(company),...(work?{obra_id:Number(work)}:{}),limit:200}).then(data=>{if(active)setDocs(data)}).catch(e=>{if(active){setDocs([]);setError(e.message)}});return()=>{active=false}},[client,company,work,revision]);
 const term=search.trim().toLocaleLowerCase('pt-BR');
 const filtered=(docs||[]).filter(d=>!term||String(d.titulo||'').toLocaleLowerCase('pt-BR').includes(term)||categoryLabel(d.categoria).toLocaleLowerCase('pt-BR').includes(term));
 const workName=(id:unknown)=>works.find(w=>w.id===id)?.nome||'';
 const companyWorks=works.filter(w=>String(w.empresa_id)===company);
 const run=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);setError('');setNotice('');try{await fn()}catch(e){setError((e as Error).message)}finally{setBusy(false)}};
 const close=()=>{if(busy)return;setAdding(false);setSignedTarget(null);setSignedConflict(false);setImages([]);setFile(null);setTitle('');setError('')};
 async function upload(){
  if(!company||!title.trim()||(!file&&!images.length))throw Error('Informe o título e escolha o arquivo.');
  const selected=images.length?new File([new Uint8Array(await scanPdf())],'digitalizacao.pdf',{type:'application/pdf'}):file!;
  const body={file:await toUpload(selected),document:{empresa_id:Number(company),obra_id:work?Number(work):null,categoria:category,titulo:title.trim()}};
  await client.request('POST','/api/v1/documents/upload',{body,requestId:requestId.current});
  setFile(null);setImages([]);setTitle('');setAdding(false);setRevision(v=>v+1);setNotice('Documento adicionado.');
 }
 async function saveSigned(replace=false){
  if(!signedTarget||!images.length)throw Error('Selecione as páginas digitalizadas.');
  const pdf=await scanPdf();
  const result=await client.request('POST','/api/v1/documents/'+signedTarget.id+'/signed',{body:{contentBase64:bytesToBase64(pdf),replace},requestId:requestId.current});
  if(result.conflict){setSignedConflict(true);return}
  setSignedTarget(null);setSignedConflict(false);setImages([]);setRevision(v=>v+1);setNotice('Versão assinada '+result.version+' registrada. O original foi preservado.');
 }
 async function download(doc:Row){const metadata=await client.get('arquivos',doc.arquivo_id);const bytes=await client.downloadFile(doc.arquivo_id);downloadBytes(bytes,metadata.nome_original||'documento',metadata.mime_type||'application/octet-stream');}
 function addImages(selected:File[]){
  if(selected.some(item=>!['image/jpeg','image/png'].includes(item.type))){setError('Use fotos em JPEG ou PNG.');return}
  if(images.length+selected.length>12||[...images,...selected].reduce((sum,image)=>sum+image.size,0)>4*1024*1024){setError('São até 12 páginas e 4 MB no total.');return}
  setFile(null);setImages(previous=>[...previous,...selected]);setError('');
 }
 const pick=([selected]:File[])=>{setFile(selected);setImages([]);setError('');if(!title.trim())setTitle(selected.name.replace(/\.[^.]+$/,''))};
 const pages=<>
  <div className="file-drop-row"><FileDrop compact label="Fotografar página" icon={<Camera size={18}/>} accept="image/jpeg,image/png" capture="environment" disabled={busy} onFiles={addImages}/><FileDrop compact label="Escolher páginas digitalizadas" icon={<Images size={18}/>} accept="image/jpeg,image/png" multiple disabled={busy} onFiles={addImages}/></div>
  {images.length>0&&<ol className="premium-file-list">{images.map((image,i)=><li key={i}><span>Página {i+1}</span><small>{image.name}</small><button type="button" className="icon-button" aria-label={'Subir página '+(i+1)} disabled={busy||i===0} onClick={()=>setImages(old=>{const next=[...old];[next[i-1],next[i]]=[next[i],next[i-1]];return next})}><ArrowUp size={16}/></button><button type="button" className="icon-button" aria-label={'Remover página '+(i+1)} disabled={busy} onClick={()=>setImages(old=>old.filter((_,j)=>j!==i))}><X size={16}/></button></li>)}</ol>}
 </>;
 return <section className="premium-page">
  <PageHeader title="Documentos" description="Arquivos da empresa e das obras, com as versões assinadas." actions={<><Button variant="secondary" icon={<Download size={16}/>} disabled={busy||!filtered.length} onClick={()=>void run(async()=>{downloadBytes(await buildReportPdf('Documentos da empresa',['Título','Categoria','Obra'],filtered.map(d=>[d.titulo,categoryLabel(d.categoria),workName(d.obra_id)||'—'])),'documentos.pdf','application/pdf')})}>Exportar lista</Button>{(!teamAccess()||!!work) && canAct('documents','create',work) && <Button icon={<Plus size={16}/>} disabled={!company} onClick={()=>{setError('');setNotice('');setAdding(true)}}>Adicionar documento</Button>}</>}/>
  <div className="supply-filters">
   <Field label="Empresa"><select aria-label="Empresa" value={company} onChange={e=>{setCompany(e.target.value);setWork('')}}><option value="">Selecione</option>{companies.map(c=><option key={c.id} value={c.id}>{companyLabel(c)}</option>)}</select></Field>
   {teamAccess()&&!work&&<p>Escolha uma obra para adicionar documentos.</p>}
   <Field label="Obra"><select aria-label="Obra" value={work} disabled={!company} onChange={e=>setWork(e.target.value)}><option value="">Todas as obras</option>{companyWorks.map(w=><option key={w.id} value={w.id}>{w.nome}</option>)}</select></Field>
   <SearchInput label="Buscar documento" placeholder="Buscar por título ou categoria" value={search} onChange={setSearch}/>
  </div>
  <Feedback error={adding||signedTarget?'':error} message={notice}/>
  <Card>{!company?<Empty title="Selecione uma empresa" description="Os documentos ficam separados por empresa."/>:!docs?<Loading label="Carregando documentos…"/>:!filtered.length?<Empty title={docs.length?'Nenhum documento encontrado':'Nenhum documento ainda'} description={docs.length?'Tente outro termo ou outra obra.':'Adicione contratos, projetos, notas e outros arquivos da obra.'} action={docs.length?undefined:(canAct('documents','create',work) ? <Button icon={<Plus size={16}/>} onClick={()=>setAdding(true)}>Adicionar documento</Button> : null)}/>:<>
   <div className="table-wrap"><table className="data-table"><thead><tr><th>Documento</th><th>Categoria</th><th>Obra</th><th/></tr></thead><tbody>{filtered.map(doc=><tr key={doc.id}><td><span className="premium-doc-name"><FileText size={17} aria-hidden="true"/><strong>{doc.titulo}</strong></span></td><td>{categoryLabel(doc.categoria)}{doc.status_assinatura==='assinado'&&<small>Assinado · versão {doc.versao}</small>}</td><td>{workName(doc.obra_id)||'—'}</td><td><div className="row-actions">{doc.funcionario_id&&doc.status_assinatura!=='assinado'&&(canAct('documents','create',doc.obra_id) && (!doc.funcionario_id || canAct('rh','create',doc.obra_id)) ? <button type="button" className="icon-button" title="Digitalizar versão assinada" aria-label="Digitalizar versão assinada" disabled={busy} onClick={()=>{setError('');setSignedTarget(doc);setSignedConflict(false);setImages([]);setFile(null)}}><ScanLine size={17}/></button> : null)}<button type="button" className="icon-button" title="Baixar" aria-label="Baixar" disabled={busy||!doc.arquivo_id} onClick={()=>void run(()=>download(doc))}><Download size={17}/></button>{canAct('documents','delete',doc.obra_id) && (!doc.funcionario_id || canAct('rh','delete',doc.obra_id)) && <button type="button" className="icon-button danger-icon" title="Excluir" aria-label="Excluir" disabled={busy} onClick={()=>setRemove(doc)}><Trash2 size={17}/></button>}</div></td></tr>)}</tbody></table></div>
   {docs.length>=200&&<p className="premium-table-note">Mostrando os primeiros 200 documentos. Escolha uma obra para ver os demais.</p>}
  </>}</Card>
  <Modal open={adding} title="Adicionar documento" onClose={close}><form onSubmit={e=>{e.preventDefault();void run(upload)}}><div className="modal-body premium-stack">
   <Feedback error={error}/>
   {file?<ol className="premium-file-list"><li><FileText size={17}/><span>{file.name}</span><button type="button" className="icon-button" aria-label="Trocar arquivo" disabled={busy} onClick={()=>setFile(null)}><X size={16}/></button></li></ol>:!images.length&&<FileDrop label="Arquivo" hint="Arraste para cá ou clique para escolher. Até 25 MB." disabled={busy} onFiles={pick}/>}
   {!file&&<><p className="premium-or">{images.length?'As páginas viram um único PDF, nesta ordem.':'Ou monte um PDF com fotos das páginas:'}</p>{pages}</>}
   <Field label="Título"><input value={title} maxLength={200} onChange={e=>setTitle(e.target.value)}/></Field>
   <div className="form-grid"><Field label="Categoria"><select value={category} onChange={e=>setCategory(e.target.value)}>{Object.entries(categories).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></Field><Field label="Obra do documento"><select value={work} onChange={e=>setWork(e.target.value)}><option value="">Sem obra</option>{companyWorks.map(w=><option key={w.id} value={w.id}>{w.nome}</option>)}</select></Field></div>
  </div><div className="form-actions"><Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancelar</Button><Button type="submit" disabled={busy||!title.trim()||(!file&&!images.length)}>{busy?'Enviando…':'Enviar documento'}</Button></div></form></Modal>
  <Modal open={!!signedTarget} title="Digitalizar versão assinada" onClose={close}><div className="modal-body premium-stack">
   <Feedback error={error}/>
   <p>Fotografe ou escolha as páginas assinadas de <strong>{signedTarget?.titulo}</strong>. O original e as versões anteriores continuam guardados.</p>
   {pages}
   {signedConflict&&<p role="alert" className="premium-feedback is-warning"><span>Já existe uma versão assinada. Ao continuar, esta vira a versão mais nova e a anterior continua guardada.</span></p>}
  </div><div className="form-actions"><Button variant="secondary" disabled={busy} onClick={close}>Cancelar</Button>{(!teamAccess()||!!work) && canAct('documents','create',work) && <Button disabled={busy||!images.length} onClick={()=>void run(()=>saveSigned(signedConflict))}>{busy?'Salvando…':signedConflict?'Criar nova versão':'Salvar versão assinada'}</Button>}</div></Modal>
  <Confirm open={!!remove} title="Excluir documento" description={'Excluir “'+(remove?.titulo||'')+'”? O arquivo continua guardado nas cópias de segurança.'} danger onCancel={()=>setRemove(null)} onConfirm={()=>void run(async()=>{const target=remove!;setRemove(null);await client.deleteDocument(target.id,{deletePhysical:false});setRevision(v=>v+1);setNotice('Documento excluído.')})}/>
 </section>;
}
