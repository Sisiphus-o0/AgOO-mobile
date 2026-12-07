// Client REST minimal pour le service agOO.
// Reproduit en TypeScript les appels du client Python de référence :
// https://github.com/saitis-net/agOO-python (agoo/client.py)
//
// Auth : POST /api/login -> jeton texte brut, renvoyé ensuite dans le
// header "X-Auth" (pas de cookie, pas de Bearer).
//
// Particularité du service : si l'instance backend est inactive, le
// serveur répond 502 tant qu'on ne l'a pas "réveillée" via startUrl.
// On reproduit ici le même mécanisme de réveil + nouvelle tentative que
// le client Python (_do()).
//
// Ce module n'a AUCUN import à l'exécution : il doit pouvoir être chargé
// tel quel par Node pour les tests (npm run test:client). Tout ce qui
// touche aux fichiers locaux (taille, envoi, téléchargement) passe par
// l'interface FileTransfer, implémentée avec expo-file-system dans
// src/files.ts et par un faux en mémoire dans les tests.

export type AgooConfig = {
  baseUrl: string; // ex: https://agoo.example.com  (doit être en https)
  user: string; // espace de noms API (segment d'URL après baseUrl)
  login: string; // identifiant agOO envoyé au formulaire de login
  password: string;
  startUrl?: string; // par défaut: <baseUrl>/cgi-bin/start-fb.cgi
};

export type ResourceItem = {
  name: string;
  path: string;
  size: number;
  isDir: boolean;
  isOffline: boolean;
  unarchiveAsked: boolean;
};

// Espace de stockage du compte (GET api/usage), en octets. D'après le
// client Python de référence :
//  - total / used : le cache du serveur, espace temporaire où arrivent
//    les envois avant d'être archivés ;
//  - totalArch / usedArch : le disque d'archive (SSD). Absents si le
//    serveur ne les donne pas.
export type Usage = {
  total: number;
  used: number;
  totalArch?: number;
  usedArch?: number;
};

function isByteCount(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

// Réponse de api/usage vérifiée : total et used sont obligatoires, les
// valeurs de l'archive seulement si elles sont toutes les deux valables.
export function parseUsage(data: unknown): Usage | null {
  const d = data as Record<string, unknown> | null;
  if (!d || typeof d !== 'object' || !isByteCount(d.total) || !isByteCount(d.used)) return null;
  const usage: Usage = { total: d.total, used: d.used };
  if (isByteCount(d.totalArch) && isByteCount(d.usedArch)) {
    usage.totalArch = d.totalArch;
    usage.usedArch = d.usedArch;
  }
  return usage;
}

// Fichier présent sur l'appareil (seul l'URI file:// intéresse l'UI).
export type LocalFile = { uri: string };

// Résultat d'un transfert natif : le statut HTTP de la réponse. Une
// erreur réseau (pas de réponse du tout) est signalée par une exception.
export type TransferResult = { status: number };
// Envoi d'un morceau : en plus du statut, la position atteinte côté
// serveur (en-tête TUS Upload-Offset de la réponse), si elle est fournie.
export type ChunkResult = { status: number; uploadOffset?: number };
export type DownloadResult = { status: number; file?: LocalFile };

// Accès aux fichiers locaux et transferts gérés nativement. Les
// transferts ne passent pas par fetch() : ils lisent/écrivent le fichier
// en flux, sans le charger en mémoire, et ne sont pas soumis au délai
// global REQUEST_TIMEOUT_MS (seuls les délais d'inactivité du système
// s'appliquent), ce qui permet des envois/téléchargements de plus de 60 s.
export interface FileTransfer {
  // Taille réelle, en octets, du fichier local.
  fileSize(localUri: string): Promise<number>;
  // Envoie (PATCH) les octets [offset, offset + length) du fichier comme
  // corps brut de la requête. onProgress reçoit le nombre d'octets de ce
  // morceau déjà envoyés ; signal permet d'annuler (AbortError).
  upload(
    url: string,
    localUri: string,
    opts: {
      offset: number;
      length: number;
      headers: Record<string, string>;
      onProgress?: (sent: number) => void;
      signal?: AbortSignal;
    }
  ): Promise<ChunkResult>;
  // Télécharge `url` dans le cache de l'app sous le nom `fileName`
  // (assaini par l'implémentation, voir safeLocalFileName). Annulé, il
  // rejette aussitôt et ne laisse pas de fichier.
  download(
    url: string,
    fileName: string,
    headers: Record<string, string>,
    opts?: DownloadOptions
  ): Promise<DownloadResult>;
}

// Options d'un téléchargement (downloadFile).
export type DownloadOptions = {
  // Octets reçus / taille annoncée par le serveur (-1 s'il ne la donne pas).
  onProgress?: (received: number, total: number) => void;
  signal?: AbortSignal;
};

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type AgooClientOptions = {
  transfer: FileTransfer;
  // Appelé quand la session est perdue : le serveur refuse le jeton, même
  // renouvelé, ou le mot de passe. Le message est destiné à l'écran de
  // connexion.
  onSessionExpired?: (message: string) => void;
  // Injectables pour les tests.
  fetch?: FetchLike;
  requestTimeoutMs?: number;
  wakeWaitMs?: number;
  uploadChunkSize?: number;
  uploadRetryDelaysMs?: number[];
};

// Options d'un envoi de fichier (uploadFile).
export type UploadOptions = {
  // Remplacer le fichier distant s'il existe déjà.
  override?: boolean;
  // L'envoi a déjà été créé côté serveur lors d'une session précédente
  // (coupure, app fermée) : on reprend là où le serveur s'est arrêté au
  // lieu de recommencer.
  resume?: boolean;
  // Appelé dès que l'envoi existe côté serveur : à partir de là, il peut
  // être repris avec resume.
  onCreated?: () => void;
  // Octets reçus par le serveur / taille totale.
  onProgress?: (sent: number, total: number) => void;
  signal?: AbortSignal;
};

// Segments d'un chemin distant : les barres initiales, finales ou doubles
// ne comptent pas (« /Docs//a.txt » et « Docs/a.txt » sont le même fichier).
export function pathSegments(path: string): string[] {
  return path.split('/').filter(Boolean);
}

export function isSamePath(a: string, b: string): boolean {
  return pathSegments(a).join('/') === pathSegments(b).join('/');
}

// Le fichier est-il directement dans ce dossier ('' ou '/' = racine) ?
export function isInFolder(filePath: string, folder: string): boolean {
  const file = pathSegments(filePath);
  return file.length > 0 && isSamePath(file.slice(0, -1).join('/'), folder);
}

// Chemin distant encodé segment par segment. « . » et « .. » sont
// refusés : encodeURIComponent les laisse tels quels, et un analyseur
// d'URL les interprète (même écrits %2E%2E), ce qui ferait sortir la
// requête de l'espace de l'utilisateur. Aucun fichier ne peut porter ces
// noms : seul un chemin forgé est concerné.
function encodePath(path: string): string {
  const segments = pathSegments(path);
  if (segments.some((s) => s === '.' || s === '..')) {
    throw new AgooError(`Chemin invalide : ${path}`);
  }
  return segments.map(encodeURIComponent).join('/');
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    // Une annulation écourte l'attente (l'appelant vérifie ensuite).
    signal?.addEventListener('abort', done, { once: true });
  });
}

