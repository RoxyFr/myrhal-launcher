import fsp from 'node:fs/promises';
import path from 'node:path';
import { downloadAll, fetchJson, type FileTask, type Progress } from './download';

const VERSION_MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const JAVA_RUNTIMES =
  'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';
const ASSETS_BASE = 'https://resources.download.minecraft.net';
const FABRIC_META = 'https://meta.fabricmc.net/v2';

export type Rule = { action: 'allow' | 'disallow'; os?: { name?: string; arch?: string }; features?: object };
export interface Library {
  name: string;
  url?: string;
  sha1?: string;
  size?: number;
  rules?: Rule[];
  downloads?: { artifact?: { path: string; url: string; sha1: string; size: number } };
}
export interface VersionJson {
  id: string;
  inheritsFrom?: string;
  libraries: Library[];
  downloads?: { client: { url: string; sha1: string; size: number } };
  assetIndex?: { id: string; url: string; sha1: string; size: number };
  javaVersion?: { component: string; majorVersion: number };
  logging?: { client?: { file: { id: string; url: string; sha1: string; size: number } } };
}

export type Step = (label: string, progress?: Progress) => Progress;

const osName = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';

export function rulesAllow(rules?: Rule[]): boolean {
  if (!rules?.length) return true;
  let allowed = false;
  for (const r of rules) {
    if (r.features) continue;
    const matches =
      (!r.os?.name || r.os.name === osName) &&
      (!r.os?.arch || r.os.arch === (process.arch === 'x64' ? 'x86_64' : process.arch));
    if (matches) allowed = r.action === 'allow';
  }
  return allowed;
}

/** Chemin Maven : groupe:artefact:version[:classifier] → chemin du .jar */
export function mavenPath(name: string): string {
  const [group, artifact, version, classifier] = name.split(':');
  const file = `${artifact}-${version}${classifier ? `-${classifier}` : ''}.jar`;
  return [...group.split('.'), artifact, version, file].join('/');
}

function libraryTasks(libs: Library[], root: string): FileTask[] {
  const tasks: FileTask[] = [];
  for (const lib of libs) {
    if (!rulesAllow(lib.rules)) continue;
    const a = lib.downloads?.artifact;
    if (a?.url) {
      tasks.push({ url: a.url, dest: path.join(root, 'libraries', a.path), sha1: a.sha1, size: a.size });
    } else if (lib.url) {
      const p = mavenPath(lib.name);
      const base = lib.url.endsWith('/') ? lib.url : `${lib.url}/`;
      tasks.push({ url: base + p, dest: path.join(root, 'libraries', p), sha1: lib.sha1, size: lib.size });
    }
  }
  return tasks;
}

async function writeJson(file: string, data: unknown) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, JSON.stringify(data, null, 2));
}

/** Installe Minecraft (vanilla), retourne son JSON de version. */
async function installVanilla(root: string, id: string, step: Step): Promise<VersionJson> {
  const list = await fetchJson<{ versions: { id: string; url: string }[] }>(VERSION_MANIFEST);
  const entry = list.versions.find((v) => v.id === id);
  if (!entry) throw new Error(`Version de Minecraft introuvable : ${id}`);
  const json = await fetchJson<VersionJson>(entry.url);
  const vdir = path.join(root, 'versions', id);
  await writeJson(path.join(vdir, `${id}.json`), json);

  const tasks: FileTask[] = [];
  if (json.downloads?.client) {
    const c = json.downloads.client;
    tasks.push({ url: c.url, dest: path.join(vdir, `${id}.jar`), sha1: c.sha1, size: c.size });
  }
  tasks.push(...libraryTasks(json.libraries, root));
  const log = json.logging?.client?.file;
  if (log) {
    tasks.push({ url: log.url, dest: path.join(root, 'assets', 'log_configs', log.id), sha1: log.sha1, size: log.size });
  }
  await downloadAll(tasks, step('Minecraft et bibliothèques'));

  if (json.assetIndex) {
    const ai = json.assetIndex;
    const indexFile = path.join(root, 'assets', 'indexes', `${ai.id}.json`);
    await downloadAll([{ url: ai.url, dest: indexFile, sha1: ai.sha1, size: ai.size }]);
    const index = JSON.parse(await fsp.readFile(indexFile, 'utf8')) as {
      objects: Record<string, { hash: string; size: number }>;
    };
    const seen = new Set<string>();
    const assetTasks: FileTask[] = [];
    for (const { hash, size } of Object.values(index.objects)) {
      if (seen.has(hash)) continue;
      seen.add(hash);
      const sub = `${hash.slice(0, 2)}/${hash}`;
      assetTasks.push({ url: `${ASSETS_BASE}/${sub}`, dest: path.join(root, 'assets', 'objects', sub), sha1: hash, size });
    }
    await downloadAll(assetTasks, step('Ressources du jeu'), 24);
  }
  return json;
}

