// Ponta a ponta: serviço real do Desktop (banco com as migrações reais) contra o Durable Object no workerd.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {mkdtemp,rm,mkdir,readFile} from 'node:fs/promises';
import {existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const require=createRequire(new URL('../../desktop/package.json',import.meta.url));
const {DatabaseService}=require('./electron/services/database.cjs');
const {TenantSyncService}=require('./electron/services/tenant-sync-service.cjs');
export async function exerciseSync(base,migrationsDir){
  const folder=await mkdtemp(join(tmpdir(),'obra-sync-'));
  const db=new DatabaseService({dataDir:join(folder,'data'),migrationsDir});db.open();
  const post=async(path,body)=>{const res=await fetch(base+path,{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(120000)}),data=await res.json();if(!res.ok)throw Error(data.error||'HTTP '+res.status);return data};
  const calls=[];
  const online={state:()=>({linked:true}),tenantSync:input=>{calls.push(input);return post('/sync-desktop',input)}};
  let backups=0;
  const service=new TenantSyncService({database:db,online,product:{getEdition:()=>({edition:'construtora'})},documentsDir:()=>join(folder,'docs'),
    backup:{createSafetySnapshot:async()=>{backups++;assert.equal(calls.filter(call=>call.op==='push'||call.op==='file-put').length,0,'backup antes do envio');return {folder:join(folder,'backup')}}}});
  const web=(method,path,body,query)=>post('/sync-web',{method,path,body,query,requestId:method==='GET'?undefined:'qa-'+Math.random().toString(36).slice(2)});
  try{
    await mkdir(join(folder,'docs'),{recursive:true});
    const company=db.save('empresas',{razao_social:'Construtora Sync QA'}),work=db.save('obras',{empresa_id:company.id,nome:'Obra Sync QA'});
    const role=db.save('cargos',{nome:'Pedreiro QA',salario_base_centavos:250000});
    const person=db.save('funcionarios',{empresa_id:company.id,obra_atual_id:work.id,cargo_id:role.id,nome:'Funcionária QA',cpf:'52998224725'});
    db.db.transaction(()=>{for(let i=0;i<24000;i++)db.db.prepare("INSERT INTO contas(tipo,empresa_id,obra_id,descricao,competencia,vencimento,valor_centavos) VALUES('pagar',?,?,?,'2026-12','2026-12-20',?)").run(company.id,work.id,'Conta '+i,1000+i)})();
    const pdf=join(folder,'docs','contrato.pdf'),bytes=Buffer.alloc(6*1024*1024,7);writeFileSync(pdf,bytes);
    const file=db.save('arquivos',{nome_original:'contrato.pdf',nome_armazenado:'contrato.pdf',caminho:pdf,tamanho:bytes.length,extensao:'.pdf',mime_type:'application/pdf',hash:createHash('sha256').update(bytes).digest('hex'),origem:'importado'});
    db.save('documentos',{arquivo_id:file.id,empresa_id:company.id,obra_id:work.id,funcionario_id:person.id,titulo:'Contrato QA',categoria:'geral'});
    await assert.rejects(web('GET','/api/v1/contas'),/homologada|autorizado/);
    // Carga começada e nunca conferida: a web não abre a edição sozinha.
    const client=service.prepare().clientId();
    await post('/sync-desktop',{op:'hello',client});assert.equal((await post('/sync-desktop',{op:'start',client,edition:'construtora'})).mode,'mirror');
    assert.equal((await post('/tenant-info',{})).canOpenEditing,false);
    await assert.rejects(post('/open-editing',{}),/ainda não foram conferidos/);
    await assert.rejects(web('POST','/api/v1/fornecedores',{empresa_id:1,nome:'Bloqueado'}),/desativada/);
    calls.length=0;
    const started=Date.now(),state=await service.start();
    assert.equal(backups,1);assert.equal(state.mode,'bidirectional','conferência igual libera a edição');assert.deepEqual(state.issues,[]);
    assert.equal(state.verification.ok,true,JSON.stringify(state.verification.tables));assert.ok(state.verification.records>24000);
    console.log('  carga de',state.verification.records,'registros em',Math.round((Date.now()-started)/1000)+'s');
    // Só consulta, quando a pessoa volta atrás: a web lê e não escreve.
    await service.setMode('mirror');
    assert.equal((await web('GET','/api/v1/contas',undefined,{limit:1})).length,1);
    await assert.rejects(web('POST','/api/v1/fornecedores',{empresa_id:company.id,nome:'Bloqueado'}),/desativada/);
    // Fora do escritório: a edição abre pela web com o computador desligado e cheio de alterações por enviar.
    db.save('contas',{id:5,valor_centavos:5555});db.db.prepare("INSERT INTO pagamentos_conta(conta_id,valor_centavos,data) VALUES(6,1005,'2026-12-20')").run();
    assert.equal((await post('/tenant-info',{})).canOpenEditing,true);
    assert.equal((await post('/open-editing',{})).mode,'bidirectional');assert.equal((await post('/open-editing',{})).mode,'bidirectional','repetir não muda nada');
    const away=await web('GET','/api/v1/contas/5');await web('PUT','/api/v1/contas/5',{expectedRevision:away.revision,data:{...away,valor_centavos:6666}});
    await web('POST','/api/v1/finance/accounts/6/payment',{payment:{valor_centavos:1005,data:'2026-12-21',forma_pagamento:'Pix'}});
    await web('POST','/api/v1/contas',{empresa_id:company.id,obra_id:work.id,tipo:'receber',descricao:'Lançada fora do escritório',competencia:'2026-12',vencimento:'2026-12-28',valor_centavos:4200});
    // O computador volta: reconhece a liberação, recebe o que é novo e pergunta o que mudou nos dois lados.
    let back=await service.run();
    assert.equal(back.mode,'bidirectional');assert.equal(db.db.prepare("SELECT COUNT(*) n FROM contas WHERE descricao='Lançada fora do escritório'").get().n,1);
    assert.deepEqual(back.conflicts.map(item=>[item.table,item.kind]).sort(),[['contas','edit'],['pagamentos_conta','overlap']]);
    assert.equal(db.db.prepare('SELECT valor_centavos v FROM contas WHERE id=5').get().v,5555);assert.equal((await web('GET','/api/v1/contas/5')).valor_centavos,6666);
    assert.equal((await web('GET','/api/v1/pagamentos_conta',undefined,{conta_id:6})).length,1,'o pagamento não dobra');
    for(const item of back.conflicts){service.resolve(item.id,'remote');await service.running}
    back=await service.verify();assert.equal(back.verification.ok,true,JSON.stringify(back.verification.tables));
    assert.equal(db.db.prepare('SELECT valor_centavos v FROM contas WHERE id=5').get().v,6666);
    assert.equal(db.db.prepare('SELECT COUNT(*) n FROM pagamentos_conta WHERE conta_id=6').get().n,1);
    assert.equal((await service.setMode('bidirectional')).mode,'bidirectional','o botão do computador continua funcionando');
    console.log('  edição liberada pela web com o computador desligado: conflito e pagamento em dobro perguntados');
    // Incremental: uma alteração envia um registro.
    calls.length=0;db.save('contas',{id:1,descricao:'Conta alterada'});await service.run();
    assert.deepEqual(calls.filter(call=>call.op==='push').map(call=>call.changes.length),[1]);
    assert.equal((await web('GET','/api/v1/contas/1')).descricao,'Conta alterada');
    // A web cria e paga; o Desktop cria com o mesmo número ao mesmo tempo.
    const account=await web('POST','/api/v1/contas',{empresa_id:company.id,obra_id:work.id,tipo:'pagar',descricao:'Criada na web',competencia:'2026-12',vencimento:'2026-12-28',valor_centavos:9900});
    const mine=db.save('contas',{empresa_id:company.id,obra_id:work.id,tipo:'pagar',descricao:'Criada no Desktop',competencia:'2026-12',vencimento:'2026-12-28',valor_centavos:100});
    assert.equal(account.id,mine.id);
    await web('POST','/api/v1/finance/accounts/'+account.id+'/payment',{payment:{valor_centavos:9900,data:'2026-12-21',forma_pagamento:'Pix'}});
    const upload=Buffer.from('%PDF-1.4 enviado pela web');
    await web('POST','/api/v1/documents/upload',{file:{name:'web.pdf',mimeType:'application/pdf',contentBase64:upload.toString('base64')},document:{empresa_id:company.id,obra_id:work.id,titulo:'Da web',categoria:'geral'}});
    await service.run();
    const got=db.db.prepare("SELECT c.id,c.status,p.valor_centavos v FROM contas c JOIN pagamentos_conta p ON p.conta_id=c.id WHERE c.descricao='Criada na web'").get();
    assert.equal(got.v,9900);assert.equal(got.status,'pago');assert.notEqual(got.id,mine.id);
    const received=db.db.prepare("SELECT a.caminho FROM documentos d JOIN arquivos a ON a.id=d.arquivo_id WHERE d.titulo='Da web'").get();
    assert.ok(existsSync(received.caminho));assert.deepEqual(await readFile(received.caminho),upload);
    // Conflito fica visível e nada é sobrescrito.
    const row=await web('GET','/api/v1/contas/2');
    await web('PUT','/api/v1/contas/2',{expectedRevision:row.revision,data:{...row,valor_centavos:777}});
    db.save('contas',{id:2,valor_centavos:888});await service.run();
    const [conflict]=service.state().conflicts;assert.deepEqual([conflict.local.valor_centavos,conflict.remote.valor_centavos],[888,777]);
    service.resolve(conflict.id,'local');await service.running;
    assert.equal((await web('GET','/api/v1/contas/2')).valor_centavos,888);
    const end=await service.verify();assert.equal(end.verification.ok,true,JSON.stringify(end.verification.tables));assert.equal(end.pending,0);
    // Restauração na nuvem: volta os dados e o Desktop recebe a volta como alteração comum.
    const ops=async(op,id='')=>{const res=await fetch(base+'/ops/'+op+'/company-b'+(id?'?backupId='+id:''),{signal:AbortSignal.timeout(120000)}),data=await res.json();if(!res.ok)throw Error(data.error);return data};
    const saved=(await ops('backup')).backup.id;
    assert.ok((await ops('backups')).backups.some(item=>item.id===saved));
    const wrong=await web('GET','/api/v1/contas/3');
    await web('PUT','/api/v1/contas/3',{expectedRevision:wrong.revision,data:{...wrong,descricao:'Alterada por engano'}});
    const extra=await web('POST','/api/v1/fornecedores',{empresa_id:company.id,nome:'Criado por engano'});
    await service.run();
    assert.equal(db.db.prepare('SELECT descricao d FROM contas WHERE id=3').get().d,'Alterada por engano');
    const restored=await ops('restore',saved);assert.ok(restored.changed>=1&&restored.removed>=1&&restored.safetyBackupId);
    assert.equal((await web('GET','/api/v1/contas/3')).descricao,wrong.descricao);
    await assert.rejects(web('GET','/api/v1/fornecedores/'+extra.id));
    await service.run();
    assert.equal(db.db.prepare('SELECT descricao d FROM contas WHERE id=3').get().d,wrong.descricao);
    assert.equal(db.db.prepare("SELECT COUNT(*) n FROM fornecedores WHERE nome='Criado por engano'").get().n,0);
    const after=await service.verify();assert.equal(after.verification.ok,true,JSON.stringify(after.verification.tables));
    console.log('PASS restauração da nuvem:',restored.changed,'alterados,',restored.removed,'removidos');
    // Outro computador não pode misturar uma base diferente.
    await assert.rejects(post('/sync-desktop',{op:'hello',client:'outro-computador'}),/Outro computador/);
  }finally{await service.stop();db.close();await rm(folder,{recursive:true,force:true})}
}
/** Cliente novo sem Desktop: usa a web e, depois, instala o programa em um computador vazio. */
export async function exerciseWebFirst(base,migrationsDir){
  const post=async(path,body)=>{const res=await fetch(base+path+'?company=c',{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(120000)}),data=await res.json();if(!res.ok)throw Error(data.error||'HTTP '+res.status);return data};
  const web=(method,path,body,query)=>post('/sync-web',{method,path,body,query,requestId:method==='GET'?undefined:'qa-'+Math.random().toString(36).slice(2)});
  const started=await post('/start-web',{});assert.equal(started.mode,'bidirectional');assert.equal(started.edition,'construtora');
  const company=await web('POST','/api/v1/empresas',{razao_social:'Nasceu na web'}),work=await web('POST','/api/v1/obras',{empresa_id:company.id,nome:'Obra web'});
  await web('POST','/api/v1/contas',{empresa_id:company.id,obra_id:work.id,tipo:'pagar',descricao:'Conta web',competencia:'2026-12',vencimento:'2026-12-28',valor_centavos:100});
  const folder=await mkdtemp(join(tmpdir(),'obra-web-'));const db=new DatabaseService({dataDir:join(folder,'data'),migrationsDir});db.open();
  const service=new TenantSyncService({database:db,online:{state:()=>({linked:true}),tenantSync:input=>post('/sync-desktop',input)},product:{getEdition:()=>({edition:'construtora'})},documentsDir:()=>join(folder,'docs'),backup:{createSafetySnapshot:async()=>({folder:join(folder,'backup')})}});
  try{
    const state=await service.start();
    assert.equal(state.mode,'bidirectional');assert.equal(state.verification.ok,true,JSON.stringify(state.verification.tables));assert.deepEqual(state.conflicts,[]);
    assert.equal(db.db.prepare("SELECT o.nome n FROM contas c JOIN obras o ON o.id=c.obra_id WHERE c.descricao='Conta web'").get().n,'Obra web');
  }finally{await service.stop();db.close();await rm(folder,{recursive:true,force:true})}
}