export class AgooError extends Error {
  status?: number;
  sessionExpired?: boolean;
  // Pas de réponse du serveur (réseau coupé, délai dépassé).
  network?: boolean;
  // Annulé à la demande de l'utilisateur.
  cancelled?: boolean;
  // Envoi refusé à sa création : un fichier du même nom existe déjà. Un
  // 409 reçu pendant l'envoi des morceaux (position décalée) n'en est pas
  // un.
  conflict?: boolean;

  // Le message est destiné à l'utilisateur : ni URL (le lien personnel
  // identifie son espace) ni texte d'erreur système. L'erreur d'origine,
  // s'il y en a une, est gardée dans `cause` pour le débogage.
  constructor(
    message: string,
    opts: {
      status?: number;
      sessionExpired?: boolean;
      network?: boolean;
      cancelled?: boolean;
      conflict?: boolean;
      cause?: unknown;
    } = {}
  ) {
    super(message);
    this.name = 'AgooError';
    this.status = opts.status;
    this.sessionExpired = opts.sessionExpired;
    this.network = opts.network;
    this.cancelled = opts.cancelled;
    this.conflict = opts.conflict;
    if (opts.cause !== undefined) this.cause = opts.cause;
  }
}

export const UNEXPECTED_ERROR_MESSAGE = 'Une erreur inattendue est survenue.';

// Message à montrer pour une erreur quelconque. Celui d'une AgooError est
// rédigé pour l'utilisateur ; le texte d'une autre erreur (module natif,
// système) peut contenir des chemins de fichiers ou des détails techniques
// en anglais : il est remplacé par `fallback`.
export function userMessage(e: unknown, fallback: string = UNEXPECTED_ERROR_MESSAGE): string {
  return e instanceof AgooError ? e.message : fallback;
}

// Arrête un transfert annulé.
export function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new AgooError('Transfert annulé', { cancelled: true });
}

export function isCancelledError(e: unknown): boolean {
  return e instanceof AgooError && e.cancelled === true;
}

// Erreur passagère pendant l'envoi d'un morceau ou la reprise d'un envoi,
// après laquelle on redemande au serveur où il en est puis on continue :
// réseau coupé, envoi inconnu du serveur (404, par exemple après un
// redémarrage de l'instance), position différente de celle attendue (409),
// erreur serveur (5xx).
function isRecoverableChunkError(e: unknown): boolean {
  if (!(e instanceof AgooError) || e.sessionExpired || e.cancelled) return false;
  if (e.network) return true;
  const status = e.status ?? 0;
  return status === 404 || status === 409 || status >= 500;
}

// Vrai si l'erreur signale une session perdue : l'app a déjà renvoyé
// l'utilisateur à l'écran de connexion, inutile d'afficher une alerte.
export function isSessionExpiredError(e: unknown): boolean {
  return e instanceof AgooError && e.sessionExpired === true;
}

export const SESSION_EXPIRED_MESSAGE = 'Session expirée, merci de te reconnecter.';
export const RELOGIN_FAILED_MESSAGE =
  'Le serveur était en veille : il a été réveillé mais la reconnexion automatique a échoué. Vérifie tes identifiants puis reconnecte-toi.';
export const BAD_CREDENTIALS_MESSAGE = 'Identifiant ou mot de passe incorrect.';
export const NETWORK_MESSAGE = 'Connexion au serveur impossible. Vérifie ta connexion internet.';
export const TIMEOUT_MESSAGE =
  "Le serveur ne répond pas : délai d'attente dépassé. Réessaie plus tard.";
