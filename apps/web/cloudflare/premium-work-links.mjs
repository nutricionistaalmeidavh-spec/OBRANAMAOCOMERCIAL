import core from '../../../packages/domain-core/tenant-sync.cjs';

const conflict=()=>{throw Object.assign(Error('As obras mudaram. Atualize a lista e confira o vínculo.'),{status:409})};
const sourceOf=project=>JSON.stringify([project.workSource?.sourceDeviceId??null,project.workSource?.localWorkId??null]);

// The Worker supplies the authenticated device record ID separately from the sync payload.
export function recordSyncDevice(port,deviceId,client){
  const info=core.syncMeta(port)?.info;
  if(!deviceId||!client||info?.client!==client)return;
  if(info.workDevice?.id===deviceId&&info.workDevice.client===client)return;
  core.setInfo(port,{workDevice:{id:deviceId,client}});
}

export async function onlineProjects(db,companyId){
  const {results}=await db.prepare("SELECT id,record_json FROM kv_records WHERE collection='projects' AND json_extract(record_json,'$.companyId')=? ORDER BY id").bind(companyId).all();
  return results.map(({id,record_json})=>({...JSON.parse(record_json),id})).filter(p=>!p.deletedAt&&p.status!=='inactive'&&p.status!=='deleted');
}

// Synchronous read/validate/write inside the company DO. No names participate in matching.
export function reconcileWorks(port,projects,change,persist=true){
  const meta=core.syncMeta(port);
  if(!meta)conflict();
  const {info}=meta,device=info.workDevice;
  const epoch=JSON.stringify([meta.uid,info.restoredAt??null]);
  const works=port.rows('SELECT id,nome,created_at,status FROM obras WHERE deleted_at IS NULL ORDER BY id');
  const byId=new Map(works.map(w=>[w.id,w])),online=new Map(projects.map(p=>[p.id,p]));
  const links=new Map(),used=new Set();
  // A escolha de desfazer é do projeto e persiste mesmo após nova sincronização.
  const manualOnly=new Set(info.workLinks?.manualOnly??[]);
  const add=(p,w,manual)=>{
    if(used.has(w.id)||links.has(p.id))conflict();
    links.set(p.id,{projectId:p.id,workId:w.id,created:w.created_at,source:sourceOf(p),manual});
    used.add(w.id);
  };
  const origins=new Map();
  if(!info.restoredAt&&device?.client&&device.client===info.client){
    for(const row of port.rows("SELECT local_key,key FROM tenant_sync_origin WHERE client=? AND tbl='obras' AND variant=0",device.client)){
      origins.set(row.local_key,Number(row.key));
    }
  }
  const candidates=new Map(),counts=new Map();
  for(const p of projects){
    const source=p.workSource;
    if(!source||!device?.id||source.sourceDeviceId!==device.id||!Number.isSafeInteger(source.localWorkId)||source.localWorkId<=0)continue;
    const id=origins.get(String(source.localWorkId));
    if(byId.has(id)){candidates.set(p.id,id);counts.set(id,(counts.get(id)||0)+1)}
  }
  if(info.workLinks?.epoch===epoch)for(const link of info.workLinks.rows){
    const p=online.get(link.projectId),w=byId.get(link.workId);
    if(!p||!w||sourceOf(p)!==link.source||w.created_at!==link.created)continue;
    add(p,w,link.manual);
  }
  for(const [projectId,id] of candidates){
    if(!manualOnly.has(projectId)&&counts.get(id)===1&&!used.has(id)&&!links.has(projectId))add(online.get(projectId),byId.get(id),false);
  }
  if(change){
    const p=online.get(change.projectId),w=byId.get(change.workId);
    if(!p||!w||change.epoch!==epoch||change.created!==w.created_at||change.source!==sourceOf(p))conflict();
    if(change.action==='unlink'){
      if(links.get(p.id)?.workId!==w.id)conflict();
      links.delete(p.id);
      manualOnly.add(p.id);
    }else if(change.action==='confirm'){
      add(p,w,true);
      manualOnly.delete(p.id);
    }else conflict();
  }
  const next={epoch,manualOnly:[...manualOnly],rows:[...links.values()]};
  if(persist&&JSON.stringify(info.workLinks)!==JSON.stringify(next))core.setInfo(port,{workLinks:next});
  return {epoch,projects:projects.map(p=>({id:p.id,name:p.name,source:sourceOf(p),workId:links.get(p.id)?.workId??null})),
    works:works.map(w=>({id:w.id,name:w.nome,created:w.created_at,active:w.status==='ativa'}))};
}

// This maintenance step runs only after the Desktop verification has succeeded.
export async function refreshVerifiedLinks(port,db,companyId,deviceId,client){
  let stage='device';
  try{
    recordSyncDevice(port,deviceId,client);
    stage='projects';
    const projects=await onlineProjects(db,companyId);
    stage='links';
    reconcileWorks(port,projects);
  }catch{
    console.warn('[premium-work-links] atualização pendente',{stage});
  }
}
