import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { downloadAll, fetchJson, sha1, type FileTask, type Progress } from './download';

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
  /** Identifiants de mods masqués dans la liste des mods du jeu (Mod Menu). */
  hiddenMods?: string[];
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

/*
 * Mods protégés (chiffrés, ex. mmorpg-core)
 * -----------------------------------------
 * Ils ne sont jamais écrits en clair dans le dossier mods : le launcher garde
 * le fichier chiffré dans .myrhal/protege/, le déchiffre au lancement dans un
 * dossier temporaire au nom aléatoire et le donne à Fabric par
 * -Dfabric.addMods. Le fichier en clair est supprimé à la fin de la partie
 * (ou au prochain lancement si le jeu tournait sans le launcher).
 */
const protectedDir = (root: string) => path.join(root, '.myrhal', 'protege');
const protectedStore = (root: string, f: ModpackFile) => path.join(protectedDir(root), `${f.sha1}.bin`);
/** Mods protégés installés : { chemin, sha1 } (sert à détecter une suppression). */
const installedFile = (root: string) => path.join(root, '.myrhal', 'protege.json');

function readInstalled(root: string): { path: string; sha1: string }[] {
  try {
    const list = JSON.parse(fs.readFileSync(installedFile(root), 'utf8'));
    return Array.isArray(list) ? list.filter((x) => typeof x?.path === 'string' && typeof x?.sha1 === 'string') : [];
  } catch {
    return [];
  }
}

const modName = (f: ModpackFile) => path.basename(f.path).replace(/-\d[\w.+-]*\.jar$/, '');

/**
 * Installe le modpack. Les mods optionnels désactivés par le joueur ne sont
 * pas téléchargés et sont retirés du dossier mods.
 *
 * Renvoie le nom des mods protégés qui avaient été supprimés à la main. Une
 * mise à jour du mod (autre fichier) n'est pas comptée comme une suppression.
 */
export async function syncModpack(root: string, m: Manifest, onProgress: Progress, disabled: string[] = []): Promise<string[]> {
  const off = new Set(disabled);
  const files = m.files.filter((f) => !(f.optional && off.has(f.path)));
  const plain = files.filter((f) => !f.encrypted);
  const locked = files.filter((f) => f.encrypted);

  const before = readInstalled(root);
  const removed = locked
    .filter((f) => before.some((b) => b.path === f.path && b.sha1 === f.sha1) && !fs.existsSync(protectedStore(root, f)))
    .map(modName);

  const tasks: FileTask[] = plain.map((f) => {
    const dest = path.resolve(root, f.path);
    if (!dest.startsWith(path.resolve(root) + path.sep)) throw new Error(`Chemin refusé : ${f.path}`);
    return { url: f.url, dest, sha1: f.sha1, size: f.size };
  });
  for (const f of locked) {
    // Gardé chiffré : on vérifie seulement qu'il se déchiffre en le bon fichier.
    tasks.push({ url: f.url, dest: protectedStore(root, f), validate: (d) => decryptsTo(d, f.sha1) });
  }
  await downloadAll(tasks, onProgress, 8);

  // Retire les fichiers qui ne font plus partie du modpack (dont les anciens
  // mods protégés écrits en clair dans mods par les versions précédentes).
  const wanted = new Set(plain.map((f) => path.resolve(root, f.path)));
  for (const dir of m.managedDirs) {
    const abs = path.resolve(root, dir);
    const entries = await fsp.readdir(abs, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const p = path.join(abs, e.name);
      if (e.isFile() && !wanted.has(p)) await fsp.rm(p, { force: true });
    }
  }
  const keep = new Set(locked.map((f) => `${f.sha1}.bin`));
  for (const e of await fsp.readdir(protectedDir(root)).catch(() => [] as string[])) {
    if (!keep.has(e)) await fsp.rm(path.join(protectedDir(root), e), { force: true });
  }
  await fsp.writeFile(installedFile(root), JSON.stringify(locked.map((f) => ({ path: f.path, sha1: f.sha1 }))));
  await fsp.rm(path.join(root, '.myrhal-installes.json'), { force: true });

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

function decryptsTo(data: Buffer, expected: string): boolean {
  try {
    return sha1(decrypt(data)) === expected;
  } catch {
    return false;
  }
}

/** Fichiers en clair des parties précédentes, à supprimer (dataDir/…). */
const runList = (stateDir: string) => path.join(stateDir, 'temp-jeu.json');

/** Supprime les fichiers temporaires des parties précédentes (ceux encore ouverts restent). */
export async function cleanProtectedRuns(stateDir: string): Promise<void> {
  let dirs: string[] = [];
  try {
    dirs = JSON.parse(await fsp.readFile(runList(stateDir), 'utf8'));
  } catch {
    return;
  }
  const left: string[] = [];
  for (const d of Array.isArray(dirs) ? dirs : []) {
    if (typeof d !== 'string' || !path.basename(d).startsWith('.mr-')) continue;
    await fsp.rm(d, { recursive: true, force: true }).catch(() => left.push(d));
    if (fs.existsSync(d)) left.push(d);
  }
  await fsp.writeFile(runList(stateDir), JSON.stringify([...new Set(left)]));
}

/**
 * Déchiffre les mods protégés pour une partie. Renvoie le dossier temporaire
 * (à supprimer après la partie) et les fichiers à donner à Fabric.
 */
/**
 * Jeu détaché (le launcher se ferme) : un petit processus Node indépendant
 * attend la fin du jeu puis supprime le dossier temporaire des mods protégés.
 */
export function watchProtectedRun(pid: number, dir: string): void {
  if (!path.basename(dir).startsWith('.mr-')) return;
  const script =
    "const [pid,dir]=process.argv.slice(-2);const fs=require('fs');" +
    "const t=setInterval(()=>{try{process.kill(+pid,0)}catch{clearInterval(t);" +
    "for(let i=0;i<10;i++){try{fs.rmSync(dir,{recursive:true,force:true});break}catch{}}}},5000);";
  const child = spawn(process.execPath, ['-e', script, String(pid), dir], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  });
  child.on('error', () => {});
  child.unref();
}

