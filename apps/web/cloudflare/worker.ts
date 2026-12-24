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
    const productShortcut = handleProductShortcutRedirect(request);
    if (productShortcut) return productShortcut;
    // Only approved public SEO HTML routes are handled; body and static assets stay unchanged.
    const liveSeo = await handlePublicMarketingSeo(request,env);
    if(liveSeo)return liveSeo;
    const devkitRedirect = handleDevkitLegacyRedirect(request);
    if (devkitRedirect) return devkitRedirect;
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
