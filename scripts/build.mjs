// Compile le launcher dans dist/ (processus principal, preload et interface).
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'dist');

// Clé de déchiffrement du mod MYRHAL : jamais dans le dépôt.
// CI : secret MYRHAL_MOD_KEY. Local : ~/.config/myrhal-launcher/mod-key.
let modKey = process.env.MYRHAL_MOD_KEY?.trim();
const keyFile = path.join(os.homedir(), '.config', 'myrhal-launcher', 'mod-key');
if (!modKey && fs.existsSync(keyFile)) modKey = fs.readFileSync(keyFile, 'utf8').trim();
if (!modKey || Buffer.from(modKey, 'base64').length !== 32) {
  if (process.env.CI) throw new Error('MYRHAL_MOD_KEY manquante ou invalide.');
  console.warn('⚠ Clé du mod absente : le mod chiffré ne pourra pas être installé.');
  modKey = '';
}

// Empreinte (scrypt) du mot de passe bêta : jamais dans le dépôt, jamais le mot de passe en clair.
// CI : secret MYRHAL_BETA_HASH. Local : ~/.config/myrhal-launcher/beta-hash.
let betaHash = process.env.MYRHAL_BETA_HASH?.trim();
const betaFile = path.join(os.homedir(), '.config', 'myrhal-launcher', 'beta-hash');
if (!betaHash && fs.existsSync(betaFile)) betaHash = fs.readFileSync(betaFile, 'utf8').trim();
if (!/^scrypt:\d+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/.test(betaHash ?? '')) {
  if (process.env.CI) throw new Error('MYRHAL_BETA_HASH manquante ou invalide.');
  console.warn('⚠ Empreinte du mot de passe bêta absente : en mode bêta, aucun mot de passe ne sera accepté.');
  betaHash = '';
}

fs.rmSync(out, { recursive: true, force: true });

const common = { bundle: true, platform: 'node', target: 'node22', sourcemap: false, logLevel: 'info' };

await build({
  ...common,
  entryPoints: { main: 'src/main/main.ts', preload: 'src/main/preload.ts' },
  outdir: out,
  format: 'cjs',
  external: ['electron'],
  packages: 'external',
  minify: true,
  define: { __MOD_KEY__: JSON.stringify(modKey), __BETA_HASH__: JSON.stringify(betaHash) },
});

// Test automatique d'installation (non inclus dans le launcher).
await build({
  ...common,
  entryPoints: { smoke: 'src/smoke.ts' },
  outdir: out,
  format: 'cjs',
  packages: 'external',
  define: { __MOD_KEY__: JSON.stringify(modKey) },
});

await build({
  ...common,
  platform: 'browser',
  target: 'chrome130',
  entryPoints: { app: 'src/renderer/app.ts', 'app.css': 'src/renderer/app.css' },
  outdir: path.join(out, 'renderer'),
  loader: { '.woff2': 'file', '.woff': 'file' },
  assetNames: 'polices/[name]-[hash]',
  minify: true,
});
// esbuild nomme la feuille « app.css.css » : on la renomme.
fs.renameSync(path.join(out, 'renderer', 'app.css.css'), path.join(out, 'renderer', 'app.css'));

for (const f of ['index.html', 'logo-transparent.png', 'banniere-transparente.png']) {
  fs.copyFileSync(path.join(root, 'src/renderer', f), path.join(out, 'renderer', f));
}
console.log('Build terminé → dist/');
