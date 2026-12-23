const fs = require('node:fs')
const path = require('node:path')
const { admissionDate, businessDate } = require('./domain-core.cjs')
const { BrowserWindow } = require('electron')
const { PDFDocument } = require('pdf-lib')
const { importAdmissionDocx, stripNativeDocx, hasNativeDocx, fillNativeDocx } = require('./docx-admission-import.cjs')
const { encodePdfTemplate, decodePdfTemplate, importPdfTemplate, fillPdfTemplate } = require('./pdf-admission-template.cjs')
const { sanitizeName, sha256 } = require('./file-service.cjs')
const { ADMISSION_DOCUMENTS } = require('./admission-documents.cjs')
const { renderCommercialAdmissionTemplate, employeeAddress } = require('./commercial-admission-templates.cjs')
const { buildAdmissionPlan, validateAdmissionDocuments, admissionDocumentFilename } = require('./admission-policy.cjs')
const { AdmissionConfigService } = require('./admission-config-service.cjs')

const DOCS = ADMISSION_DOCUMENTS
const RELEASE_NAME = 'Commercial Admission Docs v2'
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (m) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]))
const money = (cents) => new Intl.NumberFormat('pt-BR', { style:'currency', currency:'BRL' }).format((Number(cents) || 0) / 100)
const dateBR = (iso) => iso ? String(iso).split('-').reverse().join('/') : '____/____/________'

function base(title, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:16mm}body{font-family:Arial,sans-serif;color:#111;font-size:10pt}h1{text-align:center;font-size:15pt}</style></head><body><h1>${esc(title)}</h1>${body}</body></html>`
}

function customValues(employee, company, context={}) {
  return {
    nome_funcionario: employee.nome || '', cpf: employee.cpf || '', rg: employee.rg || '', rg_emissao: dateBR(employee.rg_emissao), rg_orgao: employee.rg_orgao || '',
    ctps: employee.ctps || '', ctps_serie: employee.ctps_serie || '', ctps_uf: employee.ctps_uf || '', ctps_expedicao: dateBR(employee.ctps_expedicao), pis: employee.pis || '',
    cargo: employee.cargo_nome || '', cbo: employee.cbo || '', admissao: dateBR(employee.admissao), salario: money(employee.salario_centavos),
    data_nascimento: employee.data_nascimento ? dateBR(employee.data_nascimento) : '', naturalidade:employee.naturalidade || '', nacionalidade:employee.nacionalidade || '', estado_civil:employee.estado_civil || '', pai:employee.pai || '', mae:employee.mae || '', cnh:employee.cnh || '', cnh_categoria:employee.cnh_categoria || '', telefone:employee.telefone || '', email:employee.email || '', experiencia_dias:employee.experiencia_dias ?? '', experiencia_fim:employee.experiencia_fim ? dateBR(employee.experiencia_fim) : '', jornada_inicio:employee.jornada_inicio || '', jornada_fim:employee.jornada_fim || '', intervalo_inicio:employee.intervalo_inicio || '', intervalo_fim:employee.intervalo_fim || '', departamento:employee.departamento || '',
    matricula: employee.matricula || '', matricula_esocial: employee.matricula_esocial || '', fgts_opcao_em: dateBR(employee.fgts_opcao_em),
    endereco_funcionario: employeeAddress(employee), endereco_logradouro: employee.endereco_logradouro || '', endereco_numero: employee.endereco_numero || '',
    endereco_complemento: employee.endereco_complemento || '', endereco_bairro: employee.endereco_bairro || '', endereco_cidade: employee.endereco_cidade || '', endereco_uf: employee.endereco_uf || '', cep: employee.cep || '',
    obra:context.work?.nome||'', endereco_obra:context.work?.endereco||'', cno:context.work?.cno||'', responsavel_empresa:company?.responsavel||company?.representante_legal||'', beneficios:context.benefits||'', epis:(context.epis||[]).map(epi=>[epi.nome,epi.ca?'CA '+epi.ca:'',epi.quantidade_texto||epi.quantidade||''].filter(Boolean).join(' · ')).join('; '), vale_transporte:Number(employee.vale_transporte_opcao)===1?'Opta pelo benefício':Number(employee.vale_transporte_opcao)===0&&employee.vale_transporte_opcao!==null?'Não opta':'', trajeto_vale_transporte:employee.vale_transporte_detalhes||'', assinatura_funcionario:'____________________________', assinatura_responsavel:'____________________________', atividades:context.config?.atividades||'', riscos:context.config?.riscos||'', medidas_preventivas:context.config?.medidas||'', treinamentos:context.config?.treinamentos||'',
    empresa: company?.razao_social || company?.nome_fantasia || '', cnpj: company?.cnpj || '', endereco_empresa: company?.endereco || '', data_hoje: dateBR(admissionDate(employee) || businessDate())
  }
}

