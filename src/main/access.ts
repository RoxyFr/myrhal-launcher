import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config';
import { dataDir } from './paths';

/** Empreinte scrypt du mot de passe bêta, injectée à la compilation (jamais dans le dépôt). */
declare const __BETA_HASH__: string;

/**
 * Accès au launcher piloté par le site : Pages CMS › Réglages › « Accès au launcher »
 * (src/data/cms/site.json → launcher.mode) :
 *  - 'open'   : launcher libre ;
 *  - 'beta'   : mot de passe bêta demandé (une fois par ordinateur) ;
 *  - 'closed' : le launcher affiche « temporairement fermé » et se ferme.
 *
 * En cas de doute (pas d'Internet, site injoignable, fichier illisible), le
 * launcher reste ouvert : seul un réglage explicite le restreint.
 */
export type AccessMode = 'open' | 'beta' | 'closed';

/** État du serveur réglé sur le site (site.json → status) ; null tant qu'il n'est pas connu. */
export type ServerStatus = 'development' | 'beta' | 'open' | 'maintenance';
const STATUSES: unknown[] = ['development', 'beta', 'open', 'maintenance'];
let serverStatus: ServerStatus | null = null;
export const getServerStatus = () => serverStatus;

export async function checkLauncherAccess(timeoutMs = 6000): Promise<AccessMode> {
  try {
    const res = await fetch(`${CONFIG.siteSettingsUrl}?t=${Date.now()}`, {
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
    if (!res.ok) return 'open';
    const site = (await res.json()) as { status?: unknown; launcher?: { mode?: unknown; enabled?: unknown } };
    if (STATUSES.includes(site.status)) serverStatus = site.status as ServerStatus;
    const l = site.launcher;
    if (l?.mode === 'open' || l?.mode === 'beta' || l?.mode === 'closed') return l.mode;
    return l?.enabled === false ? 'closed' : 'open';
  } catch {
    return 'open';
  }
}

export const CLOSED_TITLE = 'Launcher temporairement fermé';
export const CLOSED_MESSAGE =
  'Le launcher MYRHAL est temporairement fermé.\nSuis le Discord pour savoir quand il revient.';

const betaFile = () => path.join(dataDir(), 'beta-access');
/** Jeton local lié à l'empreinte : changer le mot de passe redemande l'accès à tout le monde. */
const betaToken = () => crypto.createHash('sha256').update(`myrhal-beta|${__BETA_HASH__}`).digest('hex');

/** Le mot de passe bêta a déjà été validé sur cet ordinateur. */
export function betaUnlocked(): boolean {
  if (!__BETA_HASH__) return false;
  try {
    return fs.readFileSync(betaFile(), 'utf8').trim() === betaToken();
  } catch {
    return false;
  }
}

/** Vérifie le mot de passe bêta ; s'il est bon, l'accès est retenu sur cet ordinateur. */
export async function unlockBeta(password: string): Promise<boolean> {
  const started = Date.now();
  let ok = false;
  const [algo, n, salt, hash] = (__BETA_HASH__ || '').split(':');
  if (algo === 'scrypt' && typeof password === 'string' && password.length > 0 && password.length < 200) {
    const expected = Buffer.from(hash, 'base64');
    const got = await new Promise<Buffer>((resolve, reject) =>
      crypto.scrypt(password.normalize('NFC'), Buffer.from(salt, 'base64'), expected.length,
        { N: Number(n), r: 8, p: 1, maxmem: 256 * 1024 * 1024 },
        (err, key) => (err ? reject(err) : resolve(key))),
    ).catch(() => Buffer.alloc(0));
    ok = got.length === expected.length && crypto.timingSafeEqual(got, expected);
  }
  // Ralentit les essais à la chaîne.
  const wait = 1200 - (Date.now() - started);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  if (ok) {
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.writeFileSync(betaFile(), betaToken());
  }
  return ok;
}
