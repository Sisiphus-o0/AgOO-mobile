// Redirections : suivies seulement vers la même origine (même serveur, en
// https).
import { AgooError, REDIRECT_REFUSED_MESSAGE, TOO_MANY_REDIRECTS_MESSAGE } from './errors.ts';
import type { FetchLike } from './types.ts';

// Redirections suivies au plus, et codes de redirection (fetch).
const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

type PlainRequest = {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: BodyInit;
};

// Requête à envoyer après une redirection, selon les règles de fetch :
// 303 (et 301/302 après un POST) -> GET sans corps ; 307/308 -> même
// méthode, même corps.
function redirectedRequest(req: PlainRequest, status: number, url: string): PlainRequest {
  const toGet =
    (status === 303 && req.method !== 'GET' && req.method !== 'HEAD') ||
    ((status === 301 || status === 302) && req.method === 'POST');
  if (!toGet) return { ...req, url };
  const headers = Object.fromEntries(
    Object.entries(req.headers).filter(([k]) => k.toLowerCase() !== 'content-type')
  );
  return { method: 'GET', url, headers };
}

function isSameOrigin(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

// Les requêtes portent le mot de passe (connexion) ou le jeton (X-Auth) : en
// suivant une redirection vers un autre serveur, la plateforme les lui
// transmettrait (OkHttp, sur Android, ne retire que l'en-tête Authorization).
// D'où redirect: 'manual' (pris en charge par expo/fetch, le fetch de l'app) et
// le suivi fait ici.
export async function fetchSameOrigin(
  fetchImpl: FetchLike,
  origin: string,
  first: PlainRequest,
  signal: AbortSignal
): Promise<Response> {
  let req = first;
  for (let redirects = 0; ; redirects++) {
    const res = await fetchImpl(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
      signal,
      redirect: 'manual',
    });
    // Réponse venue d'ailleurs (redirection suivie malgré 'manual') :
    // inutilisable.
    if (res.url && !isSameOrigin(res.url, origin)) {
      throw new AgooError(REDIRECT_REFUSED_MESSAGE, { status: res.status });
    }
    const location = REDIRECT_STATUSES.has(res.status) ? res.headers.get('Location') : null;
    if (!location) return res;
    let next: string | null = null;
    try {
      next = new URL(location, req.url).href;
    } catch {
      // Location illisible : refusée ci-dessous
    }
    if (!next || !isSameOrigin(next, origin)) {
      throw new AgooError(REDIRECT_REFUSED_MESSAGE, { status: res.status });
    }
    if (redirects >= MAX_REDIRECTS) {
      throw new AgooError(TOO_MANY_REDIRECTS_MESSAGE, { status: res.status });
    }
    req = redirectedRequest(req, res.status, next);
  }
}
