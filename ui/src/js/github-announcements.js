// Gestion des annonces sans bot : le dashboard passe par le Worker Cloudflare,
// qui modifie bot/announcements.json dans le repo au nom d'une GitHub App
// (un commit par modification, utilisé par GitHub Actions dès l'envoi suivant).
//
// Aucun jeton GitHub dans le navigateur : seul le mot de passe admin du Worker
// (secret ADMIN_PASSWORD) est saisi une fois et gardé ici (localStorage). Il
// n'expire pas ; il ne faut le ressaisir que s'il change côté Worker.
const WORKER_URL = import.meta.env.VITE_WORKER_URL ?? 'http://localhost:8787';
const PASSWORD_KEY = 'stream-command-admin-password';

// Ancien jeton GitHub (avant le passage par le Worker) : inutile, on l'efface.
try {
  localStorage.removeItem('stream-command-github-token');
} catch {
  // stockage indisponible
}

export function getAdminPassword() {
  try {
    return localStorage.getItem(PASSWORD_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setAdminPassword(password) {
  try {
    if (password) localStorage.setItem(PASSWORD_KEY, password);
    else localStorage.removeItem(PASSWORD_KEY);
  } catch {
    // stockage indisponible (navigation privée...) : le mot de passe ne sera pas mémorisé
  }
}

async function worker(path = '', { password = getAdminPassword(), ...init } = {}) {
  let res;
  try {
    res = await fetch(`${WORKER_URL}/api/announcements${path}`, {
      cache: 'no-store',
      ...init,
      headers: {
        Authorization: `Bearer ${password}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch {
    throw new Error(`Worker injoignable (${WORKER_URL}).`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error ?? `Le Worker a répondu ${res.status}`);
    error.status = res.status;
    throw error;
  }
  return data;
}

// Vérifie le mot de passe avant de l'enregistrer.
export async function verifyAdminPassword(password) {
  await worker('', { password });
}

export function listGithubAnnouncements() {
  return worker();
}

export function addGithubAnnouncement(text) {
  return worker('', { method: 'POST', body: JSON.stringify({ text }) });
}

export function updateGithubAnnouncement(id, text) {
  return worker(`/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ text }) });
}

export function removeGithubAnnouncement(id) {
  return worker(`/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// Équivalent du bouton "Run workflow" : envoie le prochain message tout de suite.
export async function dispatchGithubTest() {
  await worker('/test', { method: 'POST' });
}
