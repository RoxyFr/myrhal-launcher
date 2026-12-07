import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export interface FileTask {
  url: string;
  dest: string;
  sha1?: string;
  size?: number;
  /** Permission d'exécution (runtime Java). */
  executable?: boolean;
  /** Transformation avant écriture (ex. déchiffrement). */
  transform?: (data: Buffer) => Buffer;
  /** Vérification du contenu quand le SHA-1 du fichier écrit n'est pas connu (fichier chiffré). */
  validate?: (data: Buffer) => boolean;
}

export type Progress = (done: number, total: number) => void;

const USER_AGENT = 'MYRHAL-Launcher';

export async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetchRetry(url);
  return (await res.json()) as T;
}

async function fetchRetry(url: string, tries = 4): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
      if (res.ok) return res;
      last = new Error(`HTTP ${res.status} pour ${url}`);
      if (res.status === 404) break;
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, 800 * (i + 1)));
  }
  throw last instanceof Error ? last : new Error(String(last));
}

export function sha1(data: Buffer): string {
  return crypto.createHash('sha1').update(data).digest('hex');
}

export async function sha1File(file: string): Promise<string | null> {
  try {
    return sha1(await fsp.readFile(file));
  } catch {
    return null;
  }
}

/** Le fichier est-il déjà présent et valide ? */
async function isValid(task: FileTask): Promise<boolean> {
  try {
    const st = await fsp.stat(task.dest);
    if (task.size !== undefined && st.size !== task.size) return false;
    if (task.sha1) return (await sha1File(task.dest)) === task.sha1;
    if (task.validate) return task.validate(await fsp.readFile(task.dest));
    return true;
  } catch {
    return false;
  }
}

async function downloadOne(task: FileTask): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetchRetry(task.url);
    let data: Buffer = Buffer.from(await res.arrayBuffer());
    if (task.transform) data = task.transform(data);
    if ((task.sha1 && sha1(data) !== task.sha1) || (task.validate && !task.validate(data))) {
      if (attempt === 2) throw new Error(`Fichier corrompu : ${path.basename(task.dest)}`);
      continue;
    }
    await fsp.mkdir(path.dirname(task.dest), { recursive: true });
    const tmp = `${task.dest}.part`;
    await fsp.writeFile(tmp, data);
    await fsp.rename(tmp, task.dest);
    if (task.executable && process.platform !== 'win32') await fsp.chmod(task.dest, 0o755);
    return;
  }
}

/** Télécharge les fichiers manquants ou invalides, en parallèle. */
export async function downloadAll(
  tasks: FileTask[],
  onProgress?: Progress,
  concurrency = 16,
): Promise<void> {
  let done = 0;
  const total = tasks.length;
  const queue = [...tasks];
  onProgress?.(0, total);
  const worker = async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      if (!(await isValid(t))) await downloadOne(t);
      onProgress?.(++done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, total || 1) }, worker));
}

export function exists(p: string): boolean {
  return fs.existsSync(p);
}
