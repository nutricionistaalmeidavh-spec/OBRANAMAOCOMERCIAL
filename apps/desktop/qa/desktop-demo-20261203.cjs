'use strict'
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process')
const {_electron:electron}=require('playwright')
const {DatabaseService}=require('../electron/services/database-safe.cjs')
const {DemoDataService}=require('../electron/services/demo-data-service.cjs')
const {ProductService}=require('../electron/services/product-service.cjs')
const root=path.resolve(__dirname,'..'),out=path.join(root,'qa-artifacts','desktop-demo')
fs.mkdirSync(out,{recursive:true})
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'obra-desktop-demo-'))
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const month=new Date().toISOString().slice(0,7), date=d=>month+'-'+String(d).padStart(2,'0')
function seed(){
 const db=new DatabaseService({dataDir,migrationsDir:path.join(root,'database','migrations')});db.open()
 const product=new ProductService({db})
 const base=new DemoDataService({db,product}).seed()
 const original=db.db.prepare('SELECT * FROM obras WHERE id=?').get(base.obra_id),empresa=original.empresa_id
 const obras=[original]
 for(const [i,nome,valor,pct] of [[1,'Residencial Aurora - Torre B',76000000,64],[2,'Edifício Horizonte - Bloco C',54000000,27],[3,'Centro Comercial Alameda',98000000,82]]){
  obras.push(db.save('obras',{empresa_id:empresa,cliente_id:original.cliente_id,nome,codigo:'DEMO-0'+i,valor_contratado_centavos:valor,data_inicio:'2026-08-01',previsao_termino:'2027-04-30',status:'em_execucao',status_operacional:'em_execucao',percentual_fisico:pct,responsavel:'Eng. Marina Costa'}))
 }
 const cargos=['Encanador','Eletricista','Ajudante','Encarregado'].map((nome,i)=>db.db.prepare('SELECT * FROM cargos WHERE nome=?').get(nome)||db.save('cargos',{nome,salario_base_centavos:280000+i*35000}))
 const nomes=['Carlos Lima','Marcos Pereira','Rafael Souza','Ana Ribeiro','Bruno Martins','Daniel Costa','Paulo Santos','Felipe Rocha','Lucas Ferreira','Juliana Alves','André Gomes','Renata Oliveira','Diego Barbosa','Leandro Mendes','Pedro Lopes','Camila Silva']
 nomes.forEach((nome,i)=>{const cargo=cargos[i%4];db.save('funcionarios',{empresa_id:empresa,obra_atual_id:obras[i<8?0:i%4].id,cargo_id:cargo.id,nome,matricula:'DEMO-'+String(i+1).padStart(3,'0'),admissao:'2026-08-03',salario_centavos:cargo.salario_base_centavos,status:'ativo',jornada_inicio:'07:00',jornada_fim:'17:00',intervalo_inicio:'12:00',intervalo_fim:'13:00'})})
 const receita=db.db.prepare("SELECT * FROM categorias_financeiras WHERE natureza='receita' LIMIT 1").get()
 const despesa=db.db.prepare("SELECT * FROM categorias_financeiras WHERE natureza='despesa' LIMIT 1").get()||db.save('categorias_financeiras',{nome:'Materiais e serviços',natureza:'despesa'})
 const materiais=[['Tubo PVC DN 100','m',180],['Conexão PPR 25 mm','un',240],['Registro esfera 3/4','un',60],['Cabo flexível 2,5 mm²','m',400],['Eletroduto corrugado 25 mm','m',300],['Joelho PVC DN 50','un',160],['Cimento CP II 50 kg','sc',75],['Abraçadeira metálica','un',220]]
 const tarefas=['Conferir projeto executivo','Executar prumadas','Testar estanqueidade','Liberar shafts','Conferir quantitativos','Inspecionar instalações']
 for(const [i,obra] of obras.entries()){
  let frente=i===0?db.db.prepare('SELECT * FROM frentes_obra WHERE id=?').get(base.frente_id):db.save('frentes_obra',{obra_id:obra.id,nome:'Instalações prediais',codigo:'INST',ordem:1,status:'ativa'})
  for(const [j,nome] of ['Distribuição de água','Rede de esgoto','Instalações elétricas'].entries()){
   const etapa=db.save('etapas_obra',{obra_id:obra.id,frente_id:frente.id,nome,ordem:j+2,status:'em_andamento'})
   db.save('cronograma_etapas',{obra_id:obra.id,frente_id:frente.id,etapa_id:etapa.id,nome,responsavel:'Carlos Lima',previsto_inicio:date(1),previsto_fim:date(24),percentual_previsto:70,percentual_realizado:25+j*18,custo_planejado_centavos:1800000+j*900000,custo_realizado_centavos:650000+j*500000,status:'em_andamento'})
   db.save('itens_orcamentarios',{obra_id:obra.id,frente_id:frente.id,etapa_id:etapa.id,codigo:'ORC-'+i+'-'+j,descricao:nome,unidade:'m',quantidade:300+j*75,valor_unitario_centavos:9500+j*2500,tipo:'servico'})
  }
  for(const [j,[descricao,unidade,quantidade]] of materiais.entries()){
   db.save('movimentacoes_estoque',{obra_id:obra.id,frente_id:frente.id,tipo:'entrada',descricao,unidade,quantidade:quantidade+i*20,data:date(1),observacoes:'Recebimento de materiais - demonstração'})
   db.save('movimentacoes_estoque',{obra_id:obra.id,frente_id:frente.id,tipo:'saida',descricao,unidade,quantidade:Math.floor(quantidade/4),data:date(2),observacoes:'Consumo em campo - demonstração'})
  }
  for(const [j,titulo] of tarefas.entries()) db.save('tarefas_obra',{obra_id:obra.id,frente_id:frente.id,origem_tipo:'demo',titulo,descricao:'Acompanhamento da equipe de execução',responsavel:nomes[j],prazo:date(5+j*3),prioridade:j%2?'alta':'media',status:'aberta'})
  for(let j=1;j<=3;j++) db.save('rdos',{obra_id:obra.id,frente_id:frente.id,data:date(j),clima:'ensolarado',status:'concluido',atividades: tarefas[j]+' e inspeção dos serviços.',observacoes:'Registro fictício para demonstração'})
  for(let j=0;j<10;j++){
   const entrada=j%3===0,valor=entrada?2100000+j*150000:125000+j*57000;
   db.save('contas',{tipo:entrada?'receber':'pagar',empresa_id:empresa,obra_id:obra.id,frente_id:frente.id,categoria_id:entrada?receita.id:despesa.id,descricao:entrada?'Medição '+(j+1)+' - '+obra.nome:materiais[j%8][0]+' - fornecimento',competencia:month,emissao:date(1),vencimento:date(3+j*2),valor_centavos:valor,valor_bruto_centavos:valor,status:'pendente'})
  }
 }
 const counts={};for(const t of ['obras','funcionarios','cronograma_etapas','movimentacoes_estoque','tarefas_obra','rdos','contas','itens_orcamentarios'])counts[t]=db.db.prepare('SELECT count(*) n FROM '+t).get().n
 db.close();return {empresa,obra:original.id,counts}
}
async function main(){
 const ids=seed();console.log('DEMO COUNTS',JSON.stringify(ids.counts))
 let app,rec;const steps=[]
 try{
 app=await electron.launch({executablePath:require('electron'),args:['.','--no-sandbox','--disable-gpu'],cwd:root,timeout:90000,env:{...process.env,NODE_ENV:'test',ARTISYS_QA:'1',OBRA_NA_MAO_DATA_DIR:dataDir,ELECTRON_DISABLE_SECURITY_WARNINGS:'true'}})
 const page=await app.firstWindow({timeout:90000})
 await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setFullScreen(false);w.setBounds({x:0,y:0,width:1440,height:900})})
 await page.locator('body').waitFor({state:'attached',timeout:60000});await sleep(3500)
 await page.evaluate(([k,v])=>localStorage.setItem(k,v),['artisys.commercial.work-context.v1',JSON.stringify({competencia:month,empresaId:String(ids.empresa),obraId:String(ids.obra)})])
 await page.evaluate(()=>setTimeout(()=>location.reload(),50));await sleep(4500)
 await page.locator('.artisys-desktop-shell').waitFor({state:'visible',timeout:30000})
 rec=spawn('ffmpeg',['-y','-loglevel','error','-f','x11grab','-video_size','1440x900','-framerate','25','-i',process.env.DISPLAY+'.0+0,0','-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',path.join(out,'Obra-na-Mao-desktop.mp4')],{stdio:['pipe','inherit','inherit']})
 await sleep(600)
 for(const [label,route] of [['Painel','/'],['Obras','/obras'],['Planejamento','/planejamento'],['Diário de obra','/rdo'],['Tarefas','/tarefas'],['Orçamento','/orcamento'],['Estoque','/estoque'],['Compras e materiais','/compras'],['Medições','/medicoes'],['Contas','/financeiro'],['DRE','/dre'],['Funcionários','/rh/funcionarios'],['Folha de ponto','/rh/ponto'],['Painel','/']]){
   const link=page.locator('a[href="#'+route+'"]').first()
   if(await link.isVisible()){await link.click()}else{await page.evaluate(r=>{location.hash=r},'#'+route)}
   await sleep(1000)
   if(['/planejamento','/rdo','/tarefas','/orcamento','/compras','/medicoes'].includes(route)){
     const select=page.locator('select').filter({has:page.locator('option',{hasText:'Obra Demo - Torre A'})}).first()
     if(await select.isVisible()){await select.selectOption({label:'Obra Demo - Torre A'});await sleep(800)}
   }
   if(route==='/rh/ponto'){
     const select=page.locator('select').filter({has:page.locator('option',{hasText:'Carlos Lima'})}).first()
     if(await select.isVisible()){const option=select.locator('option').filter({hasText:'Carlos Lima'}).first();await select.selectOption(await option.getAttribute('value'));await sleep(800)}
   }
   const text=await page.locator('main').innerText().catch(()=>page.locator('body').innerText());steps.push({label,route,excerpt:text.slice(0,300)})
   await page.screenshot({path:path.join(out,String(steps.length).padStart(2,'0')+'.png')})
   await sleep(2300)
 }
 }finally{
 if(rec)await new Promise(resolve=>{rec.once('close',resolve);rec.stdin.write('q');setTimeout(()=>rec.kill('SIGINT'),8000).unref()})
 if(app)await app.close().catch(()=>{})
 fs.writeFileSync(path.join(out,'resultado.json'),JSON.stringify({counts:ids.counts,steps},null,2))
 fs.rmSync(dataDir,{recursive:true,force:true})
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
