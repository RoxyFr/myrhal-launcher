// Génère modpack/manifest.json à partir d'une instance Prism Launcher.
//
//   npm run modpack -- <dossier de l'instance> [--mod <fichier.jar>]...
//
// --mod : utilise ce .jar à la place du mod de même nom dans l'instance
//         (pratique pour une nouvelle version du mod MYRHAL).
//
// - Les fichiers publiés sur Modrinth sont téléchargés depuis Modrinth.
// - Les autres sont copiés dans modpack/out/ (chiffrés si listés dans
//   « encrypt ») pour être envoyés dans la Release « modpack » :
//   gh release upload modpack modpack/out/* --clobber
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const instance = process.argv[2];
if (!instance) {
  console.error('Usage : npm run modpack -- <dossier de l’instance Prism>');
  process.exit(1);
}
const mc = fs.existsSync(path.join(instance, 'minecraft')) ? path.join(instance, 'minecraft') : instance;
const src = JSON.parse(fs.readFileSync(path.join(root, 'modpack/source.json'), 'utf8'));
const RELEASE = 'https://github.com/RoxyFr/myrhal-launcher/releases/download/modpack';
const outDir = path.join(root, 'modpack/out');

const glob = (pattern) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
const matches = (name, patterns) => patterns.some((p) => glob(p).test(name));

const key = Buffer.from(
  fs.readFileSync(path.join(os.homedir(), '.config/myrhal-launcher/mod-key'), 'utf8').trim(),
  'base64',
);
function encrypt(data) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([iv, c.update(data), c.final(), c.getAuthTag()]);
}

// Mods fournis à part (--mod <fichier.jar>) : remplacent la version de
// l'instance qui porte le même nom (ex. mmorpg-core-1.0.156 remplace 1.0.150).
const baseName = (f) => f.replace(/[-_+]v?\d[\w.+-]*\.jar$/i, '');
// Mods fournis par ce dépôt (ex. myrhal-client), listés dans « extraMods ».
const overrides = (src.extraMods ?? []).map((m) => path.resolve(root, m));
for (let i = 3; i < process.argv.length; i++) {
  if (process.argv[i] === '--mod' && process.argv[i + 1]) overrides.push(path.resolve(process.argv[++i]));
}
for (const o of overrides) if (!fs.existsSync(o)) throw new Error(`Fichier introuvable : ${o}`);
const overridden = new Set(overrides.map((o) => baseName(path.basename(o))));

// Fichiers à inclure : [chemin relatif, chemin absolu]
const entries = [];
for (const f of fs.readdirSync(path.join(mc, 'mods')).sort()) {
  if (!f.endsWith('.jar') || matches(f, src.excludeMods)) continue;
  if (overridden.has(baseName(f))) {
    console.log(`↻ remplacé : ${f}`);
    continue;
  }
  entries.push([`mods/${f}`, path.join(mc, 'mods', f)]);
}
for (const o of overrides) {
  console.log(`+ ajouté : ${path.basename(o)}`);
  entries.push([`mods/${path.basename(o)}`, o]);
}
// Mods pris directement sur Modrinth (absents de l'instance), listés dans « downloadMods » (URL).
for (const url of src.downloadMods ?? []) {
  const name = decodeURIComponent(url.split('/').pop());
  const cache = path.join(os.tmpdir(), 'myrhal-modpack-cache', name);
  if (!fs.existsSync(cache)) {
    const r = await fetch(url, { headers: { 'User-Agent': 'myrhal-launcher-modpack' } });
    if (!r.ok) throw new Error(`Téléchargement impossible (${r.status}) : ${url}`);
    fs.mkdirSync(path.dirname(cache), { recursive: true });
    fs.writeFileSync(cache, Buffer.from(await r.arrayBuffer()));
  }
  console.log(`+ Modrinth : ${name}`);
  entries.push([`mods/${name}`, cache]);
}
for (const f of src.resourcePacks) entries.push([`resourcepacks/${f}`, path.join(mc, 'resourcepacks', f)]);
for (const f of src.shaderPacks) entries.push([`shaderpacks/${f}`, path.join(mc, 'shaderpacks', f)]);

const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');
const data = new Map(entries.map(([rel, abs]) => [rel, fs.readFileSync(abs)]));
const hashes = new Map([...data].map(([rel, b]) => [rel, sha1(b)]));

const res = await fetch('https://api.modrinth.com/v2/version_files', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'User-Agent': 'myrhal-launcher-modpack' },
  body: JSON.stringify({ hashes: [...hashes.values()], algorithm: 'sha1' }),
});
if (!res.ok) throw new Error(`Modrinth : HTTP ${res.status}`);
const found = await res.json();

// Mods venus de CurseForge (métadonnées Prism dans mods/.index/*.pw.toml).
function curseforgeUrl(rel, hash) {
  if (!rel.startsWith('mods/')) return null;
  const dir = path.join(mc, 'mods', '.index');
  if (!fs.existsSync(dir)) return null;
  for (const f of fs.readdirSync(dir)) {
    const toml = fs.readFileSync(path.join(dir, f), 'utf8');
    const name = toml.match(/^filename = '(.+)'$/m)?.[1];
    const id = toml.match(/^file-id = (\d+)$/m)?.[1];
    const tomlHash = toml.match(/^hash = '([0-9a-f]+)'$/m)?.[1];
    if (name === path.basename(rel) && id && tomlHash === hash) {
      const n = Number(id);
      return `https://mediafilez.forgecdn.net/files/${Math.floor(n / 1000)}/${n % 1000}/${encodeURIComponent(name)}`;
    }
  }
  return null;
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const files = [];
for (const [rel, buf] of data) {
  const hash = hashes.get(rel);
  const base = path.basename(rel);
  const entry = { path: rel, sha1: hash, size: buf.length };
  const version = found[hash];
  const file = version?.files.find((f) => f.hashes.sha1 === hash);
  const cf = curseforgeUrl(rel, hash);
  if (file) {
    entry.url = file.url;
  } else if (cf) {
    entry.url = cf;
  } else {
    // Hébergé dans la Release « modpack » (noms d'asset sans espaces).
    const assetBase = base.toLowerCase().replace(/[^a-z0-9.+-]+/g, '-');
    const enc = matches(base, src.encrypt);
    const asset = enc ? `${assetBase}.bin` : assetBase;
    fs.writeFileSync(path.join(outDir, asset), enc ? encrypt(buf) : buf);
    entry.url = `${RELEASE}/${asset}`;
    if (enc) entry.encrypted = true;
    console.log(`→ à envoyer : ${asset}${enc ? ' (chiffré)' : ''}`);
  }
  // Mods que le joueur peut désactiver (Réglages › Mods) : « optionalMods » { motif: nom }.
  const opt = Object.entries(src.optionalMods ?? {}).find(([pat]) => rel.startsWith('mods/') && matches(base, [pat]));
  if (opt) entry.optional = opt[1];
  files.push(entry);
}

const manifest = {
  formatVersion: 1,
  modpackVersion: src.modpackVersion,
  minecraft: src.minecraft,
  fabricLoader: src.fabricLoader,
  server: src.server,
  ...(src.hiddenMods?.length ? { hiddenMods: src.hiddenMods } : {}),
  files,
  managedDirs: src.managedDirs,
  defaultResourcePacks: src.enabledResourcePacks,
};
fs.writeFileSync(path.join(root, 'modpack/manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Manifeste écrit : ${files.length} fichiers (${files.filter((f) => f.url.startsWith(RELEASE)).length} hébergés ici).`);
