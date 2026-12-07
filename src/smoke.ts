/**
 * Test automatique (CI) : installe Minecraft, Fabric, Java et le modpack
 * dans un dossier temporaire, puis vérifie la commande de lancement.
 * Usage : SMOKE_DIR=<dossier> node dist/smoke.js
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONFIG } from './main/config';
import { buildCommand } from './main/launch';
import { installGame, type Step } from './main/minecraft';
import { cleanProtectedRuns, fetchManifest, syncModpack, unlockProtected } from './main/modpack';

async function main() {
  const root = process.env.SMOKE_DIR || path.join(os.tmpdir(), 'myrhal-smoke');
  fs.mkdirSync(root, { recursive: true });
  console.log(`Dossier de test : ${root}`);

  const manifest = await fetchManifest(CONFIG.manifestUrl);
  console.log(`Modpack ${manifest.modpackVersion} : Minecraft ${manifest.minecraft}, Fabric ${manifest.fabricLoader}`);

  const step: Step = (label) => {
    let last = -1;
    return (done, total) => {
      const pct = total ? Math.floor((done / total) * 4) : 4;
      if (pct !== last) console.log(`  ${label} : ${done}/${total}`);
      last = pct;
    };
  };
  const game = await installGame(root, manifest.minecraft, manifest.fabricLoader, step);
  await syncModpack(root, manifest, step('Modpack'));

  for (const f of manifest.files) {
    if (f.encrypted) {
      // Mod protégé : jamais en clair dans mods, seulement déchiffré au lancement.
      if (fs.existsSync(path.join(root, f.path))) throw new Error(`Mod protégé écrit en clair : ${f.path}`);
    } else if (!fs.existsSync(path.join(root, f.path))) throw new Error(`Fichier manquant : ${f.path}`);
  }
  const state = path.join(root, '.smoke-state');
  const unlocked = await unlockProtected(root, state, manifest);
  for (const jar of unlocked?.jars ?? []) if (!fs.existsSync(jar)) throw new Error('Mod protégé non déchiffré');
  await cleanProtectedRuns(state);
  if (unlocked && fs.existsSync(unlocked.dir)) throw new Error('Dossier temporaire non supprimé');
  console.log(`Mods protégés OK (${unlocked?.jars.length ?? 0} déchiffré(s) puis supprimé(s))`);

  const args = buildCommand({
    root,
    versionId: game.versionId,
    javaPath: game.javaPath,
    name: 'SmokeTest',
    uuid: '00000000000000000000000000000000',
    accessToken: '0',
    userType: 'legacy',
    maxMemoryMb: 2048,
  });
  const cp = args[args.indexOf('-cp') + 1];
  if (!cp) throw new Error('Classpath absent de la commande de lancement');
  const missing = cp.split(path.delimiter).filter((p) => !fs.existsSync(p));
  if (missing.length) throw new Error(`Classpath incomplet :\n${missing.join('\n')}`);
  console.log(`Classpath OK (${cp.split(path.delimiter).length} entrées), classe principale : ${args.find((a) => a.includes('KnotClient'))}`);

  // javaw.exe n'écrit rien sur la console : on teste java.exe à côté.
  const javaCli = game.javaPath.replace(/javaw\.exe$/, 'java.exe');
  const r = spawnSync(javaCli, ['-version'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`Java ne démarre pas : ${r.stderr || r.error}`);
  console.log(`Java OK : ${(r.stderr || r.stdout).split('\n')[0]}`);
  console.log('SMOKE TEST RÉUSSI');
}

main().catch((e) => {
  console.error('SMOKE TEST ÉCHOUÉ :', e);
  process.exit(1);
});
