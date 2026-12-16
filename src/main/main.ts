import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import type { ChildProcess as Proc } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CLOSED_MESSAGE, CLOSED_TITLE, betaUnlocked, checkLauncherAccess, getServerStatus, unlockBeta, type AccessMode } from './access';
import { login, logout, restore, type Account } from './auth';
import { CONFIG } from './config';
import { launchGame } from './launch';
import { installGame, type Step } from './minecraft';
import {
  applyGameOptions,
  applyShader,
  cleanProtectedRuns,
  fetchManifest,
  listShaders,
  readGameShader,
  syncModpack,
  unlockProtected,
  watchProtectedRun,
  type Manifest,
} from './modpack';
import { fetchNews } from './news';
import { checkForUpdate, downloadUpdate, setupUpdater, updateBlocksPlay, updatesSupported } from './updater';
import { dataDir, gameDir } from './paths';
import { loadSettings, memoryInfo, memoryLimitMb, memorySafeMb, saveSettings, type Settings } from './settings';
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

/** Version lisible tirée du nom du fichier, ex. « 2.6.27+26.3 ». */
function modVersion(p: string): string {
  const m = /[-_]v?(\d+(?:\.\d+)+[^/]*?)\.jar$/.exec(path.basename(p));
  return m ? m[1] : '';
}

function offlineAccount(name: string): Account {
  const uuid = crypto.createHash('md5').update(`OfflinePlayer:${name}`).digest('hex');
  return { name, uuid, accessToken: '0' };
}

/** Installe ou vérifie Minecraft, Java et le modpack. */
/** Avertit le joueur qu'un mod protégé a été supprimé, et attend qu'il ait lu le message. */
let warningRead: (() => void) | null = null;
function warnRemoved(mods: string[]): Promise<void> {
  if (!mods.length || !win) return Promise.resolve();
  return new Promise((resolve) => {
    warningRead = resolve;
    send('protected-removed', mods);
  });
}

async function prepare(root: string): Promise<{ manifest: Manifest; javaPath: string; versionId: string }> {
  fs.mkdirSync(root, { recursive: true });
  status('Lecture du modpack…');
  const manifest = await fetchManifest(CONFIG.manifestUrl);
  const step: Step = (label) => (done, total) => status(`${label}…`, done, total);
  const game = await installGame(root, manifest.minecraft, manifest.fabricLoader, step);
  const removed = await syncModpack(root, manifest, step('Mods et packs MYRHAL'), loadSettings().disabledMods);
  await warnRemoved(removed);
  return { manifest, ...game };
}

/** Jeu lancé par le launcher et non détaché : arrêté si le launcher quitte. */
let attached: Proc | null = null;

/** Vérification « launcher fermé » (site), lancée au démarrage ; refaite avant chaque partie. */
let access: Promise<AccessMode> = Promise.resolve('open');

/** Mode bêta et mot de passe pas encore validé sur cet ordinateur. */
const betaLocked = async () => (await access) === 'beta' && !betaUnlocked();

