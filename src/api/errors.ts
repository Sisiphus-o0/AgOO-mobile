// Erreurs du client, et messages montrés à l'utilisateur.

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
export const TOO_MANY_REDIRECTS_MESSAGE =
  'Le serveur renvoie la demande en boucle (trop de redirections).';
export const BAD_LOGIN_RESPONSE_MESSAGE = 'Réponse inattendue du serveur à la connexion.';
export const UNREADABLE_RESPONSE_MESSAGE = 'Réponse illisible du serveur (JSON invalide).';

// Déplacements refusés (voir moveFile).
export const SAME_FOLDER_MESSAGE = 'Le fichier est déjà dans ce dossier.';
export const NAME_TAKEN_MESSAGE =
  'Un élément du même nom existe déjà dans le dossier de destination.';

// Renommage refusé (voir renameFile).
export const RENAME_REFUSED_MESSAGE =
  'Seul un fichier disponible peut être renommé : ni un dossier, ni un fichier archivé ou en cours de rappel.';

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
