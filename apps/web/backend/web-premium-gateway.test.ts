import { describe,it,expect,vi } from 'vitest';
import { handleLicenseCenterAdminInternal } from './license-center-admin-internal';
const url='https://obra.test/api/internal/license-center/obra/companies/company-1';
const env={DB:{},LICENSE_CENTER_WRITE_ENABLED:true,LICENSE_CENTER_WRITE_SECRET:'write'} as any;
const request=(input:unknown,secret='write')=>new Request(url,{method:'PUT',headers:{'content-type':'application/json','x-artisys-license-center-write-secret':secret},body:JSON.stringify(input)});
describe('gateway Web premium',()=>{
  it('separa autorização da alteração de licença original',async()=>{
    const updateManagedCompany=vi.fn(),updateManagedWebAccess=vi.fn(async()=>({license:{webAccess:{enabled:true,expiresAt:null}}}));
    const deps={updateManagedCompany,updateManagedWebAccess} as any;
    expect((await handleLicenseCenterAdminInternal(request({webAccess:{enabled:true,expiresAt:null}}),env,deps))?.status).toBe(200);
    expect(updateManagedWebAccess).toHaveBeenCalledWith('company-1',{enabled:true,expiresAt:null},{userId:'general-panel',email:'general-panel@artisys.internal'});
    expect(updateManagedCompany).not.toHaveBeenCalled();
    expect((await handleLicenseCenterAdminInternal(request({webAccess:{enabled:false},status:'suspended'}),env,deps))?.status).toBe(400);
    expect((await handleLicenseCenterAdminInternal(request({webAccess:{enabled:false}},'wrong'),env,deps))?.status).toBe(401);
    expect(updateManagedWebAccess).toHaveBeenCalledTimes(1);
  });
});
