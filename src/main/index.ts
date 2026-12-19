import { app, BrowserWindow, dialog, safeStorage } from 'electron'
import { join } from 'node:path'
import { bootBackend, createBackend } from './services'
import { registerIpc } from './ipc'

const locked = app.requestSingleInstanceLock()
if (!locked) app.quit()

app.setName('Silohaus')

async function open() {
  const userData = app.getPath('userData')
  const resourcesDir = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources')
  const encryptionAvailable = await safeStorage.isAsyncEncryptionAvailable()
  const backend = createBackend({
    dbPath: join(userData, 'silohaus.sqlite'),
    userData,
    extensionSource: join(resourcesDir, 'fingerprint-extension'),
    resourcesDir,
    version: app.getVersion(),
    safeStorage,
    encryptionAvailable,
    saveText: async (filename, contents) => {
      const picked = await dialog.showSaveDialog({ defaultPath: filename })
      if (picked.canceled || !picked.filePath) return null
      const { writeFileSync } = await import('node:fs')
      writeFileSync(picked.filePath, contents)
      return picked.filePath
    },
    pickDirectory: async () => {
      const picked = await dialog.showOpenDialog({ properties: ['openDirectory'] })
      return picked.canceled ? null : picked.filePaths[0] ?? null
    }
  })
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: '#f3f1eb',
    title: 'Silohaus',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })
  registerIpc(backend, window)
  backend.setNotifier(() => {
    if (!window.isDestroyed()) window.webContents.send('silohaus:event')
  })
  await bootBackend(backend)
  window.once('ready-to-show', () => window.show())
  if (process.env.ELECTRON_RENDERER_URL) await window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else await window.loadFile(join(__dirname, '../renderer/index.html'))
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  app.on('before-quit', () => {
    void backend.close()
  })
  app.on('second-instance', () => {
    if (window.isMinimized()) window.restore()
    window.focus()
  })
}

app.whenReady().then(open).catch((error: unknown) => {
  dialog.showErrorBox('Silohaus did not start', error instanceof Error ? error.message : 'Unknown error')
  app.quit()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
