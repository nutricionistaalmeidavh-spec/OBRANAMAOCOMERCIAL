// Protocolo da SEFAZ para a captura de notas emitidas contra o CNPJ da empresa.
// NT 2014.002 (NFeDistribuicaoDFe) e evento 210210 (Ciência da Operação) no Ambiente Nacional.
// Funções puras: montam e leem XML. O transporte HTTPS fica em sefaz-transport.cjs.
const zlib = require('node:zlib')
const crypto = require('node:crypto')
const { SaxesParser } = require('saxes')

const NFE_NS = 'http://www.portalfiscal.inf.br/nfe'
const DSIG_NS = 'http://www.w3.org/2000/09/xmldsig#'
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315'
const MAX_RESPONSE_BYTES = 20 * 1024 * 1024
const MAX_DOC_BYTES = 8 * 1024 * 1024

const ENDPOINTS = {
  distribuicao: {
    1: 'https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',
    2: 'https://hom1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx'
  },
  evento: {
    1: 'https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
    2: 'https://hom1.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx'
  }
}
const ACTIONS = {
  distribuicao: 'http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe/nfeDistDFeInteresse',
  evento: 'http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4/nfeRecepcaoEvento'
}
const UF_CODES = { RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17, MA: 21, PI: 22, CE: 23, RN: 24, PB: 25, PE: 26, AL: 27, SE: 28, BA: 29, MG: 31, ES: 32, RJ: 33, SP: 35, PR: 41, SC: 42, RS: 43, MS: 50, MT: 51, GO: 52, DF: 53 }

// Códigos de retorno que pedem uma hora de espera antes da próxima consulta (regra de consumo indevido).
const WAIT_CSTAT = new Set(['137', '656'])
const EVENT_OK = new Set(['135', '136', '573'])

function onlyCnpj(value) {
  const cnpj = String(value || '').toUpperCase().replace(/[^0-9A-Z]/g, '')
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj)) throw new Error('CNPJ inválido para a consulta na SEFAZ.')
  return cnpj
}
function ufCode(uf) {
  const code = UF_CODES[String(uf || '').toUpperCase()]
  if (!code) throw new Error('UF da empresa inválida.')
  return code
}
function ambiente(value) {
  const tp = Number(value || 1)
  if (tp !== 1 && tp !== 2) throw new Error('Ambiente da SEFAZ inválido.')
  return tp
}
function nsu(value) {
  const digits = String(value ?? '0').replace(/\D/g, '') || '0'
  if (digits.length > 15) throw new Error('NSU inválido.')
  return digits.padStart(15, '0')
}
function validKey(key) {
  if (!/^\d{44}$/.test(String(key || ''))) return false
  let total = 0, weight = 2
  for (let i = 42; i >= 0; i--) { total += Number(key[i]) * weight; weight = weight === 9 ? 2 : weight + 1 }
  const rest = 11 - total % 11
  return Number(key[43]) === (rest >= 10 ? 0 : rest)
}
function soap(body) {
  return '<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body>' + body + '</soap12:Body></soap12:Envelope>'
}

function buildDistribuicao({ cnpj, uf, tpAmb, ultNSU, chNFe }) {
  const doc = onlyCnpj(cnpj)
  let query
  if (chNFe) {
    if (!validKey(chNFe)) throw new Error('Chave de acesso inválida.')
    query = '<consChNFe><chNFe>' + chNFe + '</chNFe></consChNFe>'
  } else query = '<distNSU><ultNSU>' + nsu(ultNSU) + '</ultNSU></distNSU>'
  const tag = /^\d{14}$/.test(doc) || /^[0-9A-Z]{12}\d{2}$/.test(doc) ? 'CNPJ' : 'CPF'
  const msg = '<distDFeInt xmlns="' + NFE_NS + '" versao="1.01"><tpAmb>' + ambiente(tpAmb) + '</tpAmb><cUFAutor>' + ufCode(uf) + '</cUFAutor><' + tag + '>' + doc + '</' + tag + '>' + query + '</distDFeInt>'
  return soap('<nfeDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDadosMsg>' + msg + '</nfeDadosMsg></nfeDistDFeInteresse>')
}