function sanitizeTemplateHtml(content) {
  return String(content || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<\/?(?:iframe|object|embed|base)\b[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
}

function renderCustom(content, employee, company, title, context={}) {
  const values = customValues(employee, company, context)
  const manual = (label) => `<span style="display:inline-block;min-width:145px;padding:2px 5px;border:1px dashed #8a6500;background:#fff7c7;color:#5d4500;font-weight:700">PREENCHER: ${esc(label)}</span>`
  const replaced = sanitizeTemplateHtml(stripNativeDocx(content))
    .replace(/\{\{manual:([^}]+)\}\}/gi, (_match, label) => Object.hasOwn(context.manualValues||{},String(label).trim().toLowerCase())?esc(String(context.manualValues[String(label).trim().toLowerCase()]).slice(0,4000)):manual(String(label).trim() || 'campo'))
    .replace(/\{\{([a-z_]+)\}\}/gi, (_match, key) => values[key.toLowerCase()] ? esc(values[key.toLowerCase()]) : manual(key.replaceAll('_', ' ')))
  return /<html/i.test(replaced) ? replaced : base(title, replaced)
}

function resolveNativeText(value,employee,company,context={}){
  const values=customValues(employee,company,context)
  return String(value).replace(/\{\{manual:([^}]+)\}\}/gi,(_match,label)=>Object.hasOwn(context.manualValues||{},label.trim().toLowerCase())?String(context.manualValues[label.trim().toLowerCase()]).slice(0,4000):'________________')
    .replace(/\{\{([a-z_]+)\}\}/gi,(_match,key)=>String(values[key.toLowerCase()]??'').trim()||'________________')
}
async function writeNativeWord(model,destination,employee,company,context){
  if(!hasNativeDocx(model?.conteudo_html))return null
  const bytes=await fillNativeDocx(model.conteudo_html,value=>resolveNativeText(value,employee,company,context))
  const output=destination.replace(/\.pdf$/i,'.docx')
  fs.writeFileSync(output,bytes,{flag:'wx'})
  return output
}
function readLocalTemplate(filePath) {
  const resolved = path.resolve(String(filePath || ''))
  const extension = path.extname(resolved).toLowerCase()
  if (!['.html','.htm','.txt'].includes(extension)) throw new Error('Escolha um modelo HTML, HTM ou TXT.')
  const stat = fs.statSync(resolved)
  if (!stat.isFile() || stat.size > 2 * 1024 * 1024) throw new Error('O modelo deve ser um arquivo de até 2 MB.')
  const source = fs.readFileSync(resolved, 'utf8')
  if (!source.trim()) throw new Error('O arquivo de modelo está vazio.')
  return { nome:path.basename(resolved, extension), conteudo_html:extension === '.txt' ? `<pre>${esc(source)}</pre>` : sanitizeTemplateHtml(source), arquivo_origem:resolved }
}

function admissionFolders(fileService, employee, companyName) {
  const identity = `funcionario-${Number(employee.id) || 'novo'}`
  const date = sanitizeName(admissionDate(employee) || businessDate())
  const root = path.join(fileService.documentsDir, sanitizeName(companyName || 'Empresa'), 'Funcionários', identity, sanitizeName(employee.nome || 'Colaborador'), 'Admissão', date)
  const folders = { base:root, unsigned:path.join(root,'Não assinados'), signed:path.join(root,'Assinados'), general:path.join(root,'Documentação Geral') }
  for (const folder of Object.values(folders)) fs.mkdirSync(folder,{recursive:true})
  return folders
}

function newIssuance(folders) {
  return { ...folders, issuance:fs.mkdtempSync(path.join(folders.unsigned,'Emissao-')) }
}

function parseProfileConfig(row) {
  if (row?.configuracao && typeof row.configuracao === 'object') return row.configuracao
  if (!row?.configuracao_json) return {}
  try { return JSON.parse(row.configuracao_json) || {} } catch { return {} }
}

function resolveModelPreference(profile,employee,fallback){
  const config=parseProfileConfig(profile)
  return config.modelos_por_cargo?.[String(employee.cargo_id)]||profile?.modelo_id||fallback
}
function admissionBenefits(employee,catalog,links,overrides){
  const byId=new Map((catalog||[]).filter(row=>Number(row.ativo)!==0).map(row=>[Number(row.id),row]))
  const chosen=new Map((links||[]).filter(row=>Number(row.cargo_id)===Number(employee.cargo_id)&&Number(row.ativo)!==0&&byId.has(Number(row.beneficio_id))).map(row=>[Number(row.beneficio_id),row]))
  const month=String(employee.admissao||'').slice(0,7),seen=new Set()
  for(const row of [...(overrides||[])].filter(row=>Number(row.funcionario_id)===Number(employee.id)&&byId.has(Number(row.beneficio_id))&&(!row.inicio||String(row.inicio).slice(0,7)<=month)&&(!row.fim||String(row.fim).slice(0,7)>=month)).sort((a,b)=>String(b.inicio||'').localeCompare(String(a.inicio||'')))){
    const id=Number(row.beneficio_id);if(seen.has(id))continue;seen.add(id);chosen.set(id,row)
  }
  return [...chosen].map(([id,row])=>byId.get(id).nome+': '+money(row.valor_centavos)).join('; ')
}
class DocumentService {
  constructor({ db, fileService, dialog, dataAccess = null, moduleStorage = null }) {
    this.db = db
    this.fileService = fileService
    this.dialog = dialog
    this.dataAccess = dataAccess
    this.moduleStorage = moduleStorage
    this.admissionConfig = new AdmissionConfigService({ db })
  }

