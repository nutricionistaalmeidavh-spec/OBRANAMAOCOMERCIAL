import { durableSqlitePort, initializeTenant } from '../../../packages/domain-core/sqlite-port.mjs';
import { initializeOperationalSchema } from './premium-operational-schema.mjs';
type State={storage:Parameters<typeof durableSqlitePort>[0]};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
/** Internal-only namespace. Only the authenticated Worker may obtain a stub. */
export class PremiumTenant {
  private state:State;
  constructor(state:State){this.state=state}
  async fetch(request:Request){
    if(request.method!=='POST'||new URL(request.url).pathname!=='/initialize')return json({error:'not_found'},404);
    const body=await request.json().catch(()=>null) as {companyId?:unknown}|null;
    if(typeof body?.companyId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(body.companyId))return json({error:'invalid_company'},400);
    try{const port=durableSqlitePort(this.state.storage);const tenant=initializeTenant(port,body.companyId);const operational=initializeOperationalSchema(port);return json({provisioned:true,...tenant,operational})}
    catch{return json({error:'tenant_initialization_failed'},409)}
  }
}
type Namespace={idFromName(name:string):unknown;get(id:unknown):{fetch(request:Request):Promise<Response>}};
export async function provisionPremiumTenant(env:{WEB_PREMIUM_PILOT_ENABLED?:unknown;PREMIUM_TENANTS?:Namespace},companyId:string){
  // No implicit activation or provisioning, even if a license has been granted.
  if(env.WEB_PREMIUM_PILOT_ENABLED!=='true'||!env.PREMIUM_TENANTS)return json({error:'premium_pilot_disabled'},503);
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(companyId))return json({error:'invalid_company'},400);
  const stub=env.PREMIUM_TENANTS.get(env.PREMIUM_TENANTS.idFromName('company:'+companyId));
  return stub.fetch(new Request('https://premium.internal/initialize',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({companyId})}));
}
