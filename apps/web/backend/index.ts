import {companyWorkScope,workGroups} from './premium-work-access';
import { webPremiumCapability } from '../../../packages/contracts/src/web-premium';
import { companyWebAccess, isCompanyPrincipal, isCompanyWideAdmin, isOwnCompany } from './web-premium-entitlement';
import { provisionPremiumTenant, premiumTenantOperation, premiumReadOperation, premiumSyncOperation } from '../cloudflare/premium-tenant';
import { createCompanyRoutes } from './owner-companies';
import { restrictForemanSnapshot } from './field-snapshot-rules';
import { touchDesktopPresence, desktopSeenAt } from './desktop-presence';
import { pendingFieldRdos, confirmFieldRdo, fieldRdoReceipts, rejectFieldRdo } from './field-rdo-delivery';
import { fieldRdoOrigin, fieldRdoOrigins, getFieldRdoCatalog, publishFieldRdoCatalog } from './field-rdo-catalog-cloud';
import { uploadFieldPhoto, readFieldPhoto, removeFieldPhoto } from './field-rdo-photos';
import { centralRoleForEmail, requireCentralAccess } from './central-access';
import { validateDesktopChange } from '../../../packages/contracts/src/desktop-sync';
import { router, json, error, requireAuth, withScopes, requireAdminEmailAllowlist, db, runtimeEnv, runtimeRequest } from '../cloudflare/sdk';
import { BRIDGE_ENTITIES, applyDesktopBridgeChange, updateMobileBridge, listConflicts, resolveConflict, publishMobileSummary, getMobileSummary, licenseLimits } from './e06e09';
import { EDUCATION_DRAFT_ROUTES, EDUCATION_PHONE_ACCESS_ROUTES, EDUCATION_ROUTES, createCentralEducationSession, syncEducationIdentityByEmail, educationParticipantBySession } from './education';
import { getPhoneAccess } from './phone-access';
import { EDUCATION_PRACTICE_ROUTES } from './education-practice';
import { PLATFORM_ACCESS_ROUTES, configurePlatformEntitlementResolver, ensurePlatformAccessForMember, refreshPlatformGrants, getPlatformAccess, getPlatformAccessById, platformAccessView, platformSystemRole } from './platform-access';
import { canUseFinanceAi } from './authorization-policy';
import { effectivePermissions, normalizePermissions, permissionsRevision, roleTemplate, webPermissions, type PermissionMatrix } from './member-permissions';
import { assertAdministrativeTransition, permissionChangeSummary, validatePermissionAdministration } from './member-permission-admin';
import { BILLING_ROUTES } from './billing-routes';
import { LicenseConflictError, createLicense as createManagedLicense, getLicense as getManagedLicense, mutateLicense as mutateManagedLicense, chosenLicenseExpiry } from './license-service';
import { enqueueLicenseDelivery, getLicenseDeliveryStatus, resendLicenseDelivery } from './license-delivery';
import { createFinanceRoutes, ingestFinanceReference, ingestSummaryFinanceReference, desktopFinanceRead, desktopFinanceWrite, desktopAiAnalyze, type FinanceAccessContext } from './finance-integrated';
import { createPlatformCoreRoutes } from './platform-core';
import { type PlatformContext } from './platform-context';
import { emitIntegrationEvent } from './integration-events';
import { writePlatformAudit } from './platform-audit';
import { assembleState, carryForwardActiveAssignments, expandPartialSnapshot, getCompany, getDay, getMeta, getProject, isRevisionCurrent, persistMeta, saveDay, saveSnapshot, type ProjectRecord as Project } from './project-state';
import { appendDesktopSyncChange, deviceByToken, getDesktopAuth, getDesktopSyncHead, indexDeviceToken, saveDesktopAuth, type DesktopAuth, type Device } from './desktop-store';
import { systemDiagnostics } from './diagnostics';
import { canReadOverview, projectOverview } from '../shared/portal-overview';
import { assertDesktopAdmission, desktopBindingForMember, getCompanyStorageTopology, setCompanyStorageTopology, type DesktopStorageBinding } from './company-storage-topology';
import { assertAdvancedServerEntitlement } from './advanced-server-entitlement';
import { createRemoteSyncOwnerService } from './remote-sync-owner';
import { handleFieldVoice, VoiceError } from './field-voice';
import { confirmPasswordEmail, grantPasswordCompany } from './password-scope';
import { activationCode } from './license-service';

type Role = 'admin' | 'foreman' | 'employee';
type Member = { companyId:string; projectId:string; email:string; userId?:string; name?:string; role:Role; employeeId?:string; projectMemberId?:string; joinCode?:string; modules?:string[]; channels?:string[]; permissions?:PermissionMatrix; desktopStorage?:DesktopStorageBinding; status?:'active'|'revoked'; revokedAt?:string; claimedAt?:string; canonicalOwner?:boolean; createdAt:string; updatedAt:string };
type AuditRecord = { action:string; actorUserId:string; actorEmail?:string; projectId:string; at:string; details?:Record<string,unknown> };type License={id?:string;email?:string;code:string;modules:string[];channels:string[];status:'active'|'revoked';expiresAt?:string;claimedBy?:string;companyId?:string;note?:string;plan?:string;maxUsers?:number;maxProjects?:number;maxDevices?:number;advancedServer?:boolean;createdAt:string;updatedAt:string};

const ROLES:Role[]=['admin','foreman','employee'];const ownerEmail=()=>String(runtimeEnv().OWNER_EMAIL||'').trim().toLowerCase();const ADMIN_EMAILS:string[]=[];const ownerCompany=()=>String(runtimeEnv().OWNER_COMPANY||'Obra na Mão');const ownerProject=()=>String(runtimeEnv().OWNER_PROJECT||'Operação Comercial');const ownerCustomer=()=>String(runtimeEnv().OWNER_CUSTOMER||'Obra na Mão');
const norm=(v:string|undefined)=>String(v||'').trim().toLowerCase();
const safeKey=(v:string)=>v.replace(/[^a-zA-Z0-9_-]/g,'_');
function hashKey(v:string){let h=2166136261;for(let i=0;i<v.length;i++){h^=v.charCodeAt(i);h=Math.imul(h,16777619)}return(h>>>0).toString(16)}
const accessTable=(email:string)=>`access_${safeKey(norm(email).slice(0,28))}_${hashKey(norm(email))}`;
const membersTable=(projectId:string)=>`members_${safeKey(projectId)}`;
const auditTable=(projectId:string)=>`audit_${safeKey(projectId)}`;
const inviteTable=(code:string)=>`invite_${safeKey(code.toUpperCase())}`;const licenseEmailTable=(email:string)=>`license_email_${safeKey(norm(email).slice(0,28))}_${hashKey(norm(email))}`;const licenseCodeTable=(code:string)=>`license_code_${safeKey(code.toUpperCase())}`;
const newJoinCode=()=>crypto.randomUUID().replace(/-/g,'').slice(0,8).toUpperCase();const newLicenseCode=()=>crypto.randomUUID().replace(/-/g,'').slice(0,12).toUpperCase();const newDeviceToken=()=>`${crypto.randomUUID().replace(/-/g,'')}${crypto.randomUUID().replace(/-/g,'')}`;const DESKTOP_TOKEN_TTL_MS=90*24*60*60*1000,LEGACY_DESKTOP_TOKEN_GRACE_MS=30*24*60*60*1000;async function secretDigest(value:string){const bytes=new TextEncoder().encode(value),hash=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(hash)).map(x=>x.toString(16).padStart(2,'0')).join('')}const MODULES=['finance','rh','contracts','rdo','obra360','dre','procurement','measurements','documents','universidade','ai'];const CHANNELS=['desktop','mobile'];
const now=()=>new Date().toISOString();
const asRecord=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const asArray=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
async function limitsForCompany(companyId:string){const company=await getCompany(companyId);if(!company||norm(String(company.name||''))===norm(ownerCompany()))return{maxUsers:999,maxProjects:999,maxDevices:999};const licenseId=String(company.licenseId||'');const lic=licenseId&&licenseId!=='owner'?await getLicense(licenseId):null;return licenseLimits(lic as unknown as Record<string,unknown>|null)}

/** O índice é um resumo curto: só vale o vínculo cujo e-mail completo confere. */
async function findAccess(email:string){const {items}=await db.list<Member>(accessTable(email),{limit:1000});return items.filter(m=>norm(m.email)===norm(email))}
type SessionUser={userId:string;email?:string;name?:string;companyScope?:string[]};
/** Vínculos que a sessão pode usar. Senha criada por convite não alcança as outras empresas do mesmo e-mail. */
async function accessOf(user:SessionUser){const items=await findAccess(norm(user.email));return user.companyScope?items.filter(m=>user.companyScope!.includes(m.companyId)):items}
async function licenseOf(user:SessionUser){const lic=await licenseByEmail(user.email||'');return lic&&user.companyScope&&lic.claimedBy!==user.userId&&!user.companyScope.includes(String(lic.companyId||''))?null:lic}
async function getLicense(id:string){const [x]=await db.get<License>('licenses',[id]);return x?{...x,id}:null}async function licenseByEmail(email:string){const {items}=await db.list<Record<string,unknown>>(licenseEmailTable(email),{limit:5});for(const ref of items){const lic=await getLicense(String(ref.licenseId||''));if(lic&&norm(lic.email)===norm(email)&&licenseUsable(lic))return lic}return null}async function licenseByCode(code:string){if(!activationCode(code))return null;const {items}=await db.list<Record<string,unknown>>(licenseCodeTable(code),{limit:5});for(const ref of items){const lic=await getLicense(String(ref.licenseId||''));if(lic&&lic.code===code)return lic}return null}function licenseUsable(lic:License){return lic.status==='active'&&(!lic.expiresAt||lic.expiresAt>=now())}async function indexLicense(id:string,lic:License){const codeTable=licenseCodeTable(lic.code),codeRefs=(await db.list<Record<string,unknown>>(codeTable,{limit:1})).items;if(codeRefs[0])await db.update(codeTable,[{id:codeRefs[0].id,record:{licenseId:id}}]);else await db.add(codeTable,[{licenseId:id}]);if(lic.email){const table=licenseEmailTable(lic.email),refs=(await db.list<Record<string,unknown>>(table,{limit:5})).items;if(!refs.some(r=>String(r.licenseId)===id))await db.add(table,[{licenseId:id}])}}function entitlements(lic:License|null){return lic?{licenseId:lic.id,modules:lic.modules,channels:lic.channels,status:lic.status,expiresAt:lic.expiresAt,advancedServer:lic.advancedServer===true}:null}const defaultModules=(role:Role)=>role==='admin'?MODULES:role==='foreman'?['obra360','rdo']:['obra360'];const defaultChannels=(role:Role)=>role==='admin'?CHANNELS:['mobile'];const intersect=(a:string[],b:string[])=>a.filter(x=>b.includes(x));async function companyEntitlements(companyId:string){const company=await getCompany(companyId);if(!company)return null;if(norm(String(company.name||''))===norm(ownerCompany()))return{licenseId:'owner',modules:MODULES,channels:CHANNELS,status:'active',expiresAt:undefined,advancedServer:true};const licenseId=String(company.licenseId||'');const lic=licenseId&&licenseId!=='owner'?await getLicense(licenseId):null;if(lic){const usable=licenseUsable(lic);return{licenseId:lic.id,modules:usable?lic.modules:[],channels:usable?lic.channels:[],status:lic.status,expiresAt:lic.expiresAt,advancedServer:usable&&lic.advancedServer===true}}return{licenseId:licenseId||undefined,modules:asArray(company.licensedModules).map(String).filter(x=>MODULES.includes(x)),channels:asArray(company.licensedChannels).map(String).filter(x=>CHANNELS.includes(x)),status:'active',expiresAt:undefined,advancedServer:false}}configurePlatformEntitlementResolver(async(companyId:string)=>{const entitlement=await companyEntitlements(companyId);if(!entitlement)return null;const active=entitlement.status==='active'&&(!entitlement.expiresAt||entitlement.expiresAt>=now())&&entitlement.modules.length>0;return{active,modules:entitlement.modules}});async function memberEntitlements(member:Member){if(member.status==='revoked')return{licenseId:undefined,modules:[],channels:[],status:'revoked',expiresAt:undefined};const company=await companyEntitlements(member.companyId);if(!company)return{licenseId:undefined,modules:[],channels:[],status:'revoked',expiresAt:undefined};const memberModules=member.modules?.length?member.modules:defaultModules(member.role),memberChannels=member.channels?.length?member.channels:defaultChannels(member.role);const modules=intersect(company.modules,memberModules),channels=intersect(company.channels,memberChannels);return{...company,modules,channels}}async function deviceContext(token:string){
  const found=await deviceByToken(token);if(!found||found.status!=='active')return null;
  let device=found;
  if(device.tokenExpiresAt&&device.tokenExpiresAt<now())return null;
  if(!device.tokenExpiresAt){device={...device,tokenExpiresAt:new Date(Date.now()+LEGACY_DESKTOP_TOKEN_GRACE_MS).toISOString(),updatedAt:now()};await db.update('devices',[{id:device.id,record:device as unknown as Record<string,unknown>}])}
  const platform=await getPlatformAccess(device.email);if(platform&&platform.status!=='active')return null;
  let access:{licenseId?:string;modules:string[];channels:string[];status:string;expiresAt?:string;advancedServer?:boolean}|null=null;let member:Member|undefined;
  if(device.companyId&&device.projectId){
    const project=await getProject(device.projectId);if(!project||project.companyId!==device.companyId)return null;
    member=(await findAccess(device.email)).find(m=>m.projectId===device.projectId&&m.companyId===device.companyId);
    if(!member||(member.userId&&member.userId!==device.userId))return null;
    if(platform&&platform.platformRole!=='superadmin'&&(!(platform.companyIds||[]).includes(device.companyId)||!(platform.projectIds||[]).includes(device.projectId)))return null;
    access=await memberEntitlements(member);
  }
  if(!access&&device.companyId)access=await companyEntitlements(device.companyId);
  if(!access&&device.licenseId){const lic=await getLicense(device.licenseId);access=lic&&licenseUsable(lic)?{licenseId:lic.id,modules:lic.modules,channels:lic.channels,status:lic.status,expiresAt:lic.expiresAt,advancedServer:lic.advancedServer===true}:null}
  if(!access||!access.channels.includes('desktop'))return null;
  const stamp=now();device={...device,lastSeenAt:stamp,updatedAt:stamp};await db.update('devices',[{id:device.id,record:device as unknown as Record<string,unknown>}]);
  return{device,member,access}
}
// Multiobra: a linked Desktop belongs to a company; each data call may target any
// project of that company the device user is a member of. Without projectId the
// device's primary project is used, so 2.1.16 clients keep working unchanged.
type DeviceSession=NonNullable<Awaited<ReturnType<typeof deviceContext>>>;
async function deviceProjectGrants(session:DeviceSession){
  const platform=await getPlatformAccess(session.device.email);
  const grants=(await findAccess(session.device.email)).filter(member=>member.companyId===session.device.companyId&&member.status!=='revoked'&&(!member.userId||!session.device.userId||member.userId===session.device.userId));
  const out:Array<{member:Member;access:Awaited<ReturnType<typeof memberEntitlements>>;project:Project&{id:string}}>=[];
  for(const member of grants){
    if(platform&&platform.platformRole!=='superadmin'&&(!(platform.companyIds||[]).includes(member.companyId)||!(platform.projectIds||[]).includes(member.projectId)))continue;
    const access=await memberEntitlements(member);if(!access.channels.includes('desktop'))continue;
    const project=await getProject(member.projectId);if(!project||project.companyId!==member.companyId)continue;
    out.push({member,access,project:{...(project as Project),id:member.projectId}});
  }
  return out;
}
async function projectScoped(session:DeviceSession|null,requested:unknown):Promise<DeviceSession|null>{
  if(!session)return null;
  const projectId=String(requested||'').trim();
  if(!projectId||projectId===session.device.projectId)return session;
  if(!session.device.companyId)return null;
  const grant=(await deviceProjectGrants(session)).find(item=>item.project.id===projectId);
  if(!grant)return null;
  return {...session,device:{...session.device,projectId},member:grant.member,access:{...session.access,modules:grant.access.modules,channels:grant.access.channels}};
}
async function companyProjectCount(companyId:string){
  const row=await runtimeEnv().DB.prepare("SELECT COUNT(*) AS n FROM kv_records WHERE collection='projects' AND json_extract(record_json,'$.companyId')=?").bind(companyId).first<{n:number}>();
  return Number(row?.n||0);
}
class ProjectLimitError extends Error{}
const sameWorkName=(value:unknown)=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim().toLowerCase();
/** Cria a obra online uma única vez por computador e obra local, já visível para todos os administradores. */
async function createDesktopProject(session:DeviceSession,name:string,localWorkId:number){
  const companyId=String(session.device.companyId),grants=await deviceProjectGrants(session);
  const existing=grants.find(item=>{const source=asRecord((item.project as Record<string,unknown>).workSource);return String(source.sourceDeviceId||'')===session.device.id&&Number(source.localWorkId)===localWorkId});
  if(existing)return{project:{id:existing.project.id,name:existing.project.name,localWorkId},created:false};
  const limits=await limitsForCompany(companyId),used=await companyProjectCount(companyId);
  if(used>=limits.maxProjects)throw new ProjectLimitError(`Limite de ${limits.maxProjects} obra(s) da licença atingido. Fale com o suporte para ampliar.`);
  const record={companyId,name,createdAt:now(),createdBy:session.device.userId,workSource:{sourceDeviceId:session.device.id,localWorkId}};
  const [projectId]=await db.add('projects',[record as unknown as Record<string,unknown>]);
  if(!projectId)throw new Error('Não foi possível criar a obra online.');
  const {items:team}=session.device.projectId?await db.list<Member>(membersTable(session.device.projectId),{limit:100}):{items:[] as Array<Member&{id:string}>};
  const own=team.find(m=>norm(m.email)===norm(session.device.email));
  const admins=[{email:session.device.email,modules:own?.modules,channels:own?.channels,permissions:own?.permissions,desktopStorage:own?.desktopStorage},...team.filter(m=>m.role==='admin'&&m.status!=='revoked'&&norm(m.email)!==norm(session.device.email))];
  for(const admin of admins){
    await upsertMember(projectId,companyId,{email:admin.email,role:'admin',modules:admin.modules,channels:admin.channels,permissions:admin.permissions,desktopStorage:admin.desktopStorage??null});
    await refreshPlatformGrants(admin.email);
  }
  await audit({...(session.member as Member),projectId},{userId:session.device.userId,email:session.device.email},'project_created_from_desktop',{name,localWorkId,deviceId:session.device.id});
  return{project:{id:projectId,name,localWorkId},created:true};
}
async function administeredWorks(session:DeviceSession){
  return (await deviceProjectGrants(session)).filter(({member})=>member.role==='admin').map(({project})=>({id:project.id,name:project.name,primary:project.id===session.device.projectId})).sort((a,b)=>Number(b.primary)-Number(a.primary)||a.name.localeCompare(b.name,'pt-BR'));
}
type ManagedWork={id:string;name:string;primary:boolean};
async function portalWorks(user:SessionUser,member:Member){
  const ids=await companyProjectIds(member.companyId);
  const platform=await getPlatformAccess(user.email||'');
  const grants=await accessOf(user);
  const works:ManagedWork[]=[];
  for(const id of ids){
    const grant=grants.find(m=>m.companyId===member.companyId&&m.projectId===id&&(!m.userId||m.userId===user.userId)&&m.status!=='revoked'&&m.role==='admin');
    if(!grant||platform&&platform.platformRole!=='superadmin'&&!platform.projectIds?.includes(id))continue;
    const access=await memberEntitlements(grant);
    if(!access.modules.includes('obra360')||!await webChannelAllowed(member.companyId,access.channels))continue;
    const project=await getProject(id);
    if(project?.companyId===member.companyId)works.push({id,name:project.name,primary:id===member.projectId});
  }
  return works.sort((a,b)=>Number(b.primary)-Number(a.primary)||a.name.localeCompare(b.name,'pt-BR'));
}

