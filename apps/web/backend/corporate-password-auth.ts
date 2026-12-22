import { ensurePasswordScope, grantPasswordCompany, parseCompanyScope } from './password-scope';
import { activationCode } from './license-service';
import { ACCOUNT_LOCKED, accountGuard } from './login-guard';
import { createPasswordRecord, sha256Hex, type PasswordRecord, verifyPasswordRecord } from './password-credentials';

type Env={DB:D1Database;OWNER_EMAIL?:string;DEBORA_CENTRAL_EMAIL?:string};
type PlatformAccess={snapshot:string;id:string;email:string;name?:string;platformRole:'superadmin'|'user';status:'pending'|'active'|'blocked';companyIds:string[];projectIds:string[];systems:Record<string,{enabled:boolean;role:string}>;provisionalCode?:string;claimedBy?:string;sessionVersion?:number;createdAt:string;updatedAt:string};
type License={snapshot:string;id:string;email?:string;code:string;status:'active'|'revoked';expiresAt?:string;claimedBy?:string;companyId?:string;updatedAt?:string};
const SESSION_TTL_MS=24*60*60*1000;
const SESSION_MAX_AGE=Math.floor(SESSION_TTL_MS/1000);
const now=()=>new Date().toISOString();
const norm=(value:unknown)=>String(value||'').trim().toLowerCase();
const safe=(value:string)=>value.replace(/[^a-zA-Z0-9_-]/g,'_');
function hashKey(value:string){let h=2166136261;for(let i=0;i<value.length;i++){h^=value.charCodeAt(i);h=Math.imul(h,16777619)}return(h>>>0).toString(16)}
const platformEmailIndex=(email:string)=>`platform_access_email_${hashKey(norm(email))}`;
const legacyCodeIndex=(code:string)=>`platform_access_code_${safe(code.toUpperCase())}`;
const licenseEmailIndex=(email:string)=>`license_email_${safe(norm(email).slice(0,28))}_${hashKey(norm(email))}`;