// Árvore mínima de XML, sem DTD nem entidades externas.
function parseTree(xml, label = 'XML') {
  const text = String(xml || '')
  if (!text.trim()) throw new Error(label + ' vazio.')
  if (Buffer.byteLength(text) > MAX_RESPONSE_BYTES) throw new Error(label + ' grande demais.')
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(text)) throw new Error(label + ' com DTD não é aceito.')
  const parser = new SaxesParser({ xmlns: true })
  const stack = []
  let root = null, nodes = 0, failure = null
  parser.on('error', error => { failure = failure || error })
  parser.on('opentag', tag => {
    if (++nodes > 200000) throw new Error(label + ' com elementos demais.')
    const node = { name: tag.local, ns: tag.uri, attrs: Object.fromEntries(Object.values(tag.attributes).map(a => [a.local, a.value])), children: [], text: '' }
    if (stack.length) stack[stack.length - 1].children.push(node); else root = node
    stack.push(node)
  })
  parser.on('text', value => { if (stack.length) stack[stack.length - 1].text += value })
  parser.on('cdata', value => { if (stack.length) stack[stack.length - 1].text += value })
  parser.on('closetag', () => { stack.pop() })
  try { parser.write(text).close() } catch (error) { failure = failure || error }
  if (failure || !root) throw new Error(label + ' malformado.')
  return root
}
function find(node, name) {
  if (!node) return null
  if (node.name === name) return node
  for (const child of node.children) { const hit = find(child, name); if (hit) return hit }
  return null
}
function findAll(node, name, out = []) {
  if (!node) return out
  if (node.name === name) out.push(node)
  for (const child of node.children) findAll(child, name, out)
  return out
}
function child(node, name) { return node?.children.find(c => c.name === name) || null }
function textOf(node, name) { const hit = name ? child(node, name) : node; return hit ? hit.text.trim() : '' }
function deepText(node, name) { const hit = find(node, name); return hit ? hit.text.trim() : '' }

function centavos(value) {
  const raw = String(value || '').trim()
  if (!raw) return null
  if (!/^\d{1,13}(\.\d{1,2})?$/.test(raw)) return null
  const [int, dec = ''] = raw.split('.')
  return Number(int) * 100 + Number((dec + '00').slice(0, 2))
}
const SITUACAO = { 1: 'autorizada', 2: 'denegada', 3: 'cancelada' }

function summarizeDocument({ nsu: docNsu, schema, xml }) {
  const tree = parseTree(xml, 'Documento da SEFAZ')
  const base = { nsu: nsu(docNsu), schema, xml }
  if (tree.name === 'resNFe') {
    return { ...base, tipo: 'resumo', chave: textOf(tree, 'chNFe'), emitente_documento: textOf(tree, 'CNPJ') || textOf(tree, 'CPF'), emitente_nome: textOf(tree, 'xNome'), emissao: textOf(tree, 'dhEmi'), valor_centavos: centavos(textOf(tree, 'vNF')), situacao: SITUACAO[textOf(tree, 'cSitNFe')] || 'autorizada' }
  }
  if (tree.name === 'nfeProc' || tree.name === 'NFe') {
    const inf = find(tree, 'infNFe')
    const emit = child(inf, 'emit'), ide = child(inf, 'ide')
    const chave = String(inf?.attrs?.Id || '').replace(/^NFe/, '') || deepText(tree, 'chNFe')
    const cStat = deepText(find(tree, 'protNFe'), 'cStat')
    return { ...base, tipo: 'completa', chave, emitente_documento: textOf(emit, 'CNPJ') || textOf(emit, 'CPF'), emitente_nome: textOf(emit, 'xNome'), emissao: textOf(ide, 'dhEmi') || textOf(ide, 'dEmi'), valor_centavos: centavos(deepText(find(inf, 'ICMSTot'), 'vNF')), situacao: cStat === '110' || cStat === '301' || cStat === '302' ? 'denegada' : 'autorizada' }
  }
  if (tree.name === 'resEvento' || tree.name === 'procEventoNFe') {
    const inf = tree.name === 'resEvento' ? tree : find(tree, 'infEvento')
    return { ...base, tipo: 'evento', chave: textOf(inf, 'chNFe'), tipo_evento: textOf(inf, 'tpEvento'), emitente_documento: textOf(inf, 'CNPJ') || textOf(inf, 'CPF'), emitente_nome: textOf(inf, 'xEvento') || deepText(inf, 'descEvento') }
  }
  return { ...base, tipo: 'outro', chave: deepText(tree, 'chNFe') || null }
}

function parseDistribuicao(soapXml) {
  const tree = parseTree(soapXml, 'Resposta da SEFAZ')
  const ret = find(tree, 'retDistDFeInt')
  if (!ret) {
    const fault = deepText(tree, 'Text') || deepText(tree, 'faultstring')
    throw new Error('A SEFAZ não devolveu a distribuição de documentos' + (fault ? ': ' + fault : '.'))
  }
  const docs = []
  for (const zip of findAll(ret, 'docZip')) {
    const raw = Buffer.from(zip.text.trim(), 'base64')
    const xml = zlib.gunzipSync(raw, { maxOutputLength: MAX_DOC_BYTES }).toString('utf8')
    docs.push({ nsu: nsu(zip.attrs.NSU), schema: zip.attrs.schema || '', xml })
  }
  return { cStat: textOf(ret, 'cStat'), xMotivo: textOf(ret, 'xMotivo'), ultNSU: nsu(textOf(ret, 'ultNSU') || 0), maxNSU: nsu(textOf(ret, 'maxNSU') || 0), dhResp: textOf(ret, 'dhResp'), docs, wait: WAIT_CSTAT.has(textOf(ret, 'cStat')) }
}