// `reason` : voir wakeInstance (code HTTP, délai dépassé, réseau).
export function wakeFailedMessage(reason: string): string {
  return `Le serveur est en veille et son réveil a échoué (${reason}). Réessaie dans quelques minutes.`;
}
export const UNAVAILABLE_MESSAGE =
  'Le serveur reste indisponible après plusieurs tentatives. Réessaie dans quelques minutes.';
export const REDIRECT_REFUSED_MESSAGE =
  'Le serveur a renvoyé vers une autre adresse : demande bloquée par sécurité.';
const TOO_MANY_REDIRECTS_MESSAGE =
  'Le serveur renvoie la demande en boucle (trop de redirections).';
const BAD_LOGIN_RESPONSE_MESSAGE = 'Réponse inattendue du serveur à la connexion.';
const UNREADABLE_RESPONSE_MESSAGE = 'Réponse illisible du serveur (JSON invalide).';

// Déplacements refusés (voir moveFile).
export const SAME_FOLDER_MESSAGE = 'Le fichier est déjà dans ce dossier.';
export const NAME_TAKEN_MESSAGE =
  'Un élément du même nom existe déjà dans le dossier de destination.';

// Message d'une réponse HTTP d'erreur. Le code reste affiché : il aide à
// comprendre le problème sans rien révéler.
export function httpErrorMessage(status: number, isLogin = false): string {
  // File Browser, sur lequel repose agOO, répond 403 à un mauvais mot de
  // passe.
  if (isLogin && (status === 401 || status === 403)) return BAD_CREDENTIALS_MESSAGE;
  if (status === 403) return 'Accès refusé par le serveur (HTTP 403).';
  if (status === 404) return 'Élément introuvable sur le serveur (HTTP 404).';
  if (status === 413) return 'Fichier trop volumineux pour le serveur (HTTP 413).';
  if (status === 429) return 'Trop de demandes : réessaie dans quelques minutes (HTTP 429).';
  if (status >= 500) return `Erreur du serveur (HTTP ${status}). Réessaie plus tard.`;
  return `Demande refusée par le serveur (HTTP ${status}).`;
}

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

// Jeton de connexion plausible : un jeton HTTP « token68 » (RFC 7235 :
// lettres, chiffres, - . _ ~ + /, puis des = éventuels), ce qui couvre
// les JWT de File Browser, et d'une longueur raisonnable. Une page HTML
// (portail d'un Wi-Fi public, page d'erreur d'un intermédiaire) n'en est
// pas un.
function isPlausibleToken(token: string): boolean {
  return token.length <= 8192 && /^[A-Za-z0-9\-._~+/]+=*$/.test(token);
}

const REQUEST_TIMEOUT_MS = 60_000;
const WAKE_WAIT_MS = 5_000;
const MAX_ATTEMPTS = 4;
// Taille d'un morceau d'envoi : celle qu'utilise par défaut l'interface
// web de File Browser (sur laquelle repose agOO) pour ses envois TUS.
export const UPLOAD_CHUNK_SIZE = 10 * 1024 * 1024;
// Attentes avant chaque nouvel essai d'un morceau après une erreur
// passagère (le nombre d'éléments est le nombre d'essais).
const UPLOAD_RETRY_DELAYS_MS = [2_000, 5_000, 10_000, 20_000, 30_000];

// Code de fin d'une synchronisation (0 : réussie), ou null si elle n'est pas
// finie.
export type SyncStatus = number | null;

// Interface commune utilisée par l'UI (BrowserScreen, App) afin qu'un
// client de démonstration (données factices, sans réseau) puisse se
// substituer au vrai client sans changer l'écran de navigation.
export interface AgooApi {
  listResources(path?: string): Promise<ResourceItem[]>;
  deleteFile(path: string): Promise<void>;
  requestUnarchive(path: string): Promise<void>;
  moveFile(sourcePath: string, destinationFolder: string): Promise<void>;
  // Lance une synchronisation et rend son identifiant, pour syncStatus.
  synchronize(): Promise<string>;
  syncStatus(jobId: string): Promise<SyncStatus>;
  getUsage(): Promise<Usage>;
  // La taille déclarée au serveur est toujours celle du fichier local.
  uploadFile(remotePath: string, localUri: string, opts?: UploadOptions): Promise<void>;
  downloadFile(path: string, fileName: string, opts?: DownloadOptions): Promise<LocalFile>;
  logout(): void;
}

type RequestOptions = {
  headers?: Record<string, string>;
  isLogin?: boolean;
  // Requête d'arrière-plan, que personne n'attend : elle ne réveille pas le
  // serveur et ne renouvelle pas la session (ce qui pourrait le réveiller).
  passive?: boolean;
};

// Une tentative d'envoi : statut HTTP obtenu et valeur à renvoyer en cas
// de succès (Response pour fetch, fichier pour un téléchargement...).
type Attempt<T> = { status: number; value: T };

export class AgooClient implements AgooApi {
  private token: string | null = null;
  // Numéro de la session, changé à chaque fin de session (voir endSession).
  private session = 0;
  // Reconnexion en cours, partagée par les requêtes qui en ont besoin.
  private reconnecting: Promise<void> | null = null;
  private readonly cfg: AgooConfig;
  // Origine du serveur (https://hôte[:port]) : les requêtes qui portent
  // le mot de passe ou le jeton n'en sortent jamais.
  private readonly origin: string;
  private readonly transfer: FileTransfer;
  private readonly onSessionExpired?: (message: string) => void;
  private readonly fetchImpl: FetchLike;
  private readonly requestTimeoutMs: number;
  private readonly wakeWaitMs: number;
  private readonly uploadChunkSize: number;
  private readonly uploadRetryDelaysMs: number[];

