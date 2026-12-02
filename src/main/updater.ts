import { app } from 'electron';
import { autoUpdater, type UpdateInfo } from 'electron-updater';

export type UpdateState =
  | { state: 'none' }
  | { state: 'checking' }
  | { state: 'available'; version: string; current: string; notes: string }
  | { state: 'downloading'; percent: number }
  | { state: 'installing' }
  | { state: 'error'; message: string };

type Send = (s: UpdateState) => void;

/** Les mises à jour automatiques ne fonctionnent que depuis l'AppImage. */
export function updatesSupported(): boolean {
  return app.isPackaged && (process.platform !== 'linux' || !!process.env.APPIMAGE);
}

function notesText(info: UpdateInfo): string {
  const n = info.releaseNotes;
  const raw = typeof n === 'string' ? n : Array.isArray(n) ? n.map((x) => x.note ?? '').join('\n') : '';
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

export function setupUpdater(send: Send) {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('checking-for-update', () => send({ state: 'checking' }));
  autoUpdater.on('update-not-available', () => send({ state: 'none' }));
  autoUpdater.on('update-available', (info) =>
    send({ state: 'available', version: info.version, current: app.getVersion(), notes: notesText(info) }),
  );
  autoUpdater.on('download-progress', (p) => send({ state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', () => {
    send({ state: 'installing' });
    // Remplace l'ancienne AppImage par la nouvelle, puis relance le launcher.
    setTimeout(() => autoUpdater.quitAndInstall(true, true), 1200);
  });
  autoUpdater.on('error', (e) => send({ state: 'error', message: e?.message ?? String(e) }));
}

export async function checkForUpdate(): Promise<void> {
  if (!updatesSupported()) return;
  await autoUpdater.checkForUpdates().catch(() => undefined);
}

export async function downloadUpdate(): Promise<void> {
  await autoUpdater.downloadUpdate();
}
