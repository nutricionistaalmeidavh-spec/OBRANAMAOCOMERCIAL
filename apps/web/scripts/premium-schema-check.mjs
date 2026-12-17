import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { LanRepositoryCore } from '../../lan-server/src/repository-core.mjs';
import { initializeOperationalSchema } from '../cloudflare/premium-operational-schema.mjs';
import { nodeSqlitePort } from '../../../packages/domain-core/sqlite-port.mjs';
import { LanRepository } from '../../lan-server/src/repository.mjs';
import { fileURLToPath } from 'node:url';
test('schema inicial preserva as tabelas LAN, as regras CRUD e o isolamento de vínculos',()=>{
  const lan=new LanRepository({filename:':memory:'});
  const sqlite=new DatabaseSync(':memory:');
  try{
    lan.applyMigrations(fileURLToPath(new URL('../../lan-server/migrations',import.meta.url)));
    sqlite.exec('PRAGMA foreign_keys=ON');
    const port=nodeSqlitePort(sqlite);
    const initialized=initializeOperationalSchema(port);
    assert.equal(initializeOperationalSchema(port).hash,initialized.hash);
    const tables=db=>db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='premium_schema' ORDER BY name").all().map(row=>row.name);
    assert.deepEqual(tables(sqlite),tables(lan.connection()));
    const core=new LanRepositoryCore(sqlite);
    const a=core.save('empresas',{razao_social:'Empresa A'});
    const b=core.save('empresas',{razao_social:'Empresa B'});
    const client=core.save('clientes',{empresa_id:a.id,nome:'Cliente A'});
    assert.throws(()=>core.save('obras',{empresa_id:b.id,cliente_id:client.id,nome:'Incompatível'}));
    const work=core.save('obras',{empresa_id:a.id,cliente_id:client.id,nome:'Obra A'});
    assert.equal(core.get('obras',work.id).nome,'Obra A');
    assert.equal(core.list('obras',{empresa_id:b.id}).length,0);
    assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);
  }finally{sqlite.close();lan.close()}
});