  constructor(cfg: AgooConfig, opts: AgooClientOptions) {
    let base: URL | null = null;
    try {
      base = new URL(cfg.baseUrl);
    } catch {
      // traité ci-dessous
    }
    if (!base || base.protocol !== 'https:') {
      throw new AgooError('Le lien du serveur doit commencer par https://');
    }
    this.origin = base.origin;
    this.cfg = cfg;
    this.transfer = opts.transfer;
    this.onSessionExpired = opts.onSessionExpired;
    this.fetchImpl = opts.fetch ?? ((url, init) => fetch(url, init));
    this.requestTimeoutMs = opts.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
    this.wakeWaitMs = opts.wakeWaitMs ?? WAKE_WAIT_MS;
    this.uploadChunkSize = opts.uploadChunkSize ?? UPLOAD_CHUNK_SIZE;
    this.uploadRetryDelaysMs = opts.uploadRetryDelaysMs ?? UPLOAD_RETRY_DELAYS_MS;
  }

  private rootUrl(): string {
    return `${this.cfg.baseUrl.replace(/\/+$/, '')}/${this.cfg.user}`;
  }

  private startUrl(): string {
    return this.cfg.startUrl ?? `${this.cfg.baseUrl.replace(/\/+$/, '')}/cgi-bin/start-fb.cgi`;
  }

  private isSameOrigin(url: string): boolean {
    try {
      return new URL(url).origin === this.origin;
    } catch {
      return false;
    }
  }