  documentsState() { return this.moduleStorage?.state?.('documents')?.state || 'local' }
  rhState() { return this.moduleStorage?.state?.('rh')?.state || 'local' }
  assertCentralDocumentsReady() {
    if (this.documentsState() !== 'central-active') throw new Error('Documentos centrais ainda não estão ativos; nenhum dado documental será lido ou salvo localmente como fallback.')
    if (this.rhState() !== 'central-active') throw new Error('RH central precisa estar ativo antes da geração documental central.')
    if (!this.dataAccess) throw new Error('Fonte canônica de documentos indisponível.')
  }
  localTemplateSelection(chave) {
    return this.db.db.prepare('SELECT valor FROM configuracoes WHERE chave=?').get(`modelo_rh:${chave}`)?.valor || null
  }

  async centralProfiles(empresaId) {
    return this.dataAccess.list('empresa_documentos_admissionais', { empresa_id:Number(empresaId) })
  }

  async centralEmployeeEpis(employee, cargo) {
    const [catalog, deliveries, kit] = await Promise.all([
      this.dataAccess.list('epis', { empresa_id:Number(employee.empresa_id) }),
      this.dataAccess.list('funcionario_epis', { empresa_id:Number(employee.empresa_id), funcionario_id:Number(employee.id) }),
      cargo?.id ? this.dataAccess.list('cargo_epi_kits', { empresa_id:Number(employee.empresa_id), cargo_id:Number(cargo.id), ativo:1 }) : []
    ])
    const epiById=new Map((catalog||[]).map(item=>[Number(item.id),item]))
    const latestByEpi=new Map()
    for(const row of deliveries||[]){
      const key=Number(row.epi_id),current=latestByEpi.get(key)
      if(!current||Number(row.id)>Number(current.id))latestByEpi.set(key,row)
    }
    if((kit||[]).length){
      return kit.map(item=>({
        ...epiById.get(Number(item.epi_id)),
        ...item,
        ...(latestByEpi.get(Number(item.epi_id))||{}),
        epi_id:Number(item.epi_id),
        quantidade_texto:item.quantidade_texto,
        data_entrega:latestByEpi.get(Number(item.epi_id))?.data_entrega||employee.admissao||null
      }))
    }
    return [...latestByEpi.values()].map(item=>({...epiById.get(Number(item.epi_id)),...item}))
  }

  async latestEsocialCentral(employeeId) {
    const docs=(await this.dataAccess.list('documentos',{ funcionario_id:Number(employeeId), categoria:'esocial' })||[])
      .filter(item=>!item.deleted_at).sort((a,b)=>Number(b.id)-Number(a.id))
    const document=docs[0]
    if(!document?.arquivo_id)return null
    const file=await this.dataAccess.get('arquivos',Number(document.arquivo_id))
    if(!file)return null
    const localPath=await this.fileService.materializeCentral(Number(file.id))
    return {...document,file,localPath}
  }

