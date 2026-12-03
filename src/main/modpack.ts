import crypto from 'node:crypto';
import fs from 'node:fs';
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
  /** Mod optionnel : nom affiché dans Réglages › Mods (le joueur peut le désactiver). */
  optional?: string;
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

/** Mods protégés (chiffrés) déjà installés par le launcher. */
const installedFile = (root: string) => path.join(root, '.myrhal-installes.json');

function readInstalled(root: string): string[] {
  try {
    const list = JSON.parse(fs.readFileSync(installedFile(root), 'utf8'));
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Installe le modpack. Les mods optionnels désactivés par le joueur ne sont
 * pas téléchargés et sont retirés du dossier mods.
 *
 * Renvoie le nom des mods protégés qui avaient été supprimés à la main. Une
 * mise à jour du mod change le nom du fichier (version) : elle n'est pas
 * comptée comme une suppression.
 */
export async function syncModpack(root: string, m: Manifest, onProgress: Progress, disabled: string[] = []): Promise<string[]> {
  const off = new Set(disabled);
  const files = m.files.filter((f) => !(f.optional && off.has(f.path)));
  const before = new Set(readInstalled(root));
  const removed = files
    .filter((f) => f.encrypted && before.has(f.path) && !fs.existsSync(path.resolve(root, f.path)))
    .map((f) => path.basename(f.path).replace(/-\d[\w.+-]*\.jar$/, ''));
  const tasks: FileTask[] = files.map((f) => {
    const dest = path.resolve(root, f.path);
    if (!dest.startsWith(path.resolve(root) + path.sep)) throw new Error(`Chemin refusé : ${f.path}`);
    return { url: f.url, dest, sha1: f.sha1, size: f.size, transform: f.encrypted ? decrypt : undefined };
  });
  await downloadAll(tasks, onProgress, 8);

  // Retire les fichiers qui ne font plus partie du modpack.
  const wanted = new Set(files.map((f) => path.resolve(root, f.path)));
  for (const dir of m.managedDirs) {
    const abs = path.resolve(root, dir);
    const entries = await fsp.readdir(abs, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const p = path.join(abs, e.name);
      if (e.isFile() && !wanted.has(p)) await fsp.rm(p, { force: true });
    }
  }
  await fsp.writeFile(installedFile(root), JSON.stringify(files.filter((f) => f.encrypted).map((f) => f.path)));

  // Première installation : active les packs de ressources prévus.
  const options = path.join(root, 'options.txt');
  try {
    await fsp.access(options);
  } catch {
    const line = `resourcePacks:${JSON.stringify(m.defaultResourcePacks)}\n`;
    await fsp.writeFile(options, line);
  }
  return removed;
}

/** Shaders présents dans le dossier shaderpacks (fichiers .zip et dossiers). */
export async function listShaders(root: string): Promise<string[]> {
  const entries = await fsp.readdir(path.join(root, 'shaderpacks'), { withFileTypes: true }).catch(() => []);
  return entries
    .filter((e) => e.isDirectory() || e.name.toLowerCase().endsWith('.zip'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));
}

/** Remplace (ou ajoute) les clés données dans un fichier « clé<sep>valeur ». */
async function setKeys(file: string, sep: string, values: Record<string, string>): Promise<void> {
  const text = await fsp.readFile(file, 'utf8').catch(() => '');
  const lines = text.split(/\r?\n/).filter((l, i, a) => l !== '' || i < a.length - 1);
  for (const [k, v] of Object.entries(values)) {
    const i = lines.findIndex((l) => l.startsWith(k + sep));
    if (i >= 0) lines[i] = `${k}${sep}${v}`;
    else lines.push(`${k}${sep}${v}`);
  }
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, lines.join('\n') + '\n');
}

/** Applique les réglages du launcher au jeu : plein écran et shader (Iris). */
export async function applyGameOptions(root: string, o: { fullscreen: boolean; shader: string }): Promise<void> {
  await setKeys(path.join(root, 'options.txt'), ':', { fullscreen: String(o.fullscreen) });
  const shaders = await listShaders(root);
  const on = !!o.shader && shaders.includes(o.shader);
  await setKeys(path.join(root, 'config', 'iris.properties'), '=', {
    enableShaders: String(on),
    ...(on ? { shaderPack: o.shader } : {}),
  });
}
