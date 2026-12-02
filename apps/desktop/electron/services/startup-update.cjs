// The startup flow uses the same updater state and commands as Settings.
async function runStartupUpdate({ updater, confirm, reportError }) {
  const initial = updater.state()
  if (!initial.supported || ['checking', 'downloading'].includes(initial.status)) return
  const checked = ['available', 'downloaded'].includes(initial.status) ? initial : await updater.check()
  if (!['available', 'downloaded'].includes(checked.status)) return
  try {
    if (checked.status === 'available') {
      if (!await confirm('download', checked)) return
      // A manual action may have changed the state while the prompt was open.
      const current = updater.state()
      if (current.status !== 'available' || current.availableVersion !== checked.availableVersion) return
      await updater.download()
    }
    const ready = updater.state()
    if (ready.status !== 'downloaded') return
    if (!await confirm('install', ready)) return
    const current = updater.state()
    if (current.status === 'downloaded' && current.availableVersion === ready.availableVersion) updater.install()
  } catch (error) {
    await reportError(error)
  }
}

module.exports = { runStartupUpdate }
