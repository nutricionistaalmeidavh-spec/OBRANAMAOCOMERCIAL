import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { runStartupUpdate } = require('../electron/services/startup-update.cjs')

function fixture(status = 'available', supported = true) {
  let state = { status: 'idle', supported, currentVersion: '2.1.26', availableVersion: null as string | null }
  const updater = {
    state: () => ({ ...state }),
    check: vi.fn(async () => (state = { ...state, status, availableVersion: status === 'available' ? '2.1.27' : null })),
    download: vi.fn(async () => (state = { ...state, status: 'downloaded' })),
    install: vi.fn(() => true)
  }
  const confirm = vi.fn(async (_stage: string, _state: typeof state) => true)
  const reportError = vi.fn(async (_error: unknown) => {})
  return { updater, confirm, reportError }
}

describe('startup update consent', () => {
  it('checks silently if no update exists', async () => {
    const f = fixture('current')
    await runStartupUpdate(f)
    expect(f.updater.check).toHaveBeenCalledOnce()
    expect(f.confirm).not.toHaveBeenCalled()
    expect(f.updater.download).not.toHaveBeenCalled()
  })
  it('does not download when the user chooses later', async () => {
    const f = fixture()
    f.confirm.mockResolvedValueOnce(false)
    await runStartupUpdate(f)
    expect(f.confirm).toHaveBeenCalledWith('download', expect.objectContaining({ availableVersion: '2.1.27' }))
    expect(f.updater.download).not.toHaveBeenCalled()
    expect(f.updater.install).not.toHaveBeenCalled()
  })
  it('downloads only with consent and installs only after restart confirmation', async () => {
    const f = fixture()
    await runStartupUpdate(f)
    expect(f.updater.download).toHaveBeenCalledOnce()
    expect(f.confirm.mock.calls.map(([stage]) => stage)).toEqual(['download', 'install'])
    expect(f.updater.install).toHaveBeenCalledOnce()
  })
  it('keeps the downloaded installer without restarting if the user defers', async () => {
    const f = fixture()
    f.confirm.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await runStartupUpdate(f)
    expect(f.updater.state().status).toBe('downloaded')
    expect(f.updater.install).not.toHaveBeenCalled()
  })
  it('does not interrupt startup when offline', async () => {
    const f = fixture()
    f.updater.check.mockRejectedValueOnce(new Error('offline'))
    await expect(runStartupUpdate(f)).rejects.toThrow('offline')
    expect(f.confirm).not.toHaveBeenCalled()
    expect(f.reportError).not.toHaveBeenCalled()
  })
  it('reports download failure after consent without installing', async () => {
    const f = fixture()
    f.updater.download.mockRejectedValueOnce(new Error('network'))
    await runStartupUpdate(f)
    expect(f.reportError).toHaveBeenCalledOnce()
    expect(f.updater.install).not.toHaveBeenCalled()
  })
  it('does not check unsupported builds', async () => {
    const f = fixture('available', false)
    await runStartupUpdate(f)
    expect(f.updater.check).not.toHaveBeenCalled()
    expect(f.confirm).not.toHaveBeenCalled()
  })
})
