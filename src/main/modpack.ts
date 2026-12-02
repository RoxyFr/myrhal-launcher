import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { downloadAll, fetchJson, type FileTask, type Progress } from './download';

declare const __MOD_KEY__: string;

export interface ModpackFile {
  /** Chemin relatif au dossier du jeu, ex. « mods/fabric-api.jar ». */
  path: string;
  url: string;
  /** SHA-1 du fichier final (après déchiffrement s'il y a lieu). */
  sha1: string;
  size: number;
  encrypted?: boolean;
}

export interface Manifest {
  formatVersion: 1;
  modpackVersion: string;
  minecraft: string;
  fabricLoader: string;
  /** Adresse du serveur ; null tant qu'elle n'existe pas (PROVISOIRE). */
  server: { address: string | null; port?: number };
  files: ModpackFile[];
  /** Dossiers dont le launcher supprime les fichiers absents du manifeste. */
  managedDirs: string[];
  /** Packs de ressources activés à la première installation, dans l'ordre. */
  defaultResourcePacks: string[];
}

export async function fetchManifest(url: string): Promise<Manifest> {
  const m = await fetchJson<Manifest>(`${url}?t=${Date.now()}`);
  if (m.formatVersion !== 1) throw new Error('Manifeste incompatible : mets le launcher à jour.');
  return m;
}

function key(): Buffer {
  const k = Buffer.from(__MOD_KEY__, 'base64');
  if (k.length !== 32) throw new Error('Clé de déchiffrement absente de ce build.');
  return k;
}

/** Format : IV (12 octets) | données chiffrées | tag (16 octets), AES-256-GCM. */
export function decrypt(data: Buffer): Buffer {
  const iv = data.subarray(0, 12);
  const tag = data.subarray(data.length - 16);
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data.subarray(12, data.length - 16)), d.final()]);
}

export async function syncModpack(root: string, m: Manifest, onProgress: Progress): Promise<void> {
  const tasks: FileTask[] = m.files.map((f) => {
    const dest = path.resolve(root, f.path);
    if (!dest.startsWith(path.resolve(root) + path.sep)) throw new Error(`Chemin refusé : ${f.path}`);
    return { url: f.url, dest, sha1: f.sha1, size: f.size, transform: f.encrypted ? decrypt : undefined };
  });
  await downloadAll(tasks, onProgress, 8);

  // Retire les fichiers qui ne font plus partie du modpack.
  const wanted = new Set(m.files.map((f) => path.resolve(root, f.path)));
  for (const dir of m.managedDirs) {
    const abs = path.resolve(root, dir);
    const entries = await fsp.readdir(abs, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const p = path.join(abs, e.name);
      if (e.isFile() && !wanted.has(p)) await fsp.rm(p, { force: true });
    }
  }

  // Première installation : active les packs de ressources prévus.
  const options = path.join(root, 'options.txt');
  try {
    await fsp.access(options);
  } catch {
    const line = `resourcePacks:${JSON.stringify(m.defaultResourcePacks)}\n`;
    await fsp.writeFile(options, line);
  }
}
