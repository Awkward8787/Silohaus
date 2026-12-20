import { app, BrowserWindow, dialog, Menu, safeStorage } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { bootBackend, createBackend, type Backend } from './services'
import { registerIpc } from './ipc'

const locked = app.requestSingleInstanceLock()
if (!locked) {
  app.quit()
} else {
  app.setName('Silohaus')
  let backend: Backend | null = null
  let window: BrowserWindow | null = null
  let closing = false

  function iconPath(): string | undefined {
    const candidates = [join(app.getAppPath(), 'build', 'icon.png'), join(process.resourcesPath, 'icon.png')]
    return candidates.find((candidate) => existsSync(candidate))
  }

  function allowNavigation(url: string): boolean {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && url.startsWith(devUrl)) return true
    return url.startsWith('file://')
  }

  async function open() {
    if (window && !window.isDestroyed()) {
      window.show()
      return
    }
    const userData = app.getPath('userData')
    const resourcesDir = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources')
    const encryptionAvailable = await safeStorage.isAsyncEncryptionAvailable()
    backend = createBackend({
      dbPath: join(userData, 'silohaus.sqlite'),
      userData,
      extensionSource: join(resourcesDir, 'fingerprint-extension'),
      resourcesDir,
      version: app.getVersion(),
      packaged: app.isPackaged,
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
    window = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 720,
      minHeight: 640,
      show: false,
      backgroundColor: '#0A0C10',
      title: 'Silohaus',
      icon: iconPath(),
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false
      }
    })
    registerIpc(backend, window)
    const current = window
    backend.setNotifier(() => {
      if (!current.isDestroyed()) current.webContents.send('silohaus:event')
    })
    await bootBackend(backend)
    current.once('ready-to-show', () => current.show())
    if (process.env.ELECTRON_RENDERER_URL) await current.loadURL(process.env.ELECTRON_RENDERER_URL)
    else await current.loadFile(join(__dirname, '../renderer/index.html'))
    current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    current.webContents.on('will-navigate', (event, url) => {
      if (!allowNavigation(url)) event.preventDefault()
    })
    installMenu(() => current)
  }

  function installMenu(target: () => BrowserWindow) {
    const sendTo = (command: string) => {
      const current = target()
      if (!current.isDestroyed()) current.webContents.send('silohaus:command', command)
    }
    const template: Electron.MenuItemConstructorOptions[] = [
      {
        label: 'Silohaus',
        submenu: [
          { label: 'About Silohaus', click: () => void dialog.showMessageBox({ message: 'Silohaus', detail: 'Local profiles on fingerprint-chromium.' }) },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' }
        ]
      },
      {
        label: 'File',
        submenu: [
          { label: 'New Profile', accelerator: 'CmdOrCtrl+N', click: () => sendTo('new-profile') },
          { label: 'Check Proxies', click: () => sendTo('check-proxies') }
        ]
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
          { type: 'separator' },
          { label: 'Settings', accelerator: 'CmdOrCtrl+,', click: () => sendTo('settings') }
        ]
      },
      {
        label: 'View',
        submenu: [
          { label: 'Theme: Match this computer', click: () => sendTo('theme:system') },
          { label: 'Theme: Light', click: () => sendTo('theme:light') },
          { label: 'Theme: Dark', click: () => sendTo('theme:dark') },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' }
        ]
      },
      { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }] }
    ]
    Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  }

  app.on('before-quit', (event) => {
    if (closing) return
    event.preventDefault()
    closing = true
    void Promise.resolve(backend?.close())
      .catch(() => undefined)
      .finally(() => app.quit())
  })
  app.on('second-instance', () => {
    if (!window || window.isDestroyed()) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  })
  app.on('activate', () => {
    if (!window || window.isDestroyed()) void open()
    else window.show()
  })
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => app.quit())
  }
  app.whenReady().then(open).catch((error: unknown) => {
    dialog.showErrorBox('Silohaus did not start', error instanceof Error ? error.message : 'Unknown error')
    app.quit()
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
