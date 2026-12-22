import { sha256Hex } from './password-credentials';
/**
 * Limite de tentativas por conta, além do limite por endereço de internet: trocar de endereço não renova as chances.
 * O endereço de onde a pessoa já entrou tem contagem própria, para que um ataque não a deixe de fora.
 */
export const ACCOUNT_ATTEMPTS=10,ACCOUNT_WINDOW_SECONDS=900;
export const ACCOUNT_LOCKED='Muitas tentativas nesta conta. Aguarde 15 minutos e tente de novo.';
const KNOWN_DAYS=30;
export async function accountGuard(db:D1Database,request:Request|null,account:string){
  const ip=(request?.headers.get('cf-connecting-ip')||request?.headers.get('x-forwarded-for')||'unknown').split(',')[0].trim();
  const id=(await sha256Hex(account)).slice(0,32),place=id+':'+(await sha256Hex(ip)).slice(0,16),stamp=new Date();
  await db.prepare('CREATE TABLE IF NOT EXISTS api_rate_limits(key TEXT NOT NULL,bucket INTEGER NOT NULL,count INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL,PRIMARY KEY(key,bucket))').run();
  const known=await db.prepare('SELECT count FROM api_rate_limits WHERE key=? AND bucket=0 AND updated_at>?').bind('login-known:'+place,new Date(stamp.getTime()-KNOWN_DAYS*86400000).toISOString()).first();
  const key='login-account:'+(known?place:id),bucket=Math.floor(stamp.getTime()/1000/ACCOUNT_WINDOW_SECONDS);
  return{
    /** Conta a tentativa antes de conferir a senha: pedidos simultâneos também entram na conta. */
    async allowed(){
      const row=await db.prepare('INSERT INTO api_rate_limits(key,bucket,count,updated_at) VALUES(?,?,1,?) ON CONFLICT(key,bucket) DO UPDATE SET count=count+1,updated_at=excluded.updated_at RETURNING count').bind(key,bucket,stamp.toISOString()).first<{count:number}>();
      return Number(row?.count||1)<=ACCOUNT_ATTEMPTS;
    },
    async succeeded(){
      await db.prepare('DELETE FROM api_rate_limits WHERE key=?').bind(key).run();
      await db.prepare('INSERT INTO api_rate_limits(key,bucket,count,updated_at) VALUES(?,0,1,?) ON CONFLICT(key,bucket) DO UPDATE SET updated_at=excluded.updated_at').bind('login-known:'+place,stamp.toISOString()).run();
    }
  };
}
