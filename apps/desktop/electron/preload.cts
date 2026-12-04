import electron = require('electron');
const { contextBridge, ipcRenderer } = electron;

contextBridge.exposeInMainWorld('account', {
  login: () => ipcRenderer.invoke('account:login'),
  cancel: () => ipcRenderer.invoke('account:cancel'),
  calendar: () => ipcRenderer.invoke('account:calendar'),
  logout: () => ipcRenderer.invoke('account:logout'),
});
