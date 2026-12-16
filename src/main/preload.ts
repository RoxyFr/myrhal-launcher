import { contextBridge, ipcRenderer } from 'electron';

const api = {
  init: () => ipcRenderer.invoke('init'),
  access: () => ipcRenderer.invoke('access') as Promise<{
    betaRequired: boolean;
    serverStatus: 'development' | 'beta' | 'open' | 'maintenance' | null;
  }>,
  betaUnlock: (password: string) => ipcRenderer.invoke('beta-unlock', password) as Promise<boolean>,
  login: () => ipcRenderer.invoke('login'),
  logout: () => ipcRenderer.invoke('logout'),
  play: () => ipcRenderer.invoke('play'),
  repair: () => ipcRenderer.invoke('repair'),
  protectedWarningRead: () => ipcRenderer.invoke('protected-warning-read'),
  memoryInfo: () => ipcRenderer.invoke('memory-info'),
  shaders: () => ipcRenderer.invoke('shaders'),
  addShader: () => ipcRenderer.invoke('add-shader'),
  saveSettings: (s: unknown) => ipcRenderer.invoke('settings', s),
  openGameDir: () => ipcRenderer.invoke('open-game-dir'),
  openLogs: () => ipcRenderer.invoke('open-logs'),
  openLink: (key: string) => ipcRenderer.invoke('open-link', key),
  openNews: (url: string) => ipcRenderer.invoke('open-news', url),
  news: () => ipcRenderer.invoke('news'),
  skin: () => ipcRenderer.invoke('skin'),
  packInfo: () => ipcRenderer.invoke('pack-info'),
  checkUpdate: () => ipcRenderer.invoke('update-check'),
  downloadUpdate: () => ipcRenderer.invoke('update-download'),
  updateSupported: () => ipcRenderer.invoke('update-supported'),
  minimize: () => ipcRenderer.invoke('win-minimize'),
  maximize: () => ipcRenderer.invoke('win-maximize'),
  close: () => ipcRenderer.invoke('win-close'),
  on: (channel: 'status' | 'game' | 'update' | 'protected-removed' | 'beta-required', cb: (payload: any) => void) => {
    ipcRenderer.on(channel, (_e, p) => cb(p));
  },
};

contextBridge.exposeInMainWorld('myrhal', api);
export type MyrhalApi = typeof api;
