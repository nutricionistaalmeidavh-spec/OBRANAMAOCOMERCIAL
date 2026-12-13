import { db, runtimeEnv } from '../cloudflare/sdk';
import { PROJECT_STATE_VERSION } from '../shared/version';

export type ProjectRecord={companyId:string;name:string;customer?:string;createdAt:string;createdBy:string};
export type ProjectMetaRecord={id?:string;state:Record<string,unknown>;dayKeys:string[];revision:number;updatedAt:string;updatedBy:string};
type DayRecord={id?:string;day:Record<string,unknown>;updatedAt:string;updatedBy:string};
type FloorRecord={id?:string;number:number;floor:Record<string,unknown>;updatedAt:string;updatedBy:string};
export class SnapshotRevisionConflict extends Error { constructor(){super('O estado da obra foi alterado em outra sessão. Recarregue antes de salvar novamente.');this.name='SnapshotRevisionConflict'} }

const now=()=>new Date().toISOString();
const safe=(value:string)=>value.replace(/[^a-zA-Z0-9_-]/g,'_');
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const list=(value:unknown):unknown[]=>Array.isArray(value)?value:[];
/** Key-order-insensitive comparison, so a re-serialized but identical day or floor is not rewritten. */
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value as Record<string,unknown>).sort().map(key=>[key,canonical((value as Record<string,unknown>)[key])])):value;
const sameJson=(a:unknown,b:unknown)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const parseDay=(json:string)=>{try{return (JSON.parse(json) as DayRecord).day}catch{return undefined}};
/** Rows written by the last atomic save (observability and tests). */
export let lastWriteStats={floors:0,days:0};

const metaTable=(projectId:string)=>'project_meta_'+safe(projectId);
const floorsTable=(projectId:string)=>'project_floors_'+safe(projectId);
const dayTable=(projectId:string,date:string)=>'project_day_'+safe(projectId)+'_'+safe(date);

/** Compare-and-set of the Obra360 metadata document on its revision. */
export async function compareAndSetMeta(projectId:string,current:{id?:string;revision?:number},next:Record<string,unknown>){
  if(!current.id)throw new SnapshotRevisionConflict();
  const clean={...next} as Record<string,unknown>;delete clean.id;
  const result=await runtimeEnv().DB.prepare("UPDATE kv_records SET record_json=?,updated_at=? WHERE collection=? AND id=? AND CAST(json_extract(record_json,'$.revision') AS INTEGER)=?")
    .bind(JSON.stringify(clean),String(clean.updatedAt||now()),metaTable(projectId),String(current.id),Number(current.revision||0)).run();
  if(Number(result.meta?.changes||0)!==1)throw new SnapshotRevisionConflict();
}
/** Re-runs a read-modify-write of the metadata when another writer won the race. */
export async function retryOnMetaConflict<T>(operation:()=>Promise<T>,attempts=10):Promise<T>{
  for(let attempt=1;;attempt++){
    try{return await operation()}
    catch(e){
      if(!(e instanceof SnapshotRevisionConflict)||attempt>=attempts)throw e
      // Jittered backoff so competing writers do not retry in lockstep.
      await new Promise(resolve=>setTimeout(resolve,Math.min(200,10*attempt)+Math.random()*25))
    }
  }
}

export async function getProject(projectId:string){const[p]=await db.get<ProjectRecord>('projects',[projectId]);return p}
export async function getCompany(companyId:string){const[c]=await db.get<Record<string,unknown>>('companies',[companyId]);return c}
export async function getMeta(projectId:string){const{items}=await db.list<ProjectMetaRecord>(metaTable(projectId),{limit:1});return items[0]||null}
export async function getFloors(projectId:string){
  const DB=runtimeEnv().DB;
  if(typeof DB.batch!=='function'){
    const {items}=await db.list<FloorRecord>(floorsTable(projectId),{limit:100});
    return items.sort((a,b)=>a.number-b.number);
  }
  const floors=new Map<number,FloorRecord>();
  let after='';
  for(;;){
    const page=await DB.prepare('SELECT id,record_json FROM kv_records WHERE collection=? AND id>? ORDER BY id LIMIT 100')
      .bind(floorsTable(projectId),after).all<{id:string;record_json:string}>();
    for(const row of page.results){
      const floor={...JSON.parse(row.record_json) as FloorRecord,id:row.id};
      const previous=floors.get(floor.number);
      if(!previous||floor.updatedAt>previous.updatedAt)floors.set(floor.number,floor);
    }
    if(page.results.length<100)break;
    after=page.results.at(-1)!.id;
  }
  return [...floors.values()].sort((a,b)=>a.number-b.number);
}
export async function getDay(projectId:string,date:string){const{items}=await db.list<DayRecord>(dayTable(projectId,date),{limit:1});return items[0]?.day||null}