type MemberProfile=Pick<Member,'role'|'employeeId'|'modules'|'channels'|'permissions'|'desktopStorage'>;
type WorkChange={companyId:string;works:ManagedWork[];email:string;requested?:string[];profile?:MemberProfile;status?:'active'|'revoked';source?:string;actor?:SessionUser};
async function changeMemberWorks({companyId,works,email,requested,profile,status,source,actor}:WorkChange){
  const sql=runtimeEnv().DB,stamp=now(),changes:D1PreparedStatement[]=[];
  const guard=(query:string,...params:(string|number)[])=>{
    // D1 rolls back the batch if a membership changed after validation.
    changes.push(sql.prepare("SELECT CASE WHEN ("+query+") THEN 1 ELSE json('conflito') END").bind(...params));
  };
  const put=(collection:string,id:string,value:object)=>{
    const record={...value} as Record<string,unknown>;delete record.id;
    changes.push(sql.prepare('INSERT INTO kv_records(collection,id,record_json,created_at,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(collection,id) DO UPDATE SET record_json=excluded.record_json,updated_at=excluded.updated_at').bind(collection,id,JSON.stringify(record),stamp,stamp));
  };
  const snapshot=async(collection:string)=>{
    const rows=await sql.prepare('SELECT id,record_json FROM kv_records WHERE collection=? ORDER BY id').bind(collection).all<{id:string;record_json:string}>();
    guard('SELECT json_group_array(json_array(id,record_json))=? FROM (SELECT id,record_json FROM kv_records WHERE collection=? ORDER BY id)',JSON.stringify(rows.results.map(row=>[row.id,row.record_json])),collection);
    return rows.results.map(row=>({...JSON.parse(row.record_json),id:row.id}) as Member&{id:string});
  };
  const current=new Map<string,Member&{id:string}>(),limits=await limitsForCompany(companyId);
  if(actor){
    const grants=await snapshot(accessTable(actor.email||''));
    for(const work of works){
      if(!grants.some(g=>g.companyId===companyId&&g.projectId===work.id&&g.role==='admin'&&g.status!=='revoked'&&norm(g.email)===norm(actor.email||'')&&(!g.userId||g.userId===actor.userId)))throw Error('Obra não autorizada.');
      guard("EXISTS(SELECT 1 FROM kv_records WHERE collection='projects' AND id=? AND json_extract(record_json,'$.companyId')=?)",work.id,companyId);
    }
  }
  const groups=new Map<string,Array<Member&{id:string}>>();
  for(const work of works){
    const rows=await snapshot(membersTable(work.id));
    groups.set(work.id,rows);
    const found=rows.filter(m=>norm(m.email)===email);
    if(found.length>1||found.some(m=>m.companyId!==companyId||m.projectId!==work.id))throw Error('Vínculo inconsistente.');
    if(found[0])current.set(work.id,found[0]);
  }
  const entries=[...current.values()],active=entries.filter(m=>m.status!=='revoked');
  const base=current.get(source||'')||active[0]||entries[0];
  if(!profile&&!base)throw Error('Colaborador não encontrado nesta empresa.');
  const all=works.map(work=>work.id);
  const wanted=new Set(requested??(active.length?active.map(m=>m.projectId):[source||'']));
  // Sem seleção explícita, o celular mantém os demais vínculos sem regravá-los.
  const localEdit=profile!==undefined&&requested===undefined&&profile.role!=='admin';
  const demoting=localEdit&&current.get(source||'')?.role==='admin';
  if(localEdit)wanted.add(source||'');
  if(status==='revoked')wanted.clear();
  if(status==='active'&&base)for(const m of entries)if(m===base||base.revokedAt&&m.revokedAt===base.revokedAt)wanted.add(m.projectId);
  if([...wanted].some(id=>!groups.has(id)))throw Error('Obra não autorizada.');
  if(actor&&(profile?.role==='admin'||status==='active'&&base?.role==='admin')){
    const ids=await companyProjectIds(companyId);
    if(!ids.length||ids.some(id=>!groups.has(id)))throw Error('Somente quem administra todas as obras pode conceder este perfil.');
    guard("SELECT count(*)=? FROM kv_records WHERE collection='projects' AND json_extract(record_json,'$.companyId')=?",ids.length,companyId);
    for(const id of all)wanted.add(id);
  }
  if(!wanted.size&&status!=='revoked')throw Error('Marque ao menos uma obra. Para tirar todo o acesso, use Revogar acesso.');
  const accesses=await snapshot(accessTable(email)),identity=entries.find(m=>m.userId);
  if(demoting&&accesses.some(m=>m.companyId===companyId&&norm(m.email)===email&&m.status!=='revoked'&&m.role==='admin'&&!groups.has(m.projectId))){
    throw Error('Para mudar este perfil, é preciso administrar todas as obras em que a pessoa é Admin.');
  }
  if(identity&&entries.some(m=>m.userId&&m.userId!==identity.userId))throw Error('Os vínculos pertencem a contas diferentes.');
  const result=new Map<string,Member&{id:string}>();
  for(const [id,rows] of groups){
    const old=current.get(id),keep=wanted.has(id);
    if(localEdit&&id!==source&&!(demoting&&old?.role==='admin'&&keep))continue;
    if(!keep&&(!old||old.status==='revoked'))continue;
    if(status==='active'&&old?.status==='active')continue;
    if(actor&&keep&&profile?.role==='employee'&&old?.employeeId!==profile.employeeId&&id!==source){
      const meta=await getMeta(id);
      if(!asArray(meta?.state.employees).some(e=>String(asRecord(e).id)===profile.employeeId))throw Error('Funcionário não encontrado em uma das obras selecionadas.');
    }
    const fields=!keep?old!:profile||((status&&old)?old:base)!;
    if(old?.canonicalOwner&&(!keep||profile||!status))throw Error('O proprietário canônico não pode ser alterado.');
    if(old&&old.status!=='revoked')assertAdministrativeTransition({target:old,nextRole:keep?fields.role:'employee',activeAdminCount:rows.filter(m=>m.role==='admin'&&m.status!=='revoked').length});
    if(keep&&(!old||old.status==='revoked')&&rows.filter(m=>m.status!=='revoked').length>=limits.maxUsers)throw Error('Limite de usuários atingido nesta obra.');
    const userId=old?.userId||identity?.userId;
    const next:Member&{id:string}={
      ...old,id:old?.id||crypto.randomUUID(),companyId,projectId:id,email,userId,
      role:fields.role,employeeId:fields.employeeId,modules:fields.modules,channels:fields.channels,
      permissions:fields.permissions,desktopStorage:fields.desktopStorage,
      status:keep?'active':'revoked',revokedAt:keep?undefined:stamp,
      createdAt:old?.createdAt||stamp,updatedAt:stamp,joinCode:userId?undefined:old?.joinCode||newJoinCode()
    };
    put(membersTable(id),next.id,next);
    const refs=accesses.filter(a=>a.companyId===companyId&&a.projectId===id&&norm(a.email)===email);
    if(refs.length>1)throw Error('Acesso duplicado.');
    put(accessTable(email),refs[0]?.id||crypto.randomUUID(),{...refs[0],...next,projectMemberId:next.id});
    if(old?.joinCode||next.joinCode){
      const table=inviteTable((old?.joinCode||next.joinCode)!);
      guard("NOT EXISTS(SELECT 1 FROM kv_records WHERE collection=? AND json_extract(record_json,'$.projectMemberId') IS NOT ?)",table,next.id);
      changes.push(sql.prepare('DELETE FROM kv_records WHERE collection=?').bind(table));
      if(keep&&next.joinCode)put(table,crypto.randomUUID(),{projectId:id,companyId,projectMemberId:next.id,code:next.joinCode});
    }
    result.set(id,next);
  }
  for(const item of active.filter(m=>!wanted.has(m.projectId))){
    const patch=wanted.size?{projectId:[...wanted][0]}:{status:'revoked'};
    changes.push(sql.prepare("UPDATE kv_records SET record_json=json_patch(record_json,?),updated_at=? WHERE collection='devices' AND json_extract(record_json,'$.companyId')=? AND json_extract(record_json,'$.projectId')=? AND lower(json_extract(record_json,'$.email'))=? AND json_extract(record_json,'$.status')='active'").bind(JSON.stringify({...patch,updatedAt:stamp}),stamp,companyId,item.projectId,email));
  }
  if(!wanted.size&&!accesses.some(a=>a.status!=='revoked'&&(a.companyId!==companyId||!groups.has(a.projectId))))changes.push(sql.prepare('DELETE FROM auth_sessions WHERE lower(email)=?').bind(email));
  const platform=await getPlatformAccess(email);
  if(platform?.id&&wanted.size){
    const projectIds=[...new Set([...(platform.projectIds||[]),...wanted])],companyIds=[...new Set([...(platform.companyIds||[]),companyId])];
    changes.push(sql.prepare("UPDATE kv_records SET record_json=json_patch(record_json,?),updated_at=? WHERE collection='platform_accesses' AND id=?").bind(JSON.stringify({projectIds,companyIds,updatedAt:stamp}),stamp,platform.id));
  }
  try{await sql.batch(changes)}catch{throw Error('Não foi possível salvar os acessos. Atualize a equipe e tente novamente.')}
  return {member:result.get(source||'')||result.get([...wanted][0])||base!,projectIds:[...wanted]};
}

async function workPeople(works:ManagedWork[],access:DeviceSession['access']){
    const people=new Map<string,Record<string,unknown>&{projects:string[];links:Array<{projectId:string;id:string}>}>();
    for(const work of works){
      const {items}=await db.list<Member>(membersTable(work.id),{limit:1000});
      for(const m of items){
        const key=norm(m.email),active=m.status!=='revoked',known=people.get(key);
        const links=[...(known?.links||[]),...(active?[{projectId:work.id,id:String(m.id)}]:[])],projects=links.map(link=>link.projectId);
        people.set(key,!known||(active&&!known.projects.length)?{...memberView(m,{access}),projectId:work.id,projects,links}:{...known,projects,links});
      }
    }
    return people;
}
function memberView(m:Member&{id?:string},session:Pick<DeviceSession,'access'>){
  const modules=m.modules||defaultModules(m.role),channels=m.channels||defaultChannels(m.role);
  const effective=effectivePermissions({role:m.role,customPermissions:m.permissions,modules,channels,companyModules:session.access.modules,companyChannels:session.access.channels});
  return{id:m.id,email:m.email,name:m.name,role:m.role,employeeId:m.employeeId,userId:m.userId,joinCode:m.joinCode,status:m.status||'active',modules,channels,desktopStorage:m.desktopStorage??null,permissions:m.permissions??null,effectivePermissions:effective,permissionsRevision:permissionsRevision(effective)};
}
const SYNC_ENTITIES=['frentes_obra','tarefas_obra','rdos','rdo_equipe','rdo_equipamentos','rdo_ocorrencias','rdo_anexos','cronograma_etapas'];
async function resolveMembership(user:SessionUser){
  const email=norm(user.email);if(!email)return null;
  const items=(await accessOf(user)).filter(m=>m.status!=='revoked');
  // A project chosen on this device wins when the user really belongs to it.
  let requestedProject='';try{requestedProject=String(runtimeRequest()?.headers.get('x-obn-project')||'').trim()}catch{}
  const selected=requestedProject?items.find(m=>m.projectId===requestedProject&&(!m.userId||m.userId===user.userId)):undefined;
  const ownerPreferred=email===ownerEmail()?(items.find(m=>m.canonicalOwner&&m.userId===user.userId)||items.find(m=>m.canonicalOwner)):undefined;const current=selected||ownerPreferred||items.find(m=>m.userId===user.userId)||items[0];if(!current)return null;
  if(current.userId!==user.userId||current.name!==user.name){const firstBind=!current.userId,stamp=now(),next={...current,userId:user.userId,name:user.name||current.name,joinCode:firstBind?undefined:current.joinCode,claimedAt:firstBind?stamp:current.claimedAt,updatedAt:stamp};await db.update(accessTable(email),[{id:current.id,record:next as Record<string,unknown>}]);if(current.projectMemberId){const [pm]=await db.get<Member>(membersTable(current.projectId),[current.projectMemberId]);if(pm)await db.update(membersTable(current.projectId),[{id:current.projectMemberId,record:{...pm,userId:user.userId,name:user.name||pm.name,joinCode:firstBind?undefined:pm.joinCode,claimedAt:firstBind?stamp:pm.claimedAt,updatedAt:stamp} as Record<string,unknown>}])}if(firstBind&&current.joinCode){const invite=await db.list<Record<string,unknown>>(inviteTable(current.joinCode),{limit:1});if(invite.items[0])await db.delete(inviteTable(current.joinCode),[invite.items[0].id])}return{...next,id:current.id}}
  return current;
}
async function ensureOwnerMembership(user:{userId:string;email?:string;name?:string}){if(norm(user.email)!==ownerEmail())return null;const companies=(await db.list<Record<string,unknown>>('companies',{limit:100})).items;let companyId=companies.find(c=>norm(String(c.name||''))===norm(ownerCompany()))?.id;if(!companyId){const [created]=await db.add('companies',[{name:ownerCompany(),createdAt:now(),createdBy:user.userId}]);companyId=created||undefined}if(!companyId)throw new Error('Falha ao preparar empresa do proprietário');const projects=(await db.list<Project>('projects',{limit:100})).items;let projectId=projects.find(p=>p.companyId===companyId&&norm(p.name)===norm(ownerProject()))?.id;if(!projectId){const record:Project={companyId,name:ownerProject(),customer:ownerCustomer(),createdAt:now(),createdBy:user.userId};const [created]=await db.add('projects',[record as unknown as Record<string,unknown>]);projectId=created||undefined}if(!projectId)throw new Error('Falha ao preparar obra do proprietário');const member=await upsertMember(projectId,companyId,{email:ownerEmail(),role:'admin'}),stamp=now(),memberId=String(member.id),canonical={...member,canonicalOwner:true,userId:user.userId,name:user.name||member.name,joinCode:undefined,claimedAt:member.claimedAt||stamp,updatedAt:stamp};await db.update(membersTable(projectId),[{id:memberId,record:canonical as unknown as Record<string,unknown>}]);const accesses=await findAccess(ownerEmail()),access=accesses.find(a=>a.projectId===projectId);if(access)await db.update(accessTable(ownerEmail()),[{id:access.id,record:{...access,...canonical,projectMemberId:memberId} as unknown as Record<string,unknown>}]);const resolved=await resolveMembership(user);if(resolved)await audit(resolved,user,'owner_auto_provisioned',{companyName:ownerCompany(),projectName:ownerProject()});return resolved}
async function audit(member:Member,user:{userId:string;email?:string},action:string,details?:Record<string,unknown>){const record:AuditRecord={action,actorUserId:user.userId,actorEmail:user.email,projectId:member.projectId,at:now(),details};await db.add(auditTable(member.projectId),[record as unknown as Record<string,unknown>]);await writePlatformAudit({action,actorUserId:user.userId,actorEmail:user.email,companyId:member.companyId,projectId:member.projectId,entity:'project',entityId:member.projectId,metadata:details})}
async function requireMember(user:SessionUser,roles?:Role[],channel='mobile',module?:string){
  const member=await resolveMembership(user);if(!member)return{member:null,access:null,response:error('Acesso ainda não configurado para esta conta.',403)};
  const project=await getProject(member.projectId);if(!project||project.companyId!==member.companyId)return{member,access:null,response:error('Vínculo entre empresa e obra inconsistente.',403)};
  const platform=await getPlatformAccess(user.email||'');
  if(platform&&platform.status!=='active')return{member,access:null,response:error(platform.status==='blocked'?'Usuário bloqueado. A sessão foi revogada.':'Use sua credencial provisória em Meus sistemas para ativar o acesso.',403)};
  if(platform&&platform.platformRole!=='superadmin'&&(!(platform.companyIds||[]).includes(member.companyId)||!(platform.projectIds||[]).includes(member.projectId)))return{member,access:null,response:error('A credencial não pertence a esta empresa/obra.',403)};
  if(module==='obra360'&&platform&&!platform.systems.obra360.enabled)return{member,access:null,response:error('Obra360 não está liberado para esta credencial.',403)};
  if(roles&&!roles.includes(member.role))return{member,access:null,response:error('Acesso não permitido para este perfil.',403)};
  const access=await memberEntitlements(member);if(!access.channels.includes(channel))return{member,access,response:error(`Sua conta não possui acesso ${channel}.`,403)};if(module&&!access.modules.includes(module))return{member,access,response:error(`O módulo ${module} não está liberado para esta conta.`,403)};return{member,access,response:null}
}

async function requirePhoneField(token:string){
  const participant=await educationParticipantBySession(token);if(!participant)return{response:error('Sessão por celular expirada.',401)} as const;
  const phoneAccess=await getPhoneAccess(String(participant.phone||''));if(!phoneAccess||phoneAccess.status!=='active')return{response:error('Acesso de campo não configurado para este celular.',403)} as const;
  if(!phoneAccess.systems.obra360.enabled||phoneAccess.systems.obra360.role!=='encarregado')return{response:error('Obra na Mão não liberado como Encarregado.',403)} as const;
  if(participant.employeeId&&participant.employeeId!==phoneAccess.employeeId)return{response:error('Vínculo de funcionário inconsistente.',409)} as const;
  if(participant.companyId&&participant.companyId!==phoneAccess.companyId)return{response:error('Vínculo de empresa inconsistente.',409)} as const;
  const project=await getProject(phoneAccess.projectId);if(!project||project.companyId!==phoneAccess.companyId)return{response:error('Vínculo entre empresa e obra inconsistente.',409)} as const;
  const entitlement=await companyEntitlements(phoneAccess.companyId);if(!entitlement||!entitlement.channels.includes('mobile')||!entitlement.modules.includes('obra360'))return{response:error('A operação não possui Obra na Mão Mobile liberado.',403)} as const;
  return{participant,phoneAccess,access:{...entitlement,modules:intersect(entitlement.modules,['obra360','rdo']),channels:['mobile']}} as const;
}

async function indexInvite(memberId:string,member:Member){if(member.status==='revoked'||!member.joinCode||member.userId)return;const table=inviteTable(member.joinCode),{items}=await db.list<Record<string,unknown>>(table,{limit:1}),record={projectId:member.projectId,companyId:member.companyId,projectMemberId:memberId,code:member.joinCode};if(items[0])await db.update(table,[{id:items[0].id,record}]);else await db.add(table,[record])}

