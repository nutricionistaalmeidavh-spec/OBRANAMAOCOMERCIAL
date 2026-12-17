// Certificado digital A1 (arquivo .pfx/.p12) usado na captura de notas.
// Lido com node-forge porque o Electron não expõe a chave de um PKCS#12; a chave nunca sai do processo principal.
const forge = require('node-forge')

// OID ICP-Brasil do CNPJ no e-CNPJ (otherName do subjectAltName).
const CNPJ_OID_DER = Buffer.from([0x06, 0x05, 0x60, 0x4c, 0x01, 0x03, 0x03])

function cnpjFromCertificate(cert) {
  const san = cert.getExtension('subjectAltName')
  if (san?.value) {
    const raw = Buffer.from(san.value, 'binary')
    const at = raw.indexOf(CNPJ_OID_DER)
    if (at >= 0) {
      const tail = raw.subarray(at + CNPJ_OID_DER.length, at + CNPJ_OID_DER.length + 40).toString('latin1')
      const hit = tail.match(/[0-9A-Z]{12}\d{2}/)
      if (hit) return hit[0]
    }
  }
  const cn = cert.subject.getField('CN')?.value || ''
  const fromCn = String(cn).match(/:([0-9A-Z]{12}\d{2})\s*$/)
  return fromCn ? fromCn[1] : null
}

function loadPfx(buffer, password, now = new Date()) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > 64 * 1024) throw new Error('Selecione o arquivo do certificado A1 (.pfx ou .p12).')
  let p12
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(buffer.toString('binary')))
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, String(password ?? ''))
  } catch { throw new Error('Não foi possível abrir o certificado. Confira o arquivo e a senha.') }
  const keyBags = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || [])
  ]
  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || []
  const key = keyBags.find(b => b.key)?.key
  if (!key) throw new Error('O certificado não contém a chave privada.')
  const certs = certBags.map(b => b.cert).filter(Boolean)
  const cert = certs.find(c => c.publicKey?.n && c.publicKey.n.equals(key.n))
  if (!cert) throw new Error('O certificado não corresponde à chave privada do arquivo.')
  const validade = cert.validity.notAfter
  if (validade.getTime() < now.getTime()) throw new Error('Este certificado venceu em ' + validade.toLocaleDateString('pt-BR') + '. Renove o certificado A1 da empresa.')
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes()
  const chain = certs.filter(c => c !== cert).map(c => forge.pki.certificateToPem(c)).join('')
  return {
    cnpj: cnpjFromCertificate(cert),
    titular: String(cert.subject.getField('CN')?.value || '').split(':')[0].trim(),
    validade: validade.toISOString(),
    privateKeyPem: forge.pki.privateKeyToPem(key),
    certificatePem: forge.pki.certificateToPem(cert) + chain,
    certificateBase64: Buffer.from(der, 'binary').toString('base64'),
    sign(data) {
      const md = forge.md.sha1.create()
      md.update(String(data), 'utf8')
      return Buffer.from(key.sign(md), 'binary').toString('base64')
    }
  }
}

module.exports = { loadPfx, cnpjFromCertificate }
