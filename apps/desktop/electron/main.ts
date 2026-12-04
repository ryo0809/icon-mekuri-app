import { app, BrowserWindow, session } from 'electron';
import { registerAuth } from './auth-ipc.js';
import { fileURLToPath, pathToFileURL } from 'node:url';

const entryPage = fileURLToPath(new URL('../renderer/index.html', import.meta.url));

async function openWindow() {
  const window = new BrowserWindow({
    width: 880,
    height: 640,
    minWidth: 540,
    minHeight: 480,
    backgroundColor: '#f5f2ea',
    webPreferences: {
      preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  registerAuth(window, pathToFileURL(entryPage).href);
  await window.loadFile(entryPage);
}

app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  await openWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void openWindow();
  });
}).catch((error: unknown) => {
  console.error(error);
  app.exit(1);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
