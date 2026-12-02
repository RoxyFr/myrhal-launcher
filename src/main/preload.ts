import { contextBridge, ipcRenderer } from 'electron';

const api = {
  init: () => ipcRenderer.invoke('init'),
  login: () => ipcRenderer.invoke('login'),
  logout: () => ipcRenderer.invoke('logout'),
  play: () => ipcRenderer.invoke('play'),
  saveSettings: (s: unknown) => ipcRenderer.invoke('settings', s),
  openGameDir: () => ipcRenderer.invoke('open-game-dir'),
  openLink: (key: string) => ipcRenderer.invoke('open-link', key),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  on: (channel: 'status' | 'game' | 'update', cb: (payload: any) => void) => {
    ipcRenderer.on(channel, (_e, p) => cb(p));
  },
};

contextBridge.exposeInMainWorld('myrhal', api);
export type MyrhalApi = typeof api;
