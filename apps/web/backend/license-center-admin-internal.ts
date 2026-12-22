import { ManagedAdminError, createManagedCompany, managedCompanyInventory, setManagedDeviceStatus, updateManagedCompany, updateManagedWebAccess } from './owner-company-service';
import { getManualDeboraLicense, grantManualDeboraLicense, resolveProductAccess, revokeManualDeboraLicense } from './product-license-service';
import { classifyLegacyManualSale, grantManualDeboraLicenseWithSale } from './manual-license-sales';
import { deboraPartnerAdminRequest } from './debora-partner-admin';
import { type RuntimeEnv } from '../cloudflare/sdk';

type ServiceBinding={fetch(input:RequestInfo|URL,init?:RequestInit):Promise<Response>};
type Env=RuntimeEnv&{
  LICENSE_CENTER_READ_SECRET?:string;
  LICENSE_CENTER_WRITE_SECRET?:string;
  LICENSE_CENTER_WRITE_ENABLED?:string|boolean;
  DEBORA_OBSERVABILITY?:ServiceBinding;
  DEBORA_OBSERVABILITY_SECRET?:string;
  DEBORA_PARTNER_ADMIN_SECRET?:string;
};

type AdminDependencies={
  managedCompanyInventory:typeof managedCompanyInventory;
  createManagedCompany:typeof createManagedCompany;
  updateManagedCompany:typeof updateManagedCompany;
  updateManagedWebAccess:typeof updateManagedWebAccess;
  setManagedDeviceStatus:typeof setManagedDeviceStatus;
  getManualDeboraLicense:typeof getManualDeboraLicense;
  grantManualDeboraLicense:typeof grantManualDeboraLicense;
  grantManualDeboraLicenseWithSale:typeof grantManualDeboraLicenseWithSale;
  resolveProductAccess:typeof resolveProductAccess;
  revokeManualDeboraLicense:typeof revokeManualDeboraLicense;
  classifyLegacyManualSale:typeof classifyLegacyManualSale;
  deboraPartnerAdminRequest:typeof deboraPartnerAdminRequest;
};
const defaultDependencies:AdminDependencies={managedCompanyInventory,createManagedCompany,updateManagedCompany,updateManagedWebAccess,setManagedDeviceStatus,getManualDeboraLicense,grantManualDeboraLicense,grantManualDeboraLicenseWithSale,resolveProductAccess,revokeManualDeboraLicense,classifyLegacyManualSale,deboraPartnerAdminRequest};

const json=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
const qaHeader='x-artisys-qa-run';
const writeHeader='x-artisys-license-center-write-secret';
const qaRunPattern=/^[A-Za-z0-9._-]{3,80}$/;

async function digest(value:string){return new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))}
async function sameSecret(a:string,b:string){if(!a||!b)return false;const[x,y]=await Promise.all([digest(a),digest(b)]);if(x.length!==y.length)return false;let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0}
function enabled(value:unknown){return value===true||String(value||'').trim().toLowerCase()==='true'}
function qaRun(request:Request){return String(request.headers.get(qaHeader)||'').trim()}
function expectedQaEmail(run:string){return `qa-license-${run}@example.test`.toLowerCase()}
function expectedObraName(run:string){return `ARTISYS QA E2E ${run}`}
function cleanEmail(value:unknown){return String(value||'').trim().toLowerCase()}
function validRun(run:string){return qaRunPattern.test(run)}
async function body(request:Request){return await request.json().catch(()=>({})) as Record<string,unknown>}

async function requireWriteAccess(request:Request,env:Env){
  if(!enabled(env.LICENSE_CENTER_WRITE_ENABLED))return json(503,{error:'write_disabled'});
  if(!await sameSecret(request.headers.get(writeHeader)||'',String(env.LICENSE_CENTER_WRITE_SECRET||'')))return json(401,{error:'unauthorized'});
  return null;
}

function qaCreationAllowed(run:string,input:Record<string,unknown>){
  if(!run)return true;
  if(!validRun(run))return false;
  const email=cleanEmail(input.adminEmail);
  const name=String(input.name||'').trim();
  return email===expectedQaEmail(run)&&name===expectedObraName(run);
}

async function requireObraQaTarget(run:string,companyId:string,deps:AdminDependencies){
  if(!run)return true;
  if(!validRun(run))return false;
  const company=(await deps.managedCompanyInventory()).companies.find(item=>item.id===companyId);
  return !!company&&String(company.name||'')===expectedObraName(run)&&cleanEmail(company.adminEmail)===expectedQaEmail(run);
}

async function requireDeviceQaTarget(run:string,deviceId:string,deps:AdminDependencies){
  if(!run)return true;
  if(!validRun(run))return false;
  const company=(await deps.managedCompanyInventory()).companies.find(item=>Array.isArray(item.devices)&&item.devices.some((device:any)=>device.id===deviceId));
  return !!company&&String(company.name||'')===expectedObraName(run)&&cleanEmail(company.adminEmail)===expectedQaEmail(run);
}

