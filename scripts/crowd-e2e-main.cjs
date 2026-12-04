// Electron main process for scripts/crowd-e2e.mjs: one plain window, the page is opened by the script.
const { app, BrowserWindow } = require('electron');
const [w, h] = (process.argv[process.argv.length - 1] || '1440x900').split('x').map(Number);
app.whenReady().then(() => {
  const win = new BrowserWindow({ width: w, height: h, useContentSize: true, show: true, webPreferences: { partition: 'crowd-e2e' } });
  win.loadURL('about:blank');
});