  // Requête fetch avec délai global (requêtes d'API courtes uniquement :
  // les transferts de fichiers passent par FileTransfer). Un délai
  // dépassé devient une AgooError réseau.
  //
  // Redirections : suivies seulement vers la même origine (même serveur,
  // en https). Ces requêtes portent le mot de passe (connexion) ou le
  // jeton (X-Auth) : en suivant une redirection vers un autre serveur, la
  // plateforme les lui transmettrait (OkHttp, sur Android, ne retire que
  // l'en-tête Authorization). D'où redirect: 'manual' (pris en charge par
  // expo/fetch, le fetch de l'app) et le suivi fait ici.
  // followAnyRedirect : pour le réveil du serveur, qui ne porte ni l'un
  // ni l'autre.
  private async rawFetch(
    method: string,
    url: string,
    headers: Record<string, string>,
    body?: BodyInit,
    followAnyRedirect = false
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    const { signal } = controller;
    try {
      if (followAnyRedirect) {
        return await this.fetchImpl(url, { method, headers, body, signal });
      }
      let req: PlainRequest = { method, url, headers, body };
      for (let redirects = 0; ; redirects++) {
        const res = await this.fetchImpl(req.url, {
          method: req.method,
          headers: req.headers,
          body: req.body,
          signal,
          redirect: 'manual',
        });
        // Réponse venue d'ailleurs (redirection suivie malgré 'manual') :
        // inutilisable.
        if (res.url && !this.isSameOrigin(res.url)) {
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
        if (!next || !this.isSameOrigin(next)) {
          throw new AgooError(REDIRECT_REFUSED_MESSAGE, { status: res.status });
        }
        if (redirects >= MAX_REDIRECTS) {
          throw new AgooError(TOO_MANY_REDIRECTS_MESSAGE, { status: res.status });
        }
        req = redirectedRequest(req, res.status, next);
      }
    } catch (e) {
      if (e instanceof AgooError) throw e;
      if (signal.aborted) throw new AgooError(TIMEOUT_MESSAGE, { network: true, cause: e });
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  // Tente de réveiller une instance agOO arrêtée (les 502 en sont le signe).
  // Renvoie null si le réveil a réussi, sinon la raison de l'échec, pour le
  // message d'erreur : ni URL ni texte d'erreur système (voir AgooError).
  private async wakeInstance(): Promise<string | null> {
    try {
      const res = await this.rawFetch(
        'GET',
        this.startUrl(),
        { Referer: `${this.rootUrl()}/` },
        undefined,
        true
      );
      return res.ok ? null : `HTTP ${res.status}`;
    } catch (e) {
      // Sans contrôle des redirections, la seule AgooError est le délai.
      return e instanceof AgooError ? "délai d'attente dépassé" : 'connexion impossible';
    }
  }

  // Fin de la session : les requêtes encore en cours ne doivent plus rien
  // relancer (ni réveil, ni reconnexion), et le jeton d'une reconnexion en
  // cours sera jeté à son arrivée.
  private endSession(): void {
    this.session += 1;
    this.token = null;
    this.reconnecting = null;
  }

  // Session perdue : l'app est prévenue, une seule fois.
  private expireSession(message: string): AgooError {
    this.endSession();
    this.onSessionExpired?.(message);
    return new AgooError(message, { status: 401, sessionExpired: true });
  }

  // La session d'une requête est-elle toujours celle en cours ? Sinon
  // (déconnexion, ou session perdue par une autre requête), l'app le sait
  // déjà : rien n'est affiché.
  private checkSession(session: number): void {
    if (session !== this.session) {
      throw new AgooError(SESSION_EXPIRED_MESSAGE, { status: 401, sessionExpired: true });
    }
  }

  // Nouveau jeton, avec le mot de passe gardé en mémoire : le jeton `used`
  // d'une requête a expiré (401), ou le serveur vient de redémarrer (502).
  //  - Jeton déjà remplacé depuis le départ de la requête : rien à faire.
  //  - Une seule reconnexion à la fois : les requêtes simultanées attendent
  //    la même.
  //  - Mot de passe refusé : session perdue (les identifiants enregistrés ne
  //    sont pas touchés). Toute autre erreur (réseau coupé, serveur en
  //    panne) est passagère : elle est rapportée telle quelle.
  private async reconnect(used: string | null, lostMessage: string): Promise<void> {
    if (this.token !== used) return;
    const { session } = this;
    this.reconnecting ??= this.login().finally(() => {
      if (session === this.session) this.reconnecting = null;
    });
    try {
      await this.reconnecting;
    } catch (e) {
      this.checkSession(session);
      if (e instanceof AgooError && (e.status === 401 || e.status === 403)) {
        throw this.expireSession(lostMessage);
      }
      throw e;
    }
  }

  // Envoi authentifié, avec réveil du serveur sur 502 (MAX_ATTEMPTS
  // tentatives au plus) et reconnexion silencieuse sur 401 (une seule).
  // `send` effectue une tentative avec les en-têtes fournis (X-Auth à
  // jour) : c'est ce qui permet d'appliquer exactement le même traitement
  // aux requêtes fetch, aux envois et aux téléchargements natifs.
  private async withRetries<T>(
    send: (headers: Record<string, string>) => Promise<Attempt<T>>,
    opts: RequestOptions & { signal?: AbortSignal } = {}
  ): Promise<T> {
    const { session } = this;
    let wakes = 0;
    let renewed = false;
    for (;;) {
      // Une opération en plusieurs requêtes s'arrête à la fin de la session,
      // ou dès qu'elle est annulée.
      this.checkSession(session);
      checkCancelled(opts.signal);
      const token = opts.isLogin ? null : this.ensureAuth();
      const headers: Record<string, string> = { ...opts.headers };
      if (token) headers['X-Auth'] = token;

      let result: Attempt<T>;
      try {
        result = await send(headers);
      } catch (e: any) {
        if (e instanceof AgooError) throw e;
        checkCancelled(opts.signal);
        throw new AgooError(NETWORK_MESSAGE, { network: true, cause: e });
      }

      const { status } = result;
      if (status >= 200 && status < 300) return result.value;
      this.checkSession(session);

      if (status === 401 && !opts.isLogin && !opts.passive) {
        if (renewed) throw this.expireSession(SESSION_EXPIRED_MESSAGE);
        renewed = true;
        await this.reconnect(token, SESSION_EXPIRED_MESSAGE);
        continue;
      }

      if (status === 502 && !opts.passive) {
        wakes += 1;
        if (wakes === MAX_ATTEMPTS) throw new AgooError(UNAVAILABLE_MESSAGE, { status });
        const wakeError = await this.wakeInstance();
        if (wakeError) throw new AgooError(wakeFailedMessage(wakeError), { status });
        await delay(this.wakeWaitMs, opts.signal);
        // L'instance a redémarré : l'ancien jeton n'est plus valable.
        if (!opts.isLogin) await this.reconnect(token, RELOGIN_FAILED_MESSAGE);
        continue;
      }

      throw new AgooError(httpErrorMessage(status, opts.isLogin), { status });
    }
  }

  // Requête d'API classique (fetch).
  private request(
    method: string,
    path: string,
    opts: RequestOptions & { body?: BodyInit } = {}
  ): Promise<Response> {
    const url = `${this.rootUrl()}/${path}`;
    return this.withRetries(async (headers) => {
      const res = await this.rawFetch(method, url, headers, opts.body);
      return { status: res.status, value: res };
    }, opts);
  }

  // Lecture du corps JSON : une réponse illisible devient une AgooError
  // claire au lieu d'une SyntaxError brute.
  private async readJson<T>(res: Response): Promise<T> {
    try {
      return (await res.json()) as T;
    } catch (e) {
      throw new AgooError(UNREADABLE_RESPONSE_MESSAGE, { cause: e });
    }
  }

  private ensureAuth(): string {
    if (!this.token) {
      throw new AgooError('Non connecté : reconnecte-toi.', { sessionExpired: true });
    }
    return this.token;
  }

  isLoggedIn(): boolean {
    return this.token !== null;
  }

  async login(): Promise<void> {
    const { session } = this;
    const res = await this.request('POST', 'api/login', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: this.cfg.login,
        recaptcha: '',
        password: this.cfg.password,
      }),
      isLogin: true,
    });
    const token = (await res.text()).trim();
    this.checkSession(session);
    if (!isPlausibleToken(token)) throw new AgooError(BAD_LOGIN_RESPONSE_MESSAGE);
    this.token = token;
  }

  logout(): void {
    this.endSession();
  }

  async listResources(path: string = ''): Promise<ResourceItem[]> {
    this.ensureAuth();
    const endpoint = path ? `api/resources/${encodePath(path)}/` : 'api/resources/';
    const res = await this.request('GET', endpoint);
    const data = await this.readJson<any>(res);
    if (Array.isArray(data)) return data;
    return data?.items ?? [];
  }

  async getUsage(): Promise<Usage> {
    this.ensureAuth();
    const res = await this.request('GET', 'api/usage');
    const usage = parseUsage(await this.readJson<unknown>(res));
    if (!usage) throw new AgooError("Réponse inattendue du serveur pour l'espace de stockage.");
    return usage;
  }