  async generateCentralAdmission({ funcionario_id, includeCarta=false, selected=[], modelos={}, manualValues={} }) {
    this.assertCentralDocumentsReady()
    const employee=await this.dataAccess.get('funcionarios',Number(funcionario_id))
    if(!employee)throw new Error('Funcionário não encontrado.')
    const [company,cargo,profiles]=await Promise.all([
      this.dataAccess.get('empresas',Number(employee.empresa_id)),
      employee.cargo_id?this.dataAccess.get('cargos',Number(employee.cargo_id)):null,
      this.centralProfiles(employee.empresa_id)
    ])
    if(!company)throw new Error('Empresa do funcionário não encontrada.')
    employee.cargo_nome=cargo?.nome
    employee.cbo=cargo?.cbo
    const profileByKey=new Map((profiles||[]).map(item=>[item.documento_key,item]))
    const plan=buildAdmissionPlan(employee,includeCarta,profiles).filter(doc=>!selected.length||selected.includes(doc.key))
    const validation=validateAdmissionDocuments(employee,plan.map(doc=>doc.key))
    if(!validation.ok){
      const details=Object.entries(validation.byDocument).map(([key,fields])=>`${key}: ${fields.join(', ')}`).join(' | ')
      const error=new Error(`Existem campos obrigatórios pendentes antes de gerar os documentos: ${details}`)
      error.details=validation.byDocument
      throw error
    }
    const epis=await this.centralEmployeeEpis(employee,cargo)
    const [work,benefitCatalog,benefitLinks,benefitOverrides]=await Promise.all([employee.obra_atual_id?this.dataAccess.get('obras',Number(employee.obra_atual_id)):null,this.dataAccess.list('beneficios',{empresa_id:Number(employee.empresa_id)}),this.dataAccess.list('cargo_beneficios',{empresa_id:Number(employee.empresa_id),cargo_id:Number(employee.cargo_id)}),this.dataAccess.list('funcionario_beneficios',{empresa_id:Number(employee.empresa_id),funcionario_id:Number(employee.id)})]);const benefits=admissionBenefits(employee,benefitCatalog,benefitLinks,benefitOverrides)
    const folders=newIssuance(admissionFolders(this.fileService,employee,company.nome_fantasia||company.razao_social))
    const generated=[]
    for(let index=0;index<plan.length;index++){
      const doc=plan[index],profile=profileByKey.get(doc.key)
      const selectedModelId=modelos[doc.key]||resolveModelPreference(profile,employee,this.localTemplateSelection(doc.key)||`padrao:${doc.key}`)
      const selectedModel=selectedModelId&&!String(selectedModelId).startsWith('padrao:')?await this.dataAccess.get('modelos_documento_rh',Number(selectedModelId)):null
      if(!String(selectedModelId).startsWith('padrao:')&&(!selectedModel||!selectedModel.ativo||selectedModel.chave!==doc.key))throw new Error(`O modelo selecionado para ${doc.title} está indisponível ou incompatível.`)
      const filename=admissionDocumentFilename(index,sanitizeName(doc.title))
      const destination=path.join(folders.issuance,filename)
      const context={work,epis,benefits,config:parseProfileConfig(profile),manualValues};const pdfSpec=decodePdfTemplate(selectedModel?.conteudo_html);const html=pdfSpec?base(doc.title,'<p>Documento emitido a partir de modelo PDF.</p>'):selectedModel?renderCustom(selectedModel.conteudo_html,employee,company,doc.title,context):renderCommercialAdmissionTemplate(doc.key,employee,company,epis,null,parseProfileConfig(profile))
      const nativePath=await writeNativeWord(selectedModel,destination,employee,company,context)
      if(pdfSpec)fs.writeFileSync(destination,await fillPdfTemplate(pdfSpec,customValues(employee,company,context)));else await this.printHtml(html,destination)
      if(nativePath)await this.fileService.registerCentralFile(nativePath,{empresa_id:employee.empresa_id,obra_id:employee.obra_atual_id||null,funcionario_id:employee.id,categoria:doc.key+'_editavel',titulo:doc.title+' · Word editável',status_assinatura:'nao_assinado',versao:1,observacoes:'Modelo #'+selectedModel.id})
      const record=await this.fileService.registerCentralFile(destination,{
        empresa_id:employee.empresa_id,obra_id:employee.obra_atual_id||null,funcionario_id:employee.id,categoria:doc.key,titulo:doc.title,
        status_assinatura:'nao_assinado',versao:1,observacoes:selectedModel?`Modelo personalizado #${selectedModel.id}: ${selectedModel.nome}`:`${RELEASE_NAME} · modelo padrão comercial`
      })
      const existing=(await this.dataAccess.list('documentos_editaveis',{documento_id:Number(record.id)}))[0]
      await this.dataAccess.save('documentos_editaveis',{...(existing||{}),documento_id:Number(record.id),conteudo_html:html,revisao:Number(existing?.revisao||0)+1})
      generated.push({...record,localPath:destination})
    }
    const dossier=await PDFDocument.create()
    for(const doc of generated){
      const source=await PDFDocument.load(fs.readFileSync(doc.localPath));const pages=await dossier.copyPages(source,source.getPageIndices());pages.forEach(page=>dossier.addPage(page))
    }
    const esocial=await this.latestEsocialCentral(employee.id)
    let esocialCopy=null
    if(esocial){
      const copyName=`${String(generated.length+1).padStart(2,'0')} - eSocial importado.pdf`
      esocialCopy=path.join(folders.issuance,copyName);fs.copyFileSync(esocial.localPath,esocialCopy)
      const source=await PDFDocument.load(fs.readFileSync(esocial.localPath));const pages=await dossier.copyPages(source,source.getPageIndices());pages.forEach(page=>dossier.addPage(page))
    }
    const dossierPath=path.join(folders.issuance,'00_Dossie_Admissao.pdf')
    fs.writeFileSync(dossierPath,await dossier.save())
    const dossierDocument=await this.fileService.registerCentralFile(dossierPath,{
      empresa_id:employee.empresa_id,obra_id:employee.obra_atual_id||null,funcionario_id:employee.id,categoria:'dossie_admissao',
      titulo:'Dossiê de admissão',status_assinatura:'nao_assinado',versao:1
    })
    return {generated,dossier:dossierPath,dossierDocument,folders,esocial:esocial?{id:esocial.id,path:esocial.localPath,copy:esocialCopy}:null,release:this.getReleaseState(),validation,source:'central',storage:'central'}
  }

