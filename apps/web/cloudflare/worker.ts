export { PremiumTenant } from './premium-tenant';
import { retiredUniversityResponse } from './university-availability';
import { handler } from '../backend/index';
import { drainLicenseDeliveries } from '../backend/license-delivery';
import { handleAsaasWebhook } from '../backend/asaas-webhook';
import { ensureBillingSchema } from '../backend/billing-schema-runtime';
import { handleCorporatePasswordAuth } from '../backend/corporate-password-auth';
import { handlePasskeyAuth } from '../backend/passkey-auth';
import { handleProductLicenseInternal } from '../backend/product-license-internal';
import { handleLicenseCenterReadonlyInternal } from '../backend/license-center-readonly-internal';
import { handleLicenseCenterAdminInternal } from '../backend/license-center-admin-internal';
import { handleAdminGovernanceRequest } from '../backend/admin-governance-http';
import { handlePublicDownload } from './public-downloads';
import { handlePublicDiagnostic, reconcilePendingDiagnosticLeads } from './public-diagnostic';
import { handleCampoSinal, handleOwnerCampo } from './campo-instalacoes';
import { handleOwnerLeadsRequest } from './owner-leads';
import { handlePublicLinksEvent, handleOwnerLinksAnalytics } from './links-analytics';
import { handlePublicMarketingEvent, handleOwnerMarketingAnalytics } from './marketing-analytics';
import { handleOwnerMarketingSeo, handlePublicMarketingSeo } from './marketing-seo';
import { handleDevkitLegacyRedirect } from './devkit-canonical-redirect';
import { handleProductShortcutRedirect } from './product-shortcut-redirect';
import { router } from './sdk';

const RESERVED_LICENSE_ID='11e1a89038929aa010bb22c601502da1';
const RESERVED_EMAIL_HEX='65766572746f6e2e656e6740686f746d61696c2e636f6d';
const RESERVED_INDEX_ID='06223016d70e5571ce5b85d2b7b28f57';
let reservedLicenseReady:Promise<void>|null=null;

function fromHex(value:string){let out='';for(let i=0;i<value.length;i+=2)out+=String.fromCharCode(parseInt(value.slice(i,i+2),16));return out}
function hashKey(value:string){let h=2166136261;for(let i=0;i<value.length;i++){h^=value.charCodeAt(i);h=Math.imul(h,16777619)}return(h>>>0).toString(16)}
function safeKey(value:string){return value.replace(/[^a-zA-Z0-9_-]/g,'_')}

export async function provisionReservedLifetimeLicense(env:any){
  const email=fromHex(RESERVED_EMAIL_HEX).trim().toLowerCase();
  const collection=`license_email_${safeKey(email.slice(0,28))}_${hashKey(email)}`;
  const stamp=new Date().toISOString();
  const existing=await env.DB.prepare("SELECT record_json FROM kv_records WHERE collection='licenses' AND id=?").bind(RESERVED_LICENSE_ID).first() as {record_json?:string}|null;
  // Bootstrap only: never reactivate, unclaim or replace an administrator-edited license.
  if(!existing){
    const record={email,code:'RESERVED',modules:['finance','rh','contracts','rdo','obra360','dre','procurement','measurements','documents','universidade','ai'],channels:['desktop','mobile'],status:'active',note:'Acesso comercial vitalício reservado; tenant criado no primeiro acesso autenticado.',plan:'lifetime-manual',maxUsers:10,maxProjects:5,maxDevices:2,version:1,createdAt:stamp,updatedAt:stamp};
    await env.DB.prepare(`INSERT INTO kv_records(collection,id,record_json,created_at,updated_at) VALUES('licenses',?,?,?,?) ON CONFLICT(collection,id) DO NOTHING`).bind(RESERVED_LICENSE_ID,JSON.stringify(record),stamp,stamp).run();
  }
  await env.DB.prepare(`INSERT INTO kv_records(collection,id,record_json,created_at,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(collection,id) DO NOTHING`).bind(collection,RESERVED_INDEX_ID,JSON.stringify({licenseId:RESERVED_LICENSE_ID}),stamp,stamp).run();
}

function ensureReservedLifetimeLicense(env:any){
  if(!reservedLicenseReady)reservedLicenseReady=provisionReservedLifetimeLicense(env).catch(error=>{reservedLicenseReady=null;throw error});
  return reservedLicenseReady;
}

export async function licenseCenterAdminWithRuntime(request:Request,env:any){
  const url=new URL(request.url);
  if(request.method==='GET'||!url.pathname.startsWith('/api/internal/license-center/')||url.pathname==='/api/internal/license-center/snapshot')return null;
  const bridgeRequest=request.clone();
  const bridge=router({
    [`${request.method} ${url.pathname}`]: [async ctx=>{
      const response=await handleLicenseCenterAdminInternal(request,ctx.env as any);
      return response||new Response(JSON.stringify({error:'not_found'}),{status:404,headers:{'content-type':'application/json; charset=utf-8'}});
    }]
  });
  return bridge.fetch(bridgeRequest,env);
}

