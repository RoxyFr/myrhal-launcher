import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONFIG } from './config';
import { dataDir } from './paths';

export interface Settings {
  maxMemoryMb: number;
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

export function loadSettings(): Settings {
  const defaults: Settings = { maxMemoryMb: Math.min(CONFIG.defaultMaxMemoryMb, memorySafeMb()) };
  try {
    return { ...defaults, ...JSON.parse(fs.readFileSync(file(), 'utf8')) };
  } catch {
    return defaults;
  }
}

export function saveSettings(s: Settings): Settings {
  const clean: Settings = {
    maxMemoryMb: Math.min(memoryLimitMb(), Math.max(2048, Math.round(s.maxMemoryMb / 512) * 512)),
  };
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(clean, null, 2));
  return clean;
}
