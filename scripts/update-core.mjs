// Met à jour mmorpg-core dans le modpack, sans toucher au reste.
//
//   node scripts/update-core.mjs <mmorpg-core-X.Y.Z.jar> [--upload]
//
// - chiffre le jar (clé : variable MYRHAL_MOD_KEY, sinon ~/.config/myrhal-launcher/mod-key) ;
// - écrit modpack/out/<nom>.jar.bin ;
// - remplace l'entrée mmorpg-core de modpack/manifest.json et augmente
//   « modpackVersion » (manifest.json et source.json) ;
// - --upload : envoie aussi le .bin dans la Release « modpack » (gh).
// Les joueurs reçoivent la mise à jour dès que manifest.json est poussé sur main.
// Utilisé tel quel par le workflow GitHub « Mettre à jour mmorpg-core ».
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const RELEASE = 'https://github.com/RoxyFr/myrhal-launcher/releases/download/modpack';
const args = process.argv.slice(2);
const jar = args.find((a) => !a.startsWith('--'));
const fail = (msg) => {
  console.error(`✖ ${msg}`);
  process.exit(1);
};
if (!jar || !fs.existsSync(jar)) fail('Usage : node scripts/update-core.mjs <mmorpg-core-X.Y.Z.jar> [--upload]');

const name = path.basename(jar);
if (!/^mmorpg-core-[\w.+-]+\.jar$/i.test(name)) fail(`Nom inattendu : ${name} (attendu : mmorpg-core-<version>.jar)`);
const data = fs.readFileSync(jar);

// Contrôle du contenu : bien le mod « mmorpg », pour la bonne version de Minecraft.
const manifestPath = path.join(root, 'modpack/manifest.json');
const sourcePath = path.join(root, 'modpack/source.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const source = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
let info;
try {
  info = JSON.parse(execFileSync('unzip', ['-p', jar, 'fabric.mod.json'], { encoding: 'utf8' }));
} catch {
  fail('Impossible de lire fabric.mod.json dans le jar (fichier abîmé ou pas un mod Fabric).');
}
if (info.id !== 'mmorpg') fail(`Ce jar est le mod « ${info.id} », pas « mmorpg ».`);
const mcDep = info.depends?.minecraft;
console.log(`Mod : ${info.id} ${info.version} (Minecraft ${JSON.stringify(mcDep ?? '?')}, modpack : ${manifest.minecraft})`);
if (typeof mcDep === 'string' && !mcDep.includes(manifest.minecraft.split('.').slice(0, 2).join('.'))) {
  console.warn(`⚠ Vérifie la compatibilité : le mod demande Minecraft ${mcDep}.`);
}

const keyText = process.env.MYRHAL_MOD_KEY?.trim() || readKeyFile();
const key = Buffer.from(keyText ?? '', 'base64');
if (key.length !== 32) fail('Clé de chiffrement absente ou invalide (MYRHAL_MOD_KEY).');
function readKeyFile() {
  const f = path.join(os.homedir(), '.config/myrhal-launcher/mod-key');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : undefined;
}

// Même format que le launcher : IV (12) | données | tag (16), AES-256-GCM.
const iv = crypto.randomBytes(12);
const c = crypto.createCipheriv('aes-256-gcm', key, iv);
const enc = Buffer.concat([iv, c.update(data), c.final(), c.getAuthTag()]);

const asset = `${name.toLowerCase().replace(/[^a-z0-9.+-]+/g, '-')}.bin`;
const outDir = path.join(root, 'modpack/out');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, asset);
fs.writeFileSync(out, enc);

const entry = manifest.files.find((f) => /^mods\/mmorpg-core-.*\.jar$/i.test(f.path));
if (!entry) fail('Aucune entrée mmorpg-core dans modpack/manifest.json.');
const sha1 = crypto.createHash('sha1').update(data).digest('hex');
if (entry.sha1 === sha1) fail('Ce jar est déjà la version publiée.');
const previous = entry.path;
Object.assign(entry, { path: `mods/${name}`, sha1, size: data.length, url: `${RELEASE}/${asset}`, encrypted: true });

const bump = (v) => v.replace(/(\d+)$/, (n) => String(Number(n) + 1));
manifest.modpackVersion = bump(manifest.modpackVersion);
source.modpackVersion = manifest.modpackVersion;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
fs.writeFileSync(sourcePath, JSON.stringify(source, null, 2) + '\n');

console.log(`✔ ${previous} → mods/${name}`);
console.log(`✔ Modpack ${manifest.modpackVersion}, fichier chiffré : modpack/out/${asset}`);
if (args.includes('--upload')) {
  execFileSync('gh', ['release', 'upload', 'modpack', out, '--clobber'], { stdio: 'inherit', cwd: root });
  console.log('✔ Envoyé dans la Release « modpack ».');
} else {
  console.log('Reste à faire : gh release upload modpack ' + path.relative(root, out) + ' --clobber, puis commit + push de modpack/.');
}
