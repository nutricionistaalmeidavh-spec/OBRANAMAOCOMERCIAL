import { error, json, type RouterRoutes } from '../cloudflare/sdk';
import { createDeboraLicenseAdminRoutes } from './debora-license-admin';
import { createDeboraObservabilityAdminRoutes } from './debora-observability-admin';
import { createDeboraPartnerAdminRoutes } from './debora-partner-admin';
import { ManagedAdminError, companyViews, createManagedCompany, managedCompanyInventory, updateManagedCompany, updateManagedWebAccess } from './owner-company-service';

export { companyViews } from './owner-company-service';

async function respond(work:()=>Promise<unknown>,status=200){
  try{return json(await work(),status)}catch(cause){
    if(cause instanceof ManagedAdminError)return error(cause.message,cause.status);
    throw cause;
  }
}

export function createCompanyRoutes(secured:RouterRoutes[string],deboraSecured:RouterRoutes[string]=secured):RouterRoutes{return{
 ...createDeboraLicenseAdminRoutes(deboraSecured,secured),
 ...createDeboraObservabilityAdminRoutes(deboraSecured),
 ...createDeboraPartnerAdminRoutes(deboraSecured),
 'GET /api/owner/companies':[...secured,async()=>json(await managedCompanyInventory())],
 'GET /api/owner/companies/:id':[...secured,async(ctx)=>{const inventory=await managedCompanyInventory(),company=[...inventory.companies,...inventory.ownCompanies].find(item=>item.id===ctx.params.id);return company?json({company}):error('Empresa não encontrada.',404)}],
 'POST /api/owner/companies':[...secured,async(ctx)=>respond(()=>createManagedCompany((ctx.body||{}) as Record<string,unknown>,{userId:ctx.user!.userId,email:ctx.user!.email}),201)],
 // Mutação separada: ligar ou desligar a web não altera plano, módulos nem validade do Desktop.
 'PUT /api/owner/companies/:id/web-access':[...secured,async(ctx)=>respond(()=>updateManagedWebAccess(ctx.params.id,ctx.body,{userId:ctx.user!.userId,email:ctx.user!.email}))],
 'PUT /api/owner/companies/:id':[...secured,async(ctx)=>respond(()=>updateManagedCompany(ctx.params.id,(ctx.body||{}) as Record<string,unknown>,{userId:ctx.user!.userId,email:ctx.user!.email}))]
};}
