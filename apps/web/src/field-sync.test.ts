// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest';
import { createFieldSync, describeConflicts, partialSnapshot, syncScope } from './field-sync';
import { focusManagementSection, renderManagementDashboard } from './mobile-dashboard';
beforeEach(()=>localStorage.clear());
const key='test-draft';
function setup(extra:Record<string,any>={}) {return createFieldSync({key,storage:localStorage,baseline:{n:0},readRemote:async()=>({n:0}),send:async()=>{},status:()=>{},...extra});}
it('persists a failed send across restart and clears only after successful retry',async()=>{
 const status=vi.fn(),send=vi.fn().mockRejectedValue(new Error('offline'));
 const first=setup({send,status});first.save({n:1});await first.flush();
 expect(first.read()?.state).toEqual({n:1});expect(status).toHaveBeenLastCalledWith('pending');
 const retry=vi.fn();const restarted=setup({send:retry});await restarted.flush();
 expect(retry).toHaveBeenCalledWith({n:1},{n:0});expect(restarted.read()).toBeNull();
});
it('does not overwrite divergent remote state and preserves conflict draft',async()=>{
 const status=vi.fn(),send=vi.fn();const sync=setup({send,status,readRemote:async()=>({n:2})});
 sync.save({n:1});await sync.flush();expect(send).not.toHaveBeenCalled();expect(status).toHaveBeenLastCalledWith('conflict');expect(sync.read()?.state).toEqual({n:1});
});
it('merges independent authoritative remote changes with unrelated local edits',async()=>{
 const baseline={settings:{start:'07:30'},days:{today:{attendance:{emp:'unmarked'},plans:[]}},employees:[{id:'emp',attendance:'unmarked'}],desktopBridge:{tasks:[{id:'task-1',status:'aberta'}]}};
 let remote=structuredClone(baseline);const send=vi.fn(async(state:any)=>{remote=structuredClone(state)});
 const sync=setup({baseline,readRemote:async()=>structuredClone(remote),send});
 sync.save({settings:{start:'08:00'},days:{today:{attendance:{emp:'present'},plans:[{id:'plan-1'}]}},employees:[{id:'emp',attendance:'present'}],desktopBridge:{tasks:[{id:'task-1',status:'aberta'}]}});
 remote={settings:{start:'07:30'},days:{today:{attendance:{emp:'present'},plans:[]}},employees:[{id:'emp',attendance:'present'}],desktopBridge:{tasks:[{id:'task-1',status:'concluida'}]}};
 await sync.flush();
 expect(send).toHaveBeenCalledTimes(1);expect(remote.settings.start).toBe('08:00');expect(remote.days.today.plans).toEqual([{id:'plan-1'}]);expect(remote.days.today.attendance.emp).toBe('present');expect(remote.desktopBridge.tasks).toEqual([{id:'task-1',status:'concluida'}]);expect(sync.read()).toBeNull();
});
it('isolates user, company and project drafts and refuses incomplete identities',()=>{
 const b={user:{userId:'u'},membership:{companyId:'c',projectId:'p'}};
 const a=syncScope(b)!;expect(syncScope({})).toBeNull();
 for(const other of [{...b,user:{userId:'v'}},{...b,membership:{companyId:'d',projectId:'p'}},{...b,membership:{companyId:'c',projectId:'q'}}])expect(syncScope(other)).not.toBe(a);
 setup({key:a}).save({n:1});expect(setup({key:syncScope({...b,user:{userId:'v'}})!}).read()).toBeNull();
});
it('never sends an old draft after logout while preflight is in flight',async()=>{
 let release!:(value:unknown)=>void;const send=vi.fn();const sync=setup({send,readRemote:()=>new Promise(resolve=>release=resolve)});
 sync.save({n:1});const flight=sync.flush();sync.dispose();release({n:0});await flight;
 expect(send).not.toHaveBeenCalled();expect(sync.read()).not.toBeNull();
});
it('keeps newer edits made during an in-flight send',async()=>{
 let release!:()=>void;let remote={n:0};const send=vi.fn(async(state:any)=>{if(state.n===1)await new Promise<void>(resolve=>release=resolve);remote=state;});
 const sync=setup({send,readRemote:async()=>remote});sync.save({n:1});const flight=sync.flush();await Promise.resolve();sync.save({n:2});release();await flight;
 expect(remote).toEqual({n:2});expect(sync.read()).toBeNull();
});
it('renders and focuses only permitted management deep-link targets',()=>{
 const root=document.createElement('main');document.body.replaceChildren(root);
 renderManagementDashboard(root,{modules:{documents:{total:4,expiring30d:2},measurements:{open:3}}},{modules:['documents']});
 focusManagementSection(root,'#gestao/documents');expect(document.activeElement?.id).toBe('management-documents');
 expect(root.querySelector('#management-measurements')).toBeNull();focusManagementSection(root,'#gestao/measurements');expect(document.activeElement?.id).toBe('management-documents');
});

