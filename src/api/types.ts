// Ce que le client échange avec l'app et avec le serveur.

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
    opts?: TransferDownloadOptions
  ): Promise<DownloadResult>;
  // Un téléchargement coupé peut reprendre là où il en était (Android). Sinon,
  // chaque nouvel essai repart de zéro.
  canResume: boolean;
  // Supprime un fichier téléchargé (ou partiel), avec son dossier.
  discardDownload(uri: string): void;
}

// Fichier partiel d'un téléchargement coupé, gardé pour le reprendre.
export type PartialDownload = { uri: string; size: number };

export type TransferDownloadOptions = DownloadOptions & {
  // Fichier partiel à compléter, dans son dossier ; absent : nouveau fichier.
  resume?: PartialDownload;
  // Donné : un échec qui n'est pas une annulation garde le fichier partiel et
  // le signale (null s'il n'y a rien à reprendre). C'est alors à l'appelant
  // de le supprimer (discardDownload).
  onPartial?: (partial: PartialDownload | null) => void;
};

// Options d'un téléchargement (downloadFile).
export type DownloadOptions = {
  // Octets reçus / taille annoncée par le serveur (-1 s'il ne la donne pas).
  onProgress?: (received: number, total: number) => void;
  // Connexion perdue : vrai pendant l'attente avant la reprise.
  onWaiting?: (waiting: boolean) => void;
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
  // Nouveau dossier dans `parent`, et nouveau nom d'un fichier disponible :
  // refusés (AgooError) si le nom ne va pas ou est pris.
  createFolder(parent: string, name: string): Promise<void>;
  renameFile(path: string, newName: string): Promise<void>;
  // Lance une synchronisation et rend son identifiant, pour syncStatus.
  synchronize(): Promise<string>;
  syncStatus(jobId: string): Promise<SyncStatus>;
  getUsage(): Promise<Usage>;
  // La taille déclarée au serveur est toujours celle du fichier local.
  uploadFile(remotePath: string, localUri: string, opts?: UploadOptions): Promise<void>;
  downloadFile(path: string, fileName: string, opts?: DownloadOptions): Promise<LocalFile>;
  logout(): void;
}

// La suite est interne au client (src/agoo.ts et src/api).

export type RequestOptions = {
  headers?: Record<string, string>;
  isLogin?: boolean;
  // Requête d'arrière-plan, que personne n'attend : elle ne réveille pas le
  // serveur et ne renouvelle pas la session (ce qui pourrait le réveiller).
  passive?: boolean;
};

// Requête d'API classique (fetch), voir AgooClient.
export type ApiRequest = (
  method: string,
  path: string,
  opts?: RequestOptions & { body?: BodyInit }
) => Promise<Response>;

// Une tentative d'envoi : statut HTTP obtenu et valeur à renvoyer en cas
// de succès (Response pour fetch, fichier pour un téléchargement...).
export type Attempt<T> = { status: number; value: T };
