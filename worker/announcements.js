// Annonces sans bot : le dashboard en ligne passe par ces routes, qui lisent et
// écrivent bot/announcements.json dans le repo (un commit par modification,
// pris en compte par GitHub Actions dès l'envoi suivant). Même API que le bot
// local, protégée par le mot de passe admin (secret ADMIN_PASSWORD).
import { github, isGithubAppConfigured } from './github-app.js';

const FILE_PATH = 'bot/announcements.json';
const BRANCH = 'main';
const MAX_LENGTH = 450;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Compare des empreintes de même longueur en temps constant : la durée de la
// réponse ne renseigne pas sur le mot de passe.
async function isAdmin(request, env) {
  const given = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all(
    [given, env.ADMIN_PASSWORD].map((s) => crypto.subtle.digest('SHA-256', encoder.encode(s))),
  );
  return crypto.subtle.timingSafeEqual(a, b);
}

// L'API renvoie le fichier en base64 ; atob/btoa ne gèrent pas l'UTF-8
// (emojis, accents) sans passer par des octets.
function decodeBase64Utf8(base64) {
  const binary = atob(base64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

function encodeBase64Utf8(text) {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function readFile(env) {
  const data = await github(env, `/repos/${env.GITHUB_REPO}/contents/${FILE_PATH}?ref=${BRANCH}`);
  const list = JSON.parse(decodeBase64Utf8(data.content));
  // Messages ajoutés à la main sans id : un id stable (sa position) pour
  // pouvoir les modifier, enregistré au prochain commit.
  list.forEach((entry, i) => {
    entry.id ??= `message-${i + 1}`;
  });
  return { list, sha: data.sha };
}

// Relit toujours la dernière version avant d'écrire : le sha garantit qu'on
// n'écrase pas une modification faite ailleurs entre-temps (sinon erreur 409).
async function updateFile(env, mutate, message) {
  const { list, sha } = await readFile(env);
  const result = mutate(list);
  await github(env, `/repos/${env.GITHUB_REPO}/contents/${FILE_PATH}`, {
    method: 'PUT',
    body: JSON.stringify({
      message,
      content: encodeBase64Utf8(`${JSON.stringify(list, null, 2)}\n`),
      sha,
      branch: BRANCH,
    }),
  });
  return result;
}

async function readText(request) {
  const body = await request.json().catch(() => ({}));
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) throw new HttpError(400, 'Le texte du message est vide.');
  if (text.length > MAX_LENGTH) throw new HttpError(400, `Message trop long (${MAX_LENGTH} caractères max).`);
  return text;
}

async function route(request, env, path) {
  const method = request.method;

  if (path === '' && method === 'GET') return (await readFile(env)).list;

  if (path === '' && method === 'POST') {
    const text = await readText(request);
    return updateFile(env, (list) => {
      const entry = { id: crypto.randomUUID(), text };
      list.push(entry);
      return entry;
    }, 'Annonces : ajout depuis le dashboard');
  }

  // Équivalent du bouton "Run workflow" : envoie le prochain message tout de suite.
  if (path === '/test' && method === 'POST') {
    await github(env, `/repos/${env.GITHUB_REPO}/actions/workflows/announce.yml/dispatches`, {
      method: 'POST',
      body: JSON.stringify({ ref: BRANCH, inputs: { test: true } }),
    });
    return { dispatched: true };
  }

  const id = path.startsWith('/') ? decodeURIComponent(path.slice(1)) : '';
  if (id && method === 'PUT') {
    const text = await readText(request);
    return updateFile(env, (list) => {
      const entry = list.find((a) => a.id === id);
      if (!entry) throw new HttpError(404, 'Message introuvable : recharge la page.');
      entry.text = text;
      return entry;
    }, 'Annonces : modification depuis le dashboard');
  }

  if (id && method === 'DELETE') {
    return updateFile(env, (list) => {
      const index = list.findIndex((a) => a.id === id);
      if (index !== -1) list.splice(index, 1);
      return { ok: index !== -1 };
    }, 'Annonces : suppression depuis le dashboard');
  }

  throw new HttpError(404, 'Not found');
}

// path : ce qui suit /api/announcements ('' pour la liste, '/test', '/<id>').
export async function handleAnnouncements(request, env, path) {
  if (!env.ADMIN_PASSWORD || !isGithubAppConfigured(env)) {
    return { status: 503, body: { error: 'Annonces non configurées sur le Worker (ADMIN_PASSWORD, GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY).' } };
  }
  if (!(await isAdmin(request, env))) {
    return { status: 401, body: { error: 'Mot de passe admin incorrect.' } };
  }
  try {
    return { status: 200, body: await route(request, env, path) };
  } catch (err) {
    // Les erreurs GitHub (401/403 de l'App...) ne doivent pas ressembler à un
    // mauvais mot de passe pour le dashboard : 502, sauf conflit (409).
    const status = err instanceof HttpError ? err.status : err.status === 409 ? 409 : 502;
    return { status, body: { error: err instanceof Error ? err.message : 'Erreur inconnue' } };
  }
}
