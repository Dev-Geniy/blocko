'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('blockoDesktop', {
  login: () => ipcRenderer.invoke('login'),
});
