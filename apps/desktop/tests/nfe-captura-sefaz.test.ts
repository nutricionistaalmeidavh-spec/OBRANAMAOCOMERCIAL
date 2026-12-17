import { afterEach, describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import * as nodeCrypto from 'node:crypto'

const require = createRequire(import.meta.url)
const forge = require('node-forge')
const JSZip = require('jszip')
const dfe = require('../electron/services/sefaz-dfe.cjs')
const { loadPfx } = require('../electron/services/sefaz-certificate.cjs')
const { NfeCaptureService, HOUR_WAIT_MS } = require('../electron/services/nfe-capture-service.cjs')
const { DatabaseService } = require('../electron/services/database.cjs')

const CNPJ = '12345678000195'
const cleanup: Array<() => void> = []
afterEach(() => { for (const fn of cleanup.splice(0)) fn() })

// Chave de acesso válida (dígito verificador módulo 11) para o emitente e número informados.
function key(emitter: string, numero: number) {
  const base = '35' + '2612' + emitter + '55' + '001' + String(numero).padStart(9, '0') + '1' + '12345678'
  let total = 0, weight = 2
  for (let i = base.length - 1; i >= 0; i--) { total += Number(base[i]) * weight; weight = weight === 9 ? 2 : weight + 1 }
  const rest = 11 - total % 11
  return base + (rest >= 10 ? 0 : rest)
}
const SUPPLIER = '98765432000110'
const K1 = key(SUPPLIER, 101), K2 = key(SUPPLIER, 102)

function makePfx({ cnpj = CNPJ, password = 'segredo', expired = false } = {}) {
  const keys = forge.pki.rsa.generateKeyPair(1024)
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = '01'
  cert.validity.notBefore = new Date(Date.now() - 86400000 * 30)
  cert.validity.notAfter = new Date(Date.now() + (expired ? -86400000 : 86400000 * 300))
  const attrs = [{ name: 'commonName', value: 'CONSTRUTORA TESTE LTDA:' + cnpj }]
  cert.setSubject(attrs); cert.setIssuer(attrs)
  cert.sign(keys.privateKey, forge.md.sha256.create())
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, { algorithm: '3des' })
  return { buffer: Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary'), cert }
}
const docZip = (nsu: string, schema: string, xml: string) => '<docZip NSU="' + nsu + '" schema="' + schema + '">' + gzipSync(Buffer.from(xml)).toString('base64') + '</docZip>'
const distResponse = (cStat: string, ult: string, max: string, docs: string[] = []) =>
  '<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeDistDFeInteresseResponse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDistDFeInteresseResult><retDistDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><tpAmb>1</tpAmb><verAplic>1</verAplic><cStat>' + cStat + '</cStat><xMotivo>' + (cStat === '138' ? 'Documento localizado' : 'Nenhum documento localizado') + '</xMotivo><dhResp>2026-12-17T10:00:00-03:00</dhResp><ultNSU>' + ult + '</ultNSU><maxNSU>' + max + '</maxNSU>' + (docs.length ? '<loteDistDFeInt>' + docs.join('') + '</loteDistDFeInt>' : '') + '</retDistDFeInt></nfeDistDFeInteresseResult></nfeDistDFeInteresseResponse></soap:Body></soap:Envelope>'
const resNFe = (chave: string, valor: string, sit = '1') => '<resNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><chNFe>' + chave + '</chNFe><CNPJ>' + SUPPLIER + '</CNPJ><xNome>DEPOSITO DE MATERIAIS SA</xNome><IE>1</IE><dhEmi>2026-12-10T09:00:00-03:00</dhEmi><tpNF>1</tpNF><vNF>' + valor + '</vNF><digVal>x</digVal><dhRecbto>2026-12-10T09:00:01-03:00</dhRecbto><nProt>1</nProt><cSitNFe>' + sit + '</cSitNFe></resNFe>'
const procNFe = (chave: string, valor: string) => '<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe' + chave + '" versao="4.00"><ide><dhEmi>2026-12-10T09:00:00-03:00</dhEmi></ide><emit><CNPJ>' + SUPPLIER + '</CNPJ><xNome>DEPOSITO DE MATERIAIS SA</xNome></emit><total><ICMSTot><vNF>' + valor + '</vNF></ICMSTot></total></infNFe></NFe><protNFe><infProt><cStat>100</cStat></infProt></protNFe></nfeProc>'
const cancelEvent = (chave: string) => '<resEvento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><cOrgao>35</cOrgao><CNPJ>' + SUPPLIER + '</CNPJ><chNFe>' + chave + '</chNFe><dhEvento>2026-12-11T09:00:00-03:00</dhEvento><tpEvento>110111</tpEvento><nSeqEvento>1</nSeqEvento><xEvento>Cancelamento</xEvento></resEvento>'
const eventResponse = (cStat: string) => '<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeResultMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4"><retEnvEvento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00"><idLote>1</idLote><tpAmb>1</tpAmb><cStat>128</cStat><xMotivo>Lote processado</xMotivo><retEvento versao="1.00"><infEvento><tpAmb>1</tpAmb><cStat>' + cStat + '</cStat><xMotivo>Evento registrado</xMotivo><nProt>135260000000001</nProt></infEvento></retEvento></retEnvEvento></nfeResultMsg></soap:Body></soap:Envelope>'

const fakeSafeStorage = { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from('enc:' + Buffer.from(s).toString('base64')), decryptString: (b: Buffer) => Buffer.from(b.toString().slice(4), 'base64').toString() }

function setup(transport: any, now = () => new Date('2026-12-17T13:00:00Z')) {
  const dir = mkdtempSync(join(tmpdir(), 'nfe-captura-'))
  const db = new DatabaseService({ dataDir: dir, migrationsDir: resolve(__dirname, '../database/migrations') })
  db.open()
  cleanup.push(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
  const empresa = db.db.prepare('INSERT INTO empresas(razao_social,cnpj) VALUES (?,?)').run('Construtora Teste Ltda', '12.345.678/0001-95').lastInsertRowid
  const service = new NfeCaptureService({ db, dataDir: dir, safeStorage: fakeSafeStorage, transport, now })
  return { db, dir, service, empresa: Number(empresa) }
}

describe('protocolo NFeDistribuicaoDFe', () => {
  it('monta a consulta por NSU e por chave no Ambiente Nacional', () => {
    const byNsu = dfe.buildDistribuicao({ cnpj: '12.345.678/0001-95', uf: 'SP', tpAmb: 1, ultNSU: '42' })
    expect(byNsu).toContain('<distDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><tpAmb>1</tpAmb><cUFAutor>35</cUFAutor><CNPJ>12345678000195</CNPJ><distNSU><ultNSU>000000000000042</ultNSU></distNSU></distDFeInt>')
    expect(dfe.buildDistribuicao({ cnpj: CNPJ, uf: 'MG', tpAmb: 2, chNFe: K1 })).toContain('<consChNFe><chNFe>' + K1 + '</chNFe></consChNFe>')
    expect(() => dfe.buildDistribuicao({ cnpj: CNPJ, uf: 'SP', tpAmb: 1, chNFe: K1.slice(0, 43) + ((Number(K1[43]) + 1) % 10) })).toThrow(/Chave/)
    expect(() => dfe.buildDistribuicao({ cnpj: '123', uf: 'SP', tpAmb: 1 })).toThrow(/CNPJ/)
  })

  it('descompacta os documentos e resume nota, resumo e cancelamento', () => {
    const parsed = dfe.parseDistribuicao(distResponse('138', '000000000000003', '000000000000003', [docZip('000000000000001', 'resNFe_v1.01.xsd', resNFe(K1, '1520.40')), docZip('000000000000002', 'procNFe_v4.00.xsd', procNFe(K2, '99.9')), docZip('000000000000003', 'resEvento_v1.01.xsd', cancelEvent(K1))]))
    expect(parsed.cStat).toBe('138')
    expect(parsed.docs).toHaveLength(3)
    const [a, b, c] = parsed.docs.map(dfe.summarizeDocument)
    expect(a).toMatchObject({ tipo: 'resumo', chave: K1, emitente_documento: SUPPLIER, valor_centavos: 152040, situacao: 'autorizada' })
    expect(b).toMatchObject({ tipo: 'completa', chave: K2, valor_centavos: 9990 })
    expect(c).toMatchObject({ tipo: 'evento', chave: K1, tipo_evento: '110111' })
    expect(dfe.parseDistribuicao(distResponse('137', '000000000000003', '000000000000003')).wait).toBe(true)
  })

  it('recusa XML com DTD na resposta', () => {
    expect(() => dfe.parseDistribuicao('<!DOCTYPE x [<!ENTITY a "b">]><retDistDFeInt/>')).toThrow(/DTD/)
  })
})

describe('certificado A1 e evento de ciência', () => {
  it('lê o PFX, o CNPJ do titular e recusa senha errada ou certificado vencido', () => {
    const { buffer } = makePfx()
    const cert = loadPfx(buffer, 'segredo')
    expect(cert.cnpj).toBe(CNPJ)
    expect(cert.titular).toBe('CONSTRUTORA TESTE LTDA')
    expect(() => loadPfx(buffer, 'errada')).toThrow(/senha/)
    expect(() => loadPfx(makePfx({ expired: true }).buffer, 'segredo')).toThrow(/venceu/)
  })

  it('assina a ciência da operação com digest e assinatura verificáveis', () => {
    const { buffer, cert: forgeCert } = makePfx()
    const cert = loadPfx(buffer, 'segredo')
    const when = new Date('2026-12-17T13:00:00Z')
    const soap = dfe.buildCiencia({ cnpj: CNPJ, chave: K1, tpAmb: 1, when, lote: 7, signer: cert })
    expect(soap).toContain('<infEvento Id="ID210210' + K1 + '01"><cOrgao>91</cOrgao>')
    expect(soap).toContain('<dhEvento>2026-12-17T10:00:00-03:00</dhEvento><tpEvento>210210</tpEvento>')
    const inf = dfe.cienciaInfEvento({ cnpj: CNPJ, chave: K1, tpAmb: 1, when })
    const digest = nodeCrypto.createHash('sha1').update(dfe.canonicalInfEvento(inf)).digest('base64')
    expect(soap).toContain('<DigestValue>' + digest + '</DigestValue>')
    const signature = soap.match(/<SignatureValue>([^<]+)<\/SignatureValue>/)![1]
    const md = forge.md.sha1.create(); md.update(dfe.signedInfo(inf.id, digest, true), 'utf8')
    expect(forgeCert.publicKey.verify(md.digest().bytes(), Buffer.from(signature, 'base64').toString('binary'))).toBe(true)
    expect(dfe.parseEvento(eventResponse('135')).ok).toBe(true)
    expect(dfe.parseEvento(eventResponse('573')).ok).toBe(true)
    expect(dfe.parseEvento(eventResponse('650')).ok).toBe(false)
  })
})

describe('captura de notas no Desktop', () => {
  it('configura o certificado cifrado e recusa certificado de outro CNPJ', () => {
    const { service, empresa, dir } = setup({})
    expect(() => service.configure({ empresa_id: empresa, uf: 'SP', certificado_base64: makePfx({ cnpj: '99888777000166' }).buffer.toString('base64'), senha: 'segredo' })).toThrow(/outro CNPJ/)
    const state = service.configure({ empresa_id: empresa, uf: 'SP', certificado_base64: makePfx().buffer.toString('base64'), senha: 'segredo' })
    expect(state).toMatchObject({ configurado: true, cnpj: CNPJ, uf: 'SP', certificado_titular: 'CONSTRUTORA TESTE LTDA' })
    const stored = readFileSync(join(dir, 'certificados', 'nfe-captura-' + empresa + '.bin')).toString()
    expect(stored.startsWith('enc:')).toBe(true)
    expect(stored).not.toContain('segredo')
    expect(service.removeCertificate(empresa).configurado).toBe(false)
    expect(existsSync(join(dir, 'certificados', 'nfe-captura-' + empresa + '.bin'))).toBe(false)
  })

  it('não ativa sem armazenamento protegido do sistema', () => {
    const { db, dir, empresa } = setup({})
    const service = new NfeCaptureService({ db, dataDir: dir, safeStorage: { isEncryptionAvailable: () => false }, transport: {} })
    expect(() => service.configure({ empresa_id: empresa, uf: 'SP', certificado_base64: makePfx().buffer.toString('base64'), senha: 'segredo' })).toThrow(/armazenamento protegido/)
  })

  it('busca por NSU, registra a ciência, baixa o XML completo e respeita a espera de uma hora', async () => {
    const calls: string[] = []
    let clock = new Date('2026-12-17T13:00:00Z')
    const transport = {
      async distribuicao(_tp: number, body: string) {
        if (body.includes('<consChNFe>')) { calls.push('chave'); return distResponse('138', '000000000000002', '000000000000002', [docZip('000000000000000', 'procNFe_v4.00.xsd', procNFe(K1, '1520.40'))]) }
        const ult = body.match(/<ultNSU>(\d+)<\/ultNSU>/)![1]
        calls.push('nsu:' + Number(ult))
        if (ult === '000000000000000') return distResponse('138', '000000000000001', '000000000000002', [docZip('000000000000001', 'resNFe_v1.01.xsd', resNFe(K1, '1520.40'))])
        if (ult === '000000000000001') return distResponse('138', '000000000000002', '000000000000002', [docZip('000000000000002', 'resNFe_v1.01.xsd', resNFe(K2, '80.00'))])
        return distResponse('137', '000000000000002', '000000000000002')
      },
      async evento(_tp: number, body: string) { calls.push('ciencia:' + body.match(/<chNFe>(\d+)<\/chNFe>/)![1].slice(-4)); return eventResponse('135') }
    }
    const { service, empresa } = setup(transport, () => clock)
    service.configure({ empresa_id: empresa, uf: 'SP', certificado_base64: makePfx().buffer.toString('base64'), senha: 'segredo' })
    const first = await service.sync({ empresa_id: empresa })
    expect(first).toMatchObject({ skipped: false, novas: 2, completadas: 1, cStat: '138', erro: null })
    expect(calls).toEqual(['nsu:0', 'nsu:1', 'ciencia:' + K1.slice(-4), 'ciencia:' + K2.slice(-4), 'chave', 'chave'])
    expect(Date.parse(first.proxima_consulta_em) - clock.getTime()).toBe(HOUR_WAIT_MS)
    const list = service.list({ empresa_id: empresa, situacao: 'todas' })
    expect(list.total).toBe(2)
    const ready = service.list({ empresa_id: empresa, situacao: 'nao_importadas' })
    expect(ready.rows.map((r: any) => r.chave)).toEqual([K1])
    expect(ready.rows[0]).toMatchObject({ numero: '101', serie: '1', valor_centavos: 152040, completa: true, importada: false })
    expect(Buffer.from(service.xml(ready.rows[0].id).base64, 'base64').toString()).toContain('<nfeProc')

    calls.length = 0
    expect(await service.sync({ empresa_id: empresa })).toMatchObject({ skipped: true })
    expect(calls).toEqual([])

    clock = new Date(clock.getTime() + HOUR_WAIT_MS + 1000)
    const later = await service.sync({ empresa_id: empresa })
    expect(later).toMatchObject({ skipped: false, novas: 0, cStat: '137' })
    expect(calls[0]).toBe('nsu:2')
    calls.length = 0
    expect(await service.sync({ empresa_id: empresa, force: true })).toMatchObject({ skipped: true })
    expect(calls).toEqual([])
  })

  it('marca a nota cancelada pelo fornecedor e exporta o mês para a contabilidade', async () => {
    const transport = {
      async distribuicao(_tp: number, body: string) {
        if (body.includes('<consChNFe>')) return distResponse('137', '000000000000000', '000000000000000')
        return distResponse('138', '000000000000003', '000000000000003', [docZip('000000000000001', 'procNFe_v4.00.xsd', procNFe(K1, '1520.40')), docZip('000000000000002', 'procNFe_v4.00.xsd', procNFe(K2, '80.00')), docZip('000000000000003', 'resEvento_v1.01.xsd', cancelEvent(K2))])
      },
      async evento() { return eventResponse('135') }
    }
    const { service, empresa } = setup(transport)
    service.configure({ empresa_id: empresa, uf: 'SP', certificado_base64: makePfx().buffer.toString('base64'), senha: 'segredo' })
    await service.sync({ empresa_id: empresa })
    const all = service.list({ empresa_id: empresa, situacao: 'todas' }).rows
    expect(all.find((r: any) => r.chave === K2).situacao).toBe('cancelada')
    const exported = await service.exportMonth({ empresa_id: empresa, competencia: '2026-12' })
    expect(exported).toMatchObject({ notas: 2, com_xml: 1 })
    const zip = await JSZip.loadAsync(Buffer.from(exported.base64, 'base64'))
    expect(Object.keys(zip.files).sort()).toEqual(['XML/', 'XML/' + K1 + '-nfe.xml', 'resumo-notas-2026-12.csv'].sort())
    const csv = await zip.file('resumo-notas-2026-12.csv').async('string')
    expect(csv).toContain('DEPOSITO DE MATERIAIS SA;' + SUPPLIER + ';101;1;1520,40;autorizada;Incluído;Não;' + K1)
    expect(csv).toContain(';cancelada;')
    await expect(service.exportMonth({ empresa_id: empresa, competencia: '2026-11' })).rejects.toThrow(/Nenhuma nota/)
  })

  it('reconhece a nota já importada pelo assistente de XML', async () => {
    const transport = {
      async distribuicao(_tp: number, body: string) {
        if (body.includes('<consChNFe>')) return distResponse('137', '0', '0')
        return distResponse('138', '000000000000001', '000000000000001', [docZip('000000000000001', 'procNFe_v4.00.xsd', procNFe(K1, '10.00'))])
      },
      async evento() { return eventResponse('135') }
    }
    const { service, empresa, db } = setup(transport)
    service.configure({ empresa_id: empresa, uf: 'SP', certificado_base64: makePfx().buffer.toString('base64'), senha: 'segredo' })
    await service.sync({ empresa_id: empresa })
    const cols = db.db.prepare('PRAGMA table_info(notas_recebidas)').all().map((c: any) => c.name)
    expect(cols).toContain('chave_acesso')
    const sqlite = db.db
    sqlite.pragma('foreign_keys = OFF')
    const required = sqlite.prepare('PRAGMA table_info(notas_recebidas)').all().filter((c: any) => c.notnull && c.dflt_value == null && c.name !== 'id')
    const values: Record<string, any> = { empresa_id: empresa, chave_acesso: K1 }
    for (const c of required) if (!(c.name in values)) values[c.name] = /centavos|_id$/.test(c.name) ? 1 : c.name === 'emissao' ? '2026-12-10' : 'x'
    sqlite.prepare('INSERT INTO notas_recebidas(' + Object.keys(values).join(',') + ') VALUES (' + Object.keys(values).map(() => '?').join(',') + ')').run(...Object.values(values))
    expect(service.list({ empresa_id: empresa, situacao: 'todas' }).rows[0].importada).toBe(true)
    expect(service.list({ empresa_id: empresa, situacao: 'nao_importadas' }).total).toBe(0)
  })
})
