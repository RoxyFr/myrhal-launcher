import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { mavenPath, type Library, type Rule, type VersionJson } from './minecraft';

type Arg = string | { rules?: Rule[]; value: string | string[] };
interface FullVersion extends VersionJson {
  mainClass: string;
  type?: string;
  assets?: string;
  arguments?: { game?: Arg[]; jvm?: Arg[] };
  minecraftArguments?: string;
  logging?: { client?: { argument: string; file: { id: string } } } & VersionJson['logging'];
}

export interface LaunchOptions {
  root: string;
  versionId: string;
  javaPath: string;
  name: string;
  uuid: string;
  accessToken: string;
  userType: 'msa' | 'legacy';
  maxMemoryMb: number;
  minMemoryMb?: number;
  /** Taille de la fenêtre du jeu. */
  width?: number;
  height?: number;
  /** « hôte:port » pour rejoindre directement un serveur. */
  server?: string;
  /** Arguments Java ajoutés avant la classe principale (ex. -Dfabric.addMods). */
  extraJvmArgs?: string[];
}

const osName = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
const archName = process.arch === 'x64' ? 'x86_64' : process.arch === 'ia32' ? 'x86' : process.arch;

function allowed(rules: Rule[] | undefined, features: Record<string, boolean>): boolean {
  if (!rules?.length) return true;
  let ok = false;
  for (const r of rules) {
    const osOk = (!r.os?.name || r.os.name === osName) && (!r.os?.arch || r.os.arch === archName);
    const featOk = Object.entries((r.features ?? {}) as Record<string, boolean>).every(
      ([k, v]) => !!features[k] === v,
    );
    if (osOk && featOk) ok = r.action === 'allow';
  }
  return ok;
}

function readVersion(root: string, id: string): FullVersion {
  return JSON.parse(fs.readFileSync(path.join(root, 'versions', id, `${id}.json`), 'utf8'));
}

/** Fusionne la version Fabric avec la version de Minecraft dont elle hérite. */
function resolve(root: string, id: string): { v: FullVersion; jarId: string } {
  const child = readVersion(root, id);
  if (!child.inheritsFrom) return { v: child, jarId: id };
  const parent = resolve(root, child.inheritsFrom);
  const key = (l: Library) => {
    const [g, a, , c] = l.name.split(':');
    return `${g}:${a}:${c ?? ''}`;
  };
  const childKeys = new Set(child.libraries.map(key));
  return {
    jarId: parent.jarId,
    v: {
      ...parent.v,
      ...child,
      libraries: [...child.libraries, ...parent.v.libraries.filter((l) => !childKeys.has(key(l)))],
      arguments: {
        game: [...(parent.v.arguments?.game ?? []), ...(child.arguments?.game ?? [])],
        jvm: [...(parent.v.arguments?.jvm ?? []), ...(child.arguments?.jvm ?? [])],
      },
      assetIndex: child.assetIndex ?? parent.v.assetIndex,
      logging: child.logging ?? parent.v.logging,
      javaVersion: child.javaVersion ?? parent.v.javaVersion,
    },
  };
}

export function buildCommand(o: LaunchOptions): string[] {
  const { v, jarId } = resolve(o.root, o.versionId);
  const libDir = path.join(o.root, 'libraries');
  const nativesDir = path.join(o.root, 'versions', o.versionId, 'natives');
  fs.mkdirSync(nativesDir, { recursive: true });

  const classpath: string[] = [];
  for (const lib of v.libraries) {
    if (!allowed(lib.rules, {})) continue;
    const rel = lib.downloads?.artifact?.path ?? (lib.downloads ? null : mavenPath(lib.name));
    if (!rel) continue;
    const p = path.join(libDir, rel);
    if (!classpath.includes(p)) classpath.push(p);
  }
  classpath.push(path.join(o.root, 'versions', jarId, `${jarId}.jar`));

  const features: Record<string, boolean> = {
    has_quick_plays_support: !!o.server,
    is_quick_play_multiplayer: !!o.server,
    has_custom_resolution: !!(o.width && o.height),
  };
  const vars: Record<string, string> = {
    auth_player_name: o.name,
    version_name: o.versionId,
    game_directory: o.root,
    assets_root: path.join(o.root, 'assets'),
    assets_index_name: v.assetIndex?.id ?? v.assets ?? '',
    auth_uuid: o.uuid,
    auth_access_token: o.accessToken,
    auth_session: o.accessToken,
    clientid: '',
    auth_xuid: '',
    user_type: o.userType,
    user_properties: '{}',
    version_type: 'MYRHAL',
    natives_directory: nativesDir,
    launcher_name: 'MYRHAL',
    launcher_version: '1',
    classpath: classpath.join(path.delimiter),
    classpath_separator: path.delimiter,
    library_directory: libDir,
    quickPlayMultiplayer: o.server ?? '',
    resolution_width: String(o.width ?? ''),
    resolution_height: String(o.height ?? ''),
    quickPlayPath: path.join(o.root, 'quickPlay', 'log.json'),
  };
  const fill = (s: string) => s.replace(/\$\{(\w+)\}/g, (m, k) => vars[k] ?? m);
  const expand = (args: Arg[] = []) =>
    args.flatMap((a) => {
      if (typeof a === 'string') return [fill(a)];
      if (!allowed(a.rules, features)) return [];
      return (Array.isArray(a.value) ? a.value : [a.value]).map(fill);
    });

  const jvm = [`-Xms${Math.min(o.minMemoryMb ?? 1024, o.maxMemoryMb)}M`, `-Xmx${o.maxMemoryMb}M`, ...expand(v.arguments?.jvm)];
  const log = v.logging?.client;
  if (log?.argument && log.file?.id) {
    jvm.push(log.argument.replace('${path}', path.join(o.root, 'assets', 'log_configs', log.file.id)));
  }
  const game = v.arguments?.game ? expand(v.arguments.game) : (v.minecraftArguments ?? '').split(' ').map(fill);
  // Retire une option de jeu restée sans valeur (ex. --clientId vide).
  const cleaned: string[] = [];
  for (let i = 0; i < game.length; i++) {
    if (game[i].startsWith('--') && game[i + 1] === '') i++;
    else cleaned.push(game[i]);
  }
  return [...jvm, ...(o.extraJvmArgs ?? []), v.mainClass, ...cleaned];
}

/**
 * Lance Minecraft. Sortie du jeu écrite dans `logFile`.
 * Détaché : le jeu continue même si le launcher est fermé.
 */
export function launchGame(o: LaunchOptions, logFile: string, detached: boolean): ChildProcess {
  const args = buildCommand(o);
  const out = fs.openSync(logFile, 'w');
  const p = spawn(o.javaPath, args, { cwd: o.root, stdio: ['ignore', out, out], detached, windowsHide: true });
  fs.closeSync(out);
  if (detached) p.unref();
  return p;
}
