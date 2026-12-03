import type { MyrhalApi } from '../main/preload';

declare global {
  interface Window {
    myrhal: MyrhalApi;
  }
}

const api = window.myrhal;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

let connected = false;
let running = false;
let accountName = '';

/* ---------- Utilitaires ---------- */

function message(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  return raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

let toastTimer: number | undefined;
function toast(text: string) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), 7000);
}

function setStatus(text: string, error = false) {
  const s = $('statut');
  s.textContent = text;
  s.classList.toggle('erreur', error);
  $('btn-logs-erreur').hidden = !error && !/arrêté/.test(text);
}

function setProgress(done?: number, total?: number, indeterminate = false) {
  const bar = $('barre');
  bar.classList.toggle('indetermine', indeterminate);
  const pct = total ? Math.round(((done ?? 0) / total) * 100) : 0;
  bar.style.width = `${pct}%`;
  $('pourcent').textContent = total ? `${pct} %` : '';
}

function refresh() {
  $('deconnecte').hidden = connected;
  $('connecte').hidden = !connected;
  $<HTMLButtonElement>('btn-jouer').disabled = !connected || running;
  $<HTMLButtonElement>('btn-login').disabled = running;
  $('btn-logout').hidden = !connected || running;
  $('compte-detail').textContent = connected
    ? `Connecté en tant que ${accountName} (compte Microsoft).`
    : 'Aucun compte connecté.';
}

function setAccount(acc: { name: string } | null) {
  connected = !!acc;
  accountName = acc?.name ?? '';
  if (acc) {
    $('pseudo').textContent = acc.name;
    $('initiale').textContent = acc.name.charAt(0).toUpperCase();
    showHead(null);
    api.skin().then(showHead).catch(() => undefined);
  }
  refresh();
}

/** Affiche la tête du skin (visage + couche du chapeau), sinon l'initiale. */
function showHead(skin: string | null) {
  const canvas = $<HTMLCanvasElement>('tete');
  canvas.hidden = true;
  $('initiale').hidden = false;
  if (!skin) return;
  const img = new Image();
  img.onload = () => {
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 64, 64);
    ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 64, 64);
    ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 64, 64);
    canvas.hidden = false;
    $('initiale').hidden = true;
  };
  img.src = skin;
}

/* ---------- Navigation ---------- */

function showView(name: string) {
  document.querySelectorAll<HTMLElement>('.vue').forEach((v) => (v.hidden = v.id !== `vue-${name}`));
  document
    .querySelectorAll<HTMLButtonElement>('.nav-item[data-vue]')
    .forEach((b) => b.classList.toggle('actif', b.dataset.vue === name));
}

/* ---------- Actualités ---------- */

function formatDate(d: string) {
  const date = new Date(d);
  return isNaN(+date) ? '' : date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

async function loadNews() {
  const list = $('actus');
  const items: { title: string; link: string; summary: string; date: string }[] = await api.news();
  list.replaceChildren();
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'carte-actu';
    empty.innerHTML = '<span class="actu-titre"></span><span class="actu-resume"></span>';
    empty.querySelector('.actu-titre')!.textContent = 'Actualités indisponibles';
    empty.querySelector('.actu-resume')!.textContent = 'Vérifie ta connexion, ou retrouve les nouvelles sur le site et le Discord.';
    list.append(empty);
    return;
  }
  for (const n of items) {
    const card = document.createElement('button');
    card.className = 'carte-actu';
    const date = document.createElement('span');
    date.className = 'actu-date';
    date.textContent = formatDate(n.date);
    const title = document.createElement('span');
    title.className = 'actu-titre';
    title.textContent = n.title;
    const sum = document.createElement('span');
    sum.className = 'actu-resume';
    sum.textContent = n.summary;
    card.append(date, title, sum);
    card.addEventListener('click', () => api.openNews(n.link));
    list.append(card);
  }
}

/* ---------- Réglages ---------- */

function formatRam(mb: number) {
  return `${(mb / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Go`;
}

function paintRange(input: HTMLInputElement) {
  const p = ((+input.value - +input.min) / (+input.max - +input.min)) * 100;
  input.style.setProperty('--p', `${p}%`);
}

/* ---------- Mise à jour ---------- */

type UpdateState =
  | { state: 'none' | 'checking' | 'installing' }
  | { state: 'available'; version: string; current: string; notes: string; manual?: boolean }
  | { state: 'downloading'; percent: number }
  | { state: 'error'; message: string };

