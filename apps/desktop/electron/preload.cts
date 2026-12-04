import electron = require('electron');
const { contextBridge, ipcRenderer } = electron;

contextBridge.exposeInMainWorld('account', {
  login: () => ipcRenderer.invoke('account:login'),
  cancel: () => ipcRenderer.invoke('account:cancel'),
  calendar: () => ipcRenderer.invoke('account:calendar'),
  workspace:(owner:string,path:string,data?:unknown)=>ipcRenderer.invoke('account:workspace',owner,path,data),
  save:(owner:string,id:string,day:string)=>ipcRenderer.invoke('account:save',owner,id,day),
  logout: () => ipcRenderer.invoke('account:logout'),
});
