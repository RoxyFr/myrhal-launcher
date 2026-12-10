import { CONFIG } from './config';

/**
 * Fermeture du launcher pilotée par le site : Pages CMS › Réglages ›
 * « Téléchargement autorisé » (src/data/cms/site.json → launcher.enabled).
 * Décoché = le launcher ne peut plus être installé, et ceux déjà installés
 * refusent de s'ouvrir (« temporairement fermé »).
 *
 * En cas de doute (pas d'Internet, site injoignable, fichier illisible), le
 * launcher reste ouvert : seule une fermeture explicite le bloque.
 */
export interface LauncherAccess {
  open: boolean;
}

export async function checkLauncherAccess(timeoutMs = 6000): Promise<LauncherAccess> {
  try {
    const res = await fetch(`${CONFIG.siteSettingsUrl}?t=${Date.now()}`, {
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
    if (!res.ok) return { open: true };
    const site = (await res.json()) as { launcher?: { enabled?: unknown } };
    return { open: site.launcher?.enabled !== false };
  } catch {
    return { open: true };
  }
}

export const CLOSED_TITLE = 'Launcher temporairement fermé';
export const CLOSED_MESSAGE =
  'Le launcher MYRHAL est temporairement fermé.\nSuis le Discord pour savoir quand il revient.';
