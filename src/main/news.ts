import { CONFIG } from './config';

export interface NewsItem {
  title: string;
  link: string;
  summary: string;
  date: string;
}

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();

const tag = (xml: string, name: string) => decode(xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] ?? '');

/** Dernières actualités du site officiel (flux RSS). */
export async function fetchNews(limit = 3): Promise<NewsItem[]> {
  const res = await fetch(CONFIG.newsUrl, { headers: { 'User-Agent': 'MYRHAL-Launcher' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, limit).map(([, item]) => ({
    title: tag(item, 'title'),
    link: tag(item, 'link'),
    summary: tag(item, 'description'),
    date: tag(item, 'pubDate'),
  }));
}