function json(value:unknown,status=200,extra?:HeadersInit){
  const headers=new Headers({'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'same-origin',...extra});
  return new Response(JSON.stringify(value),{status,headers});
}
const fail=(message:string,status=400)=>json({error:message},status);
function cookie(request:Request,name:string){for(const part of (request.headers.get('cookie')||'').split(';')){const [key,...value]=part.trim().split('=');if(key===name)return decodeURIComponent(value.join('='))}return''}
async function ensureSchema(env:Env){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS password_credentials(
    email TEXT PRIMARY KEY,
    algorithm TEXT NOT NULL,
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    iterations INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    company_scope TEXT
  )`).run();
  await ensurePasswordScope(env.DB);
}
type Credential=PasswordRecord&{companyScope:string[]|null};
async function credential(env:Env,email:string):Promise<Credential|null>{
  await ensureSchema(env);
  const row=await env.DB.prepare('SELECT algorithm,salt,password_hash,iterations,created_at,updated_at,company_scope FROM password_credentials WHERE email=?').bind(norm(email)).first<any>();
  return row?{algorithm:row.algorithm,salt:row.salt,hash:row.password_hash,iterations:Number(row.iterations),createdAt:row.created_at,updatedAt:row.updated_at,companyScope:parseCompanyScope(row.company_scope)}:null;
}
async function saveCredential(env:Env,email:string,record:PasswordRecord){
  await ensureSchema(env);
  await env.DB.prepare(`INSERT INTO password_credentials(email,algorithm,salt,password_hash,iterations,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET algorithm=excluded.algorithm,salt=excluded.salt,password_hash=excluded.password_hash,iterations=excluded.iterations,updated_at=excluded.updated_at`)
    .bind(norm(email),record.algorithm,record.salt,record.hash,record.iterations,record.createdAt,record.updatedAt).run();
}
async function platformAccess(env:Env,email:string):Promise<PlatformAccess|null>{
  // O índice é um resumo curto: só vale a credencial cujo e-mail completo confere.
  const refs=await env.DB.prepare('SELECT record_json FROM kv_records WHERE collection=? ORDER BY updated_at DESC LIMIT 50').bind(platformEmailIndex(email)).all<{record_json:string}>();
  for(const ref of refs.results||[]){
    let accessId='';try{accessId=String(JSON.parse(ref.record_json).accessId||'')}catch{}if(!accessId)continue;
    const row=await env.DB.prepare("SELECT id,record_json FROM kv_records WHERE collection='platform_accesses' AND id=?").bind(accessId).first<{id:string;record_json:string}>();
    if(!row)continue;try{const access=JSON.parse(row.record_json) as PlatformAccess;if(norm(access.email)===norm(email))return{...access,id:row.id,snapshot:row.record_json}}catch{}
  }
  return null;
}
async function licenseByEmail(env:Env,email:string):Promise<License|null>{
  const refs=await env.DB.prepare('SELECT record_json FROM kv_records WHERE collection=? ORDER BY updated_at DESC LIMIT 50').bind(licenseEmailIndex(email)).all<{record_json:string}>();
  for(const row of refs.results||[]){let licenseId='';try{licenseId=String(JSON.parse(row.record_json).licenseId||'')}catch{}if(!licenseId)continue;const lic=await env.DB.prepare("SELECT id,record_json FROM kv_records WHERE collection='licenses' AND id=?").bind(licenseId).first<{id:string;record_json:string}>();if(!lic)continue;try{const parsed={...JSON.parse(lic.record_json),id:lic.id,snapshot:lic.record_json} as License;if(norm(parsed.email)===norm(email)&&parsed.status==='active'&&(!parsed.expiresAt||parsed.expiresAt>=now()))return parsed}catch{}}
  return null;
}
/** Apply existing corporate account restrictions to passkey sessions, without changing Google onboarding. */
export async function corporatePasskeyEligible(env:Env,subject:string,email:string){
  const access=await platformAccess(env,email);
  if(access&&access.status!=='active')return false;
  return !subject.startsWith('pwd:')||!!access||!!(await licenseByEmail(env,email));
}
async function sessionUser(env:Env,request:Request){
  const sessionId=cookie(request,'obn_session');if(!sessionId)return null;
  const row=await env.DB.prepare('SELECT user_id,email,name,expires_at FROM auth_sessions WHERE id=?').bind(sessionId).first<{user_id:string;email:string;name:string;expires_at:string}>();
  if(!row||row.expires_at<now())return null;return{userId:row.user_id,email:row.email,name:row.name||''};
}
async function stableUserId(email:string){return'pwd:'+(await sha256Hex(norm(email))).slice(0,24)}
async function createSession(env:Env,email:string,name?:string,extra:Record<string,unknown>={}){
  const normalized=norm(email),userId=await stableUserId(normalized),sessionId=crypto.randomUUID().replace(/-/g,'')+crypto.randomUUID().replace(/-/g,''),stamp=now(),expiresAt=new Date(Date.now()+SESSION_TTL_MS).toISOString();
  await env.DB.prepare('INSERT INTO auth_sessions(id,user_id,email,name,expires_at,created_at) VALUES(?,?,?,?,?,?)').bind(sessionId,userId,normalized,name||'',expiresAt,stamp).run();
  const headers=new Headers({'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'same-origin'});
  headers.append('set-cookie',`obn_session=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}`);
  headers.append('set-cookie',`obn_auth=1; Path=/; Secure; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}`);
  return new Response(JSON.stringify({ok:true,user:{userId,email:normalized,name:name||''},...extra}),{status:200,headers});
}
async function consumeRateLimit(env:Env,request:Request,scope:string,limit:number,windowSeconds:number){
  const rawIp=(request.headers.get('cf-connecting-ip')||request.headers.get('x-forwarded-for')||'unknown').split(',')[0].trim(),bucket=Math.floor(Date.now()/1000/windowSeconds),key=`${scope}:${(await sha256Hex(rawIp)).slice(0,16)}`;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS api_rate_limits(key TEXT NOT NULL,bucket INTEGER NOT NULL,count INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL,PRIMARY KEY(key,bucket))`).run();
  await env.DB.prepare(`INSERT INTO api_rate_limits(key,bucket,count,updated_at) VALUES(?,?,1,?) ON CONFLICT(key,bucket) DO UPDATE SET count=count+1,updated_at=excluded.updated_at`).bind(key,bucket,now()).run();
  const row=await env.DB.prepare('SELECT count FROM api_rate_limits WHERE key=? AND bucket=?').bind(key,bucket).first<{count:number}>();return Number(row?.count||1)<=limit;
}
async function readBody(request:Request){try{return await request.json() as Record<string,unknown>}catch{return{}}}
const validLicenseCode=(license:License,code:string)=>!!activationCode(code)&&license.code===code;
async function login(request:Request,env:Env){
  if(!await consumeRateLimit(env,request,'auth-password',10,600))return fail('Muitas tentativas. Aguarde antes de tentar novamente.',429);
  const body=await readBody(request),email=norm(body.email),password=String(body.password||'');if(!/^\S+@\S+\.\S+$/.test(email)||!password)return fail('E-mail ou senha inválidos.',401);
  const guard=await accountGuard(env.DB,request,'corporate:'+email);if(!await guard.allowed())return fail(ACCOUNT_LOCKED,429);
  const record=await credential(env,email);if(!record||!await verifyPasswordRecord(password,record))return fail('E-mail ou senha inválidos.',401);
  await guard.succeeded();
  const access=await platformAccess(env,email);if(access?.status==='blocked')return fail('Acesso bloqueado. Procure o administrador.',403);if(access&&access.status!=='active')return fail('Primeiro acesso pendente. Use seu código de liberação.',403);
  if(!access&&!await licenseByEmail(env,email))return fail('Acesso ainda não configurado para esta conta.',403);
  return createSession(env,email,access?.name);
}
type MemberInvite={refId:string;refSnapshot:string;memberId:string;memberSnapshot:string;projectId:string;companyId:string;member:Record<string,unknown>};
async function memberInviteByCode(env:Env,email:string,code:string):Promise<MemberInvite|null>{
  if(!/^[A-Z0-9]{8}$/.test(code))return null;
  const table=`invite_${safe(code)}`;
  const refRow=await env.DB.prepare('SELECT id,record_json FROM kv_records WHERE collection=? ORDER BY updated_at DESC LIMIT 1').bind(table).first<{id:string;record_json:string}>();
  if(!refRow?.record_json)return null;
  let ref:Record<string,unknown>;try{ref=JSON.parse(refRow.record_json)}catch{return null}
  const projectId=String(ref.projectId||''),companyId=String(ref.companyId||''),memberId=String(ref.projectMemberId||'');
  if(!projectId||!companyId||!memberId||String(ref.code||'').toUpperCase()!==code)return null;
  const memberRow=await env.DB.prepare('SELECT record_json FROM kv_records WHERE collection=? AND id=? LIMIT 1').bind(`members_${safe(projectId)}`,memberId).first<{record_json:string}>();
  if(!memberRow?.record_json)return null;
  let member:Record<string,unknown>;try{member=JSON.parse(memberRow.record_json)}catch{return null}
  if(norm(String(member.email||''))!==email||String(member.joinCode||'').toUpperCase()!==code||member.userId)return null;
  return{refId:refRow.id,refSnapshot:refRow.record_json,memberId,memberSnapshot:memberRow.record_json,projectId,companyId,member};
}

