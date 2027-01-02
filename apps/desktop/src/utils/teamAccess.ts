// Optional capability supplied only by the restricted Web workspace.
type Team = {selected:number;writeEnabled:boolean;works:{id:number;permissions:Record<string,string[]>}[]}
export const teamAccess=():Team|undefined=>typeof window==='undefined'?undefined:(window as any).fluxoDre?.teamAccess
export function canAct(domain:string,action:string,work?:unknown){
  const session=teamAccess()
  if(!session)return true
  if(action!=='view'&&!session.writeEnabled)return false
  const selected=Number(work)||session.selected
  const entries=selected?session.works.filter(w=>w.id===selected):session.works
  return entries.length>0&&entries.every(w=>w.permissions[domain]?.includes(action))
}
export const moneyText=(value:unknown,work?:unknown)=>teamAccess()&&(value==null||!canAct('finance','view',work))?'Sem acesso':(Number(value||0)/100).toFixed(2).replace('.',',')