export async function persistMeta(projectId:string,meta:ProjectMetaRecord){
  if(!meta.id)throw new Error('Metadados da obra sem identificador.');
  await db.update(metaTable(projectId),[{id:String(meta.id),record:meta as unknown as Record<string,unknown>}]);
}

export async function saveDay(projectId:string,date:string,day:Record<string,unknown>,actor:string){
  const table=dayTable(projectId,date),{items}=await db.list<DayRecord>(table,{limit:1}),next={day,updatedAt:now(),updatedBy:actor};
  if(items[0])await db.update(table,[{id:items[0].id,record:next as Record<string,unknown>}]);
  else await db.add(table,[next as Record<string,unknown>]);
}

async function saveSnapshotParts(projectId:string,snapshot:Record<string,unknown>,actor:string){
  const floors=list(snapshot.floors),days=record(snapshot.days),table=floorsTable(projectId),existing=(await db.list<FloorRecord>(table,{limit:50})).items,byNumber=new Map(existing.map(item=>[item.number,item]));
  for(const value of floors){
    const floor=record(value),number=Number(floor.number);if(!Number.isFinite(number))continue;
    const item:FloorRecord={number,floor,updatedAt:now(),updatedBy:actor},old=byNumber.get(number);
    if(old)await db.update(table,[{id:String(old.id),record:item as unknown as Record<string,unknown>}]);
    else await db.add(table,[item as unknown as Record<string,unknown>]);
  }
  for(const[date,value]of Object.entries(days))await saveDay(projectId,date,record(value),actor);
}

/**
 * One D1 batch: the metadata compare-and-set plus every floor and day. Floors and
 * days are written only if the metadata now carries this write's id, so a lost
 * race writes nothing at all (no half-saved snapshot, no overwrite of the winner).
 */
async function saveSnapshotAtomically(projectId:string,snapshot:Record<string,unknown>,actor:string,current:ProjectMetaRecord|null,next:ProjectMetaRecord,expected:number){
  const DB=runtimeEnv().DB as any,stamp=next.updatedAt,writeId=crypto.randomUUID(),meta=metaTable(projectId);
  const clean={...next,writeId} as Record<string,unknown>;delete clean.id;
  const metaId=current?.id?String(current.id):'meta';
  const statements:any[]=[current
    ?DB.prepare("UPDATE kv_records SET record_json=?,updated_at=? WHERE collection=? AND id=? AND CAST(json_extract(record_json,'$.revision') AS INTEGER)=?").bind(JSON.stringify(clean),stamp,meta,metaId,expected)
    :DB.prepare('INSERT INTO kv_records(collection,id,record_json,created_at,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(collection,id) DO NOTHING').bind(meta,metaId,JSON.stringify(clean),stamp,stamp)];
  const guarded=(collection:string,id:string,value:unknown)=>DB.prepare(`INSERT INTO kv_records(collection,id,record_json,created_at,updated_at)
    SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM kv_records WHERE collection=? AND id=? AND json_extract(record_json,'$.writeId')=?)
    ON CONFLICT(collection,id) DO UPDATE SET record_json=excluded.record_json,updated_at=excluded.updated_at`)
    .bind(collection,id,JSON.stringify(value),stamp,stamp,meta,metaId,writeId);
  const floorsCollection=floorsTable(projectId),existing=await getFloors(projectId),byNumber=new Map(existing.map(item=>[item.number,item]));
  let floorsWritten=0,daysWritten=0;
  for(const value of list(snapshot.floors)){
    const floor=record(value),number=Number(floor.number);if(!Number.isFinite(number))continue;
    const stored=byNumber.get(number);
    // Unchanged parts are not rewritten: a phone edit to one day no longer rewrites every floor.
    if(stored&&sameJson(stored.floor,floor))continue;
    floorsWritten++;
    statements.push(guarded(floorsCollection,String(stored?.id||'floor:'+number),{number,floor,updatedAt:stamp,updatedBy:actor}));
  }
  const dayEntries=Object.entries(record(snapshot.days));
  const existingDays=new Map<string,{id:string;day:unknown}>();
  for(let start=0;start<dayEntries.length;start+=90){
    const collections=dayEntries.slice(start,start+90).map(([date])=>dayTable(projectId,date));
    const rows=await DB.prepare(`SELECT collection,id,record_json FROM kv_records WHERE collection IN (${collections.map(()=>'?').join(',')}) ORDER BY updated_at DESC,id`).bind(...collections).all();
    for(const row of rows.results)if(!existingDays.has(row.collection))existingDays.set(row.collection,{id:row.id,day:parseDay(row.record_json)});
  }
  for(const[date,value]of dayEntries){
    const collection=dayTable(projectId,date),stored=existingDays.get(collection);
    if(stored&&sameJson(stored.day,record(value)))continue;
    daysWritten++;
    statements.push(guarded(collection,stored?.id||'day',{day:record(value),updatedAt:stamp,updatedBy:actor}));
  }
  lastWriteStats={floors:floorsWritten,days:daysWritten};
  const results=await DB.batch(statements);
  if(Number(results?.[0]?.meta?.changes||0)!==1)throw new SnapshotRevisionConflict();
}

