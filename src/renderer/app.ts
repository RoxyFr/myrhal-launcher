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
  | { state: 'available'; version: string; current: string; notes: string; manual?: boolean; required?: boolean }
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
      manualUpdate = !!u.manual;
      $('maj-faire').textContent = manualUpdate ? 'Télécharger la nouvelle version' : 'Faire la mise à jour';
      $('maj-explication').textContent =
        (u.required ? 'Cette mise à jour est obligatoire pour jouer. ' : '') +
        (manualUpdate
          ? 'Télécharge le nouveau fichier .dmg, puis glisse MYRHAL Launcher dans Applications pour remplacer l’ancienne version.'
          : "La nouvelle version remplace l'ancienne, puis le launcher redémarre tout seul.");
      $('maj-titre').textContent = u.required ? 'Mise à jour obligatoire' : 'Mise à jour disponible';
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

  // Réglages : onglets
  document.querySelectorAll<HTMLButtonElement>('.onglet').forEach((b) =>
    b.addEventListener('click', () => {
      document.querySelectorAll<HTMLButtonElement>('.onglet').forEach((o) => o.classList.toggle('actif', o === b));
      document
        .querySelectorAll<HTMLElement>('.panneau')
        .forEach((p) => (p.hidden = p.dataset.panneau !== b.dataset.onglet));
      if (b.dataset.onglet === 'java') showMemoryInfo();
      if (b.dataset.onglet === 'mods') loadModsTab();
    }),
  );
  let settings = init.settings;
  const save = async (patch: Record<string, unknown>) => {
    settings = await api.saveSettings(patch);
    return settings;
  };

  // Minecraft
  const resL = $<HTMLInputElement>('res-l');
  const resH = $<HTMLInputElement>('res-h');
  resL.value = String(settings.width);
  resH.value = String(settings.height);
  const saveRes = async () => {
    const s = await save({ width: +resL.value, height: +resH.value });
    resL.value = String(s.width);
    resH.value = String(s.height);
  };
  resL.addEventListener('change', saveRes);
  resH.addEventListener('change', saveRes);
  const toggles: [string, string][] = [
    ['opt-plein-ecran', 'fullscreen'],
    ['opt-connexion', 'autoConnect'],
    ['opt-detacher', 'detach'],
  ];
  for (const [id, key] of toggles) {
    const box = $<HTMLInputElement>(id);
    box.checked = settings[key];
    box.addEventListener('change', () => save({ [key]: box.checked }));
  }

  // Java : mémoire
  const ram = $<HTMLInputElement>('ram');
  const ramMin = $<HTMLInputElement>('ram-min');
  ram.max = ramMin.max = String(init.memoryLimitMb);
  const toGo = (mb: number) => String(Math.round((mb / 1024) * 10) / 10);
  const paintRam = () => {
    $<HTMLInputElement>('ram-val').value = toGo(+ram.value);
    $<HTMLInputElement>('ram-min-val').value = toGo(+ramMin.value);
    paintRange(ram);
    paintRange(ramMin);
    const al = $('ram-alerte');
    al.hidden = +ram.value <= init.memorySafeMb;
    al.textContent = `Au-delà de ${formatRam(init.memorySafeMb)}, ton ordinateur risque de manquer de mémoire et de ralentir.`;
  };
  const showRam = (s: { maxMemoryMb: number; minMemoryMb: number }) => {
    ram.value = String(s.maxMemoryMb);
    ramMin.value = String(s.minMemoryMb);
    paintRam();
  };
  const saveRam = async () => showRam(await save({ maxMemoryMb: +ram.value, minMemoryMb: +ramMin.value }));
  showRam(settings);
  ram.addEventListener('input', () => {
    if (+ramMin.value > +ram.value) ramMin.value = ram.value;
    paintRam();
  });
  ramMin.addEventListener('input', () => {
    if (+ramMin.value > +ram.value) ram.value = ramMin.value;
    paintRam();
  });
  ram.addEventListener('change', saveRam);
  ramMin.addEventListener('change', saveRam);
  for (const [field, range] of [
    ['ram-val', ram],
    ['ram-min-val', ramMin],
  ] as const) {
    $<HTMLInputElement>(field).addEventListener('change', (e) => {
      const go = parseFloat((e.target as HTMLInputElement).value.replace(',', '.'));
      if (Number.isFinite(go)) range.value = String(Math.round((go * 1024) / 512) * 512);
      range.dispatchEvent(new Event('input'));
      saveRam();
    });
  }
  document.querySelectorAll<HTMLButtonElement>('.btn-pas').forEach((b) =>
    b.addEventListener('click', () => {
      const range = $<HTMLInputElement>(b.dataset.ram!);
      range.value = String(+range.value + +b.dataset.delta!);
      range.dispatchEvent(new Event('input'));
      saveRam();
    }),
  );
  async function showMemoryInfo() {
    const m: { totalMb: number; availableMb: number } = await api.memoryInfo();
    $('ram-total').textContent = formatRam(m.totalMb);
    $('ram-dispo').textContent = formatRam(m.availableMb);
  }

  // Mods optionnels et shader
  async function loadModsTab() {
    const list = $('mods-optionnels');
    const info = await api.packInfo().catch(() => null);
    const mods: { path: string; name: string; version: string }[] = info?.optionalMods ?? [];
    list.replaceChildren();
    if (!info) {
      list.innerHTML = '<p class="discret mod">Liste indisponible : vérifie ta connexion.</p>';
    } else if (!mods.length) {
      list.innerHTML = '<p class="discret mod">Aucun mod optionnel pour le moment.</p>';
    }
    for (const m of mods) {
      const row = document.createElement('label');
      row.className = 'mod';
      row.innerHTML =
        '<span class="mod-point" aria-hidden="true"></span><span class="mod-nom"><span class="libelle"></span><span class="mod-version"></span></span><input type="checkbox" class="interrupteur" />';
      row.querySelector('.libelle')!.textContent = m.name;
      row.querySelector('.mod-version')!.textContent = m.version ? `v${m.version}` : '';
      const box = row.querySelector('input')!;
      box.checked = !settings.disabledMods.includes(m.path);
      box.setAttribute('aria-label', m.name);
      row.classList.toggle('actif', box.checked);
      box.addEventListener('change', async () => {
        row.classList.toggle('actif', box.checked);
        const off = new Set<string>(settings.disabledMods);
        if (box.checked) off.delete(m.path);
        else off.add(m.path);
        await save({ disabledMods: [...off] });
        toast(`${m.name} sera ${box.checked ? 'activé' : 'désactivé'} au prochain lancement.`);
      });
      list.append(row);
    }
    await fillShaders();
  }
  const shaderSelect = $<HTMLSelectElement>('shader');
  async function fillShaders(select?: string) {
    const names: string[] = await api.shaders();
    const current = select ?? settings.shader;
    shaderSelect.replaceChildren(new Option('Aucun (désactivé)', ''), ...names.map((n) => new Option(n.replace(/\.zip$/i, ''), n)));
    shaderSelect.value = names.includes(current) ? current : '';
  }
  shaderSelect.addEventListener('change', () => save({ shader: shaderSelect.value }));
  $('btn-shader-ajout').addEventListener('click', async () => {
    try {
      const name: string | null = await api.addShader();
      if (!name) return;
      await save({ shader: name });
      await fillShaders(name);
      toast(`Shader ajouté : ${name}`);
    } catch (e) {
      toast(message(e));
    }
  });
  $('btn-reparer').addEventListener('click', async () => {
    const b = $<HTMLButtonElement>('btn-reparer');
    b.disabled = true;
    running = true;
    refresh();
    try {
      await api.repair();
      toast('Fichiers vérifiés : tout est en ordre.');
    } catch (e) {
      setStatus(message(e), true);
    } finally {
      running = false;
      b.disabled = false;
      setProgress();
      refresh();
    }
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

  // Accès bêta : mot de passe demandé (au démarrage ou au clic sur Jouer).
  const showBeta = () => {
    $('beta').hidden = false;
    ($('beta-mdp') as HTMLInputElement).focus();
  };
  api.on('beta-required', showBeta);
  $('beta-quitter').addEventListener('click', () => api.close());
  $('beta-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const field = $('beta-mdp') as HTMLInputElement;
    const ok$ = $('beta-valider') as HTMLButtonElement;
    if (!field.value) return field.focus();
    ok$.disabled = true;
    $('beta-erreur').hidden = true;
    const ok = await api.betaUnlock(field.value).catch(() => false);
    ok$.disabled = false;
    if (ok) {
      field.value = '';
      $('beta').hidden = true;
      return;
    }
    $('beta-erreur').hidden = false;
    field.select();
  });
  api.access().then((a) => {
    if (a.betaRequired) showBeta();
    // État du serveur, réglé sur le site ; masqué s'il n'est pas connu.
    if (!a.serverStatus) return;
    $('serveur-texte').textContent = {
      development: 'Serveur en développement',
      beta: 'Serveur en bêta fermée',
      open: 'Serveur ouvert',
      maintenance: 'Serveur en maintenance',
    }[a.serverStatus];
    $('puce-serveur').classList.toggle('puce-ouvert', a.serverStatus === 'open');
    $('puce-serveur').hidden = false;
  }).catch(() => {});

  // Mod protégé supprimé : le jeu ne se lance qu'une fois le message lu.
  api.on('protected-removed', (mods: string[]) => {
    $('protege-mods').textContent = mods.join(', ');
    $('protege').hidden = false;
    $('protege-ok').focus();
  });
  $('protege-ok').addEventListener('click', () => {
    $('protege').hidden = true;
    api.protectedWarningRead();
  });
  $('protege-conditions').addEventListener('click', () => api.openLink('conditions'));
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