  async printHtml(html, destination) {
    const win = new BrowserWindow({ show:false, webPreferences:{ sandbox:true, contextIsolation:true, nodeIntegration:false, javascript:false } })
    try {
      const csp='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:">'; const protectedHtml=/<head[^>]*>/i.test(html)?html.replace(/<head[^>]*>/i,head=>head+csp):csp+html; await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(protectedHtml)}`)
      const pdf = await win.webContents.printToPDF({ pageSize:'A4', printBackground:true, margins:{ marginType:'none' } })
      fs.writeFileSync(destination, pdf)
    } finally { win.destroy() }
  }

  getReleaseState() {
    const row = this.db.db.prepare("SELECT valor FROM configuracoes WHERE chave='commercial_admission_docs_version'").get()
    return { name:RELEASE_NAME, version:row?.valor || '2', state:'active', rollback:'Modelos personalizados anteriores permanecem cadastrados; Livro de Registro fica apenas inativo por compatibilidade histórica.' }
  }

  async previewTemplate({conteudo_html,employeeId}){
    if(typeof conteudo_html!=='string'||!conteudo_html.trim()||conteudo_html.length>2*1024*1024)throw new Error('Modelo inválido para prévia.')
    let employee={nome:'Ana Maria Silva',cpf:'529.982.247-25',rg:'12345678',rg_emissao:'2020-03-12',rg_orgao:'SSP/SP',ctps:'1234567',ctps_serie:'001',ctps_uf:'SP',ctps_expedicao:'2020-03-12',pis:'12345678901',cargo_nome:'Encanadora',cbo:'724110',admissao:'2026-12-01',salario_centavos:250000,data_nascimento:'1995-04-15',naturalidade:'Ribeirão Preto',nacionalidade:'Brasileira',estado_civil:'Solteira',pai:'Carlos Silva',mae:'Maria Silva',cnh:'12345678901',cnh_categoria:'B',telefone:'(16) 0000-0000',email:'ana@example.test',experiencia_dias:45,experiencia_fim:'2027-01-14',jornada_inicio:'08:00',jornada_fim:'17:00',intervalo_inicio:'12:00',intervalo_fim:'13:00',departamento:'Obras',matricula:'001',matricula_esocial:'ES001',fgts_opcao_em:'2026-12-01',endereco_logradouro:'Rua Exemplo',endereco_numero:'10',endereco_complemento:'Apto 1',endereco_bairro:'Centro',endereco_cidade:'Ribeirão Preto',endereco_uf:'SP',cep:'14000-000',vale_transporte_opcao:1,vale_transporte_detalhes:'Linha 01'}
    let company={razao_social:'Construtora Exemplo Ltda.',cnpj:'00.000.000/0001-00',endereco:'Rua Exemplo, 100',responsavel:'Responsável Exemplo'},context={work:{nome:'Obra Exemplo',endereco:'Rua da Obra, 20',cno:'000000000000'},epis:[{nome:'Capacete',ca:'0000',quantidade:1}],benefits:'Alimentação: R$ 300,00',config:{atividades:'Instalações',riscos:'Queda',medidas:'Utilizar EPI',treinamentos:'NR aplicável'}}
    if(employeeId){
      const state=this.documentsState()
      if(state==='central-active')this.assertCentralDocumentsReady()
      else if(state!=='local')throw new Error('Fonte documental indisponível.')
      const get=(table,id)=>state==='central-active'?this.dataAccess.get(table,Number(id)):this.db.get(table,Number(id))
      employee=await get('funcionarios',employeeId)
      if(!employee)throw new Error('Funcionário não encontrado.')
      company=employee.empresa_id?await get('empresas',employee.empresa_id):null
      const cargo=employee.cargo_id?await get('cargos',employee.cargo_id):null
      employee={...employee,cargo_nome:cargo?.nome,cbo:cargo?.cbo}
      context={work:employee.obra_atual_id?await get('obras',employee.obra_atual_id):null,epis:state==='central-active'?await this.centralEmployeeEpis(employee,cargo):this.employeeEpis(employee.id,employee.cargo_id,employee.empresa_id,employee.admissao),config:{},benefits:''}
    }
    const spec=decodePdfTemplate(conteudo_html)
    if(hasNativeDocx(conteudo_html))await fillNativeDocx(conteudo_html,value=>resolveNativeText(value,employee,company,context))
    if(spec)return {kind:'pdf',pdf:Buffer.from(await fillPdfTemplate(spec,customValues(employee,company,context))).toString('base64')}
    return {kind:'html',html:renderCustom(conteudo_html,employee,company,'Prévia do modelo',context)}
  }

  async listTemplates() {
    const state=this.documentsState()
    if(state==='central-ready'||state==='migration-required') throw new Error('Documentos centrais ainda não estão ativos; modelos locais não serão usados como fallback.')
    if(state==='central-active'){
      this.assertCentralDocumentsReady()
      const [custom,companyProfiles,kits,companies,epis,cargos]=await Promise.all([
        this.dataAccess.list('modelos_documento_rh',{}),
        this.dataAccess.list('empresa_documentos_admissionais',{}),
        this.dataAccess.list('cargo_epi_kits',{}),
        this.dataAccess.list('empresas',{}),
        this.dataAccess.list('epis',{}),
        this.dataAccess.list('cargos',{})
      ])
      const selected=new Map(DOCS.map(doc=>[doc.key,this.localTemplateSelection(doc.key)]))
      const customRows=(custom||[]).filter(item=>DOCS.some(doc=>doc.key===item.chave)).map(item=>({...item,origem:'personalizado',selecionado:String(selected.get(item.chave)||'')===String(item.id)}))
      const defaults=DOCS.map(doc=>({id:`padrao:${doc.key}`,chave:doc.key,nome:`${doc.title} (padrão comercial v2)`,ativo:1,origem:'padrao',selecionado:!selected.get(doc.key)||selected.get(doc.key)===`padrao:${doc.key}`,campos:Object.keys(customValues({},{}))}))
      const companyById=new Map((companies||[]).map(item=>[Number(item.id),item]))
      const epiById=new Map((epis||[]).map(item=>[Number(item.id),item]))
      const cargoById=new Map((cargos||[]).map(item=>[Number(item.id),item]))
      return {
        templates:[...defaults,...customRows],
        companyProfiles:(companyProfiles||[]).map(row=>({...row,...(companyById.get(Number(row.empresa_id))?{razao_social:companyById.get(Number(row.empresa_id)).razao_social,nome_fantasia:companyById.get(Number(row.empresa_id)).nome_fantasia}:{ }),configuracao:parseProfileConfig(row)})),
        epiKits:(kits||[]).filter(row=>Number(row.ativo)!==0).map(row=>({...row,epi_nome:epiById.get(Number(row.epi_id))?.nome,ca:epiById.get(Number(row.epi_id))?.ca,cargo_nome:cargoById.get(Number(row.cargo_id))?.nome,razao_social:companyById.get(Number(row.empresa_id))?.razao_social,nome_fantasia:companyById.get(Number(row.empresa_id))?.nome_fantasia})),
        documents:DOCS,release:this.getReleaseState(),source:'central'
      }
    }
    const selected = new Map(this.db.db.prepare("SELECT chave,valor FROM configuracoes WHERE chave LIKE 'modelo_rh:%'").all().map(row => [row.chave.replace('modelo_rh:',''), row.valor]))
    const custom = this.db.list('modelos_documento_rh').filter(item => DOCS.some(doc => doc.key === item.chave)).map(item => ({ ...item, origem:'personalizado', selecionado:String(selected.get(item.chave) || '') === String(item.id) }))
    const defaults = DOCS.map(doc => ({ id:`padrao:${doc.key}`, chave:doc.key, nome:`${doc.title} (padrão comercial v2)`, ativo:1, origem:'padrao', selecionado:!selected.get(doc.key) || selected.get(doc.key) === `padrao:${doc.key}`, campos:Object.keys(customValues({},{})) }))
    const companyProfiles = this.db.db.prepare(`SELECT p.*,e.razao_social,e.nome_fantasia FROM empresa_documentos_admissionais p JOIN empresas e ON e.id=p.empresa_id ORDER BY e.razao_social,p.documento_key`).all().map(row => ({ ...row, configuracao:parseProfileConfig(row) }))
    const epiKits = this.db.db.prepare(`SELECT k.*,e.nome epi_nome,e.ca,c.nome cargo_nome,em.razao_social,em.nome_fantasia FROM cargo_epi_kits k JOIN epis e ON e.id=k.epi_id JOIN cargos c ON c.id=k.cargo_id JOIN empresas em ON em.id=k.empresa_id WHERE k.ativo=1 ORDER BY em.razao_social,c.nome,e.nome`).all()
    return { templates:[...defaults,...custom], companyProfiles, epiKits, documents:DOCS, release:this.getReleaseState() }
  }

  async saveTemplate(data) {
    const state=this.documentsState()
    if(state==='central-ready'||state==='migration-required') throw new Error('Documentos centrais ainda não estão ativos; alterações locais estão bloqueadas.')
    if(state==='central-active'){
      this.assertCentralDocumentsReady()
      if(data?.kind==='company-profile'){
        const empresaId=Number(data.empresa_id),key=String(data.documento_key||'').trim()
        if(!DOCS.some(doc=>doc.key===key))throw new Error('Tipo de documento admissional inválido.')
        const existing=(await this.dataAccess.list('empresa_documentos_admissionais',{empresa_id:empresaId,documento_key:key}))[0]
        return this.dataAccess.save('empresa_documentos_admissionais',{...(existing||{}),empresa_id:empresaId,documento_key:key,ativo:data.ativo===0?0:1,obrigatorio:data.obrigatorio?1:0,modelo_id:data.modelo_id?String(data.modelo_id):null,titulo_customizado:String(data.titulo_customizado||'').trim()||null,configuracao_json:data.configuracao&&typeof data.configuracao==='object'?JSON.stringify(data.configuracao):data.configuracao_json||null})
      }
      if(data?.kind==='epi-kit'||data?.kind==='epi-kit-remove'){
        const company=Number(data.empresa_id),cargo=Number(data.cargo_id),epi=Number(data.epi_id)
        const existing=(await this.dataAccess.list('cargo_epi_kits',{empresa_id:company,cargo_id:cargo,epi_id:epi}))[0]
        return this.dataAccess.save('cargo_epi_kits',{...(existing||{}),empresa_id:company,cargo_id:cargo,epi_id:epi,quantidade_texto:String(data.quantidade_texto||existing?.quantidade_texto||'01').trim()||'01',ativo:data.kind==='epi-kit-remove'||data.ativo===0?0:1})
      }
      if(!DOCS.some(doc=>doc.key===data.chave))throw new Error('Modelo de documento inválido.')
      if(!String(data.nome||'').trim()||!String(data.conteudo_html||'').trim())throw new Error('Informe nome e conteúdo do modelo.')
      return this.dataAccess.save('modelos_documento_rh',{...data,nome:String(data.nome).trim(),conteudo_html:String(data.conteudo_html),ativo:Number(data.ativo)===0?0:1})
    }
    if (data?.kind === 'company-profile') return this.admissionConfig.saveDocumentProfile(data)
    if (data?.kind === 'epi-kit') return this.admissionConfig.saveEpiKit(data)
    if (data?.kind === 'epi-kit-remove') return this.admissionConfig.removeEpiKit(data)
    if (!DOCS.some(doc => doc.key === data.chave)) throw new Error('Modelo de documento inválido.')
    if (!String(data.nome || '').trim() || !String(data.conteudo_html || '').trim()) throw new Error('Informe nome e conteúdo do modelo.')
    return this.db.save('modelos_documento_rh', { ...data, nome:String(data.nome).trim(), conteudo_html:String(data.conteudo_html), ativo:Number(data.ativo) === 0 ? 0 : 1 })
  }

  async chooseLocalTemplate() {
    if (!this.dialog) throw new Error('Seleção de arquivos indisponível.')
    const result = await this.dialog.showOpenDialog({ title:'Selecionar modelo local', properties:['openFile'], filters:[{ name:'Modelos de documentos', extensions:['html','htm','txt','docx','pdf'] }] })
    if (result.canceled || !result.filePaths[0]) return null
    const file=result.filePaths[0],ext=path.extname(file).toLowerCase();if(ext==='.pdf'){if(fs.statSync(file).size>1024*1024)throw new Error('Selecione um PDF de até 1 MB.');const spec=await importPdfTemplate(fs.readFileSync(file));return {nome:path.basename(file,ext),conteudo_html:encodePdfTemplate(spec),arquivo_origem:file}}return ext==='.docx'?importAdmissionDocx(file):readLocalTemplate(file)
  }

  async setDefaultTemplate({ chave, modelo_id }) {
    if (!DOCS.some(doc => doc.key === chave)) throw new Error('Tipo de documento inválido.')
    const state=this.documentsState()
    if(state==='central-ready'||state==='migration-required') throw new Error('Documentos centrais ainda não estão ativos; preferência não será alterada.')
    if (!String(modelo_id).startsWith('padrao:')) {
      const custom=state==='central-active'?await this.dataAccess.get('modelos_documento_rh',Number(modelo_id)):this.db.get('modelos_documento_rh',Number(modelo_id))
      if (!custom || custom.chave !== chave || !custom.ativo) throw new Error('Selecione um modelo ativo compatível com o documento.')
    }
    this.db.db.prepare("INSERT INTO configuracoes(chave,valor,updated_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor,updated_at=CURRENT_TIMESTAMP").run(`modelo_rh:${chave}`, String(modelo_id))
    return true
  }

  latestEsocial(employeeId) {
    const row = this.db.db.prepare("SELECT d.*,a.caminho FROM documentos d JOIN arquivos a ON a.id=d.arquivo_id WHERE d.funcionario_id=? AND lower(d.categoria)='esocial' AND d.deleted_at IS NULL ORDER BY d.id DESC LIMIT 1").get(employeeId)
    return row && row.caminho && path.extname(row.caminho).toLowerCase() === '.pdf' && fs.existsSync(row.caminho) ? row : null
  }

  employeeEpis(employeeId, cargoId, empresaId, admissionDate) {
    const latest = this.db.db.prepare(`SELECT fe.*,e.nome,e.ca,e.unidade FROM funcionario_epis fe JOIN epis e ON e.id=fe.epi_id WHERE fe.funcionario_id=? AND fe.id IN (SELECT MAX(id) FROM funcionario_epis WHERE funcionario_id=? GROUP BY epi_id) ORDER BY fe.data_entrega,e.id`).all(employeeId, employeeId)
    if (!cargoId || !empresaId) return latest
    const kit = this.admissionConfig.epiKit(empresaId, cargoId)
    if (!kit.length) return latest
    const byEpi = new Map(latest.map(item => [Number(item.epi_id), item]))
    return kit.map(item => ({ ...item, ...(byEpi.get(Number(item.epi_id)) || {}), epi_id:item.epi_id, nome:item.nome, ca:item.ca, quantidade_texto:item.quantidade_texto, data_entrega:byEpi.get(Number(item.epi_id))?.data_entrega || admissionDate || null }))
  }

  saveGeneratedFile(destination, filename, employee, doc, html, selectedModel) {
    const stat = fs.statSync(destination)
    const existingFile = this.db.db.prepare('SELECT * FROM arquivos WHERE caminho=?').get(destination)
    const file = this.db.save('arquivos', { ...(existingFile || {}), nome_original:filename, nome_armazenado:filename, caminho:destination, tamanho:stat.size, extensao:path.extname(destination).toLowerCase(), mime_type:path.extname(destination).toLowerCase()==='.docx'?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'application/pdf', hash:sha256(destination), origem:'gerado' })
    const existingDoc = this.db.db.prepare('SELECT * FROM documentos WHERE funcionario_id=? AND categoria=? AND arquivo_id=? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1').get(employee.id, doc.key, file.id)
    const record = this.db.save('documentos', { ...(existingDoc || {}), arquivo_id:file.id, empresa_id:employee.empresa_id, obra_id:employee.obra_atual_id, funcionario_id:employee.id, categoria:doc.key, titulo:doc.title, status_assinatura:'nao_assinado', versao:(existingDoc?.versao || 0) + 1, observacoes:selectedModel ? `Modelo personalizado #${selectedModel.id}: ${selectedModel.nome}` : `${RELEASE_NAME} · modelo padrão comercial` })
    const editable = this.db.db.prepare('SELECT * FROM documentos_editaveis WHERE documento_id=? ORDER BY id DESC LIMIT 1').get(record.id)
    this.db.save('documentos_editaveis', { ...(editable || {}), documento_id:record.id, conteudo_html:html, revisao:(editable?.revisao || 0) + 1 })
    return { ...record, path:destination }
  }

