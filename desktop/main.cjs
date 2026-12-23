// Desktop wrapper: opens the simulation full screen in its own window.
// The simulation runs entirely on this computer; nothing is sent anywhere.
const { app, BrowserWindow, Menu, session, shell } = require('electron');
const path = require('path');

function createWindow() {
  const win = new BrowserWindow({
    fullscreen: true,
    backgroundColor: '#1b120c',
    autoHideMenuBar: true,
    title: 'Ant Colony',
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  // The window waits for the colony to be saved, but not for long: a page that hangs must still close.
  let closing = false;
  win.on('close', (event) => {
    event.preventDefault();
    if (closing) return;
    closing = true;
    const saved = win.webContents.executeJavaScript('window.antSim?.save()').catch(() => {});
    Promise.race([saved, new Promise((resolve) => setTimeout(resolve, 3000))]).then(() => win.destroy());
  });
  // The page's own Full screen button leaves the full screen of the window too.
  win.webContents.on('leave-html-full-screen', () => win.setFullScreen(false));
  // F11 toggles full screen; Ctrl/Cmd+Q quits.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    }
    if ((input.control || input.meta) && input.key.toLowerCase() === 'q') app.quit();
  });
  // Never navigate away inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

app.whenReady().then(() => {
  // No spelling checks: Electron would download its word lists from the internet.
  session.defaultSession.setSpellCheckerLanguages([]);
  createWindow();
});
app.on('window-all-closed', () => app.quit());