export async function saveSnapshot(projectId:string,snapshot:Record<string,unknown>,actor:string,{allowUnversioned=false}:{allowUnversioned?:boolean}={}){
  const current=await getMeta(projectId),expectedRaw=record(snapshot._remote).revision,hasExpected=expectedRaw!==undefined&&expectedRaw!==null,expectedRevision=Number(expectedRaw),revision=(current?.revision||0)+1,days=record(snapshot.days),dayKeys=Array.from(new Set([...(current?.dayKeys||[]),...Object.keys(days)])).sort();
  const stateMeta:Record<string,unknown>={};
  for(const[k,v]of Object.entries(snapshot))if(k!=='floors'&&k!=='days'&&k!=='desktopBridge'&&k!=='_remote')stateMeta[k]=v;
  stateMeta.desktopBridge=current?.state?.desktopBridge||{};
  stateMeta.version=Math.max(Number(stateMeta.version||0),PROJECT_STATE_VERSION);
  const next:ProjectMetaRecord={state:stateMeta,dayKeys,revision,updatedAt:now(),updatedBy:actor};
  if(current&&!hasExpected&&!allowUnversioned)throw new SnapshotRevisionConflict();
  if(current&&hasExpected&&(!Number.isSafeInteger(expectedRevision)||expectedRevision<0))throw new SnapshotRevisionConflict();
  const DB=runtimeEnv().DB as {batch?:(statements:unknown[])=>Promise<Array<{meta?:{changes?:number}}>>}&ReturnType<typeof runtimeEnv>['DB'];
  if(typeof DB.batch==='function'){
    await saveSnapshotAtomically(projectId,snapshot,actor,current,next,hasExpected?expectedRevision:Number(current?.revision||0));
    return revision;
  }
  if(current&&hasExpected){
    if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0)throw new SnapshotRevisionConflict();
    const clean={...next} as Record<string,unknown>;delete clean.id;
    const result=await runtimeEnv().DB.prepare("UPDATE kv_records SET record_json=?,updated_at=? WHERE collection=? AND id=? AND CAST(json_extract(record_json,'$.revision') AS INTEGER)=?")
      .bind(JSON.stringify(clean),next.updatedAt,metaTable(projectId),String(current.id),expectedRevision).run();
    if(Number(result.meta?.changes||0)!==1)throw new SnapshotRevisionConflict();
  } else if(current)await db.update(metaTable(projectId),[{id:String(current.id),record:next as unknown as Record<string,unknown>}]);
  else await db.add(metaTable(projectId),[next as unknown as Record<string,unknown>]);
  await saveSnapshotParts(projectId,snapshot,actor);
  return revision;
}

export async function assembleState(projectId:string,requestedDate?:string){
  const DB=runtimeEnv().DB;
  return retryOnMetaConflict(async()=>{
    const meta=await getMeta(projectId);if(!meta)return null;
    const keys=meta.dayKeys||[],dates=keys.slice(-31),days:Record<string,unknown>={};
    if(requestedDate&&/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)&&keys.includes(requestedDate)&&!dates.includes(requestedDate))dates.push(requestedDate);
    let floors:Record<string,unknown>[];
    if(typeof DB.batch==='function'){
      const floorCollection=floorsTable(projectId),metaCollection=metaTable(projectId);
      const dayCollections=new Map(dates.map(date=>[dayTable(projectId,date),date]));
      const collections=[metaCollection,floorCollection,...dayCollections.keys()];
      const {results}=await DB.prepare(`SELECT collection,id,record_json FROM kv_records
        WHERE collection IN (${collections.map(()=>'?').join(',')}) ORDER BY updated_at DESC,id`)
        .bind(...collections).all<{collection:string;id:string;record_json:string}>();
      const selectedMeta=results.find(row=>row.collection===metaCollection);
      if(!selectedMeta||selectedMeta.id!==meta.id||JSON.parse(selectedMeta.record_json).revision!==meta.revision)throw new SnapshotRevisionConflict();
      const byNumber=new Map<number,Record<string,unknown>>();
      for(const row of results){
        if(row.collection===floorCollection){
          const value=JSON.parse(row.record_json) as FloorRecord;
          if(!byNumber.has(value.number))byNumber.set(value.number,value.floor);
        }else{
          const date=dayCollections.get(row.collection);
          if(date&&!Object.hasOwn(days,date))days[date]=(JSON.parse(row.record_json) as DayRecord).day;
        }
      }
      floors=[...byNumber].sort(([a],[b])=>a-b).map(([,floor])=>floor);
    }else{
      floors=(await getFloors(projectId)).map(item=>item.floor);
      for(const date of dates){const day=await getDay(projectId,date);if(day)days[date]=day}
    }
    return{...meta.state,floors,days,_remote:{revision:meta.revision,dayKeys:keys,updatedAt:meta.updatedAt,schemaVersion:PROJECT_STATE_VERSION}};
  });
}