async function upsertMember(projectId:string,companyId:string,input:{email:string;role:Role;employeeId?:string;modules?:string[];channels?:string[];permissions?:PermissionMatrix;desktopStorage?:DesktopStorageBinding|null}){
  const email=norm(input.email),table=membersTable(projectId);const {items}=await db.list<Member>(table,{limit:100});const existing=items.find(m=>norm(m.email)===email);const stamp=now(),modules=(input.modules?.length?input.modules:defaultModules(input.role)).filter(x=>MODULES.includes(x)),channels=(input.channels?.length?input.channels:defaultChannels(input.role)).filter(x=>CHANNELS.includes(x));
  if(existing){const joinCode=existing.userId?undefined:(existing.joinCode||newJoinCode()),desktopStorage=input.desktopStorage===undefined?existing.desktopStorage:(input.desktopStorage||undefined),next={...existing,status:existing.status||'active',role:input.role,employeeId:input.employeeId||undefined,modules,channels,permissions:input.permissions===undefined?existing.permissions:normalizePermissions(input.permissions),desktopStorage,joinCode,updatedAt:stamp};await db.update(table,[{id:existing.id,record:next as Record<string,unknown>}]);const access=await findAccess(email),a=access.find(x=>x.projectId===projectId);if(a)await db.update(accessTable(email),[{id:a.id,record:{...a,...next,projectMemberId:existing.id} as Record<string,unknown>}]);else await db.add(accessTable(email),[{...next,projectMemberId:existing.id} as Record<string,unknown>]);await indexInvite(existing.id,next);return{...next,id:existing.id}}
  const limits=await limitsForCompany(companyId);if(items.length>=limits.maxUsers)throw new Error(`Limite de ${limits.maxUsers} usuário(s) atingido para esta licença.`);const base:Member={companyId,projectId,email,role:input.role,employeeId:input.employeeId||undefined,modules,channels,permissions:input.permissions===undefined?undefined:normalizePermissions(input.permissions),desktopStorage:input.desktopStorage||undefined,status:'active',joinCode:newJoinCode(),createdAt:stamp,updatedAt:stamp};const [memberId]=await db.add(table,[base as unknown as Record<string,unknown>]);if(!memberId)throw new Error('Falha ao criar membro');await db.add(accessTable(email),[{...base,projectMemberId:memberId} as unknown as Record<string,unknown>]);await indexInvite(memberId,base);return{...base,id:memberId}
}

async function setCanonicalMemberStatus(projectId:string,companyId:string,memberId:string,status:'active'|'revoked'){
  const [member]=await db.get<Member>(membersTable(projectId),[memberId]);
  if(!member||member.companyId!==companyId)return null;
  if(member.canonicalOwner&&status==='revoked')throw new Error('O proprietário canônico não pode ter o acesso revogado.');
  if(member.role==='admin'&&status==='revoked'){
    const {items}=await db.list<Member>(membersTable(projectId),{limit:100});
    const activeAdmins=items.filter(item=>item.role==='admin'&&item.status!=='revoked');
    if(activeAdmins.length<=1)throw new Error('Não é permitido revogar o último administrador ativo.');
  }
  const stamp=now(),next:Member={...member,status,revokedAt:status==='revoked'?stamp:undefined,updatedAt:stamp};
  await db.update(membersTable(projectId),[{id:memberId,record:next as unknown as Record<string,unknown>}]);
  const accesses=await findAccess(member.email),access=accesses.find(item=>item.projectId===projectId&&item.companyId===companyId);
  if(access)await db.update(accessTable(member.email),[{id:access.id,record:{...access,...next,projectMemberId:memberId} as unknown as Record<string,unknown>}]);
  if(member.joinCode){
    const table=inviteTable(member.joinCode),refs=(await db.list<Record<string,unknown>>(table,{limit:5})).items;
    if(status==='revoked'){if(refs.length)await db.delete(table,refs.map(ref=>ref.id))}
    else await indexInvite(memberId,next);
  }
  if(status==='revoked'){
    const {items:devices}=await db.list<Device>('devices',{limit:100});
    const owned=devices.filter(device=>device.companyId===companyId&&device.projectId===projectId&&norm(device.email)===norm(member.email)&&device.status==='active');
    if(owned.length)await db.update('devices',owned.map(device=>({id:device.id,record:{...device,status:'revoked',updatedAt:stamp} as unknown as Record<string,unknown>})));
    // Sem nenhuma obra ativa, a pessoa sai de todos os aparelhos na hora. Quem ainda trabalha em outra obra continua conectado.
    if(!(await findAccess(member.email)).some(item=>item.status!=='revoked'))await runtimeEnv().DB.prepare('DELETE FROM auth_sessions WHERE lower(email)=?').bind(norm(member.email)).run();
  }
  return{...next,id:memberId};
}


function dateShift(date:string,delta:number){const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10)}
function parseFront(frontKey:unknown){const m=String(frontKey||'').match(/^([^:]+):(-?\d+)$/);return m?{service:m[1],floor:Number(m[2])}:null}
/**
 * The web finance module (bank import, OCR, reconciliation, Gemini) duplicates the
 * Desktop finance and is not part of the commercial core: it is an explicit add-on
 * enabled per company (companies.financeWebAddon=true). The ArtiSys owner keeps it.
 */
async function financeWebEnabled(companyId:string|undefined,email:string|undefined){
  if(norm(email)===ownerEmail())return true;
  if(!companyId)return false;
  const company=await getCompany(companyId);
  return !!company&&company.financeWebAddon!==false;
}
async function resolveFinanceAccess(user:SessionUser):Promise<FinanceAccessContext|null>{const isOwner=norm(user.email)===ownerEmail(),member=isOwner?await ensureOwnerMembership(user):await resolveMembership(user);if(!member)return null;const entitlement=await memberEntitlements(member),companyAccess=await companyEntitlements(member.companyId);if(!isOwner&&(!companyAccess||!companyAccess.modules.includes('finance')))return null;if(!await financeWebEnabled(member.companyId,user.email))return null;const platform=await ensurePlatformAccessForMember({email:member.email||user.email||'',name:member.name||user.name,companyId:member.companyId,projectId:member.projectId,employeeId:member.employeeId,role:member.role,modules:entitlement.modules,isSuperadmin:isOwner||member.canonicalOwner===true});if(platform.status!=='active'||!platform.systems.finance.enabled)return null;const company=await getCompany(member.companyId),role=platformSystemRole(platform,'finance')||'consulta';return{companyId:member.companyId,projectId:member.projectId,companyName:String(company?.name||'Empresa'),role,isSuperadmin:platform.platformRole==='superadmin',canWrite:['superadmin','admin','financeiro'].includes(role)}}
async function resolvePlatformContext(user:SessionUser):Promise<PlatformContext|null>{const isOwner=norm(user.email)===ownerEmail(),member=isOwner?await ensureOwnerMembership(user):await resolveMembership(user);if(!member)return null;const entitlement=await memberEntitlements(member),companyAccess=await companyEntitlements(member.companyId);if(!isOwner&&(!companyAccess||!companyAccess.modules.length))return null;const platform=await ensurePlatformAccessForMember({email:member.email||user.email||'',name:member.name||user.name,companyId:member.companyId,projectId:member.projectId,employeeId:member.employeeId,role:member.role,modules:entitlement.modules,isSuperadmin:isOwner||member.canonicalOwner===true});if(platform.status!=='active')return null;const systems=structuredClone(platform.systems);if(!isOwner){systems.finance.enabled=systems.finance.enabled&&!!companyAccess?.modules.includes('finance')&&await financeWebEnabled(member.companyId,user.email);systems.obra360.enabled=systems.obra360.enabled&&!!companyAccess?.modules.includes('obra360');systems.universidade.enabled=false}const company=await getCompany(member.companyId),project=await getProject(member.projectId);return{userId:user.userId,email:user.email,platformRole:platform.platformRole,role:member.role,companyId:member.companyId,companyName:String(company?.name||'Empresa'),projectId:member.projectId,projectName:String(project?.name||'Obra'),employeeId:member.employeeId,systems,channels:entitlement.channels,modules:entitlement.modules}}
const secured=[requireAuth(),withScopes('email','profile')] as const;const ownerSecured=[requireAuth(),withScopes('email','profile'),requireAdminEmailAllowlist(ADMIN_EMAILS)] as const;
const deboraSecured=[...secured,requireCentralAccess()] as const;

const remoteSyncOwners=()=>createRemoteSyncOwnerService({db:runtimeEnv().DB});
type RemoteSyncSession=NonNullable<Awaited<ReturnType<typeof deviceContext>>>;
async function remoteSyncOwnerError(session:RemoteSyncSession):Promise<Response|null>{
  if(!session.device.companyId||!session.device.projectId)return error('Empresa ou obra não identificada para sincronização.',403);
  const topology=await getCompanyStorageTopology(session.device.companyId);
  if(topology.mode!=='remote')return null;
  if(session.member?.role!=='admin'||!topology.serverId)return error('A sincronização remota exige o administrador autorizado.',403);
  const owner=await remoteSyncOwners().verify({
    companyId:session.device.companyId,projectId:session.device.projectId,
    serverId:String(topology.serverId),deviceId:String(session.device.id)
  });
  if(!owner)return error('Sincronização remota reservada ao coordenador cadastrado para esta obra. Não faça uma segunda sincronização.',409);
  return null;
}

