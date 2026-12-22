import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {cpSync,mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {nodeSqlitePort} from '../../../packages/domain-core/sqlite-port.mjs';
import {LanRepository} from '../../lan-server/src/repository.mjs';
import server from '../../../packages/domain-core/tenant-sync-server.cjs';
import {initializeOperationalSchema,operationalSchemaInfo,splitSql} from '../cloudflare/premium-operational-schema.mjs';
const migrations=fileURLToPath(new URL('../../lan-server/migrations',import.meta.url));
/** O Durable Object aceita transações aninhadas; aqui, por savepoint. */
const nested=db=>({...nodeSqlitePort(db),transaction(fn){db.exec('SAVEPOINT s');try{const result=fn();db.exec('RELEASE s');return result}catch(error){db.exec('ROLLBACK TO s');db.exec('RELEASE s');throw error}}});
/** Empresa como foi criada na primeira versão publicada da web (52). */
function tenant52(){
  const folder=mkdtempSync(join(tmpdir(),'schema-52-'));
  for(const name of readdirSync(migrations))if(parseInt(name,10)<=52)cpSync(join(migrations,name),join(folder,name));
  const source=new LanRepository({filename:':memory:'});source.applyMigrations(folder);rmSync(folder,{recursive:true});
  const entries=source.connection().prepare("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END,name").all();
  const db=new DatabaseSync(':memory:');
  for(const entry of entries)db.exec(entry.sql);
  db.exec("CREATE TABLE premium_schema (singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL, hash TEXT NOT NULL);INSERT INTO premium_schema VALUES(1,52,'antigo')");
  server.ensureServer(nodeSqlitePort(db),'uid-schema-52');
  db.exec("INSERT INTO empresas(id,razao_social) VALUES(1,'Construtora');INSERT INTO obras(id,empresa_id,nome) VALUES(1,1,'Obra antiga')");
  return db;
}
test('sobe da versão 52 para a atual preservando os dados',()=>{
    const db=tenant52(),info=initializeOperationalSchema(nested(db));
    assert.equal(info.version,operationalSchemaInfo().version);
    assert.deepEqual({...db.prepare('SELECT nome,status_operacional s FROM obras').get()},{nome:'Obra antiga',s:'planejamento'});
    assert.deepEqual({...initializeOperationalSchema(nested(db))},info);
    db.exec("UPDATE obras SET engenheiro='Ana'");
    assert.equal((db.prepare("SELECT deleted d FROM tenant_sync_state WHERE tbl='obras'").get()).d,0);
  });
test('não altera nada quando a base não corresponde ao esperado',()=>{
    const db=tenant52();db.exec('ALTER TABLE obras ADD COLUMN intrusa TEXT');
    assert.throws(()=>initializeOperationalSchema(nested(db)),/divergente/);
    assert.equal((db.prepare('SELECT version v FROM premium_schema').get()).v,52);
    assert.equal((db.prepare("SELECT COUNT(*) n FROM pragma_table_info('obras') WHERE name='engenheiro'").get()).n,0);
  });
test('separa comandos com gatilhos, textos e comentários',()=>{
    assert.equal(splitSql("-- a;b\nCREATE TABLE t(a TEXT DEFAULT ';');\nCREATE TRIGGER x AFTER INSERT ON t BEGIN UPDATE t SET a=CASE WHEN 1 THEN 'END;' ELSE 'b' END; DELETE FROM t; END;\n/* c; */ SELECT 1").length,3);
  });