let manualCheck = false;
/** macOS : pas de mise à jour automatique, on renvoie vers la page Téléchargement. */
let manualUpdate = false;

function onUpdate(u: UpdateState) {
  const modal = $('maj');
  const etat = $('maj-etat-texte');
  switch (u.state) {
    case 'checking':
      etat.textContent = 'Recherche de mise à jour…';
      break;
    case 'none':
      etat.textContent = 'Le launcher est à jour.';
      if (manualCheck) toast('Le launcher est déjà à jour.');
      manualCheck = false;
      break;
    case 'available':
      $('maj-actuelle').textContent = `v${u.current}`;
      $('maj-nouvelle').textContent = `v${u.version}`;
      $('maj-notes').textContent = u.notes;
      $('maj-notes').hidden = !u.notes;
      $('maj-progression').hidden = true;
      $('maj-actions').hidden = false;
      $('maj-titre').textContent = 'Mise à jour disponible';
      manualUpdate = !!u.manual;
      $('maj-faire').textContent = manualUpdate ? 'Télécharger la nouvelle version' : 'Faire la mise à jour';
      $('maj-explication').textContent = manualUpdate
        ? 'Télécharge le nouveau fichier .dmg, puis glisse MYRHAL Launcher dans Applications pour remplacer l’ancienne version.'
        : "La nouvelle version remplace l'ancienne, puis le launcher redémarre tout seul.";
      etat.textContent = `Version ${u.version} disponible.`;
      modal.hidden = false;
      break;
    case 'downloading':
      $('maj-actions').hidden = true;
      $('maj-progression').hidden = false;
      $('maj-titre').textContent = 'Téléchargement de la mise à jour';
      $('maj-barre').style.width = `${u.percent}%`;
      $('maj-pourcent').textContent = `${u.percent} %`;
      break;
    case 'installing':
      $('maj-titre').textContent = 'Installation…';
      $('maj-barre').style.width = '100%';
      $('maj-pourcent').textContent = '100 %';
      $('maj-explication').textContent = 'Le launcher va redémarrer dans un instant.';
      break;
    case 'error':
      if (!modal.hidden || manualCheck) toast(`Mise à jour impossible : ${u.state === 'error' ? u.message : ''}`);
      modal.hidden = true;
      etat.textContent = 'La dernière recherche de mise à jour a échoué.';
      manualCheck = false;
      break;
  }
}

/* ---------- Braises animées ---------- */

function embers() {
  const canvas = $<HTMLCanvasElement>('braises');
  const ctx = canvas.getContext('2d')!;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  type P = { x: number; y: number; r: number; vy: number; vx: number; a: number; life: number };
  let ps: P[] = [];
  const resize = () => {
    canvas.width = innerWidth * devicePixelRatio;
    canvas.height = innerHeight * devicePixelRatio;
  };
  resize();
  addEventListener('resize', resize);
  const spawn = (): P => ({
    x: Math.random() * canvas.width,
    y: canvas.height + Math.random() * 40,
    r: (Math.random() * 1.6 + 0.6) * devicePixelRatio,
    vy: (Math.random() * 0.35 + 0.15) * devicePixelRatio,
    vx: (Math.random() - 0.5) * 0.15 * devicePixelRatio,
    a: Math.random() * 0.5 + 0.25,
    life: 0,
  });
  ps = Array.from({ length: 38 }, () => ({ ...spawn(), y: Math.random() * canvas.height }));
  const tick = () => {
    if (!running) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of ps) {
        p.life += 0.01;
        p.y -= p.vy;
        p.x += p.vx + Math.sin(p.life * 2) * 0.12;
        if (p.y < -10) Object.assign(p, spawn());
        const fade = Math.min(1, p.y / (canvas.height * 0.6));
        ctx.beginPath();
        ctx.fillStyle = `rgba(233, 199, 123, ${p.a * fade})`;
        ctx.shadowColor = 'rgba(233, 180, 90, 0.9)';
        ctx.shadowBlur = 8 * devicePixelRatio;
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    requestAnimationFrame(tick);
  };
  tick();
}

/* ---------- Démarrage ---------- */

