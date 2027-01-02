export type WebAccess={workWrite?:boolean;workRead?:boolean;enabled:boolean;expiresAt:string|null};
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
type CompanyLike={webAccess?:unknown;licenseId?:unknown;principalEmail?:unknown;createdBy?:unknown}|null|undefined;
const norm=(value:unknown)=>String(value||'').trim().toLowerCase();
export const isOwnCompany=(company:CompanyLike)=>!!company&&(!company.licenseId||company.licenseId==='owner');
/** Licença encontrada pelo vínculo da empresa; cadastros antigos não gravavam o caminho inverso. */
export function companyWebAccess(company:CompanyLike,license:(LicenseLike&{id?:unknown})|null|undefined,companyId:string,now=Date.now()):boolean{
  // Empresa do próprio dono não tem licença comercial: a liberação fica gravada nela, só pelo painel.
  if(isOwnCompany(company))return effectiveWebAccess({status:'active',companyId,webAccess:company!.webAccess},companyId,now);
  if(!company||!license||!license.id||String(company.licenseId||'')!==String(license.id))return false;
  return effectiveWebAccess({...license,companyId:license.companyId||companyId},companyId,now);
}
/** Administrador principal. Empresas criadas pela ativação antiga não têm o e-mail gravado: vale quem a criou ou o e-mail da licença. */
export function isCompanyPrincipal(company:CompanyLike,license:{email?:unknown}|null|undefined,user:{userId:string;email?:string}):boolean{
  const email=norm(user.email);
  if(!company||!email)return false;
  if(norm(company.principalEmail))return norm(company.principalEmail)===email;
  return (!!company.createdBy&&String(company.createdBy)===user.userId)||(!!norm(license?.email)&&norm(license?.email)===email);
}
/** Administrador da empresa inteira: ativo como Admin em todas as obras. A web mostra a empresa toda, então Admin de uma obra só não basta. */
export function isCompanyWideAdmin(projectIds:string[],members:Array<{projectId:string;companyId:string;role?:string;status?:string;userId?:string}>,companyId:string,userId:string):boolean{
  if(!companyId||!userId||!projectIds.length)return false;
  const active=new Set(members.filter(m=>m.companyId===companyId&&m.role==='admin'&&m.status!=='revoked'&&(!m.userId||m.userId===userId)).map(m=>m.projectId));
  return projectIds.every(id=>active.has(id));
}
export function effectiveWebAccess(license:LicenseLike|null|undefined,companyId:string,now=Date.now()):boolean{
  if(!companyId||!license||license.companyId!==companyId||license.status!=='active')return false;
  if(license.expiresAt!==undefined&&license.expiresAt!==null&&license.expiresAt!==''){
    if(typeof license.expiresAt!=='string'||!(Date.parse(license.expiresAt)>now))return false;
  }
  const access=record(license.webAccess);
  return access.enabled===true&&(access.expiresAt===null||(typeof access.expiresAt==='string'&&Date.parse(access.expiresAt)>now));
}