it('keeps authoritative remote revision when saving a stale local RDO draft',async()=>{
  const baseline={_remote:{revision:1},days:{'2026-11-15':{note:'original'}}};
  let remote=structuredClone(baseline);
  const send=vi.fn(async(next:any)=>{if(next._remote.revision!==remote._remote.revision)throw new Error('stale');remote=structuredClone({...next,_remote:{revision:remote._remote.revision+1}})});
  const sync=setup({baseline,readRemote:async()=>structuredClone(remote),send});
  sync.save({_remote:{revision:1},days:{'2026-11-15':{note:'primeira'}}});
  await sync.flush();
  expect(remote._remote.revision).toBe(2);
  sync.save({_remote:{revision:1},days:{'2026-11-15':{note:'segunda'}}});
  await sync.flush();
  expect(send).toHaveBeenCalledTimes(2);
  expect(remote.days['2026-11-15'].note).toBe('segunda');
  expect(sync.read()).toBeNull();
});

it('names the diverged field and lets the user keep this device version',async()=>{
 const baseline={days:{'2026-12-13':{note:'',plans:[]}},issues:[]};
 let remote:any={days:{'2026-12-13':{note:'Engenheiro: liberar laje 2',plans:[]}},issues:[{id:'i1'}]};
 const status=vi.fn(),send=vi.fn(async(next:any)=>{remote=structuredClone(next)});
 const sync=setup({baseline,status,send,readRemote:async()=>structuredClone(remote)});
 sync.save({days:{'2026-12-13':{note:'Mestre: concretagem adiada',plans:[{id:'p1'}]}},issues:[]});
 await sync.flush();
 expect(status).toHaveBeenLastCalledWith('conflict');
 expect(sync.conflicts()).toEqual([['days','2026-12-13','note']]);
 expect(describeConflicts(sync.conflicts())).toEqual(['Nota do dia de 13/12']);
 await sync.keepMine();
 // Only the diverged note follows this device; the other device's pendência and this device's plan both survive.
 expect(remote.days['2026-12-13'].note).toBe('Mestre: concretagem adiada');
 expect(remote.days['2026-12-13'].plans).toEqual([{id:'p1'}]);
 expect(remote.issues).toEqual([{id:'i1'}]);
 expect(sync.read()).toBeNull();expect(sync.conflicts()).toEqual([]);
});
it('discards this device draft when the user adopts the online version',async()=>{
 const send=vi.fn(),status=vi.fn();const sync=setup({send,status,readRemote:async()=>({n:2})});
 sync.save({n:1});await sync.flush();expect(status).toHaveBeenLastCalledWith('conflict');
 expect(await sync.useRemote()).toEqual({n:2});
 expect(send).not.toHaveBeenCalled();expect(sync.read()).toBeNull();expect(status).toHaveBeenLastCalledWith('idle');
});
it('describes project-level divergences without technical paths',()=>{
 expect(describeConflicts([['issues','3'],['floors','0','stages'],['days','2026-12-01','rdoStatus'],['x']])).toEqual(['Pendências','Pavimentos e checklists','Fechamento do RDO de 01/12']);
});

it('sends only the changed day, floor and parts with the base revision',()=>{
 const remote={_remote:{revision:7},project:{name:'Obra'},issues:[],days:{'2026-12-12':{note:'a'},'2026-12-13':{note:''}},floors:[{number:0,stages:[1]},{number:1,stages:[2]}]};
 const next={...structuredClone(remote),issues:[{id:'i'}],days:{'2026-12-12':{note:'a'},'2026-12-13':{note:'Choveu'}},floors:[{number:0,stages:[1]},{number:1,stages:[2,3]}]};
 expect(partialSnapshot(remote,next)).toEqual({_remote:{revision:7},issues:[{id:'i'}],days:{'2026-12-13':{note:'Choveu'}},floors:[{number:1,stages:[2,3]}]});
});
it('passes the known online copy to readRemote so an unchanged obra is not downloaded again',async()=>{
 const baseline={_remote:{revision:3},n:0};const readRemote=vi.fn(async(known:any)=>known);const send=vi.fn(async(_next:any,remote:any)=>{expect(remote).toBe(baseline)});
 const sync=setup({baseline,readRemote,send});sync.save({_remote:{revision:3},n:1});await sync.flush();
 expect(readRemote.mock.calls[0][0]).toBe(baseline);expect(send).toHaveBeenCalledTimes(1);
});
