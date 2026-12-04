import { File, Paths } from 'expo-file-system';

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

export type Usage = {
  total: number;
  used: number;
  totalArch: number;
  usedArch: number;
};

function encodePath(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class AgooError extends Error {
  status?: number;
  sessionExpired?: boolean;

  constructor(message: string, opts: { status?: number; sessionExpired?: boolean } = {}) {
    super(message);
    this.status = opts.status;
    this.sessionExpired = opts.sessionExpired;
  }
}

const REQUEST_TIMEOUT_MS = 60_000;
const WAKE_WAIT_MS = 5_000;
const MAX_ATTEMPTS = 4;

// Interface commune utilisée par l'UI (BrowserScreen, App) afin qu'un
// client de démonstration (données factices, sans réseau) puisse se
// substituer au vrai client sans changer l'écran de navigation.
export interface AgooApi {
  listResources(path?: string): Promise<ResourceItem[]>;
  deleteFile(path: string): Promise<void>;
  requestUnarchive(path: string): Promise<void>;
  moveFile(sourcePath: string, destinationFolder: string): Promise<void>;
  synchronize(): Promise<void>;
  uploadFile(
    remotePath: string,
    localUri: string,
    size: number,
    override?: boolean
  ): Promise<void>;
  downloadFile(path: string, fileName: string): Promise<File>;
  logout(): void;
}

export class AgooClient implements AgooApi {
  private token: string | null = null;

  constructor(
    private cfg: AgooConfig,
    private onSessionExpired?: () => void
  ) {
    if (!cfg.baseUrl.startsWith('https://')) {
      throw new AgooError('baseUrl doit commencer par https://');
    }
  }

  private rootUrl(): string {
    return `${this.cfg.baseUrl.replace(/\/+$/, '')}/${this.cfg.user}`;
  }

  private startUrl(): string {
    return this.cfg.startUrl ?? `${this.cfg.baseUrl.replace(/\/+$/, '')}/cgi-bin/start-fb.cgi`;
  }

  private async rawFetch(
    method: string,
    url: string,
    headers: Record<string, string>,
    body?: BodyInit
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await fetch(url, { method, headers, body, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  // Tente de réveiller une instance agOO arrêtée (les 502 en sont le signe).
  private async wakeInstance(): Promise<boolean> {
    try {
      const res = await this.rawFetch('GET', this.startUrl(), {
        Referer: `${this.rootUrl()}/`,
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  // Requête authentifiée avec gestion du réveil sur 502 (jusqu'à
  // MAX_ATTEMPTS tentatives) et détection d'expiration de session (401).
  private async request(
    method: string,
    path: string,
    opts: { headers?: Record<string, string>; body?: BodyInit; isLogin?: boolean } = {}
  ): Promise<Response> {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const url = `${this.rootUrl()}/${path}`;
      const headers: Record<string, string> = { ...(opts.headers || {}) };
      if (this.token) headers['X-Auth'] = this.token;

      let res: Response;
      try {
        res = await this.rawFetch(method, url, headers, opts.body);
      } catch (e: any) {
        if (e?.name === 'AbortError') {
          throw new AgooError(`${url} : délai d'attente dépassé`);
        }
        throw new AgooError(`${url} : connexion impossible (${e?.message ?? e})`);
      }

      if (res.ok) return res;

      if (res.status === 401 && this.token && !opts.isLogin) {
        this.token = null;
        this.onSessionExpired?.();
        throw new AgooError('Session expirée, merci de te reconnecter.', {
          status: 401,
          sessionExpired: true,
        });
      }

      if (res.status === 502 && attempt < MAX_ATTEMPTS) {
        const woke = await this.wakeInstance();
        if (woke) {
          await delay(WAKE_WAIT_MS);
          if (!opts.isLogin) {
            try {
              await this.login();
            } catch {
              // on laisse la prochaine tentative échouer avec un message clair
            }
          }
          continue;
        }
        throw new AgooError(
          `${url} : le serveur ne répond pas (HTTP 502) et son réveil a échoué`
        );
      }

      throw new AgooError(`${url} : échec HTTP ${res.status}`, { status: res.status });
    }

    throw new AgooError(
      `${this.rootUrl()}/${path} : échec après ${MAX_ATTEMPTS} tentatives (serveur indisponible)`
    );
  }

  private ensureAuth(): void {
    if (!this.token) throw new AgooError('Non connecté : appelle login() avant.');
  }

  isLoggedIn(): boolean {
    return this.token !== null;
  }

  async login(): Promise<void> {
    this.token = null;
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
    if (!token) {
      throw new AgooError('Connexion réussie mais le serveur a renvoyé un jeton vide');
    }
    this.token = token;
  }

  logout(): void {
    this.token = null;
  }

  async listResources(path: string = ''): Promise<ResourceItem[]> {
    this.ensureAuth();
    const endpoint = path ? `api/resources/${encodePath(path)}/` : 'api/resources/';
    const res = await this.request('GET', endpoint);
    const data = await res.json();
    if (Array.isArray(data)) return data;
    return data.items ?? [];
  }

  async getUsage(): Promise<Usage> {
    this.ensureAuth();
    const res = await this.request('GET', 'api/usage');
    return res.json();
  }

  async stat(path: string): Promise<ResourceItem | null> {
    this.ensureAuth();
    try {
      const res = await this.request('GET', `api/resources/${encodePath(path)}`);
      return res.json();
    } catch (e) {
      if (e instanceof AgooError && e.status === 404) return null;
      throw e;
    }
  }

  // URL brute d'un fichier (utilisée avec le header X-Auth pour le
  // téléchargement via expo-file-system).
  rawUrl(path: string): string {
    return `${this.rootUrl()}/api/raw/${encodePath(path)}`;
  }

  authHeader(): Record<string, string> {
    this.ensureAuth();
    return { 'X-Auth': this.token as string };
  }

  async downloadFile(path: string, fileName: string): Promise<File> {
    this.ensureAuth();
    const destination = new File(Paths.cache, fileName);
    const task = File.createDownloadTask(this.rawUrl(path), destination, {
      headers: this.authHeader(),
    });
    const file = await task.downloadAsync();
    if (!file) throw new AgooError('Téléchargement interrompu');
    return file;
  }

  async deleteFile(path: string): Promise<void> {
    this.ensureAuth();
    await this.request('DELETE', `api/resources/${encodePath(path)}`);
  }

  // Déclenche une synchronisation (archivage des fichiers déposés,
  // récupération des fichiers désarchivés). D'après le manuel officiel,
  // cette étape n'est actuellement PAS automatique côté serveur : il faut
  // la lancer manuellement pour que les envois/rappels aboutissent.
  // Mécanisme : on dépose un petit fichier "sentinelle" ; le serveur
  // détecte son apparition et met le job en file d'attente (même
  // principe que async_synchronize() dans la lib Python de référence).
  async synchronize(): Promise<void> {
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
  }

  // Demande le rappel depuis l'archive (bande) vers le stockage temp.
  async requestUnarchive(path: string): Promise<void> {
    this.ensureAuth();
    const qs = `action=copy&override=true&rename=false&destination=/${encodePath(path)}`;
    await this.request('PATCH', `api/resources/${encodePath(path)}?${qs}`);
  }

  // Déplace un fichier vers un autre dossier (même endpoint que
  // schedule_migrate/unmigrate côté client Python, mais avec une
  // destination différente du chemin source). Le client de référence ne
  // s'en sert jamais que pour changer de niveau de stockage (destination
  // == chemin d'origine) : cette généralisation n'est pas explicitement
  // documentée, à vérifier sur un vrai serveur.
  async moveFile(sourcePath: string, destinationFolder: string): Promise<void> {
    this.ensureAuth();
    const segments = sourcePath.split('/').filter(Boolean);
    const fileName = segments.pop();
    if (!fileName) throw new AgooError(`Chemin source invalide : ${sourcePath}`);
    const destinationPath = destinationFolder ? `${destinationFolder}/${fileName}` : fileName;
    const qs = `action=copy&override=true&rename=true&destination=/${encodePath(destinationPath)}`;
    await this.request('PATCH', `api/resources/${encodePath(sourcePath)}?${qs}`);
  }

  // Upload TUS en un seul PATCH (sans reprise sur coupure), suffisant
  // pour des fichiers de taille raisonnable depuis un téléphone.
  async uploadFile(
    remotePath: string,
    localUri: string,
    size: number,
    override: boolean = false
  ): Promise<void> {
    this.ensureAuth();
    const tusPath = `api/tus/${encodePath(remotePath)}`;

    // Lu en premier : le nombre d'octets réel prime sur `size` (fourni par
    // le document picker, pas toujours fiable) pour l'en-tête Upload-Length.
    const localFile = await fetch(localUri);
    const rawBlob = await localFile.blob();
    const fileSize = size || rawBlob.size;
    // Un Blob issu d'un fichier image/vidéo porte son propre type MIME
    // (ex. image/png), et le réseau React Native l'utilise pour ÉCRASER
    // le header Content-Type qu'on fixe plus bas — le serveur recevait
    // "image/png" au lieu de "application/offset+octet-stream" et
    // répondait 415. On force le type via slice() (vue sur les mêmes
    // données, pas de copie) plutôt que de changer de méthode de lecture.
    const blob = rawBlob.slice(0, rawBlob.size, 'application/offset+octet-stream');

    try {
      await this.request('POST', `${tusPath}?override=${override}`, {
        headers: { 'Upload-Length': String(fileSize) },
      });
    } catch (e) {
      if (e instanceof AgooError && e.status === 409 && !override) {
        throw new AgooError(
          'Un fichier existe déjà à cet emplacement distant. Réessaie avec "remplacer".'
        );
      }
      throw e;
    }

    await this.request('PATCH', tusPath, {
      headers: {
        'Content-Type': 'application/offset+octet-stream',
        'Tus-Resumable': '1.0.0',
        'Upload-Offset': '0',
      },
      body: blob,
    });
  }
}

export function joinPath(base: string, name: string): string {
  return base ? `${base}/${name}` : name;
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n)) return '?';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}
