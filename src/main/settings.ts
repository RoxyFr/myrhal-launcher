import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONFIG } from './config';
import { dataDir } from './paths';

export interface Settings {
  /** Java : mémoire maximale et minimale (Mo). */
  maxMemoryMb: number;
  minMemoryMb: number;
  /** Minecraft : taille de la fenêtre du jeu. */
  width: number;
  height: number;
  fullscreen: boolean;
  /** Rejoindre le serveur MYRHAL dès le lancement. */
  autoConnect: boolean;
  /** Le jeu continue si le launcher est fermé. */
  detach: boolean;
  /** Mods : chemins (« mods/… ») des mods optionnels désactivés. */
  disabledMods: string[];
  /** Shader actif (nom du fichier dans shaderpacks) ; vide = aucun. */
  shader: string;
}

const file = () => path.join(dataDir(), 'reglages.json');

/** Mémoire maximale réglable dans le launcher. */
export function memoryLimitMb(): number {
  return 8192;
}

/** Mémoire conseillée au maximum : RAM totale moins 2 Go pour le système. */
export function memorySafeMb(): number {
  return Math.max(2048, Math.floor(os.totalmem() / 1024 / 1024 / 512) * 512 - 2048);
}

/** Mémoire totale et disponible de l'ordinateur (Mo). */
export function memoryInfo(): { totalMb: number; availableMb: number } {
  const totalMb = Math.round(os.totalmem() / 1048576);
  let availableMb = Math.round(os.freemem() / 1048576);
  if (process.platform === 'linux') {
    // « MemAvailable » compte aussi le cache libérable : plus juste que freemem.
    const m = /MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf8'));
    if (m) availableMb = Math.round(+m[1] / 1024);
  }
  return { totalMb, availableMb };
}

function defaults(): Settings {
  return {
    maxMemoryMb: Math.min(CONFIG.defaultMaxMemoryMb, memorySafeMb()),
    minMemoryMb: 1024,
    width: 1280,
    height: 720,
    fullscreen: false,
    autoConnect: false,
    detach: true,
    disabledMods: [],
    shader: '',
  };
}

const int = (v: unknown, d: number, min: number, max: number) =>
  Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(max, Math.max(min, Math.round(Number(v)))) : d;

function clean(s: Partial<Settings>): Settings {
  const d = defaults();
  const maxMemoryMb = Math.min(memoryLimitMb(), Math.max(2048, Math.round(int(s.maxMemoryMb, d.maxMemoryMb, 0, 1e6) / 512) * 512));
  const minMemoryMb = Math.min(maxMemoryMb, Math.max(512, Math.round(int(s.minMemoryMb, d.minMemoryMb, 0, 1e6) / 512) * 512));
  return {
    maxMemoryMb,
    minMemoryMb,
    width: int(s.width, d.width, 640, 7680),
    height: int(s.height, d.height, 480, 4320),
    fullscreen: typeof s.fullscreen === 'boolean' ? s.fullscreen : d.fullscreen,
    autoConnect: typeof s.autoConnect === 'boolean' ? s.autoConnect : d.autoConnect,
    detach: typeof s.detach === 'boolean' ? s.detach : d.detach,
    disabledMods: Array.isArray(s.disabledMods)
      ? s.disabledMods.filter((m) => typeof m === 'string' && m.startsWith('mods/'))
      : [],
    shader: typeof s.shader === 'string' && !/[\\/]/.test(s.shader) ? s.shader : '',
  };
}

export function loadSettings(): Settings {
  try {
    return clean(JSON.parse(fs.readFileSync(file(), 'utf8')));
  } catch {
    return defaults();
  }
}

/** Enregistre les champs donnés, en gardant les autres. */
export function saveSettings(s: Partial<Settings>): Settings {
  const next = clean({ ...loadSettings(), ...s });
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(next, null, 2));
  return next;
}
