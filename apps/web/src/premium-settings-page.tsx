import * as React from 'react';
import {Cloud,DatabaseBackup,FolderOpen,HardHat,Monitor,RotateCcw} from 'lucide-react';
import {Button,Card,Confirm,PageHeader} from '../../desktop/src/components/ui';
import TeamAccessSettings from '../../desktop/src/components/TeamAccessSettings';
import type {PremiumContractClient} from './premium-contract-client';
import type {PremiumPortal} from './premium-portal';
type Row=Record<string,any>;
const moment=(value?:string|null)=>value?new Date(value).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}):'ainda não ocorreu';
function Group({title,description,children}:{title:string;description:string;children:React.ReactNode}){return <section className="settings-group"><div className="settings-group-heading"><div><h2>{title}</h2><p>{description}</p></div></div><div className="settings-group-grid">{children}</div></section>}
function WorkLinks({portal}:{portal:PremiumPortal}){
 const [data,setData]=React.useState<Row|null>(null),[busy,setBusy]=React.useState(false),[error,setError]=React.useState('');
 async function load(selection?:Row){
  setBusy(true);setError('');
  try{setData(await portal.workLinks(selection))}
  catch(e){setError((e as Error).message);setData(null)}
  finally{setBusy(false)}
 }
 const free:Row[]=data?.works.filter((work:Row)=>!data.projects.some((p:Row)=>p.workId===work.id))||[];
 return <Group title="Vínculos das obras" description="Confira qual obra do sistema corresponde a cada obra do cadastro online.">
  <Card className="setting-card setting-card-full"><div className="setting-card-copy">
   <Button disabled={busy} onClick={()=>void load()}>{busy?'Aguarde…':data?'Atualizar obras':'Conferir obras'}</Button>
   {error&&<p role="alert">{error}</p>}
   {data?.projects.map((p:Row)=>{
    const linked=data.works.find((w:Row)=>w.id===p.workId);
    return <div key={p.id} style={{marginTop:16}}>
     <strong>{p.name} · {p.id}</strong>
     {linked?<><p>Vinculada a {linked.name} (nº {linked.id})</p>
      <Button type="button" disabled={busy} onClick={()=>{
       if(window.confirm('Desfazer o vínculo de '+p.name+' com '+linked.name+' (nº '+linked.id+')? Para vincular de novo, você precisará confirmar a obra.')){
        void load({action:'unlink',projectId:p.id,workId:linked.id,source:p.source,created:linked.created,epoch:data.epoch});
       }
      }}>Desfazer vínculo</Button>
     </>:<form onSubmit={event=>{
       event.preventDefault();
       const work=free.find(w=>w.id===Number(new FormData(event.currentTarget).get('obra')));
       if(work&&window.confirm('Vincular '+p.name+' a '+work.name+' (nº '+work.id+')?'))void load({action:'confirm',projectId:p.id,workId:work.id,source:p.source,created:work.created,epoch:data.epoch});
     }}>
      <p>Não vinculada</p>
      {free.length>0&&<><select required name="obra" aria-label={'Obra do sistema para '+p.name} defaultValue="">
       <option value="">Escolha a obra correspondente</option>
       {free.map(w=><option key={w.id} value={w.id}>{w.name} (nº {w.id})</option>)}
      </select> <Button type="submit" disabled={busy}>Confirmar vínculo</Button></>}
     </form>}
    </div>
   })}
   {data&&free.length>0&&<p>Sem vínculo no cadastro online: {free.map(w=>w.name+' (nº '+w.id+')').join(', ')}</p>}
  </div></Card>
 </Group>
}
export function PremiumSettingsPage({client,portal,onEditingOpened}:{client:PremiumContractClient;portal:PremiumPortal;onEditingOpened?:()=>void}){
 const [status,setStatus]=React.useState<Row|null>(null),[info,setInfo]=React.useState<Row|null>(null),[backup,setBackup]=React.useState<Row|null>(null),[copies,setCopies]=React.useState<Row[]>([]),[copy,setCopy]=React.useState(''),[typed,setTyped]=React.useState(''),[message,setMessage]=React.useState(''),[error,setError]=React.useState(''),[busy,setBusy]=React.useState(false),[opening,setOpening]=React.useState(false);
 const load=React.useCallback(async()=>{
  // Cópias e restauração são do administrador principal: para outro Admin, nem consulta.
  const current=client.status() as Promise<Row>,own=current.then(next=>next.principal!==false,()=>true);
  const results=await Promise.allSettled([current.then(setStatus),portal.settings().then(setInfo),own.then(yes=>yes?portal.health().then((data:Row)=>setBackup(data.backup||{})):undefined),own.then(yes=>yes?portal.backups().then((data:Row)=>setCopies(data.backups||[])):undefined)]);
  const failed=results.find(item=>item.status==='rejected') as PromiseRejectedResult|undefined;setError(failed?String(failed.reason?.message||failed.reason):'');
 },[client,portal]);
 React.useEffect(()=>{void load()},[load]);
 const createBackup=async()=>{setBusy(true);setMessage('Criando cópia de segurança…');setError('');try{await portal.backup();await load();setMessage('Cópia de segurança criada.')}catch(e){setMessage('');setError((e as Error).message)}finally{setBusy(false)}};
 const restore=async()=>{setBusy(true);setMessage('Restaurando. Não feche esta página…');setError('');try{const result=await portal.restore(copy);setCopy('');setTyped('');await load();setMessage('Dados restaurados: '+result.changed+' registro(s) voltaram e '+result.removed+' foram removidos. A situação anterior ficou guardada em uma nova cópia.')}catch(e){setMessage('');setError((e as Error).message)}finally{setBusy(false)}};
 const openEditing=async()=>{setOpening(false);setBusy(true);setMessage('Fazendo uma cópia de segurança e liberando a edição…');setError('');try{await portal.openEditing();await load();onEditingOpened?.();setMessage('Edição liberada. Você já pode alterar os dados por aqui.')}catch(e){setMessage('');setError((e as Error).message)}finally{setBusy(false)}};
 const editing=status?.writeEnabled!==false,principal=status?.principal!==false;
 return <>
  <PageHeader title="Configurações" description="Dados, equipe, cópias de segurança e preferências da versão web."/>
  {error&&<div className="error-box" role="alert">{error}</div>}{message&&<div className="success-box settings-feedback" role="status">{message}</div>}
  <Group title="Dados e sincronização" description="Situação da cópia dos seus dados na web.">
   <Card className="setting-card setting-card-wide"><Cloud size={21}/><div className="setting-card-copy"><h3>{info?.company?.name||'Empresa'}{info?.project?.name?' · '+info.project.name:''}</h3><p>{!status?'Consultando…':editing?'A web e o Desktop recebem e enviam alterações.':!principal?'A web está em consulta. O administrador principal da empresa pode liberar a edição.':status.canOpenEditing?'A web está em consulta. Libere a edição para alterar os dados por aqui também.':'A web está em consulta. Falta conferir os dados: no computador, abra Configurações e use "Conferir os dados".'}</p><p>Última sincronização: {moment(status?.lastSyncAt)}. Última conferência completa: {moment(status?.verifiedAt)}.</p></div><span className={'status '+(editing?'status-success':'')}>{editing?'Edição liberada':'Somente consulta'}</span><div className="setting-actions">{!editing&&status?.canOpenEditing===true&&<Button disabled={busy} onClick={()=>setOpening(true)}>Liberar edição na web</Button>}<Button variant="secondary" onClick={()=>void load()}>Atualizar</Button></div></Card>
  </Group>
  <Group title="Equipe e acessos" description="O mesmo cadastro de colaboradores, permissões e computadores usado no Desktop."><TeamAccessSettings onMessage={text=>{setMessage(text)}}/></Group>
  <WorkLinks portal={portal}/>
  <Group title="Arquivos e proteção" description="Onde ficam os documentos e as cópias de segurança.">
   {!principal&&<Card className="setting-card setting-card-compact"><DatabaseBackup size={21}/><div className="setting-card-copy"><h3>Cópias de segurança</h3><p>Automáticas, uma vez por dia. Só o administrador principal da empresa cria ou restaura cópias.</p></div></Card>}
   {principal&&<><Card className="setting-card setting-card-compact"><DatabaseBackup size={21}/><div className="setting-card-copy"><h3>Cópia de segurança</h3><p>Automática, uma vez por dia. Última: {moment(backup?.lastSuccessAt)}.</p>{backup?.lastFailureAt&&(!backup.lastSuccessAt||backup.lastFailureAt>backup.lastSuccessAt)&&<p role="alert">A última tentativa falhou em {moment(backup.lastFailureAt)}. O sistema tenta de novo sozinho.</p>}</div><Button disabled={busy} onClick={()=>void createBackup()}>Criar cópia agora</Button></Card>
   <Card className="setting-card setting-card-compact"><RotateCcw size={21}/><div className="setting-card-copy"><h3>Voltar a uma cópia</h3><p>Todos os dados da empresa voltam à data escolhida, na web e no Desktop. Antes, o sistema guarda a situação atual.</p>
    <label className="field"><span>Cópia</span><select aria-label="Cópia de segurança" value={copy} disabled={busy} onChange={e=>{setCopy(e.target.value);setTyped('')}}><option value="">Escolha a cópia</option>{copies.map(item=><option key={item.id} value={item.id}>{moment(item.createdAt)}</option>)}</select></label>
    {copy&&<label className="field"><span>Digite RESTAURAR para confirmar</span><input value={typed} disabled={busy} onChange={e=>setTyped(e.target.value)}/></label>}</div><Button variant="secondary" disabled={busy||!copy||typed!=='RESTAURAR'} onClick={()=>void restore()}>Restaurar dados</Button></Card></>}
   <Card className="setting-card setting-card-compact"><FolderOpen size={21}/><div className="setting-card-copy"><h3>Documentos</h3><p>Guardados na nuvem, separados por empresa e obra. Cada arquivo pode ter até 25 MB.</p></div></Card>
  </Group>
  <Group title="Preferências" description="Definições gerais do sistema.">
   <Card className="setting-card setting-card-compact"><HardHat size={21}/><div className="setting-card-copy"><h3>Edição do produto</h3><p>{status?.edition==='empreiteira'?'Empreiteira: medições como receita e margem por etapa.':status?.edition==='construtora'?'Construtora: foco em custo, contratado, pago e saldo por etapa.':'Consultando…'}</p><p>Acompanha a edição escolhida no Desktop.</p></div></Card>
   <Card className="setting-card setting-card-compact"><Monitor size={21}/><div className="setting-card-copy"><h3>Ajustes do computador</h3><p>Pasta de documentos, servidor da rede local, restauração do banco e atualização do aplicativo pertencem a cada computador e ficam nas Configurações do Desktop.</p></div></Card>
  </Group>
  <Confirm open={opening} title="Liberar edição na web" description="O sistema faz uma cópia de segurança e permite criar, alterar e excluir dados por aqui. As mudanças chegam ao computador quando ele estiver ligado e com internet. Se o mesmo registro mudar nos dois lados, o computador pergunta qual versão vale." onCancel={()=>setOpening(false)} onConfirm={()=>void openEditing()}/>
 </>;
}
