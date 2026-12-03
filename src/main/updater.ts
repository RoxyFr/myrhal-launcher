import { app, shell } from 'electron';
import { autoUpdater, type UpdateInfo } from 'electron-updater';
import { CONFIG } from './config';

export type UpdateState =
  | { state: 'none' }
  | { state: 'checking' }
  | { state: 'available'; version: string; current: string; notes: string; manual?: boolean; required?: boolean }
  | { state: 'downloading'; percent: number }
  | { state: 'installing' }
  | { state: 'error'; message: string };

type Send = (s: UpdateState) => void;
let send: Send = () => undefined;
/** Dernier état envoyé : sert à savoir si une mise à jour attend. */
let last: UpdateState = { state: 'none' };

/**
 * macOS : sans signature Apple, la mise à jour automatique est impossible.
 * Le launcher signale la nouvelle version et ouvre la page Téléchargement.
 */
const manualUpdates = process.platform === 'darwin';

/** Les mises à jour ne fonctionnent que depuis la version installée (AppImage, .exe, .dmg). */
export function updatesSupported(): boolean {
  return app.isPackaged && (process.platform !== 'linux' || !!process.env.APPIMAGE);
}

function notesText(raw: string): string {
  return raw
    .replace(/<\/(p|li|h\d)>/g, '\n')
    .replace(/<li>/g, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function infoNotes(info: UpdateInfo): string {
  const n = info.releaseNotes;
  return notesText(typeof n === 'string' ? n : Array.isArray(n) ? n.map((x) => x.note ?? '').join('\n') : '');
}

/** a > b pour des versions « x.y.z ». */
function newer(a: string, b: string): boolean {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}

export function setupUpdater(s: Send) {
  send = (u) => {
    last = u;
    s(u);
  };
  if (manualUpdates) return;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('checking-for-update', () => send({ state: 'checking' }));
  autoUpdater.on('update-not-available', () => send({ state: 'none' }));
  autoUpdater.on('update-available', (info) =>
    send({ state: 'available', version: info.version, current: app.getVersion(), notes: infoNotes(info) }),
  );
  autoUpdater.on('download-progress', (p) => send({ state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', () => {
    send({ state: 'installing' });
    // Remplace l'ancienne version par la nouvelle, puis relance le launcher.
    setTimeout(() => autoUpdater.quitAndInstall(true, true), 1200);
  });
  autoUpdater.on('error', (e) => send({ state: 'error', message: e?.message ?? String(e) }));
}

async function checkManually(): Promise<void> {
  send({ state: 'checking' });
  try {
    const res = await fetch(`https://api.github.com/repos/${CONFIG.githubRepo}/releases/latest`, {
      headers: { 'User-Agent': 'MYRHAL-Launcher', Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const release = (await res.json()) as { tag_name: string; body?: string };
    const latest = release.tag_name.replace(/^v/, '');
    if (newer(latest, app.getVersion())) {
      send({ state: 'available', version: latest, current: app.getVersion(), notes: notesText(release.body ?? ''), manual: true });
    } else {
      send({ state: 'none' });
    }
  } catch (e) {
    send({ state: 'error', message: e instanceof Error ? e.message : String(e) });
  }
}

export async function checkForUpdate(): Promise<void> {
  if (!updatesSupported()) return;
  if (manualUpdates) return checkManually();
  await autoUpdater.checkForUpdates().catch(() => undefined);
}

/**
 * La mise à jour du launcher est obligatoire pour jouer. Vérifie qu'aucune
 * version plus récente n'existe ; sinon, réaffiche la fenêtre de mise à jour
 * et renvoie un message d'erreur. Sans connexion, le jeu n'est pas bloqué ici.
 */
export async function updateBlocksPlay(): Promise<string | null> {
  if (!updatesSupported()) return null;
  if (last.state === 'downloading' || last.state === 'installing') {
    return 'Mise à jour du launcher en cours : attends la fin pour jouer.';
  }
  await checkForUpdate();
  if (last.state !== 'available') return null;
  send({ ...last, required: true });
  return `Mise à jour obligatoire : installe la version ${last.version} du launcher pour jouer.`;
}

export async function downloadUpdate(): Promise<void> {
  if (manualUpdates) {
    // Ouvre la page Téléchargement du site : l'utilisateur remplace l'app lui-même.
    await shell.openExternal(CONFIG.links.download);
    return;
  }
  await autoUpdater.downloadUpdate();
}
