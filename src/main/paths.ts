import { app } from 'electron';
import os from 'node:os';
import path from 'node:path';

/** Dossier du jeu MYRHAL, séparé du .minecraft habituel. */
export function gameDir(): string {
  if (process.env.MYRHAL_GAME_DIR) return process.env.MYRHAL_GAME_DIR;
  if (process.platform === 'win32') return path.join(app.getPath('appData'), '.myrhal');
  // macOS : ~/Library/Application Support/myrhal
  if (process.platform === 'darwin') return path.join(app.getPath('appData'), 'myrhal');
  const xdg = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(xdg, 'myrhal');
}

/** Dossier des données du launcher (compte, réglages). */
export function dataDir(): string {
  return app.getPath('userData');
}