  async generate({ funcionario_id, includeCarta=false, selected=[], modelos={}, manualValues={} }) {
    const state=this.documentsState()
    if(state==='central-active') return this.generateCentralAdmission({funcionario_id,includeCarta,selected,modelos,manualValues})
    if(state==='central-ready'||state==='migration-required') throw new Error('Documentos centrais ainda não estão ativos; geração local está bloqueada para evitar fallback.')
    const employee = this.db.get('funcionarios', funcionario_id)
    if (!employee) throw new Error('Funcionário não encontrado.')
    const company = employee.empresa_id ? this.db.get('empresas', employee.empresa_id) : null
    const cargo = employee.cargo_id ? this.db.get('cargos', employee.cargo_id) : null
    employee.cargo_nome = cargo?.nome
    employee.cbo = cargo?.cbo
    const profiles = employee.empresa_id ? this.admissionConfig.documentProfiles(employee.empresa_id) : []
    const profileByKey = new Map(profiles.map(item => [item.documento_key, item]))
    const plan = buildAdmissionPlan(employee, includeCarta, profiles).filter(doc => !selected.length || selected.includes(doc.key))
    const validation = validateAdmissionDocuments(employee, plan.map(doc => doc.key))
    if (!validation.ok) {
      const details = Object.entries(validation.byDocument).map(([key,fields]) => `${key}: ${fields.join(', ')}`).join(' | ')
      const error = new Error(`Existem campos obrigatórios pendentes antes de gerar os documentos: ${details}`)
      error.details = validation.byDocument
      throw error
    }
    const epis = this.employeeEpis(employee.id, cargo?.id, employee.empresa_id, employee.admissao)
    const work=employee.obra_atual_id?this.db.get('obras',employee.obra_atual_id):null
    const benefits=admissionBenefits(employee,this.db.db.prepare('SELECT * FROM beneficios WHERE ativo=1').all(),this.db.db.prepare('SELECT * FROM cargo_beneficios WHERE cargo_id=?').all(employee.cargo_id),this.db.db.prepare('SELECT * FROM funcionario_beneficios WHERE funcionario_id=?').all(employee.id))
    const folders = newIssuance(admissionFolders(this.fileService, employee, company?.nome_fantasia || company?.razao_social))
    const generated = []
    for (let index=0; index<plan.length; index++) {
      const doc = plan[index]
      const profile = profileByKey.get(doc.key)
      const preference = this.db.db.prepare('SELECT valor FROM configuracoes WHERE chave=?').get(`modelo_rh:${doc.key}`)
      const selectedModelId = modelos[doc.key] || resolveModelPreference(profile,employee,preference?.valor||`padrao:${doc.key}`)
      const selectedModel = selectedModelId && !String(selectedModelId).startsWith('padrao:') ? this.db.get('modelos_documento_rh', Number(selectedModelId)) : null
      if (!String(selectedModelId).startsWith('padrao:') && (!selectedModel || !selectedModel.ativo || selectedModel.chave!==doc.key)) throw new Error(`O modelo selecionado para ${doc.title} está indisponível ou incompatível.`)
      const filename = admissionDocumentFilename(index, sanitizeName(doc.title))
      const destination = path.join(folders.issuance, filename)
      const context={work,epis,benefits,config:parseProfileConfig(profile),manualValues};const pdfSpec=decodePdfTemplate(selectedModel?.conteudo_html);const html = pdfSpec?base(doc.title,'<p>Documento emitido a partir de modelo PDF.</p>'):selectedModel ? renderCustom(selectedModel.conteudo_html, employee, company, doc.title,context) : renderCommercialAdmissionTemplate(doc.key, employee, company, epis, null, parseProfileConfig(profile))
      const nativePath=await writeNativeWord(selectedModel,destination,employee,company,context)
      if(pdfSpec)fs.writeFileSync(destination,await fillPdfTemplate(pdfSpec,customValues(employee,company,context)));else await this.printHtml(html, destination)
      if(nativePath)this.saveGeneratedFile(nativePath,path.basename(nativePath),employee,{key:doc.key+'_editavel',title:doc.title+' · Word editável'},html,selectedModel)
      generated.push(this.saveGeneratedFile(destination, filename, employee, doc, html, selectedModel))
    }
    const dossier = await PDFDocument.create()
    for (const doc of generated) {
      const source = await PDFDocument.load(fs.readFileSync(doc.path))
      const pages = await dossier.copyPages(source, source.getPageIndices())
      pages.forEach(page => dossier.addPage(page))
    }
    const esocial = this.latestEsocial(employee.id)
    let esocialCopy = null
    if (esocial) {
      const copyName = `${String(generated.length + 1).padStart(2,'0')} - eSocial importado.pdf`
      esocialCopy = path.join(folders.issuance, copyName)
      fs.copyFileSync(esocial.caminho, esocialCopy)
      const source = await PDFDocument.load(fs.readFileSync(esocial.caminho))
      const pages = await dossier.copyPages(source, source.getPageIndices())
      pages.forEach(page => dossier.addPage(page))
    }
    const dossierPath = path.join(folders.issuance, '00_Dossie_Admissao.pdf')
    fs.writeFileSync(dossierPath, await dossier.save())
    return { generated, dossier:dossierPath, folders, esocial:esocial ? { id:esocial.id, path:esocial.caminho, copy:esocialCopy } : null, release:this.getReleaseState(), validation }
  }
}

module.exports = { DocumentService, DOCS, readLocalTemplate, renderCustom, admissionFolders, newIssuance, resolveNativeText, resolveModelPreference, admissionBenefits, RELEASE_NAME }
