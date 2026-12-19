const { RevisionConflictError } = require('./revision-conflict-error.cjs')

const {LanContractClient,REMOTE_TABLES,CORE_REMOTE_TABLES,OPERATION_REMOTE_TABLES,PLANNING_REMOTE_TABLES,FINANCE_REMOTE_TABLES,RH_REMOTE_TABLES,DOCUMENT_REMOTE_TABLES}=require('./lan-contract-client.mjs')
const TERMINAL_AUTH_ERRORS = new Set(['invalid_device_token','device_revoked','member_not_authorized','desktop_channel_required'])

class LanDataClient extends LanContractClient {
  constructor({ storage, credentials, fetchImpl = globalThis.fetch, timeoutMs = 5000 }) {
    super()
    this.storage = storage
    this.credentials = credentials
    this.fetchImpl = fetchImpl
    this.timeoutMs = timeoutMs
  }

  connection() {
    const state = this.storage.state()
    if (state.mode !== 'server' || !state.baseUrl) throw new Error('Servidor da empresa não está configurado.')
    const serverKey = String(state.serverId || state.serverKey || state.baseUrl)
    const token = this.credentials?.token?.(serverKey) || ''
    if (!token) throw new Error('Este computador ainda não está pareado/autorizado neste servidor da empresa.')
    return { ...state, serverKey, token }
  }

  sanitizeMessage(message, token) {
    const value = String(message || '')
    return token ? value.split(token).join('[credencial protegida]') : value
  }

  async request(method, path, { query, body } = {}) {
    const state = this.connection()
    const url = new URL(`${state.baseUrl}${path}`)
    for (const [key, value] of Object.entries(query || {})) {
      if (value === '' || value === null || value === undefined) continue
      url.searchParams.set(key, String(value))
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const response = await this.fetchImpl(url.toString(), {
        method,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${state.token}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal
      })
      let payload = null
      try { payload = await response.json() } catch {}
      if (!response?.ok) {
        if (response?.status === 409 && payload?.error === 'revision_conflict') {
          throw new RevisionConflictError(payload)
        }
        if (TERMINAL_AUTH_ERRORS.has(String(payload?.error || ''))) this.credentials?.clear?.(state.serverKey)
        const rawMessage = payload?.message || `Servidor da empresa respondeu HTTP ${response?.status ?? 'inválido'}.`
        throw new Error(this.sanitizeMessage(rawMessage, state.token))
      }
      return payload
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('Tempo esgotado ao acessar o servidor da empresa.')
      if (error instanceof RevisionConflictError) throw error
      if (error instanceof Error) throw new Error(this.sanitizeMessage(error.message, state.token))
      throw new Error('Não foi possível acessar o servidor da empresa.')
    } finally {
      clearTimeout(timer)
    }
  }

  async requestBytes(method, path) {
    const state = this.connection()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const response = await this.fetchImpl(`${state.baseUrl}${path}`, {
        method,
        headers: { Accept: 'application/octet-stream', Authorization: `Bearer ${state.token}` },
        signal: controller.signal
      })
      if (!response?.ok) {
        let payload = null
        try { payload = await response.json() } catch {}
        const rawMessage = payload?.message || `Servidor da empresa respondeu HTTP ${response?.status ?? 'inválido'}.`
        throw new Error(this.sanitizeMessage(rawMessage, state.token))
      }
      return Buffer.from(await response.arrayBuffer())
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('Tempo esgotado ao acessar o servidor da empresa.')
      if (error instanceof Error) throw new Error(this.sanitizeMessage(error.message, state.token))
      throw new Error('Não foi possível acessar o arquivo no servidor da empresa.')
    } finally { clearTimeout(timer) }
  }


}

module.exports = { LanDataClient, LanRevisionConflictError: RevisionConflictError, RevisionConflictError, REMOTE_TABLES, CORE_REMOTE_TABLES, OPERATION_REMOTE_TABLES, PLANNING_REMOTE_TABLES, FINANCE_REMOTE_TABLES, RH_REMOTE_TABLES, DOCUMENT_REMOTE_TABLES }
