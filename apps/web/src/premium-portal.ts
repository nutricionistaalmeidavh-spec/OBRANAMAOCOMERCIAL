/** Funções do portal (equipe, computadores e backup) usadas na tela de Configurações. */
export function premiumPortal(projectId:string,fetchImpl:typeof fetch=(...args)=>fetch(...args)){
 const call=async(method:string,path:string,body?:unknown,project=projectId)=>{
  const response=await fetchImpl(path,{method,credentials:'same-origin',cache:'no-store',headers:{'x-obn-project':project,...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data:any=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(typeof data.error==='string'&&/\s/.test(data.error)?data.error:'Não foi possível concluir (HTTP '+response.status+').');
  return data;
 };
 const settings=()=>call('GET','/api/v1/web-premium/settings');
 return {
  settings,
  workLinks:(selection?:Record<string,unknown>)=>call('POST','/api/v1/web-premium/work-links',selection?{...selection,action:'confirm'}:{action:'list'}),
  start:(edition:string)=>call('POST','/api/v1/web-premium/start',{edition}),
  openEditing:()=>call('POST','/api/v1/web-premium/open-editing',{}),
  health:()=>call('GET','/api/v1/web-premium/health'),
  backup:()=>call('POST','/api/v1/web-premium/backup',{}),
  backups:()=>call('GET','/api/v1/web-premium/backups'),
  restore:(backupId:string)=>call('POST','/api/v1/web-premium/restore',{backupId}),
  online:{
   session:settings,
   memberEmployees:async()=>(await settings()).employees,
   companyDevices:async()=>({devices:(await settings()).devices}),
   membersList:(project?:string)=>call('GET','/api/members?company=1',undefined,project||projectId),
   memberSaveWithWorks:({projectId:project,...body}:any)=>call('POST','/api/members',body,project||projectId),
   memberSave:({projectId:project,...body}:any)=>call('POST','/api/members',body,project||projectId),
   memberStatus:(id:string,status:string,project?:string)=>call('PUT','/api/members/'+encodeURIComponent(id)+'/status',{status},project||projectId),
   revokeCompanyDevice:(deviceId:string)=>call('POST','/api/v1/web-premium/devices/revoke',{deviceId})
  }
 };
}
export type PremiumPortal=ReturnType<typeof premiumPortal>;
