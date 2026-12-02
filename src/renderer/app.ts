import type { MyrhalApi } from '../main/preload';

declare global {
  interface Window {
    myrhal: MyrhalApi;
  }
}

const api = window.myrhal;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const els = {
  deconnecte: $('deconnecte'),
  connecte: $('connecte'),
  pseudo: $('pseudo'),
  initiale: $('initiale'),
  login: $<HTMLButtonElement>('btn-login'),
  logout: $<HTMLButtonElement>('btn-logout'),
  ram: $<HTMLInputElement>('ram'),
  ramVal: $('ram-val'),
  dossier: $<HTMLButtonElement>('btn-dossier'),
  jouer: $<HTMLButtonElement>('btn-jouer'),
  barre: $('barre'),
  statut: $('statut'),
  version: $('version'),
  maj: $('maj'),
  btnMaj: $<HTMLButtonElement>('btn-maj'),
};

let connected = false;
let running = false;

function setStatus(text: string, error = false) {
  els.statut.textContent = text;
  els.statut.classList.toggle('erreur', error);
}

function setProgress(done?: number, total?: number) {
  els.barre.style.width = total ? `${Math.round(((done ?? 0) / total) * 100)}%` : '0';
}

function refresh() {
  els.deconnecte.hidden = connected;
  els.connecte.hidden = !connected;
  els.jouer.disabled = !connected || running;
  els.login.disabled = running;
}

function setAccount(acc: { name: string } | null) {
  connected = !!acc;
  if (acc) {
    els.pseudo.textContent = acc.name;
    els.initiale.textContent = acc.name.charAt(0).toUpperCase();
  }
  refresh();
}

function formatRam(mb: number) {
  return `${(mb / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Go`;
}

function message(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  return raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

async function main() {
  const init = await api.init();
  els.version.textContent = init.version;
  setAccount(init.account);

  els.ram.max = String(init.memoryLimitMb);
  els.ram.value = String(init.settings.maxMemoryMb);
  els.ramVal.textContent = formatRam(init.settings.maxMemoryMb);
  els.ram.addEventListener('input', () => (els.ramVal.textContent = formatRam(+els.ram.value)));
  els.ram.addEventListener('change', async () => {
    const s = await api.saveSettings({ maxMemoryMb: +els.ram.value });
    els.ram.value = String(s.maxMemoryMb);
    els.ramVal.textContent = formatRam(s.maxMemoryMb);
  });

  els.login.addEventListener('click', async () => {
    els.login.disabled = true;
    setStatus('Connexion à Microsoft…');
    try {
      setAccount(await api.login());
      setStatus('Prêt');
    } catch (e) {
      setStatus(`Connexion impossible : ${message(e)}`, true);
    }
    refresh();
  });
  els.logout.addEventListener('click', async () => {
    await api.logout();
    setAccount(null);
  });

  els.jouer.addEventListener('click', async () => {
    running = true;
    refresh();
    try {
      await api.play();
    } catch (e) {
      running = false;
      setProgress();
      setStatus(message(e), true);
      refresh();
    }
  });

  els.dossier.addEventListener('click', () => api.openGameDir());
  document.querySelectorAll<HTMLButtonElement>('[data-link]').forEach((b) =>
    b.addEventListener('click', () => api.openLink(b.dataset.link!)),
  );
  els.btnMaj.addEventListener('click', () => api.installUpdate());

  api.on('status', ({ text, done, total }) => {
    setStatus(text + (total ? ` ${done}/${total}` : ''));
    setProgress(done, total);
  });
  api.on('game', (state) => {
    running = state === 'started';
    if (!running) setProgress();
    refresh();
  });
  api.on('update', () => (els.maj.hidden = false));
}

main().catch((e) => setStatus(message(e), true));
