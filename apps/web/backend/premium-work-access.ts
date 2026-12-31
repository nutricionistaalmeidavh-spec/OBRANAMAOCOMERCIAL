// Inputs are server-resolved grants and tenant links, never transport fields.
type Grant={companyId:string;projectId:string;userId?:string;status?:string;role:string;modules:string[];permissions:unknown};
type Link={projectId:string;workId:number;active:boolean};
type Actor={userId:string;companyId:string;principal:boolean;companyAdmin:boolean};
export function companyWorkScope(actor:Pick<Actor,'principal'|'companyAdmin'>){
  return actor.principal===true||actor.companyAdmin===true?{mode:'company' as const}:null;
}

// Prepared for scoped reads. Never combine different roles or permission matrices.
// B1 only dispatches companyWorkScope; a restricted group cannot enter the DO.
export function workGroups(actor:Actor,grants:Grant[],links:Link[]){
  const byProject=new Map<string,number>(),seen=new Set<number>();
  for(const link of links){
    if(link.active!==true)continue;
    if(!Number.isSafeInteger(link.workId)||link.workId<=0||seen.has(link.workId)||byProject.has(link.projectId))return [];
    byProject.set(link.projectId,link.workId);seen.add(link.workId);
  }
  const groups=new Map<string,{role:string;permissions:unknown;workScope:{mode:'works';workIds:number[]}}>();
  const assigned=new Set<number>();
  for(const grant of grants){
    if(!actor.userId||!actor.companyId||grant.userId!==actor.userId||grant.companyId!==actor.companyId||grant.status!=='active')continue;
    const id=byProject.get(grant.projectId);
    if(!id)continue;
    if(assigned.has(id)||!grant.permissions||!grant.modules.length||!['admin','foreman','employee'].includes(grant.role))return [];
    assigned.add(id);
    const key=JSON.stringify([grant.role,grant.modules,grant.permissions]);
    const group=groups.get(key)??{role:grant.role,permissions:grant.permissions,workScope:{mode:'works' as const,workIds:[] as number[]}};
    group.workScope.workIds.push(id);groups.set(key,group);
  }
  return [...groups.values()];
}
