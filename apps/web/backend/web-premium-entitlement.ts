export type WebAccess={enabled:boolean;expiresAt:string|null};
type LicenseLike={status?:unknown;companyId?:unknown;expiresAt?:unknown;webAccess?:unknown};
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
export function normalizeWebAccess(value:unknown,now=Date.now()):WebAccess{
  const v=record(value);
  if(typeof v.enabled!=='boolean')throw new Error('Informe a autorização Web explicitamente.');
  if(!v.enabled)return {enabled:false,expiresAt:null};
  if(v.expiresAt===null)return {enabled:true,expiresAt:null};
  if(typeof v.expiresAt!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v.expiresAt))throw new Error('Informe a validade Web (AAAA-MM-DD) ou permanente.');
  const midnight=Date.parse(v.expiresAt+'T00:00:00Z');
  if(!Number.isFinite(midnight)||new Date(midnight).toISOString().slice(0,10)!==v.expiresAt)throw new Error('Validade Web inválida.');
  // Commercial day ends at midnight BRT (UTC-03).
  const until=midnight+27*3600000;
  if(until<=now)throw new Error('A validade Web deve estar no futuro.');
  return {enabled:true,expiresAt:new Date(until).toISOString()};
}
export function effectiveWebAccess(license:LicenseLike|null|undefined,companyId:string,now=Date.now()):boolean{
  if(!companyId||!license||license.companyId!==companyId||license.status!=='active')return false;
  if(license.expiresAt!==undefined&&license.expiresAt!==null&&license.expiresAt!==''){
    if(typeof license.expiresAt!=='string'||!(Date.parse(license.expiresAt)>now))return false;
  }
  const access=record(license.webAccess);
  return access.enabled===true&&(access.expiresAt===null||(typeof access.expiresAt==='string'&&Date.parse(access.expiresAt)>now));
}
