// Accès à l'API GitHub au nom d'une GitHub App installée sur le repo.
//
// Rien n'expire à gérer : la clé privée de l'App (secret du Worker) signe un
// JWT de 10 min, échangé contre un jeton d'installation valable 1 h. Le Worker
// en redemande un tout seul quand il arrive à échéance.
//
// Secrets nécessaires : GITHUB_APP_ID et GITHUB_APP_PRIVATE_KEY (le fichier
// .pem téléchargé sur GitHub, tel quel). Variable : GITHUB_REPO (owner/nom).

const API = 'https://api.github.com';

// Réutilisés tant que le Worker reste chaud (évite un aller-retour par requête).
let cachedKey = null;
let cachedInstallationId = null;
let cachedToken = null;

function base64UrlEncode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function derLength(length) {
  if (length < 0x80) return [length];
  const bytes = [];
  for (let n = length; n > 0; n >>= 8) bytes.unshift(n & 0xff);
  return [0x80 | bytes.length, ...bytes];
}

// GitHub fournit la clé au format PKCS#1 ("BEGIN RSA PRIVATE KEY"), que
// WebCrypto ne sait pas importer : on l'enveloppe en PKCS#8, ce qui évite de
// devoir la convertir avec openssl.
function pkcs1ToPkcs8(pkcs1) {
  const rsaAlgorithm = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const body = [0x02, 0x01, 0x00, ...rsaAlgorithm, 0x04, ...derLength(pkcs1.length), ...pkcs1];
  return Uint8Array.from([0x30, ...derLength(body.length), ...body]);
}

async function importPrivateKey(pem) {
  // Accepte aussi une clé collée sur une ligne avec des "\n" littéraux.
  const text = pem.replace(/\\n/g, '\n');
  const der = Uint8Array.from(
    atob(text.replace(/-----[^-]+-----/g, '').replace(/\s/g, '')),
    (c) => c.charCodeAt(0),
  );
  const pkcs8 = text.includes('BEGIN RSA PRIVATE KEY') ? pkcs1ToPkcs8(der) : der;
  return crypto.subtle.importKey('pkcs8', pkcs8, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
}

async function createAppJwt(env) {
  cachedKey ??= await importPrivateKey(env.GITHUB_APP_PRIVATE_KEY);
  const now = Math.floor(Date.now() / 1000);
  const encoder = new TextEncoder();
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  // iat dans le passé : tolère un léger décalage d'horloge avec GitHub.
  const payload = base64UrlEncode(
    encoder.encode(JSON.stringify({ iat: now - 60, exp: now + 540, iss: String(env.GITHUB_APP_ID) })),
  );
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', cachedKey, encoder.encode(`${header}.${payload}`));
  return `${header}.${payload}.${base64UrlEncode(new Uint8Array(signature))}`;
}

const ERROR_BY_STATUS = {
  401: 'GitHub refuse l\'App : vérifie GITHUB_APP_ID et GITHUB_APP_PRIVATE_KEY dans le Worker.',
  403: 'L\'App GitHub n\'a pas les bonnes permissions (Contents et Actions en écriture).',
  404: 'Repo introuvable pour l\'App : vérifie qu\'elle est installée sur ce repo (et GITHUB_REPO).',
  409: 'La liste a changé entre-temps : recharge la page et recommence.',
};

async function request(path, token, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      // Obligatoire pour l'API GitHub, que fetch ne remplit pas dans un Worker.
      'User-Agent': 'stream-inflight-command-worker',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (!res.ok) {
    const error = new Error(ERROR_BY_STATUS[res.status] ?? `GitHub a répondu ${res.status}`);
    error.status = res.status;
    throw error;
  }
  return res.status === 204 ? null : res.json();
}

async function getInstallationToken(env) {
  // Marge de 5 min pour ne pas utiliser un jeton qui expire en cours de route.
  if (cachedToken && cachedToken.expiresAt - Date.now() > 5 * 60_000) return cachedToken.token;

  const jwt = await createAppJwt(env);
  cachedInstallationId ??= (await request(`/repos/${env.GITHUB_REPO}/installation`, jwt)).id;
  const data = await request(`/app/installations/${cachedInstallationId}/access_tokens`, jwt, {
    method: 'POST',
    // Jeton limité à ce repo et à ces deux permissions, même si l'App en a plus.
    body: JSON.stringify({
      repositories: [env.GITHUB_REPO.split('/')[1]],
      permissions: { contents: 'write', actions: 'write' },
    }),
  });
  cachedToken = { token: data.token, expiresAt: Date.parse(data.expires_at) };
  return cachedToken.token;
}

export function isGithubAppConfigured(env) {
  return Boolean(env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY && env.GITHUB_REPO);
}

export async function github(env, path, init) {
  return request(path, await getInstallationToken(env), init);
}