async function desktopPremiumStatus(session:RemoteSyncSession){
  // A failure in the optional capability must never block the original Desktop session.
  try{
    const companyId=String(session.device.companyId||'');
    const company=companyId?await getCompany(companyId):null;
    const licenseId=String(company?.licenseId||'');
    const own=!!session.member&&isOwnCompany(company as any);
    if(!own&&(!session.member||licenseId!==session.access.licenseId))return webPremiumCapability(false,false);
    const license=own?null:await getManagedLicense(licenseId);
    return webPremiumCapability(companyWebAccess(company as any,license as any,companyId),(runtimeEnv() as any).WEB_PREMIUM_PILOT_ENABLED==='true'&&!!(runtimeEnv() as any).PREMIUM_TENANTS);
  }catch{return webPremiumCapability(false,false)}
}
// Premium is separate from the legacy mobile/desktop channels. Resolve only claimed membership.
async function premiumBrowserContext(user:SessionUser,projectId:string){
  const email=norm(user.email);
  if(!email||!projectId)return null;
  const member=(await accessOf(user)).find(m=>m.projectId===projectId&&m.userId===user.userId&&m.status!=='revoked');
  if(!member)return null;
  const [project,company,platform]=await Promise.all([getProject(member.projectId),getCompany(member.companyId),getPlatformAccess(email)]);
  if(!project||project.companyId!==member.companyId||!company||!platform||platform.status!=='active')return null;
  if(!(platform.companyIds||[]).includes(member.companyId)||!(platform.projectIds||[]).includes(member.projectId))return null;
  const licenseId=String(company.licenseId||'');
  const license=licenseId&&licenseId!=='owner'?await getManagedLicense(licenseId):null;
  const principal=member.role==='admin'&&isCompanyPrincipal(company as any,license as any,user);
  const access=await memberEntitlements(member);
  const permissions=webPermissions({role:member.role,customPermissions:member.permissions,modules:access.modules});
  const companyAdmin=principal||(member.role==='admin'&&await webChannelAllowed(member.companyId,access.channels)&&isCompanyWideAdmin(await companyProjectIds(member.companyId),await accessOf(user),member.companyId,user.userId));
  const enabled=companyWebAccess(company as any,license as any,member.companyId);
  const restricted=enabled&&!companyAdmin&&asRecord((isOwnCompany(company as any)?company:license)?.webAccess).workRead===true;
  const workWrite=restricted&&asRecord((isOwnCompany(company as any)?company:license)?.webAccess).workWrite===true;
  return {member,enabled,principal,companyAdmin,permissions,restricted,platform,workWrite};
}
async function readGroups(user:SessionUser,scope:NonNullable<Awaited<ReturnType<typeof premiumBrowserContext>>>){
  if(!scope.restricted)return null;
  const {companyId}=scope.member;
  const response=await premiumReadOperation(runtimeEnv() as any,companyId,null,{},'work-map');
  if(!response.ok)return null;
  const map=asRecord(await response.json());
  const active=new Set(map.works.filter((w:any)=>w.active===true).map((w:any)=>w.id));
  const grants=[];
  const license=await companyEntitlements(companyId);
  if(!license||license.status!=='active')return null;
  for(const m of await accessOf(user)){
    if(m.companyId!==companyId||m.status==='revoked'||!scope.platform.projectIds?.includes(m.projectId))continue;
    const channels=intersect(license.channels,m.channels?.length?m.channels:defaultChannels(m.role));
    if(license.channels.includes('mobile')&&!channels.includes('mobile'))continue;
    const modules=intersect(license.modules,m.modules?.length?m.modules:defaultModules(m.role));
    grants.push({...m,modules,effectivePermissions:webPermissions({role:m.role,modules,customPermissions:m.permissions})});
  }
  const groups=workGroups({...user,companyId,principal:false,companyAdmin:false},grants,map.projects.map((p:any)=>({projectId:p.id,workId:p.workId,active:active.has(p.workId)})));
  const workIds=groups.flatMap(g=>g.workScope.workIds);
  return workIds.length?{groups,workScope:{mode:'works',workIds},map}:null;
}
/** "Web / celular" desmarcado pelo administrador fecha a web; licença sem esse canal não tem o que desmarcar. */
async function webChannelAllowed(companyId:string,channels:string[]){return channels.includes('mobile')||!(await companyEntitlements(companyId))?.channels.includes('mobile')}
async function companyProjectIds(companyId:string){
  const rows=await runtimeEnv().DB.prepare("SELECT id FROM kv_records WHERE collection='projects' AND json_extract(record_json,'$.companyId')=?").bind(companyId).all<{id:string}>();
  return (rows.results||[]).map(row=>String(row.id));
}
/** A web contratada abre o portal mesmo quando a licença não inclui o canal de celular. */
async function webOpensPortal(user:SessionUser,projectId:string){const scope=await premiumBrowserContext(user,projectId);return !!scope?.enabled&&scope.companyAdmin}
/** Telas de Configurações e equipe da web: canal de celular ou web contratada. */
async function requirePortalAdmin(user:SessionUser,module?:string){
  const gate=await requireMember(user,['admin'],'mobile',module);
  if(!gate.response||!gate.member||!gate.access||gate.access.channels.includes('mobile'))return gate;
  if((module&&!gate.access.modules.includes(module))||!await webOpensPortal(user,gate.member.projectId))return gate;
  return {...gate,response:null};
}
/** Computadores ativos da empresa: havendo um, os dados partem dele. */
async function companyHasDesktop(companyId:string){
  return !!await runtimeEnv().DB.prepare("SELECT id FROM kv_records WHERE collection='devices' AND json_extract(record_json,'$.companyId')=? AND json_extract(record_json,'$.status')='active' LIMIT 1").bind(companyId).first();
}
export const handler=router({
  'GET /api/v1/web-premium/status':[...secured,async(ctx)=>{
    const projectId=String(runtimeRequest()?.headers.get('x-obn-project')||'').trim();
    const scope=await premiumBrowserContext(ctx.user!,projectId);
    if(!scope)return error('Vínculo autenticado não autorizado.',403);
    const pilot=(runtimeEnv() as any).WEB_PREMIUM_PILOT_ENABLED==='true'&&!!(runtimeEnv() as any).PREMIUM_TENANTS;
    let info:Record<string,any>={mode:'desktop'};
    const access=pilot?await readGroups(ctx.user!,scope):null;
    const restricted=!!access;
    const works=access?.map.works.filter((w:any)=>access.workScope.workIds.includes(w.id)).map((w:any)=>({
      id:w.id,name:w.name,projectId:access.map.projects.find((p:any)=>p.workId===w.id)?.id,
      permissions:access.groups.find(g=>g.workScope.workIds.includes(w.id))?.permissions
    }));
    if(pilot&&scope.enabled&&(scope.companyAdmin||restricted)){const response=await premiumTenantOperation(runtimeEnv() as any,scope.member.companyId,'info');if(response.ok)info=asRecord(await response.json())}
    const capability=webPremiumCapability(scope.enabled,pilot,info.mode);
    return json({...capability,...(restricted?{restricted:true,works,writeEnabled:scope.workWrite&&capability.writeEnabled,scopeKey:JSON.stringify([ctx.user!.userId,scope.member.companyId,access?.map.epoch,access?.groups])}:{}),principal:scope.principal,permissions:scope.permissions,pilotReadAllowed:scope.enabled&&(scope.principal||((scope.companyAdmin||restricted)&&capability.operationalReady)),...(scope.enabled&&scope.principal&&capability.pilotEnabled&&!capability.operationalReady?{startFrom:await companyHasDesktop(scope.member.companyId)?'desktop':'web'}:{}),...(capability.operationalReady?{edition:info.edition,canOpenEditing:scope.principal&&info.canOpenEditing===true,verifiedAt:info.verifiedAt,lastSyncAt:info.lastSyncAt,moduleStates:Object.fromEntries(['core','operation','planning','finance','rh','documents'].map(name=>[name,'central-active']))}:{})});
  }],
  'POST /api/v1/web-premium/provision':[...secured,async(ctx)=>{
    const request=runtimeRequest();
    if(!request||request.headers.get('origin')!==new URL(request.url).origin)return error('Origem inválida.',403);
    const scope=await premiumBrowserContext(ctx.user!,String(request.headers.get('x-obn-project')||'').trim());
    if(!scope?.enabled||!scope.principal)return error('Web premium não autorizada.',403);
    return provisionPremiumTenant(runtimeEnv() as any,scope.member.companyId);
  }],
  // Cliente novo sem Desktop: a empresa nasce na web, já com edição. Com Desktop, os dados partem dele.
  'POST /api/v1/web-premium/start':[...secured,async(ctx)=>{
    const request=runtimeRequest();
    if(!request||request.headers.get('origin')!==new URL(request.url).origin)return error('Origem inválida.',403);
    const scope=await premiumBrowserContext(ctx.user!,String(request.headers.get('x-obn-project')||'').trim());
    if(!scope?.enabled||!scope.principal)return error('Web premium não autorizada.',403);
    const edition=String(asRecord(ctx.body).edition||'');
    if(!['empreiteira','construtora'].includes(edition))return error('Escolha construtora ou empreiteira.',400);
    if(await companyHasDesktop(scope.member.companyId))return error('Esta empresa já usa o Desktop. Abra Configurações no computador e escolha "Levar os dados para a web".',409);
    const ready=await provisionPremiumTenant(runtimeEnv() as any,scope.member.companyId);if(!ready.ok)return ready;
    const response=await premiumTenantOperation(runtimeEnv() as any,scope.member.companyId,'start-web',undefined,edition);
    if(response.ok)await audit(scope.member,ctx.user!,'web_started',{edition});
    return response;
  }],
  // Empresa que veio do Desktop: quem administra abre a edição por aqui, sem voltar ao computador.
  'POST /api/v1/web-premium/open-editing':[...secured,async(ctx)=>{
    const request=runtimeRequest();
    if(!request||request.headers.get('origin')!==new URL(request.url).origin)return error('Origem inválida.',403);
    const scope=await premiumBrowserContext(ctx.user!,String(request.headers.get('x-obn-project')||'').trim());
    if(!scope?.enabled||!scope.principal)return error('Só o administrador principal da empresa pode liberar a edição na web.',403);
    const response=await premiumTenantOperation(runtimeEnv() as any,scope.member.companyId,'open-editing');
    if(response.ok)await audit(scope.member,ctx.user!,'web_editing_opened');
    return response;
  }],
  'POST /api/v1/web-premium/work-links':[...secured,async(ctx)=>{
    const request=runtimeRequest();
    if(!request||request.headers.get('origin')!==new URL(request.url).origin)return error('Origem inválida.',403);
    const scope=await premiumBrowserContext(ctx.user!,String(request.headers.get('x-obn-project')||'').trim());
    if(!scope?.enabled||!scope.companyAdmin)return error('Web premium não autorizada.',403);
    const data=asRecord(ctx.body);
    if(!['list','confirm','unlink'].includes(data.action as string))return error('Ação inválida.',400);
    const change=data.action==='list'?null:{action:data.action,projectId:data.projectId,workId:data.workId,epoch:data.epoch,source:data.source,created:data.created};
    if(change&&(typeof change.projectId!=='string'||!Number.isSafeInteger(change.workId)))return error('Vínculo inválido.',400);
    const response=await premiumReadOperation(runtimeEnv() as any,scope.member.companyId,change,{role:scope.member.role,principal:scope.principal,companyAdmin:scope.companyAdmin,workScope:companyWorkScope(scope),permissions:scope.permissions,actorId:'web:'+String(ctx.user!.userId),actorName:ctx.user!.email},'work-links');
    if(response.ok&&change){
      const removing=change.action==='unlink',projectId=String(change.projectId);
      await audit({...scope.member,projectId},ctx.user!,removing?'work_link_removed':'work_link_confirmed',{
        projectId,previousWorkId:removing?change.workId:null,newWorkId:removing?null:change.workId
      });
    }
    return response;
  }],
  'POST /api/v1/web-premium/transport':[...secured,async(ctx)=>{
    const request=runtimeRequest();
    if(!request||request.headers.get('origin')!==new URL(request.url).origin)return error('Origem inválida.',403);
    const scope=await premiumBrowserContext(ctx.user!,String(request.headers.get('x-obn-project')||'').trim());
    if(scope?.restricted){
      if(asRecord(ctx.body).method!=='GET'){
        if(!scope.workWrite)return error('A equipe tem acesso somente para consulta.',403);
        const info=await premiumTenantOperation(runtimeEnv() as any,scope.member.companyId,'info');
        if(!info.ok||asRecord(await info.json()).mode!=='bidirectional')return error('Edição indisponível.',403);
      }
      const selected=request.headers.get('x-obn-work');
      for(let attempt=0;attempt<2;attempt++){
        const access=await readGroups(ctx.user!,scope);
        if(!access)break;
        if(selected){
          const work=Number(selected);
          const group=access.groups.find(g=>g.workScope.workIds.includes(work));
          if(!group)return error('Obra indisponível.',403);
          access.workScope.workIds=[work];
          access.groups=[{...group,workScope:{mode:'works',workIds:[work]}}];
        }
        const response=await premiumReadOperation(runtimeEnv() as any,scope.member.companyId,ctx.body,{...access,role:scope.member.role,principal:false,companyAdmin:false,actorId:'web:'+ctx.user!.userId,actorName:ctx.user!.email});
        if(response.status!==409||attempt===1||asRecord(await response.clone().json()).code!=='work_map_changed')return response;
      }
    }
    if(!scope?.enabled||!scope.companyAdmin)return error('Web premium não autorizada.',403);
    return premiumReadOperation(runtimeEnv() as any,scope.member.companyId,ctx.body,{role:scope.member.role,principal:scope.principal,companyAdmin:scope.companyAdmin,workScope:companyWorkScope(scope),permissions:scope.permissions,actorId:'web:'+String(ctx.user!.userId),actorName:ctx.user!.email});
  }],
  'POST /api/desktop/web-premium/transport':[async(ctx)=>{
    const body=asRecord(ctx.body),session=await deviceContext(String(body.deviceToken||''));
    if(!session?.member||!session.device.projectId||session.member.status==='revoked')return error('Dispositivo não autorizado.',403);
    const scope=await premiumBrowserContext({userId:String(session.device.userId||''),email:session.device.email},session.device.projectId);
    if(!scope?.enabled||!scope.principal||scope.member.companyId!==session.device.companyId)return error('Web premium não autorizada.',403);
    return premiumReadOperation(runtimeEnv() as any,scope.member.companyId,body.input,{role:scope.member.role,principal:scope.principal,companyAdmin:scope.companyAdmin,workScope:companyWorkScope(scope),permissions:scope.permissions,actorId:'desktop:'+String(session.device.userId||session.device.id),actorName:session.device.email});
  }],
  'POST /api/desktop/web-premium/sync':[async(ctx)=>{
    const body=asRecord(ctx.body),session=await deviceContext(String(body.deviceToken||''));
    if(!session?.member||!session.device.projectId||session.member.status==='revoked')return error('Dispositivo não autorizado.',403);
    const scope=await premiumBrowserContext({userId:String(session.device.userId||''),email:session.device.email},session.device.projectId);
    if(!scope?.enabled||!scope.principal||scope.member.companyId!==session.device.companyId)return error(scope?.enabled&&!scope.principal?'Só o administrador principal da empresa pode sincronizar com a web.':'A versão web não está liberada na licença desta empresa.',403);
    if(asRecord(body.input).op==='hello'){const ready=await provisionPremiumTenant(runtimeEnv() as any,scope.member.companyId);if(!ready.ok)return ready}
    return premiumSyncOperation(runtimeEnv() as any,scope.member.companyId,body.input,session.device.id);
  }],
  'GET /api/v1/web-premium/settings':[...secured,async(ctx)=>{
    const gate=await requirePortalAdmin(ctx.user!);if(gate.response)return gate.response;
    if((await premiumBrowserContext(ctx.user!,gate.member!.projectId))?.restricted)return error('Acesso não autorizado.',403);
    const member=gate.member!,[company,project,meta,{items}]=await Promise.all([getCompany(member.companyId),getProject(member.projectId),getMeta(member.projectId),db.list<Device>('devices',{limit:100})]);
    return json({role:member.role,email:norm(ctx.user!.email),company:{name:String(company?.name||'')},project:{id:member.projectId,name:String(project?.name||'')},
      employees:asArray(meta?.state?.employees).map(asRecord).filter(row=>row.id).map(row=>({id:String(row.id),name:String(row.name||row.id)})),
      devices:items.filter(d=>d.companyId===member.companyId).map(d=>({id:d.id,name:d.name,platform:d.platform,email:d.email,status:d.status,lastSeenAt:d.lastSeenAt}))});
  }],
  'POST /api/v1/web-premium/devices/revoke':[...secured,async(ctx)=>{
    const request=runtimeRequest();
    if(!request||request.headers.get('origin')!==new URL(request.url).origin)return error('Origem inválida.',403);
    const gate=await requirePortalAdmin(ctx.user!);if(gate.response)return gate.response;
    if((await premiumBrowserContext(ctx.user!,gate.member!.projectId))?.restricted)return error('Acesso não autorizado.',403);
    const id=String(asRecord(ctx.body).deviceId||''),[device]=await db.get<Device>('devices',[id]);
    if(!device||device.companyId!==gate.member!.companyId)return error('Computador não encontrado nesta empresa.',404);
    await db.update('devices',[{id,record:{...device,status:'revoked',updatedAt:now()} as unknown as Record<string,unknown>}]);
    await audit(gate.member!,ctx.user!,'web_device_revoked',{deviceId:id});
    return json({ok:true});
  }],
  'GET /api/v1/web-premium/health':[...secured,async(ctx)=>{
    const request=runtimeRequest(),scope=await premiumBrowserContext(ctx.user!,String(request?.headers.get('x-obn-project')||'').trim());
    if(!scope?.enabled||!scope.principal)return error('Web premium não autorizada.',403);
    return premiumTenantOperation(runtimeEnv() as any,scope.member.companyId,'health');
  }],
  'POST /api/v1/web-premium/backup':[...secured,async(ctx)=>{
    const request=runtimeRequest();
    if(!request||request.headers.get('origin')!==new URL(request.url).origin)return error('Origem inválida.',403);
    const scope=await premiumBrowserContext(ctx.user!,String(request.headers.get('x-obn-project')||'').trim());
    if(!scope?.enabled||!scope.principal)return error('Web premium não autorizada.',403);
    return premiumTenantOperation(runtimeEnv() as any,scope.member.companyId,'backup');
  }],
  'GET /api/v1/web-premium/backups':[...secured,async(ctx)=>{
    const scope=await premiumBrowserContext(ctx.user!,String(runtimeRequest()?.headers.get('x-obn-project')||'').trim());
    if(!scope?.enabled||!scope.principal)return error('Web premium não autorizada.',403);
    return premiumTenantOperation(runtimeEnv() as any,scope.member.companyId,'backups');
  }],
  'POST /api/v1/web-premium/restore':[...secured,async(ctx)=>{
    const request=runtimeRequest();
    if(!request||request.headers.get('origin')!==new URL(request.url).origin)return error('Origem inválida.',403);
    const scope=await premiumBrowserContext(ctx.user!,String(request.headers.get('x-obn-project')||'').trim());
    if(!scope?.enabled||!scope.principal)return error('Web premium não autorizada.',403);
    const backupId=String(asRecord(ctx.body).backupId||'');
    if(!/^[A-Za-z0-9_-]{20,120}$/.test(backupId))return error('Escolha uma cópia de segurança.',400);
    const response=await premiumTenantOperation(runtimeEnv() as any,scope.member.companyId,'restore',backupId);
    if(response.ok)await audit(scope.member,ctx.user!,'web_backup_restored',{backupId});
    return response;
  }],
  'POST /api/v1/web-premium/restore-check':[...secured,async(ctx)=>{
    const request=runtimeRequest();
    if(!request||request.headers.get('origin')!==new URL(request.url).origin)return error('Origem inválida.',403);
    const scope=await premiumBrowserContext(ctx.user!,String(request.headers.get('x-obn-project')||'').trim());
    if(!scope?.enabled||!scope.principal)return error('Web premium não autorizada.',403);
    const backupId=String(asRecord(ctx.body).backupId||'');
    if(!/^[A-Za-z0-9_-]{20,120}$/.test(backupId))return error('Identificador inválido.',400);
    return premiumTenantOperation(runtimeEnv() as any,scope.member.companyId,'restore-check',backupId);
  }],
  'GET /api/portal/overview':[...secured,async(ctx)=>{
    if(!ctx.user)return error('Autenticação necessária.',401);
    const gate=await requireMember(ctx.user,['admin'],'mobile');
    if(gate.response)return gate.response;
    const platformAccess=await getPlatformAccess(ctx.user.email||'');
    if(!canReadOverview({role:gate.member!.role,platformAccess,access:gate.access}))return error('Resumo de gestão não autorizado.',403);
    // Scope is resolved from the authenticated membership, never from query/body IDs.
    const record=await getMobileSummary(gate.member!.projectId);
    const response=json({...projectOverview(record?.summary,gate.access!.modules,record?.publishedAt),desktopSeenAt:await desktopSeenAt(gate.member!.projectId).catch(()=>null)});
    response.headers.set('Cache-Control','private, no-store');
    return response;
  }],
  ...createFinanceRoutes(resolveFinanceAccess),
  ...createPlatformCoreRoutes(resolvePlatformContext,desktopFinanceRead),
  'GET /api/_healthcheck':[async()=>json({message:'Success'})],
  'GET /api/edu/central-grant':[...secured,async(ctx)=>{const isOwner=norm(ctx.user!.email)===ownerEmail(),member=isOwner?await ensureOwnerMembership(ctx.user!):await resolveMembership(ctx.user!);if(!member)return error('Acesso ainda não configurado.',403);const company=await getCompany(member.companyId),access=await ensurePlatformAccessForMember({email:member.email||ctx.user!.email||'',name:member.name||ctx.user!.name,companyId:member.companyId,projectId:member.projectId,employeeId:member.employeeId,role:member.role,modules:(await memberEntitlements(member)).modules,isSuperadmin:isOwner||member.canonicalOwner===true});const companyAccess=await companyEntitlements(member.companyId);if(access.status!=='active'||!access.systems.universidade.enabled||!companyAccess?.modules.includes('universidade'))return error('Universidade não liberada para esta credencial.',403);try{const accountEmail=member.email||ctx.user!.email||'',rawRole=platformSystemRole(access,'universidade'),role=(['superadmin','admin','rh','gestor','colaborador'].includes(rawRole)?rawRole:'colaborador') as 'superadmin'|'admin'|'rh'|'gestor'|'colaborador',meta=await getMeta(member.projectId),employees=asArray(meta?.state.employees).map(asRecord),employee=member.employeeId?employees.find(e=>String(e.id||'')===member.employeeId):undefined,session=await createCentralEducationSession({email:accountEmail,name:String(employee?.name||member.name||ctx.user!.name||''),role});await syncEducationIdentityByEmail({email:accountEmail,employeeId:member.employeeId,companyId:member.companyId,companyName:String(company?.name||''),name:String(employee?.name||member.name||ctx.user!.name||''),phone:String(employee?.phone||employee?.mobile||''),jobRole:String(employee?.jobRole||employee?.role||employee?.function||'')});return json({...session,accountEmail,employeeId:member.employeeId||null,companyId:member.companyId})}catch(e){return error((e as Error).message||'Não foi possível preparar a Universidade.',500)}}],
  'GET /api/central/access':[...secured,async ctx=>{
    const role=centralRoleForEmail(ctx.user?.email,ctx.env);
    return role?json({role,views:role==='debora'?['debora']:['overview','obra','debora','clients','licenses']}):error('Acesso à Central não autorizado.',403);
  }],
  ...createCompanyRoutes(ownerSecured,deboraSecured),
  ...BILLING_ROUTES,
  ...EDUCATION_ROUTES,
  ...EDUCATION_PHONE_ACCESS_ROUTES,
  ...EDUCATION_DRAFT_ROUTES,
  ...EDUCATION_PRACTICE_ROUTES,
  ...PLATFORM_ACCESS_ROUTES,
  'POST /api/phone/bootstrap':[async(ctx)=>{const gate=await requirePhoneField(String(asRecord(ctx.body).token||''));if('response'in gate)return gate.response;const project=await getProject(gate.phoneAccess.projectId),company=await getCompany(gate.phoneAccess.companyId),meta=await getMeta(gate.phoneAccess.projectId);if(!project||!company)return error('Obra vinculada não encontrada.',404);return json({needsClaim:false,isOwner:false,platformRole:'user',role:'foreman',membership:{projectId:gate.phoneAccess.projectId,companyId:gate.phoneAccess.companyId,employeeId:gate.phoneAccess.employeeId,name:gate.phoneAccess.name,role:'foreman'},project,company,access:gate.access,license:gate.access,projectInitialized:!!meta,phoneAccess:{systems:gate.phoneAccess.systems,employeeId:gate.phoneAccess.employeeId}})}],
  'POST /api/phone/project':[async(ctx)=>{const body=asRecord(ctx.body),gate=await requirePhoneField(String(body.token||''));if('response'in gate)return gate.response;const requested=String(body.date||new Date().toISOString().slice(0,10));await carryForwardActiveAssignments(gate.phoneAccess.projectId,requested,gate.participant.id);if(await isRevisionCurrent(gate.phoneAccess.projectId,body.since))return json({unchanged:true,revision:Number(body.since),role:'foreman',access:gate.access});const state=await assembleState(gate.phoneAccess.projectId,requested);if(!state)return error('Obra ainda não inicializada.',404);return json({state,role:'foreman',access:gate.access})}],
  'POST /api/phone/field/rdo/photos/upload':[async(ctx)=>{
    const body=asRecord(ctx.body),gate=await requirePhoneField(String(body.token||''));
    if('response'in gate)return gate.response;
    try{return json({photo:await uploadFieldPhoto({companyId:gate.phoneAccess.companyId,
      projectId:gate.phoneAccess.projectId,date:String(body.date||''),mimeType:String(body.mimeType||''),
      data:String(body.data||''),clientId:String(body.clientId||''),userId:String(gate.participant.id)})})}
    catch(e){return error((e as Error).message,400)}
  }],
  'POST /api/phone/field/voice/transcribe':[async(ctx)=>{
    const body=asRecord(ctx.body),gate=await requirePhoneField(String(body.token||''));
    if('response'in gate)return gate.response;
    try{return json(await handleFieldVoice(ctx.env as never,`phone:${gate.phoneAccess.projectId}:${gate.participant.id}`,body))}
    catch(e){if(e instanceof VoiceError)return error(e.message,e.status);throw e}
  }],
  'POST /api/phone/field/rdo/photos/view':[async(ctx)=>{
    const body=asRecord(ctx.body),gate=await requirePhoneField(String(body.token||''));
    if('response'in gate)return gate.response;
    try{return json({photo:await readFieldPhoto(gate.phoneAccess.projectId,String(body.id||''))})}
    catch(e){return error((e as Error).message,404)}
  }],
  'POST /api/phone/field/rdo/photos/delete':[async(ctx)=>{
    const body=asRecord(ctx.body),gate=await requirePhoneField(String(body.token||''));
    if('response'in gate)return gate.response;
    const day=asRecord(await getDay(gate.phoneAccess.projectId,String(body.date||'')));
    if(day.rdoStatus==='ready_for_desktop')return error('Reabra o RDO antes de excluir uma foto.',409);
    try{return json(await removeFieldPhoto(gate.phoneAccess.projectId,String(body.id||''),String(body.date||'')))}
    catch(e){return error((e as Error).message,400)}
  }],
  'POST /api/phone/field/rdo/catalog':[async(ctx)=>{
    const gate=await requirePhoneField(String(asRecord(ctx.body).token||''));
    if('response'in gate)return gate.response;
    const body=asRecord(ctx.body);try{return json({catalog:await getFieldRdoCatalog(gate.phoneAccess.projectId,{page:body.page===undefined?undefined:Number(body.page),version:body.version?String(body.version):undefined})})}catch(e){return error((e as Error).message,409)}
  }],
  'POST /api/phone/field/rdo/receipts':[async(ctx)=>{
    const gate=await requirePhoneField(String(asRecord(ctx.body).token||''));
    if('response'in gate)return gate.response;
    return json({receipts:await fieldRdoReceipts(gate.phoneAccess.projectId)})
  }],
  'POST /api/phone/project/state':[async(ctx)=>{
    const body=asRecord(ctx.body),gate=await requirePhoneField(String(body.token||''));
    if('response'in gate)return gate.response;
    let input=asRecord(body.state);
    if(body.partial===true){const expanded=await expandPartialSnapshot(gate.phoneAccess.projectId,input);if(!expanded)return error('Obra não inicializada.',404);input=expanded}
    if(!input.project)return error('Estado do RDO inválido.',400);
    const dates=Object.keys(asRecord(input.days));
    if(dates.length>40)return error('Envie no máximo 40 dias por atualização.',400);
    const latest=await assembleState(gate.phoneAccess.projectId,dates.at(-1));
    if(!latest)return error('Obra não inicializada.',404);
    let snapshot:Record<string,unknown>;
    try{snapshot=restrictForemanSnapshot(input,latest)}
    catch(e){return error((e as Error).message,403)}
    try{
      const revision=await saveSnapshot(gate.phoneAccess.projectId,snapshot,String(gate.participant.id));
      return json({ok:true,revision})
    }catch(e){return error((e as Error).message||'Conflito de edição do RDO.',409)}
  }],
  'POST /api/phone/project/day':[async(ctx)=>{
    const body=asRecord(ctx.body),gate=await requirePhoneField(String(body.token||''));
    if('response'in gate)return gate.response;
    const date=String(body.date||'');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return error('Data de diário inválida.',400);
    const day=await getDay(gate.phoneAccess.projectId,date);
    return json({date,day:day||null,exists:!!day})
  }],
  'POST /api/phone/attendance':[async(ctx)=>{const body=asRecord(ctx.body),gate=await requirePhoneField(String(body.token||''));if('response'in gate)return gate.response;const date=String(body.date||''),employeeId=String(body.employeeId||''),status=String(body.status||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!employeeId||!['present','absent','unmarked'].includes(status))return error('Apontamento de presença inválido.',400);const meta=await getMeta(gate.phoneAccess.projectId);if(!meta)return error('Obra não inicializada.',409);const employees=asArray(meta.state.employees).map(e=>({...asRecord(e)})),employee=employees.find(e=>String(e.id)===employeeId);/* Canonical people come from the Desktop catalog; their attendance is reviewed in the Desktop Ponto. */const canonicalPerson=employee?null:asArray(asRecord(await getFieldRdoCatalog(gate.phoneAccess.projectId).catch(()=>null)).employees).map(asRecord).find(e=>String(e.id)===employeeId);if(!employee&&!canonicalPerson)return error('Funcionário não encontrado.',404);const day=asRecord((await getDay(gate.phoneAccess.projectId,date))||{date,presentCount:0,absentCount:0,assignments:[],events:[],note:'',plans:[],sessions:[]}),attendance={...asRecord(day.attendance)},previous=String(attendance[employeeId]||'unmarked');attendance[employeeId]=status;day.attendance=attendance;day.presentCount=Object.values(attendance).filter(v=>v==='present').length;day.absentCount=Object.values(attendance).filter(v=>v==='absent').length;if(employee){let comp=Number(employee.compensationDays||0);if(previous!=='absent'&&status==='absent')comp++;if(previous==='absent'&&status!=='absent')comp=Math.max(0,comp-1);employee.compensationDays=comp;employee.attendance=status;meta.state.employees=employees;}const dayKeys=Array.from(new Set([...(meta.dayKeys||[]),date])).sort();await persistMeta(gate.phoneAccess.projectId,{...meta,state:meta.state,dayKeys,revision:meta.revision+1,updatedAt:now(),updatedBy:gate.participant.id});await saveDay(gate.phoneAccess.projectId,date,day,gate.participant.id);await writePlatformAudit({action:'attendance_changed',actorUserId:gate.participant.id,companyId:gate.phoneAccess.companyId,projectId:gate.phoneAccess.projectId,entity:'employee',entityId:employeeId,source:'phone-field',metadata:{date,status}});return json({day,employee})}],
  'POST /api/phone/mobile/bridge/update':[async(ctx)=>{const body=asRecord(ctx.body),gate=await requirePhoneField(String(body.token||''));if('response'in gate)return gate.response;try{const result=await updateMobileBridge(gate.phoneAccess.projectId,body,gate.participant.id);await writePlatformAudit({action:'desktop_bridge_mobile_update',actorUserId:gate.participant.id,companyId:gate.phoneAccess.companyId,projectId:gate.phoneAccess.projectId,entity:String(body.entity||'mobile'),source:'phone-field',metadata:{localId:Number(body.localId||0),revision:result.revision}});return json(result)}catch(e){return error((e as Error).message||'Não foi possível atualizar o item.',409)}}],
  'GET /api/desktop/bootstrap':[...secured,async(ctx)=>{const isOwner=norm(ctx.user!.email)===ownerEmail(),member=isOwner?await ensureOwnerMembership(ctx.user!):await resolveMembership(ctx.user!);if(!member){const lic=await licenseOf(ctx.user!),authorized=isOwner||!!lic?.channels.includes('desktop');return json({needsClaim:true,authorized,isOwner,platformRole:isOwner?'superadmin':'user',license:entitlements(lic),user:{userId:ctx.user!.userId,email:ctx.user!.email,name:ctx.user!.name}})}const access=await memberEntitlements(member),platform=await ensurePlatformAccessForMember({email:member.email||ctx.user!.email||'',name:member.name||ctx.user!.name,companyId:member.companyId,projectId:member.projectId,employeeId:member.employeeId,role:member.role,modules:access.modules,isSuperadmin:isOwner||member.canonicalOwner===true});if(!access.channels.includes('desktop'))return error('Sua conta não possui acesso Desktop.',403);const project=await getProject(member.projectId),company=await getCompany(member.companyId),meta=await getMeta(member.projectId),storageTopology=await getCompanyStorageTopology(member.companyId);try{assertDesktopAdmission(storageTopology,{isPrincipal:!!company&&(String(company.createdBy||'')===ctx.user!.userId||norm(String(company.principalEmail||''))===norm(ctx.user!.email)),otherActiveDevices:0})}catch(e){return error((e as Error).message,409)}const desktopStorage=member.desktopStorage??(storageTopology.mode!=='local-single'?desktopBindingForMember(storageTopology,access.channels):null);return json({needsClaim:false,isOwner,platformRole:platform.platformRole,platformAccess:platformAccessView(platform,ctx.user!),role:member.role,membership:member,project,company,license:access,access,storageTopology,desktopStorage,projectInitialized:!!meta})}],
  'POST /api/desktop/claim':[...secured,async(ctx)=>{const existing=await resolveMembership(ctx.user!);if(existing)return error('Esta conta já possui acesso configurado.',409);const isOwner=norm(ctx.user!.email)===ownerEmail(),lic=isOwner?null:await licenseOf(ctx.user!);if(!isOwner&&!lic)return error('Esta conta ainda não possui uma licença FLUXODRE liberada.',403);if(lic&&!lic.channels.includes('desktop'))return error('Sua licença não inclui acesso desktop.',403);const body=asRecord(ctx.body),companyName=String(body.companyName||'').trim(),projectName=String(body.projectName||'').trim(),customer=String(body.customer||'').trim();if(!projectName||(!lic?.companyId&&!companyName))return error('Informe empresa e obra.',400);if(!isOwner&&norm(companyName)===norm(ownerCompany()))return error('Nome reservado à operação Artisys.',409);let companyId=lic?.companyId;if(companyId){const existingCompany=await getCompany(companyId);if(!existingCompany||(String(existingCompany.createdBy||'')!==ctx.user!.userId&&!(norm(String(existingCompany.principalEmail||''))===norm(ctx.user!.email)&&String(existingCompany.licenseId||'')===lic?.id)))return error('A empresa vinculada à licença não pertence a esta conta.',403)}else{const [createdCompanyId]=await db.add('companies',[{name:companyName,createdAt:now(),createdBy:ctx.user!.userId,tenantVersion:1,financeWebAddon:false,attendanceTimesheetMode:'disabled',licenseId:lic?.id||'owner',licensedModules:lic?.modules||MODULES,licensedChannels:lic?.channels||CHANNELS}]);companyId=createdCompanyId||undefined}if(!companyId)return error('Não foi possível criar a empresa.',500);await grantPasswordCompany(runtimeEnv().DB,ctx.user!.userId,ctx.user!.email||'',companyId);const projectRecord:Project={companyId,name:projectName,customer:customer||undefined,createdAt:now(),createdBy:ctx.user!.userId};const [projectId]=await db.add('projects',[projectRecord as unknown as Record<string,unknown>]);if(!projectId)return error('Não foi possível criar a obra.',500);const member=await upsertMember(projectId,companyId,{email:ctx.user!.email||'',role:'admin'});if(lic?.id)await mutateManagedLicense(lic.id,current=>({...current,claimedBy:ctx.user!.userId,companyId}),{source:'system',userId:ctx.user!.userId,email:ctx.user!.email},'tenant_claimed');await audit(member,ctx.user!,'tenant_created',{companyName,projectName,licenseId:lic?.id,modules:lic?.modules});return json({role:'admin',membership:member,project:{...projectRecord,id:projectId},projectInitialized:false},201)}],
  'GET /api/bootstrap':[...secured,async(ctx)=>{const isOwner=norm(ctx.user!.email)===ownerEmail(),member=isOwner?await ensureOwnerMembership(ctx.user!):await resolveMembership(ctx.user!);if(!member){const lic=await licenseOf(ctx.user!),authorized=isOwner||!!lic?.channels.includes('mobile')||(lic as any)?.webAccess?.enabled===true;return json({needsClaim:true,authorized,isOwner,platformRole:isOwner?'superadmin':'user',license:entitlements(lic),user:{userId:ctx.user!.userId,email:ctx.user!.email,name:ctx.user!.name}})}const access=await memberEntitlements(member),platform=await ensurePlatformAccessForMember({email:member.email||ctx.user!.email||'',name:member.name||ctx.user!.name,companyId:member.companyId,projectId:member.projectId,employeeId:member.employeeId,role:member.role,modules:access.modules,isSuperadmin:isOwner||member.canonicalOwner===true});if(!access.channels.includes('mobile')&&!await webOpensPortal(ctx.user!,member.projectId))return error('Sua conta não possui acesso Mobile/PWA.',403);const project=await getProject(member.projectId),company=await getCompany(member.companyId),meta=await getMeta(member.projectId);const projectCount=new Set((await accessOf(ctx.user!)).filter(m=>m.status!=='revoked'&&(!m.userId||m.userId===ctx.user!.userId)).map(m=>m.projectId)).size;return json({needsClaim:false,isOwner,platformRole:platform.platformRole,platformAccess:platformAccessView(platform,ctx.user!),role:member.role,membership:member,project,company,license:access,access,projectInitialized:!!meta,projectCount})}],
  'POST /api/platform/sync-membership':[...ownerSecured,async(ctx)=>{const access=await getPlatformAccessById(String(asRecord(ctx.body).accessId||''));if(!access)return error('Acesso não encontrado.',404);const selected=new Set(access.projectIds||[]),current=await findAccess(access.email);for(const old of current){if(selected.has(old.projectId)||old.canonicalOwner)continue;if(old.projectMemberId)await db.delete(membersTable(old.projectId),[old.projectMemberId]);await db.delete(accessTable(access.email),[old.id])}for(const projectId of selected){const project=await getProject(projectId);if(!project)continue;const obra=access.systems.obra360,gestao=access.systems.gestao,finance=access.systems.finance;if(!obra.enabled&&!gestao.enabled&&!finance.enabled)continue;let role:Role=obra.enabled?(obra.role==='funcionario'?'employee':obra.role==='encarregado'?'foreman':'admin'):(access.employeeId?'employee':'admin'),employeeId=access.employeeId;const meta=await getMeta(projectId),employees=asArray(meta?.state.employees).map(asRecord);if(employeeId&&!employees.some(e=>String(e.id||'')===employeeId))employeeId=undefined;if(role==='employee'&&!employeeId)role='admin';const modules:string[]=[];if(gestao.enabled)modules.push('rh','contracts','dre','procurement','measurements','documents');if(finance.enabled)modules.push('finance');if(obra.enabled)modules.push('obra360','rdo');const member=await upsertMember(projectId,project.companyId,{email:access.email,role,employeeId,modules:Array.from(new Set(modules)),channels:['mobile']});await audit(member,ctx.user!,'platform_membership_synced',{systems:access.systems,employeeId,platformAccessId:access.id})}return json({ok:true})}],
  'POST /api/bootstrap/claim':[...secured,async(ctx)=>{const existing=await resolveMembership(ctx.user!);if(existing)return error('Esta conta já possui acesso configurado.',409);const isOwner=norm(ctx.user!.email)===ownerEmail(),lic=isOwner?null:await licenseOf(ctx.user!);if(!isOwner&&!lic)return error('Esta conta ainda não possui uma licença FLUXODRE liberada.',403);if(lic&&!lic.channels.includes('mobile')&&!(lic as any).webAccess?.enabled)return error('Sua licença não inclui acesso mobile.',403);const body=asRecord(ctx.body),companyName=String(body.companyName||'').trim(),projectName=String(body.projectName||'').trim(),customer=String(body.customer||'').trim();if(!projectName||(!lic?.companyId&&!companyName))return error('Informe empresa e obra.',400);if(!isOwner&&norm(companyName)===norm(ownerCompany()))return error('Nome reservado à operação Artisys.',409);let companyId=lic?.companyId;if(companyId){const existingCompany=await getCompany(companyId);if(!existingCompany||(String(existingCompany.createdBy||'')!==ctx.user!.userId&&!(norm(String(existingCompany.principalEmail||''))===norm(ctx.user!.email)&&String(existingCompany.licenseId||'')===lic?.id)))return error('A empresa vinculada à licença não pertence a esta conta.',403)}else{const [createdCompanyId]=await db.add('companies',[{name:companyName,createdAt:now(),createdBy:ctx.user!.userId,tenantVersion:1,financeWebAddon:false,attendanceTimesheetMode:'disabled',licenseId:lic?.id||'owner',licensedModules:lic?.modules||MODULES,licensedChannels:lic?.channels||CHANNELS}]);companyId=createdCompanyId||undefined}if(!companyId)return error('Não foi possível criar a empresa.',500);await grantPasswordCompany(runtimeEnv().DB,ctx.user!.userId,ctx.user!.email||'',companyId);const projectRecord:Project={companyId,name:projectName,customer:customer||undefined,createdAt:now(),createdBy:ctx.user!.userId};const [projectId]=await db.add('projects',[projectRecord as unknown as Record<string,unknown>]);if(!projectId)return error('Não foi possível criar a obra.',500);const member=await upsertMember(projectId,companyId,{email:ctx.user!.email||'',role:'admin'});if(lic?.id)await mutateManagedLicense(lic.id,current=>({...current,claimedBy:ctx.user!.userId,companyId}),{source:'system',userId:ctx.user!.userId,email:ctx.user!.email},'tenant_claimed');await audit(member,ctx.user!,'tenant_created',{companyName,projectName,licenseId:lic?.id,modules:lic?.modules});return json({role:'admin',membership:member,project:{...projectRecord,id:projectId},projectInitialized:false},201)}],
  'POST /api/license/claim':[...secured,async(ctx)=>{const current=await resolveMembership(ctx.user!);if(current)return json({ok:true});const body=asRecord(ctx.body),code=String(body.code||'').trim().toUpperCase(),lic=await licenseByCode(code);if(!lic||!licenseUsable(lic))return error('Código de ativação inválido, expirado ou revogado.',404);const email=norm(ctx.user!.email);if(lic.email&&norm(lic.email)!==email)return error('Este acesso foi reservado para outro e-mail.',403);if(lic.claimedBy&&lic.claimedBy!==ctx.user!.userId)return error('Este acesso já foi utilizado.',409);const next={...lic,email,claimedBy:ctx.user!.userId,updatedAt:now()};await db.update('licenses',[{id:lic.id,record:next as unknown as Record<string,unknown>}]);await indexLicense(lic.id,next);if(lic.email&&!lic.claimedBy)await confirmPasswordEmail(runtimeEnv().DB,ctx.user!.userId,email);return json({ok:true,license:entitlements({...next,id:lic.id})})}],
  'GET /api/owner/diagnostics':[...ownerSecured,async(ctx)=>{const member=await ensureOwnerMembership(ctx.user!);return json(await systemDiagnostics({companyId:member?.companyId,projectId:member?.projectId}))}],
  'GET /api/owner/licenses':[...ownerSecured,async()=>{const {items}=await db.list<License>('licenses',{limit:100});return json({licenses:items.sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))})}],
  'POST /api/owner/licenses':[...ownerSecured,async(ctx)=>{const body=asRecord(ctx.body),email=norm(String(body.email||''))||undefined,modules=asArray(body.modules).map(String).filter(x=>MODULES.includes(x)),channels=asArray(body.channels).map(String).filter(x=>CHANNELS.includes(x)),expiresAt=String(body.expiresAt||'').trim()||undefined,note=String(body.note||'').trim()||undefined,plan=String(body.plan||'custom').slice(0,40),maxUsers=Math.max(1,Math.min(999,Math.floor(Number(body.maxUsers||10)))),maxProjects=Math.max(1,Math.min(999,Math.floor(Number(body.maxProjects||5)))),maxDevices=Math.max(1,Math.min(999,Math.floor(Number(body.maxDevices||2))));if(!modules.length)return error('Selecione ao menos um módulo.',400);if(!channels.length)return error('Selecione Desktop e/ou Mobile.',400);let period:string|undefined;try{period=chosenLicenseExpiry({plan,expiresAt,lifetime:body.lifetime})}catch(cause){return error((cause as Error).message,400)}try{const lic=await createManagedLicense({email,modules,channels,status:'active',expiresAt:period,note,plan,maxUsers,maxProjects,maxDevices},{source:'manual',userId:ctx.user!.userId,email:ctx.user!.email});let delivery:unknown={status:'not_requested'};try{delivery=await enqueueLicenseDelivery(lic,ctx.env)}catch{console.warn('[license-email] Could not queue delivery. License remains active.');delivery={status:'failed'}}return json({license:lic,delivery},201)}catch(e){return error((e as Error).message||'Não foi possível criar a licença.',500)}}],
  'GET /api/owner/licenses/:id/delivery':[...ownerSecured,async(ctx)=>{const license=await getManagedLicense(ctx.params.id);if(!license)return error('Licença não encontrada.',404);return json({delivery:await getLicenseDeliveryStatus(ctx.params.id,ctx.env)})}],
  'POST /api/owner/licenses/:id/delivery':[...ownerSecured,async(ctx)=>{const license=await getManagedLicense(ctx.params.id);if(!license)return error('Licença não encontrada.',404);try{return json({delivery:await resendLicenseDelivery(ctx.params.id,ctx.env)})}catch(cause){return error(cause instanceof Error&&cause.message==='LICENSE_EMAIL_NOT_ELIGIBLE'?'Esta licença não está ativa ou não tem um e-mail válido.':'Falha ao solicitar reenvio.',400)}}],
  'PUT /api/owner/licenses/:id':[...ownerSecured,async(ctx)=>{const lic=await getManagedLicense(ctx.params.id);if(!lic)return error('Licença não encontrada.',404);const body=asRecord(ctx.body),modules=asArray(body.modules).map(String).filter(x=>MODULES.includes(x)),channels=asArray(body.channels).map(String).filter(x=>CHANNELS.includes(x)),status=String(body.status||lic.status)==='revoked'?'revoked':'active',expiresAt=String(body.expiresAt||'').trim()||undefined,note=String(body.note||'').trim()||undefined,plan=String(body.plan||lic.plan||'custom').slice(0,40),oldLimits=licenseLimits(lic as unknown as Record<string,unknown>),maxUsers=Math.max(1,Math.min(999,Math.floor(Number(body.maxUsers||oldLimits.maxUsers)))),maxProjects=Math.max(1,Math.min(999,Math.floor(Number(body.maxProjects||oldLimits.maxProjects)))),maxDevices=Math.max(1,Math.min(999,Math.floor(Number(body.maxDevices||oldLimits.maxDevices))));if(!modules.length||!channels.length)return error('Módulos e canais são obrigatórios.',400);try{const next=await mutateManagedLicense(lic.id!,current=>({...current,modules,channels,status,expiresAt,note,plan,maxUsers,maxProjects,maxDevices}),{source:'manual',userId:ctx.user!.userId,email:ctx.user!.email},'manual_updated');return json({license:next})}catch(e){return error((e as Error).message,e instanceof LicenseConflictError?409:500)}}],
  'POST /api/desktop/start':[async(ctx)=>{const body=asRecord(ctx.body),requestId=String(body.requestId||''),secret=String(body.secret||''),installationId=String(body.installationId||''),deviceName=String(body.deviceName||'Computador').slice(0,80),platform=String(body.platform||'').slice(0,40)||undefined,activationCode=String(body.activationCode||'').trim().toUpperCase()||undefined;if(requestId.length<24||secret.length<32||installationId.length<16)return error('Solicitação de vínculo inválida.',400);const stamp=now(),expiresAt=new Date(Date.now()+5*60*1000).toISOString();await saveDesktopAuth({requestId,secretHash:await secretDigest(secret),installationId,deviceName,platform,activationCode,status:'pending',expiresAt,createdAt:stamp,updatedAt:stamp});return json({ok:true,expiresAt})}],
  'POST /api/desktop/approve':[...secured,async(ctx)=>{const body=asRecord(ctx.body),requestId=String(body.requestId||''),secret=String(body.secret||''),req=await getDesktopAuth(requestId);if(!req||req.secretHash!==await secretDigest(secret)||req.expiresAt<now())return error('Solicitação de Desktop inválida ou expirada.',404);const isOwner=norm(ctx.user!.email)===ownerEmail();let member=isOwner?await ensureOwnerMembership(ctx.user!):await resolveMembership(ctx.user!),lic:License|null=null;if(!member){lic=await licenseOf(ctx.user!);if(!lic&&req.activationCode){const candidate=await licenseByCode(req.activationCode);if(candidate&&licenseUsable(candidate)&&(!candidate.email||norm(candidate.email)===norm(ctx.user!.email))&&(!candidate.claimedBy||candidate.claimedBy===ctx.user!.userId)){const claimed={...candidate,email:norm(ctx.user!.email),claimedBy:ctx.user!.userId,updatedAt:now()};await db.update('licenses',[{id:candidate.id!,record:claimed as unknown as Record<string,unknown>}]);await indexLicense(candidate.id!,claimed);if(candidate.email&&!candidate.claimedBy)await confirmPasswordEmail(runtimeEnv().DB,ctx.user!.userId,claimed.email);lic={...claimed,id:candidate.id}}}}const access=member?await memberEntitlements(member):isOwner?{licenseId:'owner',modules:MODULES,channels:CHANNELS,status:'active',expiresAt:undefined}:lic&&licenseUsable(lic)?{licenseId:lic.id,modules:lic.modules,channels:lic.channels,status:lic.status,expiresAt:lic.expiresAt}:null;if(!access||!access.channels.includes('desktop'))return error('Esta conta não possui licença para o Desktop.',403);const devices=(await db.list<Device>('devices',{limit:100})).items,existing=devices.find(d=>d.installationId===req.installationId&&d.userId===ctx.user!.userId),limits=member?await limitsForCompany(member.companyId):licenseLimits(lic as unknown as Record<string,unknown>|null),scopeDevices=devices.filter(d=>d.status==='active'&&(member?d.companyId===member.companyId:d.licenseId===access.licenseId));if(member){const topology=await getCompanyStorageTopology(member.companyId),company=await getCompany(member.companyId);try{assertDesktopAdmission(topology,{isPrincipal:!!company&&(String(company.createdBy||'')===ctx.user!.userId||norm(String(company.principalEmail||''))===norm(ctx.user!.email)),otherActiveDevices:scopeDevices.filter(d=>!existing||d.id!==existing.id).length})}catch(e){return error((e as Error).message,409)}}if(!existing&&scopeDevices.length>=limits.maxDevices)return error(`Limite de ${limits.maxDevices} computador(es) atingido para esta licença.`,403);const token=newDeviceToken(),stamp=now(),record:Device={installationId:req.installationId,name:req.deviceName,platform:req.platform,companyId:member?.companyId,projectId:member?.projectId,userId:ctx.user!.userId,email:norm(ctx.user!.email),licenseId:access.licenseId,status:'active',tokenExpiresAt:new Date(Date.now()+DESKTOP_TOKEN_TTL_MS).toISOString(),createdAt:existing?.createdAt||stamp,updatedAt:stamp,lastSeenAt:stamp};let deviceId=existing?.id;if(deviceId)await db.update('devices',[{id:deviceId,record:record as unknown as Record<string,unknown>}]);else{const [created]=await db.add('devices',[record as unknown as Record<string,unknown>]);deviceId=created||undefined}if(!deviceId)return error('Não foi possível registrar este computador.',500);await indexDeviceToken(deviceId,token);await saveDesktopAuth({...req,status:'approved',deviceId,deviceToken:token,updatedAt:stamp});return json({ok:true,device:{id:deviceId,name:record.name}})}],
  'POST /api/desktop/status':[async(ctx)=>{const body=asRecord(ctx.body),requestId=String(body.requestId||''),secret=String(body.secret||''),req=await getDesktopAuth(requestId);if(!req||req.secretHash!==await secretDigest(secret)||req.expiresAt<now())return error('Solicitação de Desktop inválida ou expirada.',404);return json(req.status==='approved'?{status:'approved',deviceToken:req.deviceToken,deviceId:req.deviceId}:{status:'pending',expiresAt:req.expiresAt})}],
  'POST /api/desktop/projects':[async(ctx)=>{
    const session=await deviceContext(String(asRecord(ctx.body).deviceToken||''));
    if(!session?.device.companyId)return error('Desktop sem empresa autorizada.',403);
    const grants=await deviceProjectGrants(session),limits=await limitsForCompany(session.device.companyId);
    const origins=await fieldRdoOrigins(grants.map(({project})=>project.id),session.device.id);
    const projects=grants.map(({project,member,access})=>{
      const source=asRecord((project as Record<string,unknown>).workSource),catalogId=origins.get(project.id);
      const storedId=Number(source.localWorkId),sameDevice=source.sourceDeviceId===session.device.id;
      const identityConflict=sameDevice&&catalogId!==undefined&&Number.isSafeInteger(storedId)&&storedId>0&&storedId!==catalogId;
      const localWorkId=!identityConflict&&sameDevice&&Number.isSafeInteger(storedId)&&storedId>0?storedId
        :!source.sourceDeviceId?catalogId:undefined;
      return{id:project.id,name:project.name,role:member.role,modules:access.modules,
        primary:project.id===session.device.projectId,...(localWorkId===undefined?{}:{localWorkId}),...(identityConflict?{identityConflict:true}:{})};
    });
    return json({projects,limits:{maxProjects:limits.maxProjects,used:await companyProjectCount(session.device.companyId)}});
  }],
  'POST /api/desktop/projects/create':[async(ctx)=>{
    const body=asRecord(ctx.body),session=await deviceContext(String(body.deviceToken||''));
    if(!session?.device.companyId||!session.device.projectId)return error('Desktop sem empresa autorizada.',403);
    if(session.member?.role!=='admin')return error('Apenas o administrador cria obras online.',403);
    if(!session.access.modules.includes('obra360')&&!session.access.modules.includes('rdo'))return error('Obra360 não está liberado para esta licença.',403);
    const name=String(body.name||'').replace(/\s+/g,' ').trim().slice(0,160),localWorkId=Number(body.localWorkId);
    if(!name||!Number.isSafeInteger(localWorkId)||localWorkId<1)return error('Informe a obra local a publicar.',400);
    try{const {project,created}=await createDesktopProject(session,name,localWorkId);return json({project,created},created?201:200)}
    catch(e){if(e instanceof ProjectLimitError)return error(e.message,409);throw e}
  }],
  // Obra online da conta que ainda não corresponde a uma obra do computador.
  'POST /api/desktop/projects/identify':[async(ctx)=>{
    const body=asRecord(ctx.body),session=await deviceContext(String(body.deviceToken||''));
    if(!session?.device.companyId||!session.device.projectId)return error('Desktop sem empresa autorizada.',403);
    if(session.member?.role!=='admin')return error('Apenas o administrador identifica obras online.',403);
    const name=String(body.name||'').replace(/\s+/g,' ').trim().slice(0,160),localWorkId=Number(body.localWorkId);
    if(!name||!Number.isSafeInteger(localWorkId)||localWorkId<1)return error('Informe a obra deste computador.',400);
    if(body.separate===true){
      // A obra online não existe no computador: ela continua no celular e a conta passa a partir de uma obra daqui.
      if(!session.access.modules.includes('obra360')&&!session.access.modules.includes('rdo'))return error('Obra360 não está liberado para esta licença.',403);
      try{
        const {project}=await createDesktopProject(session,name,localWorkId);
        const [device]=await db.get<Device>('devices',[String(session.device.id)]);
        await db.update('devices',[{id:String(session.device.id),record:{...device,projectId:project.id,updatedAt:now()} as unknown as Record<string,unknown>}]);
        return json({project,separated:true});
      }catch(e){if(e instanceof ProjectLimitError)return error(e.message,409);throw e}
    }
    const project=await getProject(session.device.projectId) as (Project&Record<string,unknown>)|null;
    if(!project||project.companyId!==session.device.companyId)return error('Obra online não encontrada.',404);
    const source=asRecord(project.workSource),workSource={sourceDeviceId:session.device.id,localWorkId};
    if(source.localWorkId!==undefined&&(source.sourceDeviceId!==session.device.id||Number(source.localWorkId)!==localWorkId))return json({identified:false});
    // Nunca adivinha: só aceita o mesmo nome ou uma obra online que ninguém usou ainda.
    const empty=!await getMeta(session.device.projectId);
    if(!empty&&sameWorkName(project.name)!==sameWorkName(name))return json({identified:false});
    const {id:_id,...record}=project as Record<string,unknown>;
    await db.update('projects',[{id:session.device.projectId,record:{...record,name:empty?name:project.name,workSource}}]);
    await audit({...(session.member as Member)},{userId:session.device.userId,email:session.device.email},'project_identified_from_desktop',{name,localWorkId,deviceId:session.device.id});
    return json({identified:true,project:{id:session.device.projectId,name:empty?name:project.name,localWorkId}});
  }],
  // Equipe da empresa inteira: uma linha por pessoa, com as obras que ela pode ver.
  'POST /api/desktop/members/company':[async(ctx)=>{
    const session=await deviceContext(String(asRecord(ctx.body).deviceToken||''));
    if(!session||session.member?.role!=='admin'||!session.device.projectId||!session.device.companyId)return error('Apenas Admin pode gerenciar usuários.',403);
    const works=await administeredWorks(session),people=await workPeople(works,session.access);
    return json({members:[...people.values()],projects:works,companyAccess:session.access,storageTopology:await getCompanyStorageTopology(session.device.companyId)});
  }],
  'POST /api/desktop/members/works':[async(ctx)=>{
    const body=asRecord(ctx.body),session=await deviceContext(String(body.deviceToken||''));
    if(!session||session.member?.role!=='admin'||!session.device.projectId||!session.device.companyId)return error('Apenas Admin pode gerenciar usuários.',403);
    const email=norm(String(body.email||'')),works=await administeredWorks(session),wanted=new Set(asArray(body.projectIds).map(String));
    if([...wanted].some(id=>!works.some(work=>work.id===id)))return error('Obra não encontrada nesta empresa.',404);
    if(!wanted.size)return error('Marque ao menos uma obra. Para tirar todo o acesso, use Revogar acesso.',400);
    const actor={userId:session.device.userId,email:session.device.email},companyId=session.device.companyId;
    try{
      await changeMemberWorks({companyId,email,works,requested:[...wanted],source:String(body.fromProjectId||'')});
      await audit(session.member,actor,'desktop_member_works_updated',{targetEmail:email,projectIds:[...wanted]});
      return json({ok:true,projectIds:[...wanted]});
    }catch(e){return error((e as Error).message,409)}
  }],
  'POST /api/desktop/session':[async(ctx)=>{const token=String(asRecord(ctx.body).deviceToken||''),session=await deviceContext(token);if(!session)return error('Dispositivo não autorizado, revogado ou sem licença Desktop.',403);const project=session.device.projectId?await getProject(session.device.projectId):null,company=session.device.companyId?await getCompany(session.device.companyId):null,storageTopology=session.device.companyId?await getCompanyStorageTopology(session.device.companyId):null,desktopStorage=session.member?.desktopStorage??(storageTopology&&storageTopology.mode!=='local-single'?desktopBindingForMember(storageTopology,session.access.channels):null);return json({authorized:true,needsClaim:!session.device.companyId,device:{id:session.device.id,name:session.device.name,status:session.device.status,lastSeenAt:session.device.lastSeenAt},user:{userId:session.device.userId,email:session.device.email},role:session.member?.role||'admin',company,project,access:session.access,webPremium:await desktopPremiumStatus(session),storageTopology,desktopStorage})}],
  'POST /api/desktop/bootstrap/claim':[async(ctx)=>{const body=asRecord(ctx.body),token=String(body.deviceToken||''),session=await deviceContext(token);if(!session)return error('Dispositivo não autorizado.',403);if(session.device.companyId)return error('Este Desktop já está vinculado a uma operação.',409);const companyName=String(body.companyName||'').trim(),projectName=String(body.projectName||'').trim(),customer=String(body.customer||'').trim();if(!companyName||!projectName)return error('Informe empresa e obra.',400);if(norm(session.device.email)!==ownerEmail()&&norm(companyName)===norm(ownerCompany()))return error('Nome reservado à operação Artisys.',409);const licenseId=String(session.access.licenseId||'');const lic=licenseId&&licenseId!=='owner'?await getLicense(licenseId):null;let companyId=lic?.companyId;if(companyId){const linked=await getCompany(companyId);if(!linked||!(String(linked.createdBy||'')===session.device.userId||(norm(String(linked.principalEmail||''))===norm(session.device.email)&&String(linked.licenseId||'')===lic?.id)))return error('Esta licença pertence a outra operação.',409)}else{const [created]=await db.add('companies',[{name:companyName,createdAt:now(),createdBy:session.device.userId,tenantVersion:1,financeWebAddon:false,attendanceTimesheetMode:'disabled',licenseId:licenseId||'owner',licensedModules:session.access.modules,licensedChannels:session.access.channels}]);companyId=created||undefined}if(!companyId)return error('Não foi possível criar a empresa.',500);await grantPasswordCompany(runtimeEnv().DB,session.device.userId,session.device.email,companyId);const projectRecord:Project={companyId,name:projectName,customer:customer||undefined,createdAt:now(),createdBy:session.device.userId},[projectId]=await db.add('projects',[projectRecord as unknown as Record<string,unknown>]);if(!projectId)return error('Não foi possível criar a obra.',500);await upsertMember(projectId,companyId,{email:session.device.email,role:'admin',modules:session.access.modules,channels:session.access.channels});if(lic?.id)await db.update('licenses',[{id:lic.id,record:{...lic,companyId,claimedBy:session.device.userId,updatedAt:now()} as unknown as Record<string,unknown>}]);await db.update('devices',[{id:session.device.id,record:{...session.device,companyId,projectId,updatedAt:now()} as unknown as Record<string,unknown>}]);return json({ok:true,company:{id:companyId,name:companyName},project:{id:projectId,...projectRecord}} ,201)}],
  'POST /api/desktop/members/list':[async(ctx)=>{
    const body=asRecord(ctx.body),session=await projectScoped(await deviceContext(String(body.deviceToken||'')),body.projectId);
    if(!session||session.member?.role!=='admin'||!session.device.projectId||!session.device.companyId)return error('Apenas Admin pode gerenciar usuários.',403);
    const topology=await getCompanyStorageTopology(session.device.companyId),{items}=await db.list<Member>(membersTable(session.device.projectId),{limit:100});
    const members=items.map(m=>memberView(m,session));
    return json({members,companyAccess:session.access,storageTopology:topology});
  }],
  'POST /api/desktop/members/save':[async(ctx)=>{
    const body=asRecord(ctx.body),session=await projectScoped(await deviceContext(String(body.deviceToken||'')),body.projectId);
    if(!session||session.member?.role!=='admin'||!session.device.projectId||!session.device.companyId)return error('Apenas Admin pode gerenciar usuários.',403);
    const email=norm(String(body.email||'')),role=String(body.role||'') as Role,employeeId=body.employeeId?String(body.employeeId):undefined;
    const requestedModules=asArray(body.modules).map(String).filter(x=>MODULES.includes(x)),requestedChannels=asArray(body.channels).map(String).filter(x=>CHANNELS.includes(x));
    if(!/^\S+@\S+\.\S+$/.test(email))return error('Email inválido.',400);
    if(!ROLES.includes(role))return error('Papel inválido.',400);
    if(role==='employee'&&!employeeId)return error('Funcionário precisa estar vinculado a um cadastro.',400);
    const topology=await getCompanyStorageTopology(session.device.companyId),{items:currentMembers}=await db.list<Member>(membersTable(session.device.projectId),{limit:100}),existing=currentMembers.find(m=>norm(m.email)===email);
    try{if(existing)assertAdministrativeTransition({target:existing,nextRole:role,activeAdminCount:currentMembers.filter(m=>m.role==='admin'&&m.status!=='revoked').length})}catch(e){return error((e as Error).message,409)}
    const modules=requestedModules.length?intersect(session.access.modules,requestedModules):intersect(session.access.modules,defaultModules(role));
    let channels=requestedChannels.length?intersect(session.access.channels,requestedChannels):intersect(session.access.channels,defaultChannels(role));
    if(topology.mode==='local-single'){
      if(requestedChannels.includes('desktop'))return error('Esta empresa usa somente este computador. Configure “Vários computadores” antes de liberar Desktop para colaboradores.',409);
      channels=channels.filter(channel=>channel!=='desktop');
    }
    if(!channels.length)return error('Selecione ao menos um canal permitido pela licença.',400);
    const hasPermissions=Object.prototype.hasOwnProperty.call(body,'permissions'),permissionInput=hasPermissions?body.permissions:existing?.permissions;
    let validated;
    try{validated=validatePermissionAdministration({role,modules,channels,permissions:permissionInput??roleTemplate(role),companyModules:session.access.modules,companyChannels:session.access.channels})}catch(e){return error((e as Error).message,400)}
    let desktopStorage:DesktopStorageBinding|null=null;
    try{desktopStorage=desktopBindingForMember(topology,validated.channels)}catch(e){return error((e as Error).message,409)}
    const before=existing?{role:existing.role,modules:existing.modules||defaultModules(existing.role),channels:existing.channels||defaultChannels(existing.role),permissions:existing.permissions}:null;
    const permissions=hasPermissions?validated.storedPermissions:existing?.permissions;
    const member=await upsertMember(session.device.projectId,session.device.companyId,{email,role,employeeId,modules:validated.modules,channels:validated.channels,permissions,desktopStorage});
    const effective=effectivePermissions({role:member.role,customPermissions:member.permissions,modules:member.modules||defaultModules(member.role),channels:member.channels||defaultChannels(member.role),companyModules:session.access.modules,companyChannels:session.access.channels});
    const revision=permissionsRevision(effective),diff=permissionChangeSummary(before||{role:member.role,modules:[],channels:[],permissions:undefined},member);
    await audit(session.member,{userId:session.device.userId,email:session.device.email},'desktop_member_upserted',{targetMemberId:member.id,targetEmail:email,diff,storageTopology:topology,desktopStorage});
    return json({member:{id:member.id,email:member.email,role:member.role,employeeId:member.employeeId,userId:member.userId,joinCode:member.joinCode,status:member.status||'active',modules:member.modules,channels:member.channels,desktopStorage:member.desktopStorage??null,permissions:member.permissions??null,effectivePermissions:effective,permissionsRevision:revision},storageTopology:topology});
  }],
  'POST /api/desktop/members/status':[async(ctx)=>{
    const body=asRecord(ctx.body),session=await projectScoped(await deviceContext(String(body.deviceToken||'')),body.projectId);
    if(!session||session.member?.role!=='admin'||!session.device.projectId||!session.device.companyId)return error('Apenas Admin pode gerenciar usuários.',403);
    const status=String(body.status)==='revoked'?'revoked':'active';
    try{
      const member=await setCanonicalMemberStatus(session.device.projectId,session.device.companyId,String(body.memberId||''),status);
      if(!member)return error('Colaborador não encontrado nesta empresa.',404);
      await audit(session.member,{userId:session.device.userId,email:session.device.email},'desktop_member_status_updated',{targetMemberId:member.id,targetEmail:member.email,status});
      return json({member:{id:member.id,email:member.email,role:member.role,status:member.status}});
    }catch(e){return error((e as Error).message,409)}
  }],
  'POST /api/desktop/storage/topology':[async(ctx)=>{const body=asRecord(ctx.body),session=await deviceContext(String(body.deviceToken||''));if(!session||session.member?.role!=='admin'||!session.device.companyId)return error('Apenas Admin pode alterar a forma de uso dos computadores.',403);const mode=String(body.mode||''),serverId=String(body.serverId||'').trim()||undefined,validateOnly=body.validateOnly===true;if(mode==='local-single'){const devices=(await db.list<Device>('devices',{limit:100})).items.filter(d=>d.companyId===session.device.companyId&&d.status==='active'&&d.id!==session.device.id);if(devices.length)return error(`Existem ${devices.length} outro(s) computador(es) ativo(s). Revogue-os antes de voltar para uso somente neste computador.`,409)}try{const candidate={mode:mode as any,serverId,updatedByDeviceId:session.device.id};const current=await getCompanyStorageTopology(session.device.companyId);assertAdvancedServerEntitlement(candidate,session.access.advancedServer===true,current);if(validateOnly)return json({ok:true,current,candidate});const topology=await setCompanyStorageTopology(session.device.companyId,candidate);return json({storageTopology:topology})}catch(e){return error((e as Error).message,/adicional de licença/.test((e as Error).message)?403:400)}}],
  'POST /api/desktop/devices':[async(ctx)=>{const session=await deviceContext(String(asRecord(ctx.body).deviceToken||''));if(!session||session.member?.role!=='admin'||!session.device.companyId)return error('Apenas Admin pode gerenciar computadores.',403);const {items}=await db.list<Device>('devices',{limit:100});return json({devices:items.filter(d=>d.companyId===session.device.companyId).map(d=>({id:d.id,name:d.name,platform:d.platform,email:d.email,status:d.status,lastSeenAt:d.lastSeenAt,installationId:d.installationId}))})}],
  'POST /api/desktop/devices/revoke':[async(ctx)=>{const body=asRecord(ctx.body),session=await deviceContext(String(body.deviceToken||''));if(!session||session.member?.role!=='admin'||!session.device.companyId)return error('Apenas Admin pode revogar computadores.',403);const targetId=String(body.deviceId||''),[target]=await db.get<Device>('devices',[targetId]);if(!target||target.companyId!==session.device.companyId)return error('Computador não encontrado nesta empresa.',404);await db.update('devices',[{id:targetId,record:{...target,status:'revoked',updatedAt:now()} as unknown as Record<string,unknown>}]);return json({ok:true})}],
  'POST /api/desktop/field/rdo/catalog/origin':[async(ctx)=>{
    const session=await projectScoped(await deviceContext(String(asRecord(ctx.body).deviceToken||'')),asRecord(ctx.body).projectId)
    if(!session?.device.projectId || session.member?.role!=='admin' || !session.access.modules.some(m=>m==='rdo'||m==='obra360'))return error('Consulta não autorizada.',403)
    return json({origin:await fieldRdoOrigin(session.device.projectId,session.device.id)})
  }],
  'POST /api/desktop/field/rdo/catalog/publish':[async(ctx)=>{
    const body=asRecord(ctx.body),session=await projectScoped(await deviceContext(String(body.deviceToken||'')),body.projectId);
    if(!session||!session.device.projectId)return error('Desktop sem obra vinculada.',403);
    const ownerError=await remoteSyncOwnerError(session);if(ownerError)return ownerError;
    if(!session.access.modules.includes('rdo')&&!session.access.modules.includes('obra360'))
      return error('Catálogo não autorizado para este Desktop.',403);
    try{return json({catalog:await publishFieldRdoCatalog(session.device.projectId,session.device.id,body.catalog)})}
    catch(e){return error((e as Error).message,400)}
  }],
  'POST /api/desktop/field/rdo/pending':[async(ctx)=>{
    const body=asRecord(ctx.body),session=await projectScoped(await deviceContext(String(body.deviceToken||'')),body.projectId);
    if(!session||!session.device.projectId)return error('Desktop sem obra vinculada.',403);
    const ownerError=await remoteSyncOwnerError(session);if(ownerError)return ownerError;
    if(!session.access.modules.includes('rdo')&&!session.access.modules.includes('obra360'))return error('Módulo de diário não autorizado.',403);
    await touchDesktopPresence(session.device.projectId,session.device.id).catch(()=>undefined);
    const retryDates=Array.isArray(body.retryDates)?body.retryDates.map(String):[];
    return json({reports:await pendingFieldRdos(session.device.projectId,{retryDates})})
  }],
  'POST /api/desktop/field/rdo/photo':[async(ctx)=>{
    const body=asRecord(ctx.body),session=await projectScoped(await deviceContext(String(body.deviceToken||'')),body.projectId);
    if(!session||!session.device.projectId)return error('Desktop sem obra vinculada.',403);
    const ownerError=await remoteSyncOwnerError(session);if(ownerError)return ownerError;
    if(!session.access.modules.includes('rdo')&&!session.access.modules.includes('obra360'))
      return error('Evidências do diário não autorizadas.',403);
    const date=String(body.date||''),photoId=String(body.id||''),sha=String(body.sha256||'');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!photoId||!sha)return error('Identidade da evidência inválida.',400);
    const day=asRecord(await getDay(session.device.projectId,date));
    if(day.rdoStatus!=='ready_for_desktop')return error('Diário ainda não preparado para integração.',409);
    const linked=asArray(day.photos).map(asRecord).find(p=>String(p.id||'')===photoId&&String(p.sha256||'')===sha);
    if(!linked)return error('A foto não pertence a esta revisão do RDO.',403);
    try{return json({photo:await readFieldPhoto(session.device.projectId,photoId)})}
    catch(e){return error((e as Error).message||'Evidência indisponível.',404)}
  }],
  'POST /api/desktop/field/rdo/reject':[async(ctx)=>{
    const body=asRecord(ctx.body),session=await projectScoped(await deviceContext(String(body.deviceToken||'')),body.projectId);
    if(!session||!session.device.projectId)return error('Desktop sem obra vinculada.',403);
    const ownerError=await remoteSyncOwnerError(session);if(ownerError)return ownerError;
    if(!session.access.modules.includes('rdo')&&!session.access.modules.includes('obra360'))return error('Módulo de diário não autorizado.',403);
    try{return json({receipt:await rejectFieldRdo(session.device.projectId,body,session.device.id)})}
    catch(e){return error((e as Error).message,400)}
  }],
  'POST /api/desktop/field/rdo/ack':[async(ctx)=>{
    const body=asRecord(ctx.body),session=await projectScoped(await deviceContext(String(body.deviceToken||'')),body.projectId);
    if(!session||!session.device.projectId)return error('Desktop sem obra vinculada.',403);
    const ownerError=await remoteSyncOwnerError(session);if(ownerError)return ownerError;
    if(!session.access.modules.includes('rdo')&&!session.access.modules.includes('obra360'))return error('Módulo de diário não autorizado.',403);
    try{
      const receipt=await confirmFieldRdo(session.device.projectId,body,session.device.id);
      await writePlatformAudit({action:'FIELD_RDO_IMPORTED',actorUserId:session.device.userId,actorEmail:session.device.email,companyId:session.device.companyId,projectId:session.device.projectId,entity:'rdos',entityId:String(receipt.localRdoId),source:'desktop',metadata:{date:receipt.date,deviceId:session.device.id,materialRevision:receipt.materialRevision}});
      return json({ok:true,receipt})
    }catch(e){return error((e as Error).message||'Não foi possível confirmar a integração do diário.',409)}
  }],
  'POST /api/desktop/sync/remote-owner':[async(ctx)=>{
    const body=asRecord(ctx.body),session=await projectScoped(await deviceContext(String(body.deviceToken||'')),body.projectId);
    if(!session||!session.device.companyId||!session.device.projectId||session.member?.role!=='admin')return error('Somente o administrador Desktop autorizado pode vincular o coordenador remoto.',403);
    if(!session.access.modules.includes('obra360'))return error('Módulo Obra360 indisponível para sincronização.',403);
    const topology=await getCompanyStorageTopology(session.device.companyId);
    if(topology.mode!=='remote'||!topology.serverId)return error('A empresa ainda não possui uma topologia de servidor próprio remoto ativa.',409);
    if(String(body.serverId||'').trim()!==String(topology.serverId))return error('Identidade do servidor não corresponde ao servidor próprio da empresa.',409);
    const result=await remoteSyncOwners().acquire({
      companyId:session.device.companyId,projectId:session.device.projectId,
      serverId:String(topology.serverId),deviceId:String(session.device.id)
    });
    if(!result.owner)return error('Outro Desktop está designado coordenador desta obra. A troca requer migração assistida para preservar os registros do PWA.',409);
    return json({owner:true,serverId:result.serverId,deviceId:result.deviceId});
  }],
  'POST /api/desktop/sync/pull':[async(ctx)=>{const body=asRecord(ctx.body),session=await projectScoped(await deviceContext(String(body.deviceToken||'')),body.projectId);if(!session)return error('Desktop não autorizado.',403);const ownerError=await remoteSyncOwnerError(session);if(ownerError)return ownerError;if(!session||!session.device.projectId)return error('Desktop sem obra vinculada.',403);if(!session.access.modules.includes('obra360'))return error('Obra360 não está liberado para este Desktop.',403);await touchDesktopPresence(session.device.projectId,session.device.id).catch(()=>undefined);const since=Math.max(0,Number(body.sinceRevision||0)),meta=await getMeta(session.device.projectId),remoteRevision=Number(meta?.revision||0),desktopHead=await getDesktopSyncHead(session.device.projectId);if(remoteRevision<=since)return json({changed:false,remoteRevision,desktopRevision:Number(desktopHead?.revision||0),serverTime:now()});const snapshot=await assembleState(session.device.projectId);return json({changed:true,mode:'snapshot',remoteRevision:snapshot?._remote.revision??remoteRevision,desktopRevision:Number(desktopHead?.revision||0),snapshot,serverTime:now()})}],
  'POST /api/desktop/sync/push':[async(ctx)=>{const body=asRecord(ctx.body),session=await projectScoped(await deviceContext(String(body.deviceToken||'')),body.projectId);if(!session)return error('Desktop não autorizado.',403);const ownerError=await remoteSyncOwnerError(session);if(ownerError)return ownerError;if(!session||!session.device.projectId)return error('Desktop sem obra vinculada.',403);if(!session.access.modules.includes('obra360'))return error('Obra360 não está liberado para este Desktop.',403);const changes=asArray(body.changes).map(asRecord);if(!changes.length)return json({accepted:[],desktopRevision:Number((await getDesktopSyncHead(session.device.projectId))?.revision||0)});if(changes.length>50)return error('Envie no máximo 50 alterações por lote.',400);for(const change of changes){const invalid=validateDesktopChange(change);if(invalid)return error(invalid,400)}const accepted:Record<string,unknown>[]=[];for(const change of changes){const entity=String(change.entity||'');if(!SYNC_ENTITIES.includes(entity))return error(`Entidade não permitida no sync: ${entity}.`,400);const result=await appendDesktopSyncChange(session.device.projectId,session.device.id,change);const bridge=BRIDGE_ENTITIES.includes(entity)?await applyDesktopBridgeChange(session.device.projectId,session.device.id,change,result.revision):{bridged:false};const status='conflict' in bridge&&bridge.conflict===true?'conflict':result.duplicate?'duplicate':'accepted';accepted.push({changeId:String(change.changeId||''),status,...result,...bridge})}const statusCounts=accepted.reduce((m,x)=>{const k=String(x.status||'accepted');m[k]=(m[k]||0)+1;return m},{} as Record<string,number>);await writePlatformAudit({action:'DESKTOP_SYNC',actorUserId:session.device.userId,actorEmail:session.device.email,companyId:session.device.companyId,projectId:session.device.projectId,entity:'desktop_device',entityId:session.device.id,source:'desktop',metadata:{changes:accepted.length,statusCounts}});if(session.device.companyId)await emitIntegrationEvent({type:'desktop.sync.pushed',companyId:session.device.companyId,projectId:session.device.projectId,source:'desktop',entityId:session.device.id,actorUserId:session.device.userId,payload:{changes:accepted.length,statusCounts}});return json({accepted,desktopRevision:Number((await getDesktopSyncHead(session.device.projectId))?.revision||0),serverTime:now()})}],
  'POST /api/desktop/mobile-summary/publish':[async(ctx)=>{const body=asRecord(ctx.body),session=await projectScoped(await deviceContext(String(body.deviceToken||'')),body.projectId);if(!session)return error('Desktop não autorizado.',403);const ownerError=await remoteSyncOwnerError(session);if(ownerError)return ownerError;if(!session||!session.device.projectId)return error('Desktop sem obra vinculada.',403);const summary=asRecord(body.summary),mods=asRecord(summary.modules),allowed:Record<string,unknown>={};for(const module of session.access.modules)if(Object.prototype.hasOwnProperty.call(mods,module))allowed[module]=mods[module];const published={...summary,modules:allowed},record=await publishMobileSummary(session.device.projectId,session.device.id,published);await touchDesktopPresence(session.device.projectId,session.device.id).catch(()=>undefined);let financeReferences=0;if(session.device.companyId&&(session.access.modules.includes('finance')||session.access.modules.includes('rh')||session.access.modules.includes('dre')))financeReferences=(await ingestSummaryFinanceReference(session.device.companyId,undefined,published)).accepted;return json({ok:true,publishedAt:record.publishedAt,financeReferences})}],
  'POST /api/desktop/ai/analyze':[async(ctx)=>{const body=asRecord(ctx.body),session=await deviceContext(String(body.deviceToken||''));if(!session||!session.device.companyId)return error('Desktop sem empresa vinculada.',403);const explicitAdmin=norm(session.device.email)===ownerEmail(),companyAccess=await companyEntitlements(session.device.companyId),individualFinance=explicitAdmin||session.access.modules.includes('finance'),licenseActive=!!companyAccess&&companyAccess.status==='active'&&(!companyAccess.expiresAt||companyAccess.expiresAt>=now());if(!individualFinance||!canUseFinanceAi({licenseActive,licenseModules:companyAccess?.modules||[],isExplicitAdmin:explicitAdmin}))return error('IA Financeira não está liberada para esta licença.',403);try{const output=await desktopAiAnalyze(session.device.companyId,body);await writePlatformAudit({action:'AI_REQUEST',actorUserId:session.device.userId,actorEmail:session.device.email,companyId:session.device.companyId,projectId:session.device.projectId,entity:'ai_analysis',source:'desktop',metadata:{domains:asArray(asRecord(body.route).domains).map(String).slice(0,7),readOnly:true}});return json(output)}catch(e){return error((e as Error).message||'Não foi possível gerar a análise da IA Obra na Mão.',400)}}],
  'POST /api/desktop/finance/read':[async(ctx)=>{const body=asRecord(ctx.body),session=await deviceContext(String(body.deviceToken||''));if(!session||!session.device.companyId)return error('Desktop sem empresa vinculada.',403);if(!session.access.modules.includes('finance'))return error('Financeiro não está liberado para este Desktop.',403);try{return json(await desktopFinanceRead(session.device.companyId,String(body.view||'')))}catch(e){return error((e as Error).message||'Não foi possível consultar o Financeiro.',400)}}],
  'POST /api/desktop/finance/write':[async(ctx)=>{const body=asRecord(ctx.body),session=await deviceContext(String(body.deviceToken||''));if(!session||!session.device.companyId)return error('Desktop sem empresa vinculada.',403);if(!session.access.modules.includes('finance'))return error('Financeiro não está liberado para este Desktop.',403);if(session.member?.role!=='admin')return error('Apenas Admin pode alterar o Financeiro pelo Desktop.',403);try{return json(await desktopFinanceWrite(session.device.companyId,session.device.userId,String(body.action||''),body.input))}catch(e){return error((e as Error).message||'Não foi possível alterar o Financeiro.',400)}}],
  'POST /api/desktop/finance-reference/publish':[async(ctx)=>{const body=asRecord(ctx.body),session=await projectScoped(await deviceContext(String(body.deviceToken||'')),body.projectId);if(!session)return error('Desktop não autorizado.',403);const ownerError=await remoteSyncOwnerError(session);if(ownerError)return ownerError;if(!session||!session.device.projectId||!session.device.companyId)return error('Desktop sem empresa/obra vinculada.',403);if(!session.access.modules.some(m=>['finance','rh','dre'].includes(m)))return error('Desktop sem acesso aos dados administrativos necessários.',403);const obligations=asArray(body.obligations);if(obligations.length>500)return error('Envie no máximo 500 obrigações por lote.',400);const result=await ingestFinanceReference(session.device.companyId,undefined,obligations,'fluxodre-desktop');return json({ok:true,...result})}],
  'POST /api/desktop/sync/conflicts':[async(ctx)=>{const session=await projectScoped(await deviceContext(String(asRecord(ctx.body).deviceToken||'')),asRecord(ctx.body).projectId);if(!session||!session.device.projectId)return error('Desktop sem obra vinculada.',403);return json({conflicts:await listConflicts(session.device.projectId)})}],
  'POST /api/desktop/sync/conflicts/resolve':[async(ctx)=>{const body=asRecord(ctx.body),session=await projectScoped(await deviceContext(String(body.deviceToken||'')),body.projectId);if(!session)return error('Desktop não autorizado.',403);const ownerError=await remoteSyncOwnerError(session);if(ownerError)return ownerError;if(!session||!session.device.projectId||session.member?.role!=='admin')return error('Apenas Admin pode resolver conflitos.',403);const resolution=String(body.resolution||'');if(!['accept_desktop','keep_mobile'].includes(resolution))return error('Resolução inválida.',400);const resolved=await resolveConflict(session.device.projectId,String(body.conflictId||''),resolution as 'accept_desktop'|'keep_mobile',session.device.userId);if(!resolved)return error('Conflito não encontrado.',404);return json({ok:true,conflict:resolved})}],
  'GET /api/mobile/summary':[...secured,async(ctx)=>{const gate=await requireMember(ctx.user!,['admin'],'mobile');if(gate.response)return gate.response;const record=await getMobileSummary(gate.member!.projectId),raw=asRecord(record?.summary),mods=asRecord(raw.modules),allowed:Record<string,unknown>={};for(const module of gate.access!.modules)if(Object.prototype.hasOwnProperty.call(mods,module))allowed[module]=mods[module];return json({summary:{...raw,modules:allowed},publishedAt:record?.publishedAt||null,desktopSeenAt:await desktopSeenAt(gate.member!.projectId).catch(()=>null),access:gate.access})}],
  'GET /api/mobile/sync/conflicts':[...secured,async(ctx)=>{const gate=await requireMember(ctx.user!,['admin'],'mobile','obra360');if(gate.response)return gate.response;return json({conflicts:await listConflicts(gate.member!.projectId)})}],
  'POST /api/mobile/sync/conflicts/resolve':[...secured,async(ctx)=>{const gate=await requireMember(ctx.user!,['admin'],'mobile','obra360');if(gate.response)return gate.response;const body=asRecord(ctx.body),resolution=String(body.resolution||'');if(!['accept_desktop','keep_mobile'].includes(resolution))return error('Resolução inválida.',400);const resolved=await resolveConflict(gate.member!.projectId,String(body.conflictId||''),resolution as 'accept_desktop'|'keep_mobile',ctx.user!.userId);if(!resolved)return error('Conflito não encontrado.',404);await audit(gate.member!,ctx.user!,'sync_conflict_resolved',{conflictId:String(body.conflictId||''),resolution});return json({ok:true,conflict:resolved})}],
  'POST /api/mobile/bridge/update':[...secured,async(ctx)=>{const gate=await requireMember(ctx.user!,['admin','foreman'],'mobile','obra360');if(gate.response)return gate.response;try{const result=await updateMobileBridge(gate.member!.projectId,asRecord(ctx.body),ctx.user!.userId);await audit(gate.member!,ctx.user!,'desktop_bridge_mobile_update',{entity:String(asRecord(ctx.body).entity||''),localId:Number(asRecord(ctx.body).localId||0),revision:result.revision});return json(result)}catch(e){return error((e as Error).message||'Não foi possível atualizar o item.',409)}}],
  'GET /api/owner/devices':[...ownerSecured,async()=>{const {items}=await db.list<Device>('devices',{limit:100});return json({devices:items.map(d=>({id:d.id,name:d.name,platform:d.platform,email:d.email,companyId:d.companyId,status:d.status,lastSeenAt:d.lastSeenAt,installationId:d.installationId}))})}],
  'PUT /api/owner/devices/:id':[...ownerSecured,async(ctx)=>{const [device]=await db.get<Device>('devices',[ctx.params.id]);if(!device)return error('Computador não encontrado.',404);const status=String(asRecord(ctx.body).status)==='active'?'active':'revoked';await db.update('devices',[{id:ctx.params.id,record:{...device,status,updatedAt:now()} as unknown as Record<string,unknown>}]);return json({ok:true,status})}],
  'POST /api/access/claim':[...secured,async(ctx)=>{const current=await resolveMembership(ctx.user!);if(current)return json({role:current.role,membership:current});const body=asRecord(ctx.body),code=String(body.code||'').trim().toUpperCase();if(!/^[A-Z0-9]{8}$/.test(code))return error('Código de acesso inválido.',400);const table=inviteTable(code),{items}=await db.list<Record<string,unknown>>(table,{limit:1}),ref=items[0];if(!ref)return error('Código de acesso inválido ou já utilizado.',404);const projectId=String(ref.projectId||''),memberId=String(ref.projectMemberId||'');const [member]=await db.get<Member>(membersTable(projectId),[memberId]);if(!member||member.joinCode!==code)return error('Convite não encontrado.',404);if(member.status==='revoked')return error('Este convite foi revogado pelo administrador.',403);if(member.userId&&member.userId!==ctx.user!.userId)return error('Este convite já foi utilizado.',409);const oldEmail=member.email,email=norm(ctx.user!.email),stamp=now(),next:Member={...member,email,userId:ctx.user!.userId,name:ctx.user!.name||member.name,joinCode:undefined,claimedAt:stamp,updatedAt:stamp};await db.update(membersTable(projectId),[{id:memberId,record:next as unknown as Record<string,unknown>}]);const oldAccess=await findAccess(oldEmail),oldIds=oldAccess.filter(a=>a.projectId===projectId).map(a=>a.id);if(oldIds.length)await db.delete(accessTable(oldEmail),oldIds);const actual=await findAccess(email),same=actual.find(a=>a.projectId===projectId),accessRecord={...next,projectMemberId:memberId} as unknown as Record<string,unknown>;if(same)await db.update(accessTable(email),[{id:same.id,record:accessRecord}]);else await db.add(accessTable(email),[accessRecord]);await db.delete(table,[ref.id]);await grantPasswordCompany(runtimeEnv().DB,ctx.user!.userId,email,next.companyId);await audit(next,ctx.user!,'access_code_claimed',{role:next.role,employeeId:next.employeeId});return json({role:next.role,membership:{...next,id:memberId}})}],
  'GET /api/projects/mine':[...secured,async(ctx)=>{
    const email=norm(ctx.user!.email);if(!email)return json({projects:[]});
    const items=(await accessOf(ctx.user!)).filter(m=>m.status!=='revoked'&&(!m.userId||m.userId===ctx.user!.userId));
    const current=await resolveMembership(ctx.user!),projects:Array<{id:string;name:string;company:string;role:string;current:boolean}>=[],companies=new Map<string,string>();
    for(const member of items){if(projects.some(p=>p.id===member.projectId))continue;const project=await getProject(member.projectId);if(!project||project.companyId!==member.companyId)continue;if(!companies.has(member.companyId))companies.set(member.companyId,String((await getCompany(member.companyId))?.name||''));projects.push({id:member.projectId,name:project.name,company:companies.get(member.companyId)!,role:member.role,current:member.projectId===current?.projectId})}
    return json({projects});
  }],
  'GET /api/project':[...secured,async(ctx)=>{const gate=await requireMember(ctx.user!,['admin','foreman'], 'mobile','obra360');if(gate.response)return gate.response;const requested=String(ctx.query.date||new Date().toISOString().slice(0,10));await carryForwardActiveAssignments(gate.member!.projectId,requested,ctx.user!.userId);if(await isRevisionCurrent(gate.member!.projectId,ctx.query.since))return json({unchanged:true,revision:Number(ctx.query.since),role:gate.member!.role,access:gate.access});const state=await assembleState(gate.member!.projectId,requested);if(!state)return error('Obra ainda não inicializada.',404);return json({state,role:gate.member!.role,access:gate.access})}],
  'POST /api/project/import':[...secured,async(ctx)=>{const gate=await requireMember(ctx.user!,['admin'],'mobile','obra360');if(gate.response)return gate.response;const body=asRecord(ctx.body),snapshot=asRecord(body.state);if(!snapshot.project||!Array.isArray(snapshot.floors)||!Array.isArray(snapshot.employees))return error('Snapshot local inválido.',400);const revision=await saveSnapshot(gate.member!.projectId,snapshot,ctx.user!.userId,{allowUnversioned:true});await audit(gate.member!,ctx.user!,'local_snapshot_imported',{revision});return json({ok:true,revision})}],
  'PUT /api/project/state':[...secured,async(ctx)=>{
    const gate=await requireMember(ctx.user!,['admin','foreman'],'mobile','obra360');
    if(gate.response)return gate.response;
    const body=asRecord(ctx.body);let input=asRecord(body.state);
    if(body.partial===true){const expanded=await expandPartialSnapshot(gate.member!.projectId,input);if(!expanded)return error('Obra não inicializada.',404);input=expanded}
    if(!input.project)return error('Estado inválido.',400);
    let snapshot=input;
    if(gate.member!.role==='foreman'){
      const matrix=gate.member!.permissions?normalizePermissions(gate.member!.permissions):roleTemplate('foreman');
      if(!matrix.operation.includes('edit'))return error('O encarregado não possui permissão para editar o RDO.',403);
      const dates=Object.keys(asRecord(input.days));
      if(dates.length>40)return error('Envie no máximo 40 dias por atualização.',400);
      const latest=await assembleState(gate.member!.projectId,dates.at(-1));
      if(!latest)return error('Obra não inicializada.',404);
      try{snapshot=restrictForemanSnapshot(input,latest)}catch(e){return error((e as Error).message,403)}
    }
    const revision=await saveSnapshot(gate.member!.projectId,snapshot,ctx.user!.userId);
    return json({ok:true,revision})
  }],
  'POST /api/field/rdo/photos/upload':[...secured,async(ctx)=>{
    const gate=await requireMember(ctx.user!,['admin','foreman'],'mobile','obra360');
    if(gate.response)return gate.response;
    const body=asRecord(ctx.body);
    try{return json({photo:await uploadFieldPhoto({companyId:gate.member!.companyId,
      projectId:gate.member!.projectId,date:String(body.date||''),mimeType:String(body.mimeType||''),
      data:String(body.data||''),clientId:String(body.clientId||''),userId:ctx.user!.userId})})}
    catch(e){return error((e as Error).message,400)}
  }],
  // Voz no campo: devolve só texto/rascunho; o encarregado revisa e salva pelo fluxo normal.
  'POST /api/field/voice/transcribe':[...secured,async(ctx)=>{
    const gate=await requireMember(ctx.user!,['admin','foreman'],'mobile','obra360');
    if(gate.response)return gate.response;
    try{return json(await handleFieldVoice(ctx.env as never,`member:${gate.member!.projectId}:${ctx.user!.userId}`,asRecord(ctx.body)))}
    catch(e){if(e instanceof VoiceError)return error(e.message,e.status);throw e}
  }],
  'GET /api/field/rdo/photos':[...secured,async(ctx)=>{
    const gate=await requireMember(ctx.user!,['admin','foreman'],'mobile','obra360');
    if(gate.response)return gate.response;
    try{return json({photo:await readFieldPhoto(gate.member!.projectId,String(ctx.query.id||''))})}
    catch(e){return error((e as Error).message,404)}
  }],
  'POST /api/field/rdo/photos/delete':[...secured,async(ctx)=>{
    const gate=await requireMember(ctx.user!,['admin','foreman'],'mobile','obra360');
    if(gate.response)return gate.response;
    const body=asRecord(ctx.body),day=asRecord(await getDay(gate.member!.projectId,String(body.date||'')));
    if(day.rdoStatus==='ready_for_desktop')return error('Reabra o RDO antes de excluir uma foto.',409);
    try{return json(await removeFieldPhoto(gate.member!.projectId,String(body.id||''),String(body.date||'')))}
    catch(e){return error((e as Error).message,400)}
  }],
  'GET /api/field/rdo/catalog':[...secured,async(ctx)=>{
    const gate=await requireMember(ctx.user!,['admin','foreman'],'mobile','obra360');
    if(gate.response)return gate.response;
    try{return json({catalog:await getFieldRdoCatalog(gate.member!.projectId,{page:ctx.query.page===undefined?undefined:Number(ctx.query.page),version:ctx.query.version?String(ctx.query.version):undefined})})}catch(e){return error((e as Error).message,409)}
  }],
  'GET /api/field/rdo/receipts':[...secured,async(ctx)=>{
    const gate=await requireMember(ctx.user!,['admin','foreman'],'mobile','obra360');
    if(gate.response)return gate.response;
    return json({receipts:await fieldRdoReceipts(gate.member!.projectId)})
  }],
  'GET /api/project/day':[...secured,async(ctx)=>{
    const gate=await requireMember(ctx.user!,['admin','foreman'],'mobile','obra360');
    if(gate.response)return gate.response;
    const date=String(ctx.query.date||'');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return error('Data de diário inválida.',400);
    const day=await getDay(gate.member!.projectId,date);
    return json({date,day:day||null,exists:!!day})
  }],
  'GET /api/members':[...secured,async(ctx)=>{
    const gate=await requirePortalAdmin(ctx.user!,'obra360');if(gate.response)return gate.response;
    const works=await portalWorks(ctx.user!,gate.member!);
    const projects=ctx.query?.company==='1'?works:works.filter(work=>work.primary);
    const people=await workPeople(projects,gate.access!);
    return json({members:[...people.values()],projects,companyAccess:gate.access,storageTopology:await getCompanyStorageTopology(gate.member!.companyId)});
  }],
  'POST /api/members':[...secured,async(ctx)=>{const gate=await requirePortalAdmin(ctx.user!,'obra360');if(gate.response)return gate.response;const body=asRecord(ctx.body),email=norm(String(body.email||'')),role=String(body.role||'') as Role,employeeId=body.employeeId?String(body.employeeId):undefined,requestedModules=asArray(body.modules).map(String).filter(x=>MODULES.includes(x)),requestedChannels=asArray(body.channels).map(String).filter(x=>CHANNELS.includes(x));if(!/^\S+@\S+\.\S+$/.test(email))return error('Email inválido.',400);if(!ROLES.includes(role))return error('Papel inválido.',400);if(role==='employee'&&!employeeId)return error('Funcionário precisa estar vinculado a um cadastro da equipe.',400);const {items:currentMembers}=await db.list<Member>(membersTable(gate.member!.projectId),{limit:100}),existing=currentMembers.find(m=>norm(m.email)===email);if(employeeId&&existing?.employeeId!==employeeId){const meta=await getMeta(gate.member!.projectId),employees=asArray(meta?.state.employees);if(!employees.some(e=>String(asRecord(e).id)===employeeId))return error('Funcionário não pertence a esta obra.',400)}try{if(existing)assertAdministrativeTransition({target:existing,nextRole:role,activeAdminCount:currentMembers.filter(m=>m.role==='admin'&&m.status!=='revoked').length})}catch(e){return error((e as Error).message,409)}const topology=await getCompanyStorageTopology(gate.member!.companyId),modules=requestedModules.length?requestedModules:intersect(gate.access!.modules,defaultModules(role));let channels=requestedChannels.length?requestedChannels:intersect(gate.access!.channels,defaultChannels(role));if(topology.mode==='local-single'){if(requestedChannels.includes('desktop'))return error('Esta empresa usa somente este computador. Configure “Vários computadores” antes de liberar Desktop para colaboradores.',409);channels=channels.filter(channel=>channel!=='desktop')}const hasPermissions=Object.prototype.hasOwnProperty.call(body,'permissions'),permissionInput=hasPermissions?body.permissions:existing?.permissions;let validated;try{validated=validatePermissionAdministration({role,modules,channels,permissions:permissionInput??roleTemplate(role),companyModules:gate.access!.modules,companyChannels:gate.access!.channels})}catch(e){return error((e as Error).message,400)}if(!validated.channels.length)return error('Selecione ao menos um canal permitido pela licença.',400);let desktopStorage:DesktopStorageBinding|null=null;try{desktopStorage=desktopBindingForMember(topology,validated.channels)}catch(e){return error((e as Error).message,409)}const before=existing?{role:existing.role,modules:existing.modules||defaultModules(existing.role),channels:existing.channels||defaultChannels(existing.role),permissions:existing.permissions}:null,permissions=hasPermissions?validated.storedPermissions:existing?.permissions;
    let member;
    try{
      const works=await portalWorks(ctx.user!,gate.member!);
      if(!works.some(work=>work.primary))return error('Obra não autorizada.',403);
      if(body.projectIds!==undefined&&!Array.isArray(body.projectIds))return error('Obras inválidas.',400);
      const requested=body.projectIds===undefined?undefined:asArray(body.projectIds).map(String);
      member=(await changeMemberWorks({actor:ctx.user!,companyId:gate.member!.companyId,email,works,requested,source:gate.member!.projectId,
        profile:{role,employeeId,modules:validated.modules,channels:validated.channels,permissions,desktopStorage:desktopStorage??undefined}})).member;
    }catch(e){return error((e as Error).message,409)}
    const effective=effectivePermissions({role:member.role,customPermissions:member.permissions,modules:member.modules||defaultModules(member.role),channels:member.channels||defaultChannels(member.role),companyModules:gate.access!.modules,companyChannels:gate.access!.channels}),revision=permissionsRevision(effective),diff=permissionChangeSummary(before||{role:member.role,modules:[],channels:[],permissions:undefined},member);await audit(gate.member!,ctx.user!,'member_permissions_updated',{targetMemberId:member.id,targetEmail:email,diff,storageTopology:topology,desktopStorage});return json({member:{id:member.id,projectId:member.projectId,email:member.email,role:member.role,employeeId:member.employeeId,userId:member.userId,joinCode:member.joinCode,status:member.status||'active',modules:member.modules,channels:member.channels,desktopStorage:member.desktopStorage??null,permissions:member.permissions??null,effectivePermissions:effective,permissionsRevision:revision},storageTopology:topology})}],
  'PUT /api/members/:id/status':[...secured,async(ctx)=>{
    const gate=await requirePortalAdmin(ctx.user!,'obra360');if(gate.response)return gate.response;
    const status=asRecord(ctx.body).status;
    if(status!=='active'&&status!=='revoked')return error('Situação inválida.',400);
    try{
      const [target]=await db.get<Member>(membersTable(gate.member!.projectId),[String(ctx.params.id||'')]);
      if(!target||target.companyId!==gate.member!.companyId)return error('Colaborador não encontrado nesta empresa.',404);
      const works=await portalWorks(ctx.user!,gate.member!);
      if(!works.some(w=>w.id===gate.member!.projectId))return error('Acesso não autorizado.',403);
      const {member}=await changeMemberWorks({actor:ctx.user!,companyId:target.companyId,works,email:norm(target.email),source:gate.member!.projectId,status});
      await audit(gate.member!,ctx.user!,'member_status_updated',{targetMemberId:member.id,targetEmail:member.email,status});
      return json({member:{id:member.id,email:member.email,role:member.role,status:member.status}});
    }catch(e){return error((e as Error).message,409)}
  }],
  'POST /api/attendance':[...secured,async(ctx)=>{const gate=await requireMember(ctx.user!,['admin','foreman'],'mobile','obra360');if(gate.response)return gate.response;const body=asRecord(ctx.body),date=String(body.date||''),employeeId=String(body.employeeId||''),status=String(body.status||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!employeeId||!['present','absent','unmarked'].includes(status))return error('Apontamento de presença inválido.',400);const meta=await getMeta(gate.member!.projectId);if(!meta)return error('Obra não inicializada.',409);const employees=asArray(meta.state.employees).map(e=>({...asRecord(e)})),employee=employees.find(e=>String(e.id)===employeeId);/* Canonical people come from the Desktop catalog; their attendance is reviewed in the Desktop Ponto. */const canonicalPerson=employee?null:asArray(asRecord(await getFieldRdoCatalog(gate.member!.projectId).catch(()=>null)).employees).map(asRecord).find(e=>String(e.id)===employeeId);if(!employee&&!canonicalPerson)return error('Funcionário não encontrado.',404);const day=asRecord((await getDay(gate.member!.projectId,date))||{date,presentCount:0,absentCount:0,assignments:[],events:[],note:'',plans:[],sessions:[]}),attendance={...asRecord(day.attendance)},previous=String(attendance[employeeId]||'unmarked');attendance[employeeId]=status;day.attendance=attendance;day.presentCount=Object.values(attendance).filter(v=>v==='present').length;day.absentCount=Object.values(attendance).filter(v=>v==='absent').length;if(employee){let comp=Number(employee.compensationDays||0);if(previous!=='absent'&&status==='absent')comp++;if(previous==='absent'&&status!=='absent')comp=Math.max(0,comp-1);employee.compensationDays=comp;employee.attendance=status;meta.state.employees=employees;}const dayKeys=Array.from(new Set([...(meta.dayKeys||[]),date])).sort();await persistMeta(gate.member!.projectId,{...meta,state:meta.state,dayKeys,revision:meta.revision+1,updatedAt:now(),updatedBy:ctx.user!.userId});await saveDay(gate.member!.projectId,date,day,ctx.user!.userId);await audit(gate.member!,ctx.user!,'attendance_changed',{date,employeeId,status});await emitIntegrationEvent({type:'rh.attendance.changed',companyId:gate.member!.companyId,projectId:gate.member!.projectId,source:'obra360',entityId:employeeId,actorUserId:ctx.user!.userId,payload:{date,status}});return json({day,employee})}],
  'GET /api/my-tasks':[...secured,async(ctx)=>{const gate=await requireMember(ctx.user!,['employee'],'mobile','obra360');if(gate.response)return gate.response;const employeeId=gate.member!.employeeId;if(!employeeId)return error('Seu acesso ainda não está vinculado a um funcionário.',409);const meta=await getMeta(gate.member!.projectId);if(!meta)return error('Obra não inicializada.',409);const employees=asArray(meta.state.employees).map(asRecord),employee=employees.find(e=>String(e.id)===employeeId);if(!employee)return error('Funcionário vinculado não encontrado.',404);const today=String(ctx.query.today||new Date().toISOString().slice(0,10)),tasks:Record<string,unknown>[]=[];for(let i=0;i<7;i++){const date=dateShift(today,i),day=asRecord((await getDay(gate.member!.projectId,date))||{}),plans=asArray(day.plans).map(asRecord);for(const p of plans){const ids=asArray(p.employeeIds).map(String);if(ids.includes(employeeId))tasks.push({id:p.id||`${date}-${tasks.length}`,date,service:p.service,floor:p.floor,startTime:p.startTime||asRecord(meta.state.settings).defaultWorkStart||'07:30',note:p.note||'',source:'plan'})}if(i===0&&!tasks.some(t=>t.date===date)){const front=parseFront(employee.frontKey);if(front)tasks.push({id:`front-${employeeId}-${date}`,date,service:front.service,floor:front.floor,startTime:asRecord(meta.state.settings).defaultWorkStart||'07:30',note:'Frente atual vinculada',source:'front'})}}const project=await getProject(gate.member!.projectId);return json({employee:{id:employeeId,name:employee.name},project:{name:project?.name||'Obra'},tasks})}],
});