async function deboraAction(env:Env,input:Record<string,unknown>,run:string,deps:AdminDependencies){
  const action=String(input.action||'grant'),email=cleanEmail(input.email);
  if(run&&(!validRun(run)||email!==expectedQaEmail(run)))return json(403,{error:'qa_scope_violation'});
  if(!/^\S+@\S+\.\S+$/.test(email))return json(400,{error:'invalid_email',message:'Informe um e-mail válido.'});
  if(!['grant','status','revoke'].includes(action))return json(400,{error:'invalid_action',message:'Ação de licença inválida.'});
  const actor='general-panel-artisys';
  if(action==='grant'){
    if(input.sale&&typeof input.sale==='object'&&!Array.isArray(input.sale)){
      const activated=await deps.grantManualDeboraLicenseWithSale(env.DB,email,input.sale,actor);
      return json(200,{state:'active',activation:'cloudflare_d1',grant:activated.grant,sale:activated.sale});
    }
    return json(200,{state:'active',activation:'cloudflare_d1',grant:await deps.grantManualDeboraLicense(env.DB,email,actor)});
  }
  if(action==='revoke'){
    const grant=await deps.revokeManualDeboraLicense(env.DB,email,actor);
    return grant?json(200,{state:'revoked',activation:'cloudflare_d1',grant}):json(404,{error:'not_found',message:'Não existe licença manual para este e-mail.'});
  }
  const grant=await deps.getManualDeboraLicense(env.DB,email),access=await deps.resolveProductAccess(env.DB,'debora-lactacao',email);
  return json(200,{state:grant?.status||(!access.commercial?'none':access.planCode),activation:'cloudflare_d1',grant,access});
}

function manualSaleError(cause:unknown){
  const message=cause instanceof Error?cause.message:'';
  if(message==='manual_license_not_found')return json(404,{error:'not_found',message:'Não existe licença manual para este e-mail.'});
  if(message==='duplicate_legacy_classification')return json(409,{error:'duplicate_legacy_classification',message:'Esta referência já foi classificada para a licença.'});
  if(message==='invalid_email')return json(400,{error:'invalid_email',message:'Informe um e-mail válido.'});
  if(/Informe|referência/i.test(message))return json(400,{error:'invalid_sale',message});
  return null;
}

function upstreamError(cause:unknown){
  if(cause instanceof ManagedAdminError)return json(cause.status,{error:'managed_admin_error',message:cause.message});
  if((cause as any)?.status&&String((cause as any)?.code||'').startsWith('debora_'))return json(Number((cause as any).status),{error:(cause as any).code,message:(cause as Error).message});
  return manualSaleError(cause)||json(500,{error:'license_center_write_failed',message:cause instanceof Error?cause.message:'Falha administrativa.'});
}

export async function handleLicenseCenterAdminInternal(request:Request,env:Env,deps:AdminDependencies=defaultDependencies):Promise<Response|null>{
  const url=new URL(request.url),path=url.pathname;
  if(!path.startsWith('/api/internal/license-center/')||path==='/api/internal/license-center/snapshot')return null;
  const gate=await requireWriteAccess(request,env);if(gate)return gate;
  const run=qaRun(request),input=await body(request),actor={userId:'general-panel',email:'general-panel@artisys.internal'};
  try{
    if(path==='/api/internal/license-center/obra/companies'){
      if(request.method!=='POST')return json(405,{error:'method_not_allowed'});
      if(!qaCreationAllowed(run,input))return json(403,{error:'qa_scope_violation'});
      return json(201,await deps.createManagedCompany(input,actor));
    }
    let match=path.match(/^\/api\/internal\/license-center\/obra\/companies\/([^/]+)$/);
    if(match){
      if(request.method!=='PUT')return json(405,{error:'method_not_allowed'});
      const id=decodeURIComponent(match[1]);if(!await requireObraQaTarget(run,id,deps))return json(403,{error:'qa_scope_violation'});
      if(Object.prototype.hasOwnProperty.call(input,'webAccess')){
        if(Object.keys(input).length!==1)return json(400,{error:'web_access_must_be_separate'});
        return json(200,await deps.updateManagedWebAccess(id,input.webAccess,actor));
      }
      return json(200,await deps.updateManagedCompany(id,input,actor));
    }
    match=path.match(/^\/api\/internal\/license-center\/obra\/devices\/([^/]+)$/);
    if(match){
      if(request.method!=='PUT')return json(405,{error:'method_not_allowed'});
      const id=decodeURIComponent(match[1]);if(!await requireDeviceQaTarget(run,id,deps))return json(403,{error:'qa_scope_violation'});
      return json(200,await deps.setManagedDeviceStatus(id,input.status));
    }
    if(path==='/api/internal/license-center/debora/license'){
      if(request.method!=='POST')return json(405,{error:'method_not_allowed'});
      return deboraAction(env,input,run,deps);
    }
    if(path==='/api/internal/license-center/debora/manual-sales/classify'){
      if(request.method!=='POST')return json(405,{error:'method_not_allowed'});
      const email=cleanEmail(input.email);
      if(run&&(!validRun(run)||email!==expectedQaEmail(run)))return json(403,{error:'qa_scope_violation'});
      if(!/^\S+@\S+\.\S+$/.test(email))return json(400,{error:'invalid_email',message:'Informe um e-mail válido.'});
      const sale=await deps.classifyLegacyManualSale(env.DB,email,input.sale,'general-panel-artisys');
      return json(200,{sale});
    }
    if(path==='/api/internal/license-center/debora/partners'){
      if(request.method!=='POST')return json(405,{error:'method_not_allowed'});
      return json(200,await deps.deboraPartnerAdminRequest('/api/admin/partners',{method:'POST',body:JSON.stringify(input)},env));
    }
    if(path==='/api/internal/license-center/debora/partner-commission'){
      if(request.method!=='POST')return json(405,{error:'method_not_allowed'});
      return json(200,await deps.deboraPartnerAdminRequest('/api/admin/partner-commission',{method:'POST',body:JSON.stringify(input)},env));
    }
    return json(404,{error:'not_found'});
  }catch(cause){return upstreamError(cause)}
}
