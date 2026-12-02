import fs from 'node:fs/promises';
import path from 'node:path';
import { dataDir } from './paths';

const UA = { 'User-Agent': 'MYRHAL-Launcher' };

/**
 * Skin du joueur (PNG en data URL), lu depuis les serveurs de Mojang.
 * Le dernier skin connu est gardé en cache pour fonctionner hors ligne.
 */
export async function fetchSkin(uuid: string): Promise<string | null> {
  const id = uuid.replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/i.test(id)) return null;
  const cache = path.join(dataDir(), 'skins', `${id}.png`);
  try {
    const res = await fetch(`https://sessionserver.mojang.com/session/minecraft/profile/${id}`, { headers: UA });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const profile = (await res.json()) as { properties?: { name: string; value: string }[] };
    const tex = profile.properties?.find((p) => p.name === 'textures');
    if (!tex) throw new Error('pas de textures');
    const decoded = JSON.parse(Buffer.from(tex.value, 'base64').toString('utf8'));
    const url: string | undefined = decoded?.textures?.SKIN?.url;
    if (!url || !/^https?:\/\/textures\.minecraft\.net\//.test(url)) throw new Error('pas de skin');
    const img = await fetch(url.replace(/^http:/, 'https:'), { headers: UA });
    if (!img.ok) throw new Error(`HTTP ${img.status}`);
    const png = Buffer.from(await img.arrayBuffer());
    await fs.mkdir(path.dirname(cache), { recursive: true });
    await fs.writeFile(cache, png);
    return `data:image/png;base64,${png.toString('base64')}`;
  } catch {
    try {
      return `data:image/png;base64,${(await fs.readFile(cache)).toString('base64')}`;
    } catch {
      return null;
    }
  }
}
