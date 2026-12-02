const { app, BrowserWindow, ipcMain, dialog } = require('electron')
const { UpdaterService } = require('./services/updater-service.cjs')
const { runStartupUpdate } = require('./services/startup-update.cjs')

// Preserve the existing application bootstrap and register the updater as an isolated layer.
require('./main.cjs')

let updater

function envelope(fn) {
  return async (_event, payload) => {
    try { return { ok: true, data: await fn(payload || {}) } }
    catch (error) { return { ok: false, error: { message: error?.message || 'Erro inesperado.' } } }
  }
}

function getMainWindow() {
  return BrowserWindow.getAllWindows().find((window) => !window.isDestroyed()) || null
}

// The database/bootstrap may finish later than the updater's eight-second timer.
async function visibleWindow() {
  for (let attempt = 0; attempt < 120; attempt++) {
    const window = BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && w.isVisible() && !w.webContents.isLoadingMainFrame())
    if (window) return window
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  return null
}

async function confirmUpdate(stage, state) {
  const window = await visibleWindow()
  if (!window || window.isDestroyed()) return false
  const downloading = stage === 'download'
  const { response } = await dialog.showMessageBox(window, {
    type: 'info',
    title: 'Obra na Mão — Atualização',
    message: downloading ? 'Nova atualização disponível' : 'Atualização pronta para instalar',
    detail: downloading
      ? `Versão instalada: ${state.currentVersion}\nNova versão: ${state.availableVersion}\n\nDeseja baixar a atualização? Você poderá continuar usando o aplicativo durante o download.`
      : `A versão ${state.availableVersion} foi baixada. Salve seu trabalho antes de reiniciar o aplicativo para concluir a instalação.`,
    buttons: [downloading ? 'Baixar atualização' : 'Reiniciar e instalar', 'Agora não'],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  })
  return response === 0
}

async function reportUpdateError(error) {
  console.error('Startup update failed', error)
  const window = getMainWindow()
  if (!window || window.isDestroyed() || !window.isVisible()) return
  await dialog.showMessageBox(window, {
    type: 'warning',
    title: 'Obra na Mão — Atualização',
    message: 'Não foi possível concluir a atualização.',
    detail: 'Você pode continuar usando o sistema e tentar novamente em Configurações.',
    buttons: ['OK'],
    noLink: true
  })
}

app.whenReady().then(() => {
  updater = new UpdaterService({ app, getWindow: getMainWindow })
  ipcMain.handle('updater:state', envelope(() => updater.state()))
  ipcMain.handle('updater:check', envelope(() => updater.check()))
  ipcMain.handle('updater:download', envelope(() => updater.download()))
  ipcMain.handle('updater:install', envelope(() => updater.install()))
  updater.start(() => runStartupUpdate({ updater, confirm: confirmUpdate, reportError: reportUpdateError }))
})
