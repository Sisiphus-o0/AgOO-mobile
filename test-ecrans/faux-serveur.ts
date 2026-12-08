// Faux serveur agOO pour les tests d'écran : il remplace fetch, répond pour
// une seule adresse inventée et refuse toutes les autres.
import type { AgooConfig, ResourceItem } from '../src/agoo';

const BASE = 'https://agoo.example.com';

// Lien personnel du compte inventé.
export const LINK = `${BASE}/alice`;
const WAKE_URL = `${BASE}/cgi-bin/start-fb.cgi`;
export const CONFIG: AgooConfig = {
  baseUrl: BASE,
  user: 'alice',
  login: 'alice-demo',
  password: 'mot-de-passe-invente',
};

// Où le serveur dit qu'une synchronisation est finie.
export const SYNC_STATUS = 'api/raw/_sgbdb/finished.';
// Bien plus qu'aucun test n'en fait.
const MAX_CALLS = 200;

type Reply = { status: number; body?: string };

function item(path: string, isDir: boolean, size: number): ResourceItem {
  const name = path.split('/').pop() ?? '';
  return { name, path: `/${path}`, size, isDir, isOffline: false, unarchiveAsked: false };
}

export function remoteFile(
  path: string,
  size = 2_048,
  state: 'online' | 'archived' | 'recalling' = 'online'
): ResourceItem {
  return {
    ...item(path, false, size),
    isOffline: state !== 'online',
    unarchiveAsked: state === 'recalling',
  };
}

export function remoteFolder(path: string): ResourceItem {
  return item(path, true, 0);
}

type Server = {
  // Contenu des dossiers ('' = racine).
  folders: Record<string, ResourceItem[]>;
  usage: { total: number; used: number };
  // Jeton accepté : le dernier donné à la connexion. Le changer fait expirer
  // la session, que l'app renouvelle seule.
  token: string;
  // Toute requête autre que la connexion reçoit un 401, même avec un nouveau
  // jeton : la session est perdue.
  sessionLost: boolean;
  // Résultat de la synchronisation (« Status: 0 »), ou null tant qu'elle
  // n'est pas finie.
  syncResult: string | null;
  // Serveur en veille, que rien ne réveille : 502 partout.
  asleep: boolean;
  // Réponse choisie par le test ; undefined : la réponse ordinaire.
  intercept: (method: string, path: string) => Reply | Promise<Reply> | undefined;
  // Requêtes reçues (« GET api/usage »), et celles parties ailleurs.
  calls: string[];
  unexpected: string[];
};

function initial(): Server {
  return {
    folders: {
      '': [remoteFolder('Photos'), remoteFile('notes.txt'), remoteFile('budget.ods')],
      Photos: [remoteFile('Photos/plage.jpg')],
    },
    usage: { total: 1000 * 1024 ** 2, used: 100 * 1024 ** 2 },
    token: '',
    sessionLost: false,
    syncResult: null,
    asleep: false,
    intercept: () => undefined,
    calls: [],
    unexpected: [],
  };
}

export const server: Server = initial();

function answer(method: string, path: string, init: RequestInit): Reply | null {
  if (path === 'réveil') return { status: server.asleep ? 500 : 200 };
  if (server.asleep) return { status: 502 };
  if (path === 'api/login') {
    const { username, password } = JSON.parse(String(init.body));
    const ok = username === CONFIG.login && password === CONFIG.password;
    if (!ok) return { status: 403 };
    server.token = `jeton-${server.calls.length}`;
    return { status: 200, body: server.token };
  }
  const { 'X-Auth': token } = init.headers as Record<string, string>;
  if (server.sessionLost || token !== server.token) return { status: 401 };
  if (path === 'api/usage') return { status: 200, body: JSON.stringify(server.usage) };

  if (method === 'POST' && path.startsWith('api/tus/')) return { status: 201 };
  if (method === 'PATCH' && path === 'api/tus/_sgbdb/archUnarchAsked') return { status: 204 };
  if (path.startsWith(SYNC_STATUS)) {
    return server.syncResult === null ? { status: 404 } : { status: 200, body: server.syncResult };
  }

  const resource = /^api\/resources\/(.*?)(\/?)$/.exec(path.split('?')[0]);
  if (!resource) return null;
  const target = decodeURIComponent(resource[1]);
  const parent = target.split('/').slice(0, -1).join('/');
  const siblings = server.folders[parent] ?? [];
  const found = siblings.find((i) => i.path === `/${target}`);
  if (method === 'GET') {
    const list = server.folders[target];
    if (list) return { status: 200, body: JSON.stringify({ items: list }) };
    return found ? { status: 200, body: JSON.stringify(found) } : { status: 404 };
  }
  // Rappel : une copie sur place, que le client sépare du déplacement par rename.
  if (method === 'PATCH' && path.endsWith(`rename=false&destination=/${resource[1]}`)) {
    if (found) found.unarchiveAsked = true;
    return { status: found ? 200 : 404 };
  }
  if (method === 'DELETE') {
    server.folders[parent] = siblings.filter((i) => i.path !== `/${target}`);
    return { status: 200 };
  }
  // Nouveau dossier : POST sur son chemin, barre finale.
  if (method === 'POST' && resource[2] === '/') {
    if (found) return { status: 409 };
    server.folders[parent] = [...siblings, remoteFolder(target)];
    server.folders[target] = [];
    return { status: 200 };
  }
  // Renommage : la destination est le nouveau chemin.
  const rename = /\?action=rename&destination=\/([^&]*)&override=false&rename=false$/.exec(path);
  if (method === 'PATCH' && rename && found) {
    const destination = decodeURIComponent(rename[1]);
    if (siblings.some((i) => i.path === `/${destination}`)) return { status: 409 };
    Object.assign(found, { path: `/${destination}`, name: destination.split('/').pop() });
    return { status: 200 };
  }
  return null;
}

// L'app rattrape l'erreur : la requête est aussi notée, pour que le test
// échoue (chaque-test.ts).
function refuse(request: string): never {
  server.unexpected.push(request);
  throw new Error('requête non prévue par le test');
}

async function fakeFetch(url: string, init: RequestInit = {}) {
  const method = String(init.method ?? 'GET');
  if (url !== WAKE_URL && !url.startsWith(`${LINK}/`)) refuse(`${method} ${url}`);
  const path = url === WAKE_URL ? 'réveil' : url.slice(LINK.length + 1);
  server.calls.push(`${method} ${path}`);
  // Une régression qui tournerait sans fin échoue au lieu de bloquer.
  if (server.calls.length > MAX_CALLS) refuse('trop de requêtes');
  const reply = (await server.intercept(method, path)) ?? answer(method, path, init);
  const { status, body = '' } = reply ?? refuse(`${method} ${path}`);
  return {
    status,
    ok: status >= 200 && status < 300,
    url,
    headers: { get: () => null },
    text: async () => body,
    json: async () => JSON.parse(body),
  };
}

export function resetFakeServer(): void {
  Object.assign(server, initial());
  globalThis.fetch = fakeFetch as unknown as typeof fetch;
}

// Nombre de connexions demandées au serveur.
export function loginCount(): number {
  return server.calls.filter((c) => c === 'POST api/login').length;
}