function dateTimeBR(date) {
  const local = new Date(date.getTime() - 3 * 3600 * 1000)
  return local.toISOString().slice(0, 19) + '-03:00'
}
function cienciaInfEvento({ cnpj, chave, tpAmb, when }) {
  if (!validKey(chave)) throw new Error('Chave de acesso inválida.')
  const id = 'ID210210' + chave + '01'
  const body = '<cOrgao>91</cOrgao><tpAmb>' + ambiente(tpAmb) + '</tpAmb><CNPJ>' + onlyCnpj(cnpj) + '</CNPJ><chNFe>' + chave + '</chNFe><dhEvento>' + dateTimeBR(when || new Date()) + '</dhEvento><tpEvento>210210</tpEvento><nSeqEvento>1</nSeqEvento><verEvento>1.00</verEvento><detEvento versao="1.00"><descEvento>Ciencia da Operacao</descEvento></detEvento>'
  return { id, body }
}
// Canonicalização C14N 1.0 do infEvento: só dígitos e texto ASCII, sem espaços nem atributos fora de ordem.
// O namespace herdado de envEvento entra no nó canonicalizado, antes do atributo Id.
function canonicalInfEvento({ id, body }) { return '<infEvento xmlns="' + NFE_NS + '" Id="' + id + '">' + body + '</infEvento>' }
function signedInfo(id, digest, withNs) {
  return '<SignedInfo' + (withNs ? ' xmlns="' + DSIG_NS + '"' : '') + '><CanonicalizationMethod Algorithm="' + C14N + '"></CanonicalizationMethod><SignatureMethod Algorithm="' + DSIG_NS + 'rsa-sha1"></SignatureMethod><Reference URI="#' + id + '"><Transforms><Transform Algorithm="' + DSIG_NS + 'enveloped-signature"></Transform><Transform Algorithm="' + C14N + '"></Transform></Transforms><DigestMethod Algorithm="' + DSIG_NS + 'sha1"></DigestMethod><DigestValue>' + digest + '</DigestValue></Reference></SignedInfo>'
}

// signer: { sign(canonicalSignedInfo) -> base64, certificateBase64 }
function buildCiencia({ cnpj, chave, tpAmb, when, lote, signer }) {
  const inf = cienciaInfEvento({ cnpj, chave, tpAmb, when })
  const digest = crypto.createHash('sha1').update(canonicalInfEvento(inf), 'utf8').digest('base64')
  const signature = signer.sign(signedInfo(inf.id, digest, true))
  const signatureXml = '<Signature xmlns="' + DSIG_NS + '">' + signedInfo(inf.id, digest, false) + '<SignatureValue>' + signature + '</SignatureValue><KeyInfo><X509Data><X509Certificate>' + signer.certificateBase64 + '</X509Certificate></X509Data></KeyInfo></Signature>'
  const idLote = String(lote || Date.now()).replace(/\D/g, '').slice(-15) || '1'
  const env = '<envEvento xmlns="' + NFE_NS + '" versao="1.00"><idLote>' + idLote + '</idLote><evento versao="1.00"><infEvento Id="' + inf.id + '">' + inf.body + '</infEvento>' + signatureXml + '</evento></envEvento>'
  return soap('<nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4">' + env + '</nfeDadosMsg>')
}

function parseEvento(soapXml) {
  const tree = parseTree(soapXml, 'Resposta do evento')
  const lote = find(tree, 'retEnvEvento')
  if (!lote) throw new Error('A SEFAZ não devolveu o resultado do evento.')
  const inf = find(find(lote, 'retEvento'), 'infEvento')
  const cStat = inf ? textOf(inf, 'cStat') : textOf(lote, 'cStat')
  const xMotivo = inf ? textOf(inf, 'xMotivo') : textOf(lote, 'xMotivo')
  return { cStat, xMotivo, ok: EVENT_OK.has(cStat), protocolo: inf ? textOf(inf, 'nProt') : '' }
}

module.exports = { ENDPOINTS, ACTIONS, UF_CODES, WAIT_CSTAT, buildDistribuicao, parseDistribuicao, summarizeDocument, buildCiencia, parseEvento, canonicalInfEvento, cienciaInfEvento, signedInfo, validKey, onlyCnpj, nsu, centavos, parseTree, find }