export async function unlockProtected(
  root: string,
  stateDir: string,
  m: Manifest,
  disabled: string[] = [],
): Promise<{ dir: string; jars: string[] } | null> {
  const off = new Set(disabled);
  const locked = m.files.filter((f) => f.encrypted && !(f.optional && off.has(f.path)));
  if (!locked.length) return null;
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), '.mr-'));
  // Noté avant d'écrire : le dossier sera supprimé même si le lancement échoue.
  const list = await fsp.readFile(runList(stateDir), 'utf8').then(JSON.parse).catch(() => []);
  await fsp.mkdir(stateDir, { recursive: true });
  await fsp.writeFile(runList(stateDir), JSON.stringify([...(Array.isArray(list) ? list : []), dir]));
  const jars: string[] = [];
  for (const f of locked) {
    const data = decrypt(await fsp.readFile(protectedStore(root, f)));
    if (sha1(data) !== f.sha1) throw new Error('Fichier protégé invalide : lance « Vérifier les fichiers ».');
    const jar = path.join(dir, `${crypto.randomBytes(8).toString('hex')}.jar`);
    await fsp.writeFile(jar, data, { mode: 0o600 });
    jars.push(jar);
  }
  return { dir, jars };
}

/** Shaders présents dans le dossier shaderpacks (fichiers .zip et dossiers). */
export async function listShaders(root: string): Promise<string[]> {
  const entries = await fsp.readdir(path.join(root, 'shaderpacks'), { withFileTypes: true }).catch(() => []);
  return entries
    .filter((e) => e.isDirectory() || e.name.toLowerCase().endsWith('.zip'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));
}

/** Masque des mods dans la liste de Mod Menu (option « hidden_mods » de config/modmenu.json). */
async function hideInModMenu(root: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const file = path.join(root, 'config', 'modmenu.json');
  let cfg: Record<string, unknown> = {};
  try {
    cfg = JSON.parse(await fsp.readFile(file, 'utf8'));
  } catch {
    // Pas encore de configuration : Mod Menu complète les autres options.
  }
  const hidden = Array.isArray(cfg.hidden_mods) ? (cfg.hidden_mods as unknown[]).filter((x) => typeof x === 'string') : [];
  if (ids.every((id) => hidden.includes(id))) return;
  cfg.hidden_mods = [...new Set([...hidden, ...ids])];
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, JSON.stringify(cfg, null, 2));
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

/** Lit un fichier .properties Java (format écrit par Iris). */
function parseProperties(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimStart();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const m = /^((?:\\.|[^=:\s\\])+)\s*[=:\s]\s*(.*)$/.exec(line);
    if (!m) continue;
    const unescape = (s: string) =>
      s.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, c: string) =>
        c.length === 5 ? String.fromCharCode(parseInt(c.slice(1), 16)) : ({ t: '\t', n: '\n', r: '\r', f: '\f' } as Record<string, string>)[c] ?? c,
      );
    out[unescape(m[1])] = unescape(m[2]);
  }
  return out;
}

/** Valeur .properties sûre : caractères spéciaux et non-ASCII échappés (lisible quel que soit l'encodage). */
function escapeProperty(v: string): string {
  return v
    .replace(/\\/g, '\\\\')
    .replace(/^ /, '\\ ')
    .replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

/**
 * Shader actif d'après Iris (config/iris.properties) : c'est là que le jeu
 * enregistre un shader choisi depuis son propre menu. '' = désactivé ;
 * undefined = rien d'exploitable (pas encore de fichier, ou shader absent du dossier).
 */
export async function readGameShader(root: string): Promise<string | undefined> {
  const text = await fsp.readFile(path.join(root, 'config', 'iris.properties'), 'utf8').catch(() => null);
  if (text === null) return undefined;
  const p = parseProperties(text);
  if (p.enableShaders === undefined) return undefined;
  if (p.enableShaders.trim() !== 'true') return '';
  const pack = (p.shaderPack ?? '').trim();
  return pack && (await listShaders(root)).includes(pack) ? pack : undefined;
}

/** Écrit le shader dans la configuration d'Iris ('' ou shader introuvable = désactivé). */
export async function applyShader(root: string, shader: string): Promise<void> {
  const on = !!shader && (await listShaders(root)).includes(shader);
  await setKeys(path.join(root, 'config', 'iris.properties'), '=', {
    enableShaders: String(on),
    ...(on ? { shaderPack: escapeProperty(shader) } : {}),
  });
}

/** Applique les réglages du launcher au jeu : plein écran et shader (Iris). */
export async function applyGameOptions(
  root: string,
  o: { fullscreen: boolean; shader: string },
  hiddenMods: string[] = [],
): Promise<void> {
  await hideInModMenu(root, hiddenMods);
  await setKeys(path.join(root, 'options.txt'), ':', { fullscreen: String(o.fullscreen) });
  await applyShader(root, o.shader);
}