export default {
  async scheduled(_controller: unknown, env: any, ctx?: { waitUntil(promise: Promise<unknown>): void }) {
    const task=Promise.all([
      reconcilePendingDiagnosticLeads(env).catch(() => { console.warn('[diagnostic] Recovery job failed'); }),
      drainLicenseDeliveries(env).catch(() => { console.warn('[license-email] Delivery recovery job failed'); })
    ]);
    if (ctx?.waitUntil) ctx.waitUntil(task);
    else await task;
  },
  async fetch(request: Request, env: any, ctx?: { waitUntil(promise: Promise<unknown>): void }) {
    const universityRetired=retiredUniversityResponse(request);
    if(universityRetired)return universityRetired;
    // DevKitTools was retired: block all legacy URLs before SEO, static assets and application handlers.
    const retiredPath = new URL(request.url).pathname;
    if (/^\/(?:devkits|devkitools)(?:\/|$)/i.test(retiredPath)) {
      return new Response('Conteúdo desativado.', {status:410, headers:{
        'content-type':'text/plain; charset=utf-8',
        'cache-control':'no-store',
        'x-robots-tag':'noindex, nofollow, noarchive'
      }});
    }
    // Only approved public SEO HTML routes are handled; body and static assets stay unchanged.
    const liveSeo = await handlePublicMarketingSeo(request,env);
    if(liveSeo)return liveSeo;
    const devkitRedirect = handleDevkitLegacyRedirect(request);
    if (devkitRedirect) return devkitRedirect;
    const productShortcut = handleProductShortcutRedirect(request);
    if (productShortcut) return productShortcut;
    const publicDownload=await handlePublicDownload(request);
    if(publicDownload)return publicDownload;
    const diagnostic = await handlePublicDiagnostic(request,env,ctx);
    if(diagnostic)return diagnostic;
    // Owner-only CRM view: reuse the Central's existing verified session/role gate.
    const ownerLeads=await handleOwnerLeadsRequest(request,env,()=>{
      const check=new URL('/api/central/access',request.url);
      return handler.fetch(new Request(check.toString(),{method:'GET',headers:request.headers}),env);
    });
    if(ownerLeads)return ownerLeads;
    const campoSinal=await handleCampoSinal(request,env);
    if(campoSinal)return campoSinal;
    const ownerCampo=await handleOwnerCampo(request,env,()=>{
      const check=new URL('/api/central/access',request.url);
      return handler.fetch(new Request(check.toString(),{method:'GET',headers:request.headers}),env);
    });
    if(ownerCampo)return ownerCampo;
    const linkEvent=await handlePublicLinksEvent(request,env);
    if(linkEvent)return linkEvent;
    const linksAnalytics=await handleOwnerLinksAnalytics(request,env,()=>{
      const check=new URL('/api/central/access',request.url);
      return handler.fetch(new Request(check.toString(),{method:'GET',headers:request.headers}),env);
    });
    if(linksAnalytics)return linksAnalytics;
    const marketingEvent=await handlePublicMarketingEvent(request,env);
    if(marketingEvent)return marketingEvent;
    const marketingAnalytics=await handleOwnerMarketingAnalytics(request,env,()=>{
      const check=new URL('/api/central/access',request.url);
      return handler.fetch(new Request(check.toString(),{method:'GET',headers:request.headers}),env);
    });
    if(marketingAnalytics)return marketingAnalytics;
    const marketingSeo=await handleOwnerMarketingSeo(request,env,()=>{
      const check=new URL('/api/central/access',request.url);
      return handler.fetch(new Request(check.toString(),{method:'GET',headers:request.headers}),env);
    });
    if(marketingSeo)return marketingSeo;
    await ensureBillingSchema(env);
    await ensureReservedLifetimeLicense(env);
    const licensing=await handleProductLicenseInternal(request,env);
    if(licensing)return licensing;
    const licenseCenterAdmin=await licenseCenterAdminWithRuntime(request,env);
    if(licenseCenterAdmin)return licenseCenterAdmin;
    const licenseCenter=await handleLicenseCenterReadonlyInternal(request,env);
    if(licenseCenter)return licenseCenter;
    const passkeys=await handlePasskeyAuth(request,env);
    if(passkeys)return passkeys;
    const passwordAuth=await handleCorporatePasswordAuth(request,env);
    if(passwordAuth)return passwordAuth;
    const url = new URL(request.url);
    if (url.pathname === '/api/webhooks/asaas') {
      return handleAsaasWebhook(request, env);
    }
    const governance=await handleAdminGovernanceRequest(request,env,()=>{
      const bootstrapUrl=new URL(request.url);bootstrapUrl.pathname='/api/bootstrap';bootstrapUrl.search='';
      return handler.fetch(new Request(bootstrapUrl,{method:'GET',headers:request.headers}),env);
    });
    if(governance)return governance;
    return handler.fetch(request, env);
  }
};