/** Installe Fabric ; retourne l'identifiant de version à lancer. */
async function installFabric(root: string, mc: string, loader: string, step: Step): Promise<string> {
  const profile = await fetchJson<VersionJson>(
    `${FABRIC_META}/versions/loader/${encodeURIComponent(mc)}/${encodeURIComponent(loader)}/profile/json`,
  );
  await writeJson(path.join(root, 'versions', profile.id, `${profile.id}.json`), profile);
  await downloadAll(libraryTasks(profile.libraries, root), step('Fabric'));
  return profile.id;
}

interface JavaFile {
  type: 'file' | 'directory' | 'link';
  executable?: boolean;
  target?: string;
  downloads?: { raw: { url: string; sha1: string; size: number } };
}

function javaPlatform(): string {
  if (process.platform === 'win32') return process.arch === 'arm64' ? 'windows-arm64' : 'windows-x64';
  if (process.platform === 'darwin') return process.arch === 'arm64' ? 'mac-os-arm64' : 'mac-os';
  return process.arch === 'ia32' ? 'linux-i386' : 'linux';
}

/** Installe le Java officiel de Mojang ; retourne le chemin de l'exécutable. */
async function installJava(root: string, component: string, step: Step): Promise<string> {
  const all = await fetchJson<Record<string, Record<string, { manifest: { url: string } }[]>>>(JAVA_RUNTIMES);
  const entry = all[javaPlatform()]?.[component]?.[0];
  if (!entry) throw new Error(`Java « ${component} » indisponible pour ce système`);
  const manifest = await fetchJson<{ files: Record<string, JavaFile> }>(entry.manifest.url);
  const dir = path.join(root, 'runtime', component);
  const tasks: FileTask[] = [];
  const links: [string, string][] = [];
  for (const [rel, f] of Object.entries(manifest.files)) {
    const dest = path.join(dir, rel);
    if (f.type === 'directory') await fsp.mkdir(dest, { recursive: true });
    else if (f.type === 'link' && f.target) links.push([dest, f.target]);
    else if (f.type === 'file' && f.downloads) {
      const raw = f.downloads.raw;
      tasks.push({ url: raw.url, dest, sha1: raw.sha1, size: raw.size, executable: f.executable });
    }
  }
  await downloadAll(tasks, step('Java'));
  for (const [dest, target] of links) {
    await fsp.rm(dest, { force: true });
    await fsp.symlink(target, dest).catch(() => undefined);
  }
  const exe = process.platform === 'win32' ? 'javaw.exe' : 'java';
  const home = process.platform === 'darwin' ? path.join(dir, 'jre.bundle', 'Contents', 'Home') : dir;
  return path.join(home, 'bin', exe);
}

export interface InstalledGame {
  versionId: string;
  javaPath: string;
}

export async function installGame(
  root: string,
  minecraft: string,
  fabricLoader: string,
  step: Step,
): Promise<InstalledGame> {
  const vanilla = await installVanilla(root, minecraft, step);
  const versionId = await installFabric(root, minecraft, fabricLoader, step);
  const component = vanilla.javaVersion?.component ?? 'java-runtime-delta';
  const javaPath = await installJava(root, component, step);
  return { versionId, javaPath };
}
