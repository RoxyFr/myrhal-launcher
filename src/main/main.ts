import { app, BrowserWindow, ipcMain, shell } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { login, logout, restore, type Account } from './auth';
import { CONFIG } from './config';
import { launchGame } from './launch';
import { installGame, type Step } from './minecraft';
import { fetchManifest, syncModpack } from './modpack';
import { fetchNews } from './news';
import { checkForUpdate, downloadUpdate, setupUpdater, updatesSupported } from './updater';
import { gameDir } from './paths';
import { loadSettings, memoryLimitMb, memorySafeMb, saveSettings, type Settings } from './settings';
import { fetchSkin } from './skin';

let win: BrowserWindow | null = null;
let account: Account | null = null;
let busy = false;
/** Vrai tant que Minecraft tourne. */
let inGame = false;
/** Message à afficher quand la fenêtre est recréée après une partie. */
let notice: string | null = null;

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
    width: 1120,
    height: 700,
    minWidth: 960,
    minHeight: 620,
    frame: false,
    show: false,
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
  win.once('ready-to-show', () => win?.show());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.on('closed', () => (win = null));
}

/** Dossier des journaux : ceux du jeu (latest.log…) et ceux du launcher. */
function logsDir() {
  return path.join(gameDir(), 'logs');
}

/** Note une erreur du launcher dans logs/launcher.txt. */
function logError(e: unknown) {
  try {
    fs.mkdirSync(logsDir(), { recursive: true });
    const text = e instanceof Error ? (e.stack ?? e.message) : String(e);
    fs.appendFileSync(path.join(logsDir(), 'launcher.txt'), `[${new Date().toISOString()}] v${app.getVersion()} ${text}\n`);
  } catch {
    /* ignore */
  }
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
    const proc = launchGame({
      root,
      javaPath: game.javaPath,
      versionId: game.versionId,
      name: account.name,
      uuid: account.uuid,
      accessToken: account.accessToken,
      userType: offlineTest ? 'legacy' : 'msa',
      maxMemoryMb: settings.maxMemoryMb,
      server,
    });

    fs.mkdirSync(logsDir(), { recursive: true });
    const log = fs.createWriteStream(path.join(logsDir(), 'jeu-launcher.txt'));
    proc.stdout?.pipe(log);
    proc.stderr?.pipe(log);
    send('game', 'started');
    status('En jeu');
    // Pendant la partie, la fenêtre du launcher est fermée pour rendre au jeu
    // la mémoire et le GPU qu'elle occupe (~600 Mo). Elle revient à la fin.
    inGame = true;
    win?.destroy();
    proc.on('exit', (code) => {
      busy = false;
      inGame = false;
      notice = code === 0 || code === null ? null : `Le jeu s'est arrêté (code ${code}). Ouvre les logs dans les Réglages.`;
      if (win) {
        send('game', 'stopped');
        status(notice ?? 'Prêt');
        notice = null;
      } else createWindow();
    });
  } catch (e) {
    busy = false;
    logError(e);
    throw e;
  }
}

function registerIpc() {
  ipcMain.handle('init', async () => {
    account = offlineTest ? offlineAccount(offlineTest) : await restore();
    const result = {
      account: account && { name: account.name, uuid: account.uuid },
      settings: loadSettings(),
      memoryLimitMb: memoryLimitMb(),
      memorySafeMb: memorySafeMb(),
      version: app.getVersion(),
      links: CONFIG.links,
      notice: notice ?? undefined,
    };
    notice = null;
    return result;
  });
  ipcMain.handle('pack-info', async () => {
    const m = await fetchManifest(CONFIG.manifestUrl).catch(() => null);
    if (!m) return null;
    return {
      minecraft: m.minecraft,
      fabric: m.fabricLoader,
      modpack: m.modpackVersion,
      mods: m.files.filter((f) => f.path.startsWith('mods/')).length,
      server: m.server.address,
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
  ipcMain.handle('open-logs', () => {
    fs.mkdirSync(logsDir(), { recursive: true });
    return shell.openPath(logsDir());
  });
  ipcMain.handle('open-game-dir', () => {
    fs.mkdirSync(gameDir(), { recursive: true });
    return shell.openPath(gameDir());
  });
  ipcMain.handle('open-link', (_e, key: keyof typeof CONFIG.links) => shell.openExternal(CONFIG.links[key]));
  ipcMain.handle('open-news', (_e, url: string) => {
    if (typeof url === 'string' && url.startsWith(CONFIG.links.site)) return shell.openExternal(url);
  });
  ipcMain.handle('news', () => fetchNews().catch(() => []));
  ipcMain.handle('skin', () => {
    // Mode test hors ligne : MYRHAL_TEST_SKIN_UUID permet d'afficher un skin réel.
    const uuid = offlineTest ? process.env.MYRHAL_TEST_SKIN_UUID : account?.uuid;
    return uuid ? fetchSkin(uuid) : null;
  });
  ipcMain.handle('update-check', () => checkForUpdate());
  ipcMain.handle('update-download', () => downloadUpdate());
  ipcMain.handle('update-supported', () => updatesSupported());
  ipcMain.handle('win-minimize', () => win?.minimize());
  ipcMain.handle('win-maximize', () => (win?.isMaximized() ? win.unmaximize() : win?.maximize()));
  ipcMain.handle('win-close', () => win?.close());
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return createWindow();
    if (win.isMinimized()) win.restore();
    win?.focus();
  });
  if (process.platform === 'win32') app.setAppUserModelId('fr.myrhal.launcher');
  app.whenReady().then(() => {
    registerIpc();
    createWindow();
    setupUpdater((s) => send('update', s));
  });
  // Ne pas quitter quand la fenêtre est fermée pour laisser la place au jeu.
  app.on('window-all-closed', () => {
    if (!inGame) app.quit();
  });
}