async function main() {
  embers();
  const init = await api.init();
  $('version-launcher').textContent = `v${init.version}`;
  $('version-reglages').textContent = init.version;
  setAccount(init.account);
  if (init.notice) setStatus(init.notice, true);

  // Fenêtre
  $('fen-min').addEventListener('click', () => api.minimize());
  $('fen-max').addEventListener('click', () => api.maximize());
  $('fen-fermer').addEventListener('click', () => api.close());

  // Navigation
  document.querySelectorAll<HTMLButtonElement>('.nav-item[data-vue]').forEach((b) =>
    b.addEventListener('click', () => showView(b.dataset.vue!)),
  );
  document.querySelectorAll<HTMLButtonElement>('[data-link]').forEach((b) =>
    b.addEventListener('click', () => api.openLink(b.dataset.link!)),
  );

  // Mémoire
  const ram = $<HTMLInputElement>('ram');
  ram.max = String(init.memoryLimitMb);
  ram.value = String(init.settings.maxMemoryMb);
  $('ram-val').textContent = formatRam(init.settings.maxMemoryMb);
  paintRange(ram);
  const ramWarning = () => {
    const al = $('ram-alerte');
    al.hidden = +ram.value <= init.memorySafeMb;
    al.textContent = `Au-delà de ${formatRam(init.memorySafeMb)}, ton ordinateur risque de manquer de mémoire et de ralentir.`;
  };
  ramWarning();
  ram.addEventListener('input', () => {
    $('ram-val').textContent = formatRam(+ram.value);
    paintRange(ram);
    ramWarning();
  });
  ram.addEventListener('change', async () => {
    const s = await api.saveSettings({ maxMemoryMb: +ram.value });
    ram.value = String(s.maxMemoryMb);
    $('ram-val').textContent = formatRam(s.maxMemoryMb);
    paintRange(ram);
  });

  // Compte
  $('btn-login').addEventListener('click', async () => {
    $<HTMLButtonElement>('btn-login').disabled = true;
    setStatus('Connexion à Microsoft…');
    setProgress(0, 0, true);
    try {
      setAccount(await api.login());
      setStatus('Prêt à jouer');
    } catch (e) {
      setStatus('Prêt à jouer');
      toast(`Connexion impossible : ${message(e)}`);
    }
    setProgress();
    refresh();
  });
  $('btn-logout').addEventListener('click', async () => {
    await api.logout();
    setAccount(null);
  });
  $('btn-dossier').addEventListener('click', () => api.openGameDir());
  $('btn-logs').addEventListener('click', () => api.openLogs());
  $('btn-logs-erreur').addEventListener('click', () => api.openLogs());

  // Jouer
  $('btn-jouer').addEventListener('click', async () => {
    running = true;
    refresh();
    setProgress(0, 0, true);
    try {
      await api.play();
    } catch (e) {
      running = false;
      setProgress();
      setStatus(message(e), true);
      refresh();
    }
  });
  api.on('status', ({ text, done, total }) => {
    setStatus(text);
    setProgress(done, total, !total);
  });
  api.on('game', (state) => {
    running = state === 'started';
    setProgress();
    if (running) setStatus('En jeu — bon voyage en Myrhal !');
    refresh();
  });

  // Mises à jour
  api.on('update', onUpdate);
  $('maj-faire').addEventListener('click', async () => {
    if (manualUpdate) {
      await api.downloadUpdate();
      $('maj').hidden = true;
      return;
    }
    onUpdate({ state: 'downloading', percent: 0 });
    try {
      await api.downloadUpdate();
    } catch (e) {
      onUpdate({ state: 'error', message: message(e) });
    }
  });
  $('maj-plus-tard').addEventListener('click', () => ($('maj').hidden = true));
  const supported = await api.updateSupported();
  $<HTMLButtonElement>('btn-verifier').disabled = !supported;
  if (!supported) $('maj-etat-texte').textContent = 'Mises à jour automatiques disponibles uniquement dans la version installée.';
  $('btn-verifier').addEventListener('click', () => {
    manualCheck = true;
    api.checkUpdate();
  });
  api.checkUpdate();

  // Infos du modpack et actualités (en arrière-plan)
  api.packInfo().then((p) => {
    if (!p) return;
    $('jouer-sous').textContent = `Minecraft ${p.minecraft} · Fabric · ${p.mods} mods`;
    const puce = $('puce-version');
    puce.textContent = `Modpack ${p.modpack}`;
    puce.hidden = false;
  });
  loadNews().catch(() => undefined);
}

main().catch((e) => setStatus(message(e), true));
