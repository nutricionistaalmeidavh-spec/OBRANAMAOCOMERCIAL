import {PremiumTenant} from '../cloudflare/premium-tenant';
import {durableSqlitePort,initializeTenant} from '../../../packages/domain-core/sqlite-port.mjs';
import {initializeOperationalSchema} from '../cloudflare/premium-operational-schema.mjs';
import {durableRepositoryConnection} from '../cloudflare/premium-repository-connection.mjs';
import {LanRepositoryCore} from '../../lan-server/src/repository-core.mjs';
import {writePremiumBackup,restorePremiumBackupToEmpty,stagePremiumFile} from '../cloudflare/premium-backup.mjs';
export {PremiumTenant};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
export class QaTenant{
  constructor(private ctx:any,private env:any){}
  async fetch(request:Request){
    try{
      const body=await request.json() as any,port=durableSqlitePort(this.ctx.storage),companyId=body.companyId;
      initializeTenant(port,companyId);
      if(new URL(request.url).pathname==='/restore'){
        const result=await restorePremiumBackupToEmpty(port,this.env.FILES,companyId,body.backupId);
        return json({result,names:port.rows('SELECT razao_social FROM empresas ORDER BY id')});
      }
      initializeOperationalSchema(port);
      const repo=new LanRepositoryCore(durableRepositoryConnection(this.ctx.storage));
      const initialCount=repo.list('empresas').length;
      const a=port.transaction(()=>repo.save('empresas',{razao_social:'Empresa '+companyId}));
      const b=port.transaction(()=>repo.save('empresas',{razao_social:'Outra '+companyId}));
      const client=port.transaction(()=>repo.save('clientes',{empresa_id:a.id,nome:'Cliente QA'}));
      let foreignRejected=false,rollback=false;
      try{port.transaction(()=>repo.save('obras',{empresa_id:b.id,cliente_id:client.id,nome:'Inválida'}))}catch{foreignRejected=true}
      try{port.transaction(()=>{repo.save('obras',{empresa_id:a.id,cliente_id:client.id,nome:'Rollback'});throw Error('rollback')})}catch{rollback=repo.list('obras').length===0}
      const work=port.transaction(()=>repo.save('obras',{empresa_id:a.id,cliente_id:client.id,nome:'Obra QA'}));
      const data=new TextEncoder().encode('arquivo sintético '+companyId);
      const file=await stagePremiumFile(this.env.FILES,companyId,data);
      port.run('INSERT INTO arquivos(nome_original,nome_armazenado,caminho,tamanho,hash) VALUES (?,?,?,?,?)','qa.txt','qa-'+companyId,file.caminho,file.tamanho,file.hash);
      const backup=await writePremiumBackup(port,this.env.FILES,companyId);
      const restored=this.env.QA_TENANTS.get(this.env.QA_TENANTS.idFromName('restore:'+companyId+':'+crypto.randomUUID()));
      const response=await restored.fetch(new Request('https://qa.internal/restore',{method:'POST',body:JSON.stringify({companyId,backupId:backup.id})}));
      const result=await response.json() as any;
      if(!response.ok)throw Error('Restore QA: '+JSON.stringify(result));
      return json({companyId,initialCount,foreignRejected,rollback,isolated:repo.list('obras',{empresa_id:b.id}).length===0&&repo.get('obras',work.id).nome==='Obra QA',backupVerified:result.names?.length===2&&result.names[0]?.razao_social==='Empresa '+companyId});
    }catch(error){return json({error:String(error)},500)}
  }
}
export default {async fetch(request:Request,env:any){
  const path=new URL(request.url).pathname;
  if(path==='/health')return json({ok:true});
  const match=path.match(/^\/(initialize|exercise)\/(company-[ab])$/);
  if(!match)return json({error:'not_found'},404);
  const companyId=match[2],namespace=match[1]==='initialize'?env.PREMIUM_TENANTS:env.QA_TENANTS;
  const stub=namespace.get(namespace.idFromName('company:'+companyId));
  return stub.fetch(new Request('https://qa.internal/'+match[1],{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({companyId})}));
}};