  // Métadonnées d'un fichier, ou null s'il n'existe pas (404).
  async stat(path: string): Promise<ResourceItem | null> {
    this.ensureAuth();
    let res: Response;
    try {
      res = await this.request('GET', `api/resources/${encodePath(path)}`);
    } catch (e) {
      if (e instanceof AgooError && e.status === 404) return null;
      throw e;
    }
    // Hors du try ci-dessus et attendu : une erreur de lecture du JSON est
    // bien rattrapée (et convertie en AgooError) au lieu de s'échapper.
    return this.readJson<ResourceItem>(res);
  }

  // URL brute d'un fichier (téléchargement, avec le header X-Auth).
  rawUrl(path: string): string {
    return `${this.rootUrl()}/api/raw/${encodePath(path)}`;
  }

  // Téléchargement natif, traité comme les autres requêtes : réveil du
  // serveur sur 502, reconnexion sur 401, puis nouvelle tentative.
  async downloadFile(
    path: string,
    fileName: string,
    opts: DownloadOptions = {}
  ): Promise<LocalFile> {
    this.ensureAuth();
    const url = this.rawUrl(path);
    const file = await this.withRetries(
      async (headers) => {
        const res = await this.transfer.download(url, fileName, headers, opts);
        return { status: res.status, value: res.file };
      },
      { signal: opts.signal }
    );
    if (!file) throw new AgooError('Téléchargement interrompu');
    return file;
  }

  async deleteFile(path: string): Promise<void> {
    this.ensureAuth();
    const target = encodePath(path);
    // Un chemin vide désignerait la racine : tout l'espace serait effacé.
    if (!target) throw new AgooError(`Chemin invalide : ${path}`);
    await this.request('DELETE', `api/resources/${target}`);
  }

