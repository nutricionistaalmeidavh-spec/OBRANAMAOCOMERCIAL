/**
 * Alcance das senhas criadas por convite.
 * O convite prova que a empresa conhece a pessoa, não que a pessoa é dona do e-mail. Por isso a senha criada
 * com ele só abre as empresas cujos códigos foram apresentados. `null` = e-mail comprovado (licença ou painel).
 */
type DB=D1Database;
const norm=(value:unknown)=>String(value||'').trim().toLowerCase();
const ready=new WeakSet<object>();
export const isPasswordIdentity=(userId:unknown)=>String(userId||'').startsWith('pwd:');

export async function ensurePasswordScope(db:DB){
  if(ready.has(db as object))return;
  const columns=(await db.prepare('PRAGMA table_info(password_credentials)').all<{name:string}>()).results||[];
  if(!columns.length)return;
  if(!columns.some(column=>column.name==='company_scope')){
    try{await db.prepare('ALTER TABLE password_credentials ADD COLUMN company_scope TEXT').run()}
    catch(cause){if(!/duplicate column/i.test(String((cause as Error)?.message)))throw cause}
  }
  ready.add(db as object);
}
export function parseCompanyScope(value:unknown):string[]|null{
  if(value===null||value===undefined)return null;
  try{const parsed=JSON.parse(String(value));return Array.isArray(parsed)?parsed.map(String).filter(Boolean):[]}catch{return[]}
}
/** Empresas que esta sessão pode abrir; `undefined` quando não há restrição. Senha inexistente não abre nada. */
export async function sessionCompanyScope(db:DB,userId:string,email:string):Promise<string[]|undefined>{
  if(!isPasswordIdentity(userId))return undefined;
  await ensurePasswordScope(db);
  let row:{company_scope:string|null}|null;
  try{row=await db.prepare('SELECT company_scope FROM password_credentials WHERE email=?').bind(norm(email)).first<{company_scope:string|null}>()}
  catch(cause){if(/no such table/i.test(String((cause as Error)?.message)))return[];throw cause}
  if(!row)return[];
  return parseCompanyScope(row.company_scope)??undefined;
}
/** A pessoa apresentou o convite ou criou a empresa com esta mesma senha. */
export async function grantPasswordCompany(db:DB,userId:string,email:string,companyId:string){
  if(!companyId)return;
  const scope=await sessionCompanyScope(db,userId,email);
  if(!scope||scope.includes(companyId))return;
  await db.prepare(`UPDATE password_credentials SET company_scope=json_insert(company_scope,'$[#]',?) WHERE email=? AND company_scope IS NOT NULL AND json_valid(company_scope)`).bind(companyId,norm(email)).run();
}
/** Código enviado ao próprio e-mail: a senha passa a valer para tudo o que é desse e-mail. */
export async function confirmPasswordEmail(db:DB,userId:string,email:string){
  if(!isPasswordIdentity(userId))return;
  await ensurePasswordScope(db);
  await db.prepare('UPDATE password_credentials SET company_scope=NULL WHERE email=?').bind(norm(email)).run();
}
