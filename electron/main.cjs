// Desktop shell for Windows: a window that loads the built app (dist/). The app itself only talks
// to api.github.com, exactly as in a browser; this process adds no Node access to the page.
const { app, BrowserWindow, shell } = require('electron')
const path = require('node:path')

/** Opens https links (GitHub issues, pull requests, docs) in the default browser, never in the app. */
function openExternal(url) {
  if (/^https:\/\//i.test(url)) void shell.openExternal(url)
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'Squadron Vibe',
    // The Squadron logo (the executable's icon comes from the same file, see package.json).
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#0b1120',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file://')) return // the app's own page (reload, reset)
    event.preventDefault()
    openExternal(url)
  })

  void window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
}

// One window: launching the executable again focuses the running app.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows()
    if (window) {
      if (window.isMinimized()) window.restore()
      window.focus()
    }
  })
  app.whenReady().then(createWindow)
  app.on('window-all-closed', () => app.quit())
}