/** O dono do e-mail assume a senha que um convite havia criado; quem a usava antes perde o acesso. */
async function recoverCredential(env:Env,input:{email:string;userId:string;password:string;previous:Credential;access:PlatformAccess|null;license:License|null;code:string;name?:string}){
  const {email,userId,previous}=input,record=await createPasswordRecord(input.password),stamp=now();
  const source=input.license||input.access!,collection=input.license?'licenses':'platform_accesses';
  const winner=`EXISTS(SELECT 1 FROM password_credentials WHERE email=? AND password_hash=? AND salt=?)`,won=[email,record.hash,record.salt];
  const statements:any[]=[env.DB.prepare(`UPDATE password_credentials SET algorithm=?,salt=?,password_hash=?,iterations=?,updated_at=?,company_scope=NULL
    WHERE email=? AND password_hash=? AND EXISTS(SELECT 1 FROM kv_records WHERE collection=? AND id=? AND record_json=?)`)
    .bind(record.algorithm,record.salt,record.hash,record.iterations,stamp,email,previous.hash,collection,source.id,source.snapshot),
    env.DB.prepare(`DELETE FROM auth_sessions WHERE user_id=? AND ${winner}`).bind(userId,...won)];
  if(await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='passkey_credentials'").first())
    statements.push(env.DB.prepare(`DELETE FROM passkey_credentials WHERE scope='corporate' AND subject=? AND ${winner}`).bind(userId,...won));
  if(input.access)statements.push(
    env.DB.prepare(`UPDATE kv_records SET record_json=json_set(json_remove(record_json,'$.provisionalCode'),'$.status','active','$.claimedBy',?,'$.updatedAt',?),updated_at=? WHERE collection='platform_accesses' AND id=? AND ${winner}`).bind(userId,stamp,stamp,input.access.id,...won),
    env.DB.prepare(`DELETE FROM kv_records WHERE collection=? AND ${winner}`).bind(legacyCodeIndex(input.code),...won));
  if(input.license)statements.push(env.DB.prepare(`UPDATE kv_records SET record_json=json_set(record_json,'$.claimedBy',?,'$.updatedAt',?),updated_at=? WHERE collection='licenses' AND id=? AND ${winner}`).bind(userId,stamp,stamp,input.license.id,...won));
  const [changed]=await env.DB.batch(statements);
  if(Number(changed?.meta?.changes||0)!==1)return fail('Liberação alterada durante o acesso. Tente novamente.',409);
  return createSession(env,email,input.name,{accessPurpose:'company-activation'});
}

async function firstAccess(request:Request,env:Env){
  if(!await consumeRateLimit(env,request,'auth-first-access',6,900))return fail('Muitas tentativas. Aguarde antes de tentar novamente.',429);
  const body=await readBody(request),email=norm(body.email),code=String(body.code||'').trim().toUpperCase(),password=String(body.password||''),accessPurpose=String(body.accessPurpose||'').trim();
  if(!/^\S+@\S+\.\S+$/.test(email)||!code||password.length<8)return fail('Informe e-mail, código de liberação e uma senha inicial com ao menos 8 caracteres.',400);
  if(accessPurpose&&!['company-activation','member-invitation'].includes(accessPurpose))return fail('Tipo de primeiro acesso inválido.',400);
  const guard=await accountGuard(env.DB,request,'first-access:'+email);if(!await guard.allowed())return fail(ACCOUNT_LOCKED,429);
  const access=await platformAccess(env,email);
  if(access?.platformRole==='superadmin')return fail('Use o método administrativo de autenticação.',403);
  if(access?.status==='blocked')return fail('Acesso bloqueado. Procure o administrador.',403);
  const [license,invite]=await Promise.all([licenseByEmail(env,email),memberInviteByCode(env,email,code)]);
  const legacyMatch=!!access?.provisionalCode&&access.provisionalCode===code,licenseMatch=!!license&&validLicenseCode(license,code),inviteMatch=!!invite;
  if(!legacyMatch&&!licenseMatch&&!inviteMatch)return fail('Código de liberação inválido.',401);
  if(accessPurpose==='company-activation'&&inviteMatch)return fail('Este código é um convite para uma empresa existente. Escolha “Recebi um convite”.',400);
  if(accessPurpose==='member-invitation'&&!inviteMatch)return fail('Este código ativa uma nova empresa. Escolha “Ativar uma nova empresa”.',400);

  const existingCredential=await credential(env,email),userId=await stableUserId(email);
  // Código enviado para este e-mail e ainda não usado: prova quem é o dono, mesmo que um convite já tenha criado a senha.
  const emailProven=legacyMatch||(licenseMatch&&!license!.claimedBy);
  if(!emailProven&&[env.OWNER_EMAIL,env.DEBORA_CENTRAL_EMAIL].some(value=>norm(value)===email))return fail('Use o método administrativo de autenticação.',403);
  if(existingCredential?.companyScope&&emailProven)return recoverCredential(env,{email,userId,password,previous:existingCredential,access:legacyMatch?access!:null,license:licenseMatch&&!license!.claimedBy?license!:null,code,name:access?.name});
  if(existingCredential){
    if(inviteMatch&&await verifyPasswordRecord(password,existingCredential)){
      await grantPasswordCompany(env.DB,userId,email,invite!.companyId);
      return createSession(env,email,String(invite!.member.name||access?.name||''),{accessPurpose:'member-invitation'});
    }
    return fail('O primeiro acesso desta conta já foi concluído. Entre com e-mail e senha.',409);
  }

  if(license?.claimedBy&&license.claimedBy!==userId)return fail('Este código de liberação já foi utilizado.',409);
  const record=await createPasswordRecord(password),stamp=now();
  const statements:any[]=[];
  if(inviteMatch){
    statements.push(env.DB.prepare(`INSERT INTO password_credentials(email,algorithm,salt,password_hash,iterations,created_at,updated_at,company_scope)
      SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM kv_records WHERE collection=? AND id=? AND record_json=?)
      AND EXISTS(SELECT 1 FROM kv_records WHERE collection=? AND id=? AND record_json=?)
      ON CONFLICT(email) DO NOTHING`).bind(email,record.algorithm,record.salt,record.hash,record.iterations,record.createdAt,record.updatedAt,emailProven?null:JSON.stringify([invite!.companyId]),
        `invite_${safe(code)}`,invite!.refId,invite!.refSnapshot,`members_${safe(invite!.projectId)}`,invite!.memberId,invite!.memberSnapshot));
  }else{
    const source=licenseMatch?license!:access!;
    const sourceCollection=licenseMatch?'licenses':'platform_accesses';
    statements.push(env.DB.prepare(`INSERT INTO password_credentials(email,algorithm,salt,password_hash,iterations,created_at,updated_at)
      SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM kv_records WHERE collection=? AND id=? AND record_json=?)
      AND (? IS NULL OR EXISTS(SELECT 1 FROM kv_records WHERE collection='platform_accesses' AND id=? AND record_json=?))
      ON CONFLICT(email) DO NOTHING`).bind(email,record.algorithm,record.salt,record.hash,record.iterations,record.createdAt,record.updatedAt,
        sourceCollection,source.id,source.snapshot,access?.id||null,access?.id||null,access?.snapshot||null));
  }
  const winner=`EXISTS(SELECT 1 FROM password_credentials WHERE email=? AND password_hash=? AND salt=?)`;
  if(access&&legacyMatch){
    statements.push(env.DB.prepare(`UPDATE kv_records SET record_json=json_set(json_remove(record_json,'$.provisionalCode'),'$.status','active','$.claimedBy',?,'$.updatedAt',?),updated_at=?
      WHERE collection='platform_accesses' AND id=? AND ${winner}`).bind(userId,stamp,stamp,access.id,email,record.hash,record.salt));
    statements.push(env.DB.prepare(`DELETE FROM kv_records WHERE collection=? AND ${winner}`).bind(legacyCodeIndex(code),email,record.hash,record.salt));
  }
  if(licenseMatch&&!license!.claimedBy){
    statements.push(env.DB.prepare(`UPDATE kv_records SET record_json=json_set(record_json,'$.claimedBy',?,'$.updatedAt',?),updated_at=?
      WHERE collection='licenses' AND id=? AND ${winner}`).bind(userId,stamp,stamp,license!.id,email,record.hash,record.salt));
  }
  const results=await env.DB.batch(statements);
  if(Number(results[0]?.meta?.changes||0)!==1)return fail('Primeiro acesso já concluído ou liberação alterada. Entre com sua senha ou consulte o administrador.',409);
  return createSession(env,email,String(invite?.member.name||access?.name||''),inviteMatch?{accessPurpose:'member-invitation'}:{accessPurpose:'company-activation'});
}
async function changePassword(request:Request,env:Env){
  const user=await sessionUser(env,request);if(!user)return fail('Autenticação necessária.',401);
  const body=await readBody(request),current=String(body.currentPassword||''),next=String(body.newPassword||'');
  if(next.length<8)return fail('A nova senha deve ter ao menos 8 caracteres.',400);
  const guard=await accountGuard(env.DB,request,'corporate:'+norm(user.email));if(!await guard.allowed())return fail(ACCOUNT_LOCKED,429);
  const record=await credential(env,user.email);if(!record||!await verifyPasswordRecord(current,record))return fail('Senha atual inválida.',401);
  await saveCredential(env,user.email,await createPasswordRecord(next));await guard.succeeded();
  // Só o aparelho que trocou a senha continua conectado.
  await env.DB.prepare('DELETE FROM auth_sessions WHERE lower(email)=? AND id<>?').bind(norm(user.email),cookie(request,'obn_session')).run();
  return json({ok:true});
}

export async function handleCorporatePasswordAuth(request:Request,env:Env):Promise<Response|null>{
  const url=new URL(request.url);if(request.method==='POST'&&url.pathname==='/api/auth/password/login')return login(request,env);if(request.method==='POST'&&url.pathname==='/api/auth/password/first-access')return firstAccess(request,env);if(request.method==='POST'&&url.pathname==='/api/auth/password/change')return changePassword(request,env);return null;
}
