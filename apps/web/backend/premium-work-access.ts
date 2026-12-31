// The Worker resolves license, channels, module caps and role defaults before grouping.
type Grant={companyId:string;projectId:string;userId?:string;email?:string;status?:string;role:string;modules:string[];effectivePermissions:Record<string,string[]>};
type Link={projectId:string;workId:number;active:boolean};
type Actor={userId:string;email?:string;companyId:string;principal:boolean;companyAdmin:boolean};
export function companyWorkScope(actor:Pick<Actor,'principal'|'companyAdmin'>){
  return actor.principal===true||actor.companyAdmin===true?{mode:'company' as const}:null;
}

// B1 only dispatches companyWorkScope. Both identity fields come from authenticated server data.
export function workGroups(actor:Actor,grants:Grant[],links:Link[]){
  const email=actor.email?.trim().toLowerCase();
  if(!actor.userId||!actor.companyId)return [];
  const byProject=new Map<string,number>(),byWork=new Map<number,string>();
  const conflicts=new Set<string>();
  for(const link of links){
    if(link?.active!==true||!link.projectId||!Number.isSafeInteger(link.workId)||link.workId<=0)continue;
    const other=byWork.get(link.workId);
    if(other){conflicts.add(other);conflicts.add(link.projectId)}
    if(byProject.has(link.projectId))conflicts.add(link.projectId);
    byProject.set(link.projectId,link.workId);
    byWork.set(link.workId,link.projectId);
  }
  const eligible=new Map<string,Grant>();
  for(const grant of grants){
    if(!grant||grant.companyId!==actor.companyId||grant.status==='revoked')continue;
    if(grant.userId?grant.userId!==actor.userId:!email||grant.email?.trim().toLowerCase()!==email)continue;
    if(!Array.isArray(grant.modules)||!grant.modules.length||!['admin','foreman','employee'].includes(grant.role))continue;
    const matrix=grant.effectivePermissions;
    if(!matrix||typeof matrix!=='object'||Array.isArray(matrix)||!Object.values(matrix).some(actions=>actions?.length)||!Object.values(matrix).every(Array.isArray))continue;
    if(eligible.has(grant.projectId))conflicts.add(grant.projectId);
    eligible.set(grant.projectId,grant);
  }
  const groups=new Map<string,{role:string;permissions:Grant['effectivePermissions'];workScope:{mode:'works';workIds:number[]}}>();
  for(const [projectId,grant] of eligible){
    const id=byProject.get(projectId);
    if(!id||conflicts.has(projectId))continue;
    const permissions=grant.effectivePermissions;
    const key=JSON.stringify([grant.role,grant.modules,permissions]);
    const group=groups.get(key)??{role:grant.role,permissions,workScope:{mode:'works' as const,workIds:[] as number[]}};
    group.workScope.workIds.push(id);groups.set(key,group);
  }
  return [...groups.values()];
}