  // Déclenche une synchronisation (archivage des fichiers déposés,
  // récupération des fichiers désarchivés). D'après le manuel officiel,
  // cette étape n'est actuellement PAS automatique côté serveur : il faut
  // la lancer manuellement pour que les envois/rappels aboutissent.
  // Mécanisme : on dépose un petit fichier "sentinelle" ; le serveur
  // détecte son apparition et met le job en file d'attente (même
  // principe que async_synchronize() dans la lib Python de référence).
  async synchronize(): Promise<string> {
    this.ensureAuth();
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const jobId =
      `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
      `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}` +
      Math.random().toString(16).slice(2, 14).padEnd(12, '0');
    const content = `Automatic sync request queued at ${now.toISOString()}\n%ID:${jobId}%\n`;

    const tusPath = `api/tus/${encodePath('_sgbdb/archUnarchAsked')}`;
    await this.request('POST', `${tusPath}?override=true`, {
      headers: { 'Upload-Length': String(content.length) },
    });
    await this.request('PATCH', tusPath, {
      headers: {
        'Content-Type': 'application/offset+octet-stream',
        'Tus-Resumable': '1.0.0',
        'Upload-Offset': '0',
      },
      body: content,
    });
    return jobId;
  }

  // La synchronisation finie, le serveur écrit son résultat dans un petit
  // fichier (« Status: 0 ») ; jusque-là, ce fichier n'existe pas. Illisible,
  // il est sans doute en cours d'écriture : pas encore finie.
  async syncStatus(jobId: string): Promise<SyncStatus> {
    this.ensureAuth();
    let res: Response;
    try {
      res = await this.request('GET', `api/raw/${encodePath(`_sgbdb/finished.${jobId}`)}`, {
        passive: true,
      });
    } catch (e) {
      if (e instanceof AgooError && e.status === 404) return null;
      throw e;
    }
    const match = /^Status: (\d+)\s*$/m.exec(await res.text());
    return match ? Number(match[1]) : null;
  }

  // Demande le rappel depuis l'archive (SSD hors ligne) vers le stockage temp.
  async requestUnarchive(path: string): Promise<void> {
    this.ensureAuth();
    const qs = `action=copy&override=true&rename=false&destination=/${encodePath(path)}`;
    await this.request('PATCH', `api/resources/${encodePath(path)}?${qs}`);
  }

  // Déplace un fichier vers un autre dossier — fonction EXPÉRIMENTALE,
  // requête volontairement inchangée.
  //
  // DANGER : vers son propre dossier, cette requête serait exactement le
  // schedule_migrate du client de référence, qui retire le fichier du cache
  // pour ne garder que son archive. Pour un fichier pas encore archivé, la
  // suite est inconnue : il pourrait être perdu. Une telle destination est
  // donc refusée avant toute requête.
  //
  // Limite : il n'existe pas, dans le client de référence, d'appel
  // « déplacer ». On réutilise l'endpoint de schedule_migrate/unmigrate
  // (PATCH ?action=copy), que le client Python n'emploie que pour changer
  // de niveau de stockage (destination == chemin d'origine). Avec une
  // destination différente, rien ne garantit ce que fait le serveur :
  //  - l'action demandée est une COPIE : le fichier d'origine peut rester
  //    en place (il faudra alors le supprimer à la main) ;
  //  - override=true et rename=true : si le nom est déjà pris dans le
  //    dossier de destination, le serveur peut remplacer l'élément qui s'y
  //    trouve ou créer une copie renommée. On vérifie donc d'abord qu'il est
  //    libre (stat) ; dans le doute (réponse illisible, erreur), rien n'est
  //    déplacé ;
  //  - seuls les fichiers sont proposés au déplacement (pas les dossiers).
  // À valider sur un vrai serveur avant d'en faire une fonction stable
  // (voir README, « Limites connues »).
  async moveFile(sourcePath: string, destinationFolder: string): Promise<void> {
    this.ensureAuth();
    const fileName = pathSegments(sourcePath).pop();
    if (!fileName) throw new AgooError(`Chemin source invalide : ${sourcePath}`);
    if (isInFolder(sourcePath, destinationFolder)) throw new AgooError(SAME_FOLDER_MESSAGE);
    // Chemins encodés (donc vérifiés) avant la première requête.
    const source = encodePath(sourcePath);
    const destinationPath = `${destinationFolder}/${fileName}`;
    const qs = `action=copy&override=true&rename=true&destination=/${encodePath(destinationPath)}`;
    if (await this.stat(destinationPath)) throw new AgooError(NAME_TAKEN_MESSAGE);
    await this.request('PATCH', `api/resources/${source}?${qs}`);
  }

  // Envoi TUS par morceaux, avec reprise.
  //
  //  1. Création (POST, Upload-Length = taille réelle du fichier local),
  //     sauf en reprise (resume) : on demande alors au serveur où il en est.
  //  2. Envoi du contenu par morceaux de UPLOAD_CHUNK_SIZE (PATCH avec
  //     Upload-Offset), lus nativement depuis le fichier.
  //  3. Après une erreur passagère (réseau coupé, serveur redémarré...),
  //     on demande au serveur la position atteinte (HEAD) et on continue à
  //     partir de là, jusqu'à UPLOAD_RETRY_DELAYS_MS.length essais de
  //     suite ; une demande qui échoue à son tour est un essai raté comme
  //     un autre. Si le serveur ne connaît plus l'envoi (instance
  //     redémarrée après une mise en veille), il est recommencé : le
  //     fichier distant incomplet est le nôtre, il est remplacé.
  async uploadFile(remotePath: string, localUri: string, opts: UploadOptions = {}): Promise<void> {
    this.ensureAuth();
    const tusPath = `api/tus/${encodePath(remotePath)}`;
    const { signal } = opts;

    // Taille réelle du fichier local, et non celle annoncée par le
    // sélecteur de documents (pas toujours fiable) : le serveur refuse ou
    // tronque un envoi dont la longueur ne correspond pas à Upload-Length.
    let size: number;
    try {
      size = await this.transfer.fileSize(localUri);
    } catch (e) {
      throw new AgooError('Fichier local introuvable ou illisible.', { cause: e });
    }

    const url = `${this.rootUrl()}/${tusPath}`;
    // Position atteinte, ou null s'il faut la demander au serveur.
    let offset: number | null = null;
    if (!opts.resume) {
      // Jamais rejouée : si le serveur l'avait reçue sans que sa réponse
      // arrive, la seconde donnerait un faux « ce fichier existe déjà ».
      await this.createUpload(tusPath, size, opts.override === true);
      opts.onCreated?.();
      opts.onProgress?.(0, size);
      offset = 0;
    }

    // Essais ratés de suite : seul un morceau reçu remet le compte à zéro.
    let failures = 0;
    for (;;) {
      checkCancelled(signal);
      try {
        if (offset === null) {
          const reached = await this.resumeUpload(tusPath, remotePath, size, signal);
          opts.onCreated?.();
          opts.onProgress?.(reached === 'complete' ? size : reached, size);
          if (reached === 'complete') return;
          offset = reached;
        }
        offset = await this.sendChunk(url, localUri, offset, size, opts);
        failures = 0;
        opts.onProgress?.(offset, size);
        // Vérifié après l'envoi d'un morceau : un fichier vide est tout de
        // même envoyé (un PATCH vide).
        if (offset >= size) return;
      } catch (e) {
        checkCancelled(signal);
        if (!isRecoverableChunkError(e) || failures >= this.uploadRetryDelaysMs.length) throw e;
        await delay(this.uploadRetryDelaysMs[failures], signal);
        failures += 1;
        offset = null;
      }
    }
  }

  // Envoie le morceau qui commence à `start` et rend la position atteinte.
  private async sendChunk(
    url: string,
    localUri: string,
    start: number,
    size: number,
    { onProgress, signal }: UploadOptions
  ): Promise<number> {
    const length = Math.min(this.uploadChunkSize, size - start);
    const reached = await this.withRetries(
      async (headers) => {
        const res = await this.transfer.upload(url, localUri, {
          offset: start,
          length,
          headers,
          signal,
          onProgress: (sent) => onProgress?.(start + Math.min(sent, length), size),
        });
        return { status: res.status, value: res.uploadOffset };
      },
      {
        // Content-Type fixé explicitement : le corps est envoyé tel quel,
        // sans type MIME déduit du fichier — un type "image/png" à la place
        // de application/offset+octet-stream faisait répondre 415 au serveur.
        headers: {
          'Content-Type': 'application/offset+octet-stream',
          'Tus-Resumable': '1.0.0',
          'Upload-Offset': String(start),
        },
        signal,
      }
    );
    return reached !== undefined && reached > start && reached <= size ? reached : start + length;
  }

  // D'où continuer un envoi déjà créé, ou 'complete' s'il est arrivé en
  // entier. Inconnu du serveur, il est recréé et repart de zéro.
  private async resumeUpload(
    tusPath: string,
    remotePath: string,
    size: number,
    signal?: AbortSignal
  ): Promise<number | 'complete'> {
    const state = await this.uploadState(tusPath, remotePath, size);
    if (state !== null) return state;
    checkCancelled(signal);
    await this.createUpload(tusPath, size, true);
    return 0;
  }

  // Création de l'envoi (POST TUS).
  private async createUpload(tusPath: string, size: number, override: boolean): Promise<void> {
    try {
      await this.request('POST', `${tusPath}?override=${override}`, {
        headers: { 'Upload-Length': String(size), 'Tus-Resumable': '1.0.0' },
      });
    } catch (e) {
      if (e instanceof AgooError && e.status === 409 && !override) {
        throw new AgooError(
          'Un fichier existe déjà à cet emplacement distant. Réessaie avec "remplacer".',
          { status: 409, conflict: true }
        );
      }
      throw e;
    }
  }

  // Où en est un envoi côté serveur : position atteinte (octets reçus),
  // 'complete' si le fichier est déjà entièrement là, ou null si le
  // serveur ne connaît pas (ou plus) cet envoi et qu'il faut recommencer.
  private async uploadState(
    tusPath: string,
    remotePath: string,
    size: number
  ): Promise<number | 'complete' | null> {
    try {
      const res = await this.request('HEAD', tusPath, { headers: { 'Tus-Resumable': '1.0.0' } });
      // En-tête absent ou vide : position inconnue (Number(null) et
      // Number('') valent 0, ce qui ferait repartir de 0 sans recréer).
      const reached = headerNumber(res.headers.get('Upload-Offset'));
      const length = headerNumber(res.headers.get('Upload-Length')) ?? size;
      // Un envoi d'une autre taille à ce chemin n'est pas le nôtre.
      if (
        reached !== null &&
        Number.isInteger(reached) &&
        reached >= 0 &&
        reached <= size &&
        length === size
      ) {
        return reached === size ? 'complete' : reached;
      }
    } catch (e) {
      if (!(e instanceof AgooError) || (e.status !== 404 && e.status !== 410)) throw e;
    }
    // Envoi inconnu : soit il est terminé (le serveur l'oublie alors),
    // soit il a été perdu. Le fichier distant le dit.
    const item = await this.stat(remotePath);
    if (item && !item.isDir && item.size === size) return 'complete';
    return null;
  }
}

// Valeur numérique d'un en-tête, ou null s'il est absent ou vide.
function headerNumber(value: string | null): number | null {
  if (value === null || value.trim() === '') return null;
  return Number(value);
}

// Conflit d'envoi : un fichier du même nom existait déjà à la création.
export function isUploadConflictError(e: unknown): boolean {
  return e instanceof AgooError && e.conflict === true;
}

// Code HTTP contenu dans le message d'une erreur de téléchargement
// d'expo-file-system (« Unable to download a file: server returned HTTP
// 401 » sur iOS, « ...: HTTP 401 » sur Android, « response has status
// 401 » pour l'ancienne API), ou null s'il n'y en a pas (erreur réseau).
export function httpStatusFromDownloadError(message: unknown): number | null {
  if (typeof message !== 'string') return null;
  const match = /(?:\bHTTP|\bstatus:?)\s*(\d{3})\b/i.exec(message);
  return match ? Number(match[1]) : null;
}

// Longueur maximale (en octets UTF-8) d'un nom de fichier local : les
// systèmes de fichiers mobiles limitent un nom à 255 octets.
const MAX_FILE_NAME_BYTES = 200;

function utf8Length(s: string): number {
  let n = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

function truncateUtf8(s: string, maxBytes: number): string {
  let out = '';
  let n = 0;
  for (const ch of s) {
    const len = utf8Length(ch);
    if (n + len > maxBytes) break;
    out += ch;
    n += len;
  }
  return out;
}

// Nom de fichier local sûr, dérivé d'un nom venu du serveur (donc non
// fiable) : un seul segment, sans séparateur de chemin, sans '.'/'..' ni
// point initial, sans caractère qui changerait le sens d'une URI file://
// (%, ?, #) ni caractère de contrôle. Le fichier écrit reste donc dans le
// dossier de destination prévu, quel que soit le nom reçu.
// suffix : ajouté avant l'extension (« rapport (1).pdf »).
export function safeLocalFileName(name: string, suffix = ''): string {
  const cleaned =
    String(name ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .replace(/[/\\%?#:*"<>|]/g, '_')
      .trim()
      .replace(/^\.+/, '')
      .trim() || 'fichier';
  const ext = /\.[^.]{1,10}$/.exec(cleaned)?.[0] ?? '';
  const end = suffix + ext;
  const base = cleaned.slice(0, cleaned.length - ext.length);
  return truncateUtf8(base, MAX_FILE_NAME_BYTES - utf8Length(end)) + end;
}

export function joinPath(base: string, name: string): string {
  return base ? `${base}/${name}` : name;
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n)) return '?';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let v = n;
  let i = 0;
  // Valeur arrondie avant de choisir l'unité : 1 048 500 octets font
  // « 1,0 Mo », et non « 1024 Ko ».
  while (Math.round(v) >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  const decimals = i === 0 || Number(v.toFixed(1)) >= 10 ? 0 : 1;
  // Virgule décimale, à la française : « 7,4 Go ».
  return `${v.toFixed(decimals).replace('.', ',')} ${units[i]}`;
}
