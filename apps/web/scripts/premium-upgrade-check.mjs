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
import {executePremiumSync,openWebEditing,premiumSyncInfo} from '../cloudflare/premium-sync-service.mjs';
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
test('atualização do sistema não prende na consulta uma empresa já conferida',async()=>{
    const db=tenant52(),port=nested(db),client='desktop-qa-01',sync=input=>executePremiumSync(port,null,'company-a',{client,...input});
    db.exec("INSERT INTO contas(tipo,empresa_id,obra_id,descricao,competencia,vencimento,valor_centavos,origem_tipo) VALUES('pagar',1,1,'Folha 2026-01','2026-01','2026-01-05',1000,'folha_pagamento')");
    await sync({op:'hello'});await sync({op:'start',edition:'construtora'});
    assert.throws(()=>openWebEditing(port),/ainda não foram conferidos/);
    await sync({op:'verified',seq:premiumSyncInfo(port).seq});
    const before=premiumSyncInfo(port).seq;initializeOperationalSchema(port);
    assert.ok(premiumSyncInfo(port).seq>before,'a migração altera registros');
    await assert.rejects(sync({op:'mode',mode:'bidirectional'}),/Faça a conferência/);
    assert.equal(premiumSyncInfo(port).canOpenEditing,true);
    assert.equal(openWebEditing(port).mode,'bidirectional');
    // O computador pode voltar para consulta; outra base no lugar da conferida bloqueia de novo.
    assert.equal((await sync({op:'mode',mode:'mirror'})).mode,'mirror');
    await executePremiumSync(port,null,'company-a',{op:'hello',client:'desktop-qa-02',replaces:client});
    assert.throws(()=>openWebEditing(port),/ainda não foram conferidos/);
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
