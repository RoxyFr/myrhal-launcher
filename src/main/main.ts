import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import { launch } from '@xmcl/core';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { login, logout, restore, type Account } from './auth';
import { CONFIG } from './config';
import { installGame, type Step } from './minecraft';
import { fetchManifest, syncModpack } from './modpack';
import { gameDir } from './paths';
import { loadSettings, memoryLimitMb, saveSettings, type Settings } from './settings';

let win: BrowserWindow | null = null;
let account: Account | null = null;
let busy = false;

/** Mode test local uniquement : MYRHAL_OFFLINE_TEST=Pseudo (aucun compte Microsoft). */
const offlineTest = process.env.MYRHAL_OFFLINE_TEST;

function send(channel: string, payload?: unknown) {
  win?.webContents.send(channel, payload);
}

function status(text: string, done?: number, total?: number) {
  send('status', { text, done, total });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1040,
    height: 640,
    minWidth: 900,
    minHeight: 580,
    backgroundColor: '#15110e',
    title: 'MYRHAL',
    icon: path.join(__dirname, 'renderer', 'logo-transparent.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.on('closed', () => (win = null));
}

function offlineAccount(name: string): Account {
  const uuid = crypto.createHash('md5').update(`OfflinePlayer:${name}`).digest('hex');
  return { name, uuid, accessToken: '0' };
}

async function play(): Promise<void> {
  if (busy) return;
  if (!account) throw new Error("Connecte-toi d'abord avec ton compte Microsoft.");
  busy = true;
  try {
    const root = gameDir();
    fs.mkdirSync(root, { recursive: true });

    status('Lecture du modpack…');
    const manifest = await fetchManifest(CONFIG.manifestUrl);

    const step: Step = (label) => (done, total) => status(`${label}…`, done, total);
    const game = await installGame(root, manifest.minecraft, manifest.fabricLoader, step);
    await syncModpack(root, manifest, step('Mods et packs MYRHAL'));

    // Le jeu peut avoir été rafraîchi entre-temps (jeton valable 24 h).
    if (!offlineTest) account = (await restore()) ?? account;

    status('Lancement de Minecraft…');
    const settings = loadSettings();
    const server = manifest.server.address
      ? `${manifest.server.address}${manifest.server.port ? `:${manifest.server.port}` : ''}`
      : undefined;
    const proc = await launch({
      gamePath: root,
      javaPath: game.javaPath,
      version: game.versionId,
      gameProfile: { name: account.name, id: account.uuid },
      accessToken: account.accessToken,
      userType: 'msa' as never,
      launcherName: 'MYRHAL',
      launcherBrand: 'MYRHAL',
      minMemory: 1024,
      maxMemory: settings.maxMemoryMb,
      quickPlayMultiplayer: server,
      extraExecOption: { detached: false },
    });

    const log = fs.createWriteStream(path.join(root, 'logs-launcher.txt'));
    proc.stdout?.pipe(log);
    proc.stderr?.pipe(log);
    send('game', 'started');
    status('En jeu');
    win?.minimize();
    proc.on('exit', (code) => {
      busy = false;
      send('game', 'stopped');
      status(code === 0 || code === null ? 'Prêt' : `Le jeu s'est arrêté (code ${code}). Journal : logs-launcher.txt`);
      win?.restore();
    });
  } catch (e) {
    busy = false;
    throw e;
  }
}

function registerIpc() {
  ipcMain.handle('init', async () => {
    account = offlineTest ? offlineAccount(offlineTest) : await restore();
    return {
      account: account && { name: account.name, uuid: account.uuid },
      settings: loadSettings(),
      memoryLimitMb: memoryLimitMb(),
      version: app.getVersion(),
      links: CONFIG.links,
    };
  });
  ipcMain.handle('login', async () => {
    account = await login();
    return { name: account.name, uuid: account.uuid };
  });
  ipcMain.handle('logout', async () => {
    await logout();
    account = null;
  });
  ipcMain.handle('play', () => play());
  ipcMain.handle('settings', (_e, s: Settings) => saveSettings(s));
  ipcMain.handle('open-game-dir', () => {
    fs.mkdirSync(gameDir(), { recursive: true });
    return shell.openPath(gameDir());
  });
  ipcMain.handle('open-link', (_e, key: keyof typeof CONFIG.links) => shell.openExternal(CONFIG.links[key]));
  ipcMain.handle('install-update', () => autoUpdater.quitAndInstall());
}

function setupUpdater() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.on('update-downloaded', (info) => send('update', info.version));
  autoUpdater.checkForUpdates().catch(() => undefined);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.whenReady().then(() => {
    registerIpc();
    createWindow();
    setupUpdater();
  });
  app.on('window-all-closed', () => app.quit());
}