/**
 * A phone sends only what changed: some days, some floors (by number) and the changed
 * top-level parts. This rebuilds the full snapshot from the stored obra so the same
 * validation (foreman rules, revision compare-and-set) runs as for a full snapshot.
 */
export async function expandPartialSnapshot(projectId:string,partial:Record<string,unknown>){
  const days=record(partial.days),dates=Object.keys(days).filter(date=>/^\d{4}-\d{2}-\d{2}$/.test(date)).sort();
  const latest=await assembleState(projectId,dates.at(-1));if(!latest)return null;
  const full:Record<string,unknown>={...latest};
  for(const[key,value]of Object.entries(partial))if(!['days','floors','_remote','partial'].includes(key))full[key]=value;
  const mergedDays={...record(latest.days)};
  for(const date of dates){
    if(!Object.hasOwn(mergedDays,date)){const stored=await getDay(projectId,date);if(stored)mergedDays[date]=stored}
    mergedDays[date]=days[date];
  }
  full.days=mergedDays;
  if(Array.isArray(partial.floors)){
    const byNumber=new Map(list(latest.floors).map(floor=>[Number(record(floor).number),floor]));
    for(const floor of partial.floors)byNumber.set(Number(record(floor).number),floor);
    full.floors=[...byNumber].sort(([a],[b])=>a-b).map(([,floor])=>floor);
  }
  // The client's base revision, not the server's: a stale partial must lose the compare-and-set.
  full._remote={...record(latest._remote),...record(partial._remote)};
  return full;
}
/** True when the client already holds this exact revision of the obra. */
export async function isRevisionCurrent(projectId:string,since:unknown){
  if(since===undefined||since===null||since==='')return false;
  const meta=await getMeta(projectId);
  return !!meta&&Number(since)===Number(meta.revision);
}

export async function carryForwardActiveAssignments(projectId:string,date:string,actor:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return;
  const meta=await getMeta(projectId);if(!meta)return;
  const current=record((await getDay(projectId,date))||{date,presentCount:null,absentCount:null,attendance:{},assignments:[],events:[],note:'',plans:[],sessions:[]});
  const existing=list(current.assignments).map(record),existingKeys=new Set(existing.map(item=>String(item.service||'')+':'+Number(item.floor)));
  const previousDates=(meta.dayKeys||[]).filter(key=>key<date).sort().reverse();
  let active:Record<string,unknown>[]=[];
  for(const previousDate of previousDates){
    const previous=record((await getDay(projectId,previousDate))||{}),candidates=list(previous.assignments).map(record).filter(item=>['in_progress','released'].includes(String(item.status||'')));
    if(candidates.length){active=candidates;break}
  }
  const carried=active.filter(item=>!existingKeys.has(String(item.service||'')+':'+Number(item.floor))).map(item=>({...item,status:String(item.status)==='released'?'released':'in_progress',note:String(item.note||'')?String(item.note)+' · Continuidade automática':'Continuidade automática'}));
  if(!carried.length)return;
  const repaired={...current,date,assignments:[...existing,...carried],attendance:record(current.attendance),events:list(current.events),plans:list(current.plans),sessions:list(current.sessions),note:String(current.note||'')};
  await saveDay(projectId,date,repaired,actor);
  // Never write back a stale copy of the metadata: re-read and compare-and-set.
  await retryOnMetaConflict(async()=>{
    const latest=await getMeta(projectId);if(!latest)return;
    const dayKeys=Array.from(new Set([...(latest.dayKeys||[]),date])).sort();
    await compareAndSetMeta(projectId,latest,{...latest,dayKeys,revision:latest.revision+1,updatedAt:now(),updatedBy:actor});
  });
}