import {scopedWrite} from './premium-scoped-write.mjs';
import {scopedRead} from './premium-scoped-read.mjs';
import {companyAccess,dispatchClass} from './premium-work-scope.mjs';
import {onlineProjects,reconcileWorks,refreshVerifiedLinks} from './premium-work-links.mjs';
import { durableSqlitePort, initializeTenant } from '../../../packages/domain-core/sqlite-port.mjs';
import { initializeOperationalSchema ,ensureOperationalSchema} from './premium-operational-schema.mjs';
import { writePremiumBackup, restorePremiumBackupToEmpty ,listPremiumBackups,restorePremiumBackupOver} from './premium-backup.mjs';
import { companyWebAccess, isOwnCompany } from '../backend/web-premium-entitlement';
import {executePremiumSync,premiumSyncInfo,startPremiumWeb,assertWebEditingReady,openWebEditing,PremiumSyncError} from './premium-sync-service.mjs';
import {isPremiumDocumentOperation,executePremiumDocumentOperation} from './premium-document-service.mjs';
import {executePremiumOperation,PremiumOperationError} from './premium-operation-service.mjs';
import {readPremiumData,PremiumReadError} from './premium-read-service.mjs';
type State={storage:any};
type Namespace={idFromName(name:string):unknown;get(id:unknown):{fetch(request:Request):Promise<Response>}};
type Env={WEB_PREMIUM_PILOT_ENABLED?:unknown;PREMIUM_TENANTS?:Namespace;DB?:D1Database;FILES?:R2Bucket};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
const validCompany=(id:unknown):id is string=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id);
const day=86400000, retry=3600000;
async function currentlyAuthorized(env:Env,companyId:string,restricted=false,write=false){
  if(env.WEB_PREMIUM_PILOT_ENABLED!=='true'||!env.DB)return false;
  const row=await env.DB.prepare("SELECT record_json FROM kv_records WHERE collection='companies' AND id=?").bind(companyId).first<{record_json:string}>();
  const company=row?JSON.parse(row.record_json):null;
  if(!company)return false;
  if(isOwnCompany(company))return (!restricted||company.webAccess?.workRead===true&&(!write||company.webAccess?.workWrite===true))&&companyWebAccess(company,null,companyId);
  const record=await env.DB.prepare("SELECT record_json FROM kv_records WHERE collection='licenses' AND id=?").bind(company.licenseId).first<{record_json:string}>();
  if(restricted&&(!record||JSON.parse(record.record_json).webAccess?.workRead!==true||write&&JSON.parse(record.record_json).webAccess?.workWrite!==true))return false;
  return companyWebAccess(company,record?{...JSON.parse(record.record_json),id:company.licenseId}:null,companyId);
}
/** Internal-only namespace. Only the authenticated Worker may obtain a stub. */
export class PremiumTenant {
  private schemaReady=false;
  constructor(private state:State,private env:Env={}){}
  private port(){return durableSqlitePort(this.state.storage)}
  private companyId(){
    const [row]=this.port().rows('SELECT company_id FROM premium_tenant WHERE singleton=1');
    return String(row?.company_id||'');
  }
  private prepareSchema(){if(!this.schemaReady){ensureOperationalSchema(this.port());this.schemaReady=true}}
  private backupInFlight:Promise<any>|null=null;
  private async backup(companyId:string){
    if(this.backupInFlight)return this.backupInFlight;
    const task=this.performBackup(companyId);
    this.backupInFlight=task;
    try{return await task}finally{if(this.backupInFlight===task)this.backupInFlight=null}
  }
  private async performBackup(companyId:string){
    if(!this.env.FILES)throw Error('R2 indisponível');
    try{
      const result=await writePremiumBackup(this.port(),this.env.FILES,companyId);
      await this.state.storage.put('backupHealth',{lastSuccessAt:new Date().toISOString(),backup:result,lastError:result.retentionPending?'retention_pending':null});
      console.info('[premium-backup] completed',{schemaVersion:result.schemaVersion,bytes:result.bytes});
      return result;
    }catch(error){
      const previous=await this.state.storage.get('backupHealth')||{};
      await this.state.storage.put('backupHealth',{...previous,lastFailureAt:new Date().toISOString(),lastError:'backup_failed'});
      console.warn('[premium-backup] failed');
      throw error;
    }
  }
  async alarm(){
    if(this.env.WEB_PREMIUM_PILOT_ENABLED!=='true')return;
    let delay=day;
    try{
      const companyId=this.companyId();
      if(!validCompany(companyId)||!await currentlyAuthorized(this.env,companyId))return;
      // Versão nova publicada e ninguém abriu o sistema ainda: sem isto a cópia diária falharia até alguém entrar.
      this.prepareSchema();
      await this.backup(companyId);
    }catch{delay=retry;console.warn('[premium-backup] retry scheduled')}
    await this.state.storage.setAlarm(Date.now()+delay);
  }
  async fetch(request:Request){
    const path=new URL(request.url).pathname;
    if(request.method!=='POST'||!['/initialize','/backup','/health','/restore-check','/work-links','/work-map','/data','/sync','/info','/backups','/restore','/start-web','/open-editing'].includes(path))return json({error:'not_found'},404);
    const body=await request.json().catch(()=>null) as {companyId?:unknown;backupId?:unknown;input?:unknown;scope?:unknown;deviceId?:string}|null;
    if(!validCompany(body?.companyId))return json({error:'invalid_company'},400);
    const companyId=body.companyId;
    try{
      if(path==='/initialize'){
        if(!await currentlyAuthorized(this.env,companyId))return json({error:'premium_pilot_disabled_or_unauthorized'},403);
        const port=this.port(),tenant=initializeTenant(port,companyId),operational=initializeOperationalSchema(port);
        if(this.env.FILES&&await this.state.storage.getAlarm()===null)await this.state.storage.setAlarm(Date.now()+day);
        return json({provisioned:true,...tenant,operational});
      }
      if(this.env.WEB_PREMIUM_PILOT_ENABLED!=='true'||!await currentlyAuthorized(this.env,companyId,path==="/work-map"||(body.scope as any)?.workScope?.mode==="works",path==='/data'&&(body.input as any)?.method!=='GET'))return json({error:'premium_pilot_disabled_or_unauthorized'},403);
      if(path==='/restore-check'){
        if(!this.env.FILES||typeof body.backupId!=='string')return json({error:'invalid_backup'},400);
        // This path must use a fresh, disposable object. Never delete a provisioned tenant.
        if(this.port().rows("SELECT name FROM sqlite_master WHERE type='table' AND name='premium_tenant'").length)return json({error:'restore_target_not_empty'},409);
        initializeTenant(this.port(),companyId);
        try{return json({verified:true,...await restorePremiumBackupToEmpty(this.port(),this.env.FILES,companyId,body.backupId)})}
        finally{await this.state.storage.deleteAll()}
      }
      if(this.companyId()!==companyId)return json({error:'tenant_mismatch'},403);
      // Versão nova publicada: a empresa sobe de versão antes da primeira operação.
      this.prepareSchema();
      if(path==='/backups')return json({backups:this.env.FILES?await listPremiumBackups(this.env.FILES,companyId):[]});
      if(path==='/restore'){
        if(!this.env.FILES||typeof body.backupId!=='string')return json({error:'Escolha uma cópia de segurança.'},400);
        try{return json(await restorePremiumBackupOver(this.port(),this.env.FILES,companyId,body.backupId))}
        catch(error){return json({error:error instanceof Error&&!/SQLITE|constraint/i.test(error.message)?error.message:'Não foi possível restaurar. Nada foi alterado.'},409)}
      }
      // Backup diário volta a rodar depois de uma licença reativada.
      if(this.env.FILES&&await this.state.storage.getAlarm()===null)await this.state.storage.setAlarm(Date.now()+day);
      if(path==='/start-web'){
        try{return json(startPremiumWeb(this.port(),String((body as any).edition||'')))}
        catch(error){if(error instanceof PremiumSyncError)return json({error:error.message,code:error.code},error.status);throw error}
      }
      if(path==='/open-editing'){
        try{
          assertWebEditingReady(this.port());
          if(premiumSyncInfo(this.port()).mode==='bidirectional')return json(premiumSyncInfo(this.port()));
          try{await this.backup(companyId)}catch{return json({error:'A cópia de segurança não foi concluída, então a edição continua fechada. Tente de novo em alguns minutos.',code:'backup_failed'},503)}
          return json(openWebEditing(this.port()));
        }catch(error){if(error instanceof PremiumSyncError)return json({error:error.message,code:error.code},error.status);throw error}
      }
      if(path==='/info')return json(premiumSyncInfo(this.port()));
      if(path==='/sync'){
        if(!this.env.FILES)return json({error:'premium_storage_unavailable'},503);
        try{
          const input=body.input as {op?:string;client?:string};
          const result=await executePremiumSync(this.port(),this.env.FILES,companyId,input);
          if(input.op==='verified')await refreshVerifiedLinks(this.port(),this.env.DB,companyId,body.deviceId,input.client);
          return json(result);
        }
        catch(error){if(error instanceof PremiumSyncError)return json({error:error.message,code:error.code},error.status);throw error}
      }
      if(path==='/work-map'||(path==='/data'&&(body.scope as any)?.workScope?.mode==='works')){
        const scope=body.scope as any;
        let executing=false;
        try{
          if(!this.env.DB||premiumSyncInfo(this.port()).mode==='desktop')return json({error:'Indisponível.'},403);
          const map=reconcileWorks(this.port(),await onlineProjects(this.env.DB,companyId),null,false);
          if(path==='/work-map')return json(map);
          if(JSON.stringify(scope.map)!==JSON.stringify(map))return json({error:'Atualize as obras.',code:'work_map_changed'},409);
          executing=true;
          if((body.input as any)?.method!=='GET'){
            if(premiumSyncInfo(this.port()).mode!=='bidirectional')return json({error:'Somente leitura.'},403);
            return json(await scopedWrite(this.state.storage,this.env.FILES,body.input,scope,companyId));
          }
          return json(await scopedRead(this.state.storage,this.env.FILES,body.input,scope,companyId));
        }catch(e){
          if((e as any)?.code==='revision_conflict')return json({error:'Registro alterado. Atualize a tela.',code:'revision_conflict'},409);
          if((e as any)?.code==='idempotency_conflict')return json({error:'Identificador já usado em outra operação.',code:'idempotency_conflict'},409);
          if(executing&&e instanceof Error&&e.constructor===Error&&e.message&&!/SQLITE|constraint|no such|syntax|database|binding|column|table|internal|D1_ERROR/i.test(e.message)){
            const safe=/R\$|centavos|orçado:|saldo:|já medido:|acumulado:|[0-9]+[.,][0-9]{2}/i.test(e.message)?'Confira os dados da operação.':e.message;
            return json({error:safe.slice(0,500),code:'rejected'},400);
          }
          if(e instanceof PremiumOperationError){
            const status=[400,403,404].includes(e.status)?e.status:403;
            return json({error:status===404?'Registro não encontrado.':status===400?'Consulta inválida.':'Acesso não autorizado.'},status);
          }
          console.error('[premium] Falha interna na leitura por obra.');
          return json({error:'Não foi possível concluir a consulta.'},500);
        }
      }
      if(path==='/data'||path==='/work-links'){
        if(!companyAccess(body.scope))return json({error:'Acesso não autorizado.'},403);
        if(path==='/work-links'){
          if(!this.env.DB)return json({error:'Serviço indisponível.'},503);
          try{return json(reconcileWorks(this.port(),await onlineProjects(this.env.DB,companyId),body.input))}
          catch(e){if((e as any).status===409)return json({error:(e as Error).message},409);throw e}
        }
        if(!dispatchClass(body.scope,body.input))return json({error:'Operação não homologada.'},404);
        if(!this.env.DB)return json({error:'premium_authority_unavailable'},503);
        const {mode}=premiumSyncInfo(this.port()),allowWrites=mode==='bidirectional';
        try{
          // Sem dados sincronizados, só a lista restrita de leitura fica aberta.
          const input=body.input as {method?:string}|undefined;
          if(isPremiumDocumentOperation(input)){
            if(mode==='desktop'||!this.env.FILES)return json({error:'premium_documents_disabled'},403);
            return json(await executePremiumDocumentOperation(this.state.storage,this.env.FILES,companyId,body.input,body.scope,{allowWrites}));
          }
          if(mode!=='desktop'||input?.method!=='GET')return json(executePremiumOperation(this.state.storage,body.input,body.scope,{allowWrites}));
          return json(readPremiumData(this.state.storage,body.input,body.scope));
        }
        catch(error){if(error instanceof PremiumReadError||error instanceof PremiumOperationError)return json({error:error.message,code:(error as any).code},error.status);
          const failure=error as any,message=String(failure?.message||'');
          if(failure?.code==='revision_conflict')return json({error:message,code:'revision_conflict'},409);
          // Regra de negócio recusada: a pessoa precisa saber o motivo. Falhas internas continuam genéricas.
          if(error instanceof Error&&error.constructor===Error&&message&&!/SQLITE|constraint|no such|syntax/i.test(message))return json({error:message.slice(0,500),code:'rejected'},400);
          throw error}
      }
      if(path==='/health')return json({provisioned:true,backup:await this.state.storage.get('backupHealth')||null});
      return json({backup:await this.backup(companyId)});
    }catch(error){console.warn('[premium-tenant] operation failed',{operation:path});return json({error:path==='/initialize'?'tenant_initialization_failed':'premium_operation_failed'},409)}
  }
}
export async function provisionPremiumTenant(env:Env,companyId:string){
  if(env.WEB_PREMIUM_PILOT_ENABLED!=='true'||!env.PREMIUM_TENANTS)return json({error:'premium_pilot_disabled'},503);
  if(!validCompany(companyId))return json({error:'invalid_company'},400);
  return premiumTenantOperation(env,companyId,'initialize');
}
export async function premiumTenantOperation(env:Env,companyId:string,operation:'initialize'|'backup'|'health'|'restore-check'|'info'|'backups'|'restore'|'start-web'|'open-editing',backupId?:string,edition?:string){
  if(env.WEB_PREMIUM_PILOT_ENABLED!=='true'||!env.PREMIUM_TENANTS)return json({error:'premium_pilot_disabled'},503);
  if(!validCompany(companyId))return json({error:'invalid_company'},400);
  const name=operation==='restore-check'?'restore:'+companyId+':'+crypto.randomUUID():'company:'+companyId;
  const stub=env.PREMIUM_TENANTS.get(env.PREMIUM_TENANTS.idFromName(name));
  return stub.fetch(new Request('https://premium.internal/'+operation,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({companyId,...(backupId===undefined?{}:{backupId}),...(edition===undefined?{}:{edition})})}));
}

/** Sincronização do Desktop autenticado. As operações aceitas ficam no serviço de sincronização. */
export async function premiumSyncOperation(env:Env,companyId:string,input:unknown,deviceId:string){
  if(env.WEB_PREMIUM_PILOT_ENABLED!=='true'||!env.PREMIUM_TENANTS)return json({error:'premium_pilot_disabled'},503);
  if(!validCompany(companyId))return json({error:'invalid_company'},400);
  const stub=env.PREMIUM_TENANTS.get(env.PREMIUM_TENANTS.idFromName('company:'+companyId));
  return stub.fetch(new Request('https://premium.internal/sync',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({companyId,input,deviceId})}));
}
/** No arbitrary upstream URLs or methods. Only internal DO data dispatcher. */
export async function premiumReadOperation(env:Env,companyId:string,input:unknown,scope:unknown,route:'data'|'work-map'|'work-links'='data'){
  if(env.WEB_PREMIUM_PILOT_ENABLED!=='true'||!env.PREMIUM_TENANTS)return json({error:'premium_pilot_disabled'},503);
  if(!validCompany(companyId))return json({error:'invalid_company'},400);
  const stub=env.PREMIUM_TENANTS.get(env.PREMIUM_TENANTS.idFromName('company:'+companyId));
  return stub.fetch(new Request('https://premium.internal/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({companyId,input,scope})}));
}
