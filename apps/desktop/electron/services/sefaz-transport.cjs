// Transporte HTTPS com TLS mútuo (certificado A1 da empresa) para os serviços da SEFAZ.
const https = require('node:https')
const { ENDPOINTS, ACTIONS } = require('./sefaz-dfe.cjs')

const TIMEOUT_MS = 45000
const MAX_BYTES = 20 * 1024 * 1024

function createSefazTransport({ request = https.request } = {}) {
  function post(service, tpAmb, body, certificate) {
    const url = new URL(ENDPOINTS[service][Number(tpAmb) === 2 ? 2 : 1])
    const agent = new https.Agent({ key: certificate.privateKeyPem, cert: certificate.certificatePem, keepAlive: false })
    return new Promise((resolve, reject) => {
      const req = request({
        method: 'POST', hostname: url.hostname, path: url.pathname, port: 443, agent, timeout: TIMEOUT_MS,
        headers: { 'Content-Type': 'application/soap+xml; charset=utf-8; action="' + ACTIONS[service] + '"', 'Content-Length': Buffer.byteLength(body) }
      }, res => {
        const chunks = []; let size = 0
        res.on('data', chunk => { size += chunk.length; if (size > MAX_BYTES) { req.destroy(new Error('Resposta da SEFAZ grande demais.')); return } chunks.push(chunk) })
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          if (res.statusCode >= 500 && !/retDistDFeInt|retEnvEvento/.test(text)) reject(new Error('A SEFAZ está indisponível agora (HTTP ' + res.statusCode + '). A busca tenta de novo mais tarde.'))
          else if (res.statusCode === 403) reject(new Error('A SEFAZ recusou o certificado. Confira se é o A1 da empresa e se está válido.'))
          else resolve(text)
        })
      })
      req.on('timeout', () => req.destroy(new Error('A SEFAZ demorou para responder. A busca tenta de novo mais tarde.')))
      req.on('error', error => reject(/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN/.test(String(error.code || error.message)) ? new Error('Sem conexão com a SEFAZ. Confira a internet; a busca tenta de novo mais tarde.') : error))
      req.end(body)
    })
  }
  return {
    distribuicao: (tpAmb, body, certificate) => post('distribuicao', tpAmb, body, certificate),
    evento: (tpAmb, body, certificate) => post('evento', tpAmb, body, certificate)
  }
}

module.exports = { createSefazTransport }