/** Launcher fermé par le site : message, puis fermeture. */
async function closeLauncher(): Promise<void> {
  win?.hide();
  const r = await dialog.showMessageBox({
    type: 'warning',
    title: CLOSED_TITLE,
    message: CLOSED_TITLE,
    detail: CLOSED_MESSAGE,
    buttons: ['Rejoindre le Discord', 'Fermer'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  if (r.response === 0) await shell.openExternal(CONFIG.links.discord).catch(() => {});
  app.exit(0);
}

async function play(): Promise<void> {
  if (busy) return;
  access = checkLauncherAccess();
  if ((await access) === 'closed') return closeLauncher();
  if (await betaLocked()) {
    send('beta-required');
    return;
  }
  if (!account) throw new Error("Connecte-toi d'abord avec ton compte Microsoft.");
  busy = true;
  const blocked = await updateBlocksPlay().catch(() => null);
  if (blocked) {
    busy = false;
    throw new Error(blocked);
  }
  try {
    const root = gameDir();
    const { manifest, javaPath, versionId } = await prepare(root);

    // Le jeu peut avoir été rafraîchi entre-temps (jeton valable 24 h).
    if (!offlineTest) account = (await restore()) ?? account;

    status('Lancement de Minecraft…');
    const settings = loadSettings();
    await applyGameOptions(root, settings, manifest.hiddenMods);
    const address = manifest.server.address ?? CONFIG.serverAddress;
    const port = manifest.server.address ? manifest.server.port : CONFIG.serverPort;
    const server = settings.autoConnect && address ? `${address}${port ? `:${port}` : ''}` : undefined;
    // Mods protégés : déchiffrés hors du dossier mods, le temps de la partie.
    await cleanProtectedRuns(dataDir());
    const unlocked = await unlockProtected(root, dataDir(), manifest, settings.disabledMods);
    fs.mkdirSync(logsDir(), { recursive: true });
    const proc = launchGame(
      {
        root,
        javaPath,
        versionId,
        name: account.name,
        uuid: account.uuid,
        accessToken: account.accessToken,
        userType: offlineTest ? 'legacy' : 'msa',
        maxMemoryMb: settings.maxMemoryMb,
        minMemoryMb: settings.minMemoryMb,
        width: settings.width,
        height: settings.height,
        server,
        extraJvmArgs: unlocked ? [`-Dfabric.addMods=${unlocked.jars.join(path.delimiter)}`] : [],
      },
      path.join(logsDir(), 'jeu-launcher.txt'),
      settings.detach,
    );
    send('game', 'started');
    status('En jeu');

    if (settings.detach) {
      // Jeu détaché : le launcher se ferme et rend toute sa mémoire au jeu.
      proc.once('spawn', () => {
        if (unlocked && proc.pid) watchProtectedRun(proc.pid, unlocked.dir);
        setTimeout(() => app.quit(), 1500);
      });
      proc.once('error', (e) => {
        busy = false;
        logError(e);
        send('game', 'stopped');
        status(`Impossible de lancer le jeu : ${e.message}`);
      });
      return;
    }

    // Pendant la partie, la fenêtre du launcher est fermée pour rendre au jeu
    // la mémoire et le GPU qu'elle occupe (~600 Mo). Elle revient à la fin.
    attached = proc;
    inGame = true;
    win?.destroy();
    proc.on('exit', (code) => {
      attached = null;
      void cleanProtectedRuns(dataDir());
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

/** Réglages › Mods : vérifie les fichiers et retélécharge ceux qui manquent ou sont abîmés. */
async function repair(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await prepare(gameDir());
    status('Fichiers vérifiés : tout est en ordre.');
  } catch (e) {
    logError(e);
    throw e;
  } finally {
    busy = false;
  }
}

/**
 * Reprend le shader choisi depuis le jeu (menu d'Iris) : sans ça, le launcher
 * réécrivait son propre choix au lancement suivant et le shader disparaissait.
 */
async function syncShaderFromGame(): Promise<void> {
  const shader = await readGameShader(gameDir()).catch(() => undefined);
  if (shader !== undefined && shader !== loadSettings().shader) saveSettings({ shader });
}

function registerIpc() {
  ipcMain.handle('access', async () => ({ betaRequired: await betaLocked(), serverStatus: getServerStatus() }));
  ipcMain.handle('beta-unlock', (_e, password: string) => unlockBeta(password));
  ipcMain.handle('init', async () => {
    account = offlineTest ? offlineAccount(offlineTest) : await restore();
    await syncShaderFromGame();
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
      optionalMods: m.files
        .filter((f) => f.optional)
        .map((f) => ({ path: f.path, name: f.optional, version: modVersion(f.path) })),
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
  ipcMain.handle('repair', () => repair());
  ipcMain.handle('memory-info', () => memoryInfo());
  ipcMain.handle('shaders', () => listShaders(gameDir()));
  ipcMain.handle('add-shader', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Ajouter un shader',
      filters: [{ name: 'Shader (.zip)', extensions: ['zip'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const dir = path.join(gameDir(), 'shaderpacks');
    fs.mkdirSync(dir, { recursive: true });
    const name = path.basename(r.filePaths[0]);
    fs.copyFileSync(r.filePaths[0], path.join(dir, name));
    return name;
  });
  ipcMain.handle('settings', async (_e, s: Partial<Settings>) => {
    const saved = saveSettings(s);
    // Shader choisi dans le launcher : écrit tout de suite pour Iris, afin
    // qu'il ne soit pas remplacé par l'ancien choix au prochain démarrage.
    if (s.shader !== undefined) await applyShader(gameDir(), saved.shader).catch(() => {});
    return saved;
  });
  ipcMain.handle('open-logs', () => {
    fs.mkdirSync(logsDir(), { recursive: true });
    return shell.openPath(logsDir());
  });
  ipcMain.handle('open-game-dir', () => {
    fs.mkdirSync(gameDir(), { recursive: true });
    return shell.openPath(gameDir());
  });
  ipcMain.handle('protected-warning-read', () => {
    warningRead?.();
    warningRead = null;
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
    access = checkLauncherAccess();
    void access.then((m) => (m === 'closed' ? closeLauncher() : undefined));
    setupUpdater((s) => send('update', s));
  });
  // Ne pas quitter quand la fenêtre est fermée pour laisser la place au jeu.
  // Jeu non détaché : il s'arrête avec le launcher.
  app.on('before-quit', () => attached?.kill());
  app.on('window-all-closed', () => {
    if (!inGame) app.quit();
  });
}
