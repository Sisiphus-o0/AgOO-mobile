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
// Ce module et ceux de src/api n'importent rien de natif, et s'importent entre
// eux avec l'extension .ts : Node les charge tels quels pour les tests (npm run
// test:client). Tout ce qui touche aux fichiers locaux (taille, envoi,
// téléchargement) passe par l'interface FileTransfer, implémentée avec
// expo-file-system dans src/files.ts et par un faux en mémoire dans les tests.
//
// Ce module est la porte d'entrée : le reste de l'app n'importe rien de src/api.
import { delay } from './api/delay.ts';
import {
  AgooError,
  BAD_LOGIN_RESPONSE_MESSAGE,
  checkCancelled,
  httpErrorMessage,
  NAME_TAKEN_MESSAGE,
  NETWORK_MESSAGE,
  RELOGIN_FAILED_MESSAGE,
  SAME_FOLDER_MESSAGE,
  SESSION_EXPIRED_MESSAGE,
  TIMEOUT_MESSAGE,
  UNAVAILABLE_MESSAGE,
  UNREADABLE_RESPONSE_MESSAGE,
  wakeFailedMessage,
} from './api/errors.ts';
import { encodePath, isInFolder, pathSegments } from './api/names.ts';
import { createFolder, renameFile } from './api/naming.ts';
import { fetchSameOrigin } from './api/redirects.ts';
import { readSyncStatus, startSync } from './api/sync.ts';
import {
  parseUsage,
  type AgooApi,
  type AgooClientOptions,
  type AgooConfig,
  type ApiRequest,
  type Attempt,
  type DownloadOptions,
  type FetchLike,
  type FileTransfer,
  type LocalFile,
  type RequestOptions,
  type ResourceItem,
  type SyncStatus,
  type UploadOptions,
  type Usage,
} from './api/types.ts';
import {
  UPLOAD_CHUNK_SIZE,
  UPLOAD_RETRY_DELAYS_MS,
  uploadFile,
  type UploadDeps,
} from './api/upload.ts';

export * from './api/errors.ts';
export * from './api/names.ts';
export * from './api/types.ts';
export { UPLOAD_CHUNK_SIZE } from './api/upload.ts';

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

  // Requête fetch avec délai global (requêtes d'API courtes uniquement :
  // les transferts de fichiers passent par FileTransfer). Un délai
  // dépassé devient une AgooError réseau.
  //
  // Redirections : suivies seulement vers le même serveur (voir
  // src/api/redirects.ts). followAnyRedirect : pour le réveil du serveur, qui
  // ne porte ni le mot de passe ni le jeton.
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
      const req = { method, url, headers, body };
      return await fetchSameOrigin(this.fetchImpl, this.origin, req, signal);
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

  // Requête d'API classique (fetch). Un champ, et non une méthode : elle est
  // passée telle quelle aux fonctions de src/api.
  private readonly request: ApiRequest = (method, path, opts = {}) => {
    const url = `${this.rootUrl()}/${path}`;
    return this.withRetries(async (headers) => {
      const res = await this.rawFetch(method, url, headers, opts.body);
      return { status: res.status, value: res };
    }, opts);
  };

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

  // Synchronisation : voir src/api/sync.ts.
  async synchronize(): Promise<string> {
    this.ensureAuth();
    return startSync(this.request);
  }

  async syncStatus(jobId: string): Promise<SyncStatus> {
    this.ensureAuth();
    return readSyncStatus(this.request, jobId);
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

  // Création d'un dossier et renommage d'un fichier, EXPÉRIMENTAUX : voir
  // src/api/naming.ts.
  async createFolder(parent: string, name: string): Promise<void> {
    this.ensureAuth();
    await createFolder(this.namingDeps(), parent, name);
  }

  async renameFile(path: string, newName: string): Promise<void> {
    this.ensureAuth();
    await renameFile(this.namingDeps(), path, newName);
  }

  private namingDeps() {
    return { request: this.request, stat: (path: string) => this.stat(path) };
  }

  // Envoi par morceaux, avec reprise : voir src/api/upload.ts.
  async uploadFile(remotePath: string, localUri: string, opts: UploadOptions = {}): Promise<void> {
    this.ensureAuth();
    const deps: UploadDeps = {
      rootUrl: this.rootUrl(),
      transfer: this.transfer,
      request: this.request,
      withRetries: (send, options) => this.withRetries(send, options),
      stat: (path) => this.stat(path),
      chunkSize: this.uploadChunkSize,
      retryDelaysMs: this.uploadRetryDelaysMs,
    };
    await uploadFile(deps, remotePath, localUri, opts);
  }
}
