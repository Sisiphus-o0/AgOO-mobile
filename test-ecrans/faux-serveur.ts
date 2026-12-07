// Faux serveur agOO pour les tests d'écran : il remplace fetch, répond pour
// une seule adresse inventée et refuse toutes les autres.
import type { AgooConfig, ResourceItem } from '../src/agoo';

const BASE = 'https://agoo.example.com';

// Lien personnel du compte inventé.
export const LINK = `${BASE}/alice`;
export const CONFIG: AgooConfig = {
  baseUrl: BASE,
  user: 'alice',
  login: 'alice-demo',
  password: 'mot-de-passe-invente',
};

type Reply = { status: number; body?: string };

function item(path: string, isDir: boolean, size: number): ResourceItem {
  const name = path.split('/').pop() ?? '';
  return { name, path: `/${path}`, size, isDir, isOffline: false, unarchiveAsked: false };
}

export function remoteFile(path: string, size = 2_048): ResourceItem {
  return item(path, false, size);
}

export function remoteFolder(path: string): ResourceItem {
  return item(path, true, 0);
}

type Server = {
  // Contenu des dossiers ('' = racine).
  folders: Record<string, ResourceItem[]>;
  usage: { total: number; used: number };
  // Toute requête autre que la connexion reçoit un 401.
  sessionLost: boolean;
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
    sessionLost: false,
    intercept: () => undefined,
    calls: [],
    unexpected: [],
  };
}

export const server: Server = initial();

function answer(method: string, path: string, body: unknown): Reply | null {
  if (path === 'api/login') {
    const { username, password } = JSON.parse(String(body));
    const ok = username === CONFIG.login && password === CONFIG.password;
    return ok ? { status: 200, body: `jeton-${server.calls.length}` } : { status: 403 };
  }
  if (server.sessionLost) return { status: 401 };
  if (path === 'api/usage') return { status: 200, body: JSON.stringify(server.usage) };

  const resource = /^api\/resources\/(.*?)(\/?)$/.exec(path.split('?')[0]);
  if (!resource) return null;
  const target = decodeURIComponent(resource[1]);
  const parent = target.split('/').slice(0, -1).join('/');
  const siblings = server.folders[parent] ?? [];
  if (method === 'GET') {
    const list = server.folders[target];
    if (list) return { status: 200, body: JSON.stringify({ items: list }) };
    const found = siblings.find((i) => i.path === `/${target}`);
    return found ? { status: 200, body: JSON.stringify(found) } : { status: 404 };
  }
  if (method === 'DELETE') {
    server.folders[parent] = siblings.filter((i) => i.path !== `/${target}`);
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
  if (!url.startsWith(`${LINK}/`)) refuse(`${method} ${url}`);
  const path = url.slice(LINK.length + 1);
  server.calls.push(`${method} ${path}`);
  const reply = (await server.intercept(method, path)) ?? answer(method, path, init.body);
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
