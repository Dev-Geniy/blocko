/* Blocko для ПК: тот же blocko.cloud в своём окне. Без интернета открывается из кэша сайта. */
'use strict';
const { app, BrowserWindow, shell, ipcMain, Menu } = require('electron');
const path = require('path');
const { startLogin } = require('./login');

const HOME = process.env.BLOCKO_URL && !app.isPackaged ? process.env.BLOCKO_URL : 'https://blocko.cloud/';
const ORIGIN = new URL(HOME).origin;
let win = null;
let login = null;

const inside = (url) => { try { return new URL(url).origin === ORIGIN; } catch (e) { return false; } };
const outside = (url) => { if (/^(https?|mailto):/i.test(url)) shell.openExternal(url); };

function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 380, minHeight: 520, backgroundColor: '#0f172a', title: 'Blocko', autoHideMenuBar: true,
    // backgroundThrottling: false — свёрнутое окно сразу применяет изменения Claude (мост офлайн-досок, claude-bridge.js)
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (inside(url)) win.loadURL(url); else outside(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!inside(url) && !url.startsWith('file:')) { event.preventDefault(); outside(url); }
  });
  // Сюда попадаем, только если нет ни сети, ни кэша (самый первый запуск без интернета)
  win.webContents.on('did-fail-load', (event, code, description, url, isMainFrame) => {
    if (isMainFrame && code !== -3) win.loadFile(path.join(__dirname, 'offline.html'), { query: { home: HOME } });
  });
  win.on('closed', () => { win = null; });
  win.loadURL(HOME);
}

ipcMain.handle('login', async (event) => {
  if (!event.senderFrame || !inside(event.senderFrame.url)) throw new Error('Запрещено');
  if (login) login.cancel();
  const current = startLogin((url) => shell.openExternal(url), new URL('desktop-login.html', HOME).href);
  login = current;
  try {
    const token = await current.promise;
    if (win) win.focus();
    return token;
  } finally { if (login === current) login = null; }
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
