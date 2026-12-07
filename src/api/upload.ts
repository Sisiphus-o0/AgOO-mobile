// Envoi d'un fichier (protocole TUS).
import { delay } from './delay.ts';
import { AgooError, checkCancelled } from './errors.ts';
import { encodePath } from './names.ts';
import type {
  ApiRequest,
  Attempt,
  FileTransfer,
  RequestOptions,
  ResourceItem,
  UploadOptions,
} from './types.ts';

// Taille d'un morceau d'envoi : celle qu'utilise par défaut l'interface
// web de File Browser (sur laquelle repose agOO) pour ses envois TUS.
export const UPLOAD_CHUNK_SIZE = 10 * 1024 * 1024;
// Attentes avant chaque nouvel essai d'un morceau après une erreur
// passagère (le nombre d'éléments est le nombre d'essais).
export const UPLOAD_RETRY_DELAYS_MS = [2_000, 5_000, 10_000, 20_000, 30_000];

// Ce dont un envoi a besoin : le client (voir AgooClient), et ses réglages.
export type UploadDeps = {
  rootUrl: string;
  transfer: FileTransfer;
  request: ApiRequest;
  withRetries<T>(
    send: (headers: Record<string, string>) => Promise<Attempt<T>>,
    opts?: RequestOptions & { signal?: AbortSignal }
  ): Promise<T>;
  stat(path: string): Promise<ResourceItem | null>;
  chunkSize: number;
  retryDelaysMs: number[];
};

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
export async function uploadFile(
  deps: UploadDeps,
  remotePath: string,
  localUri: string,
  opts: UploadOptions
): Promise<void> {
  const tusPath = `api/tus/${encodePath(remotePath)}`;
  const { signal } = opts;

  // Taille réelle du fichier local, et non celle annoncée par le
  // sélecteur de documents (pas toujours fiable) : le serveur refuse ou
  // tronque un envoi dont la longueur ne correspond pas à Upload-Length.
  let size: number;
  try {
    size = await deps.transfer.fileSize(localUri);
  } catch (e) {
    throw new AgooError('Fichier local introuvable ou illisible.', { cause: e });
  }

  const url = `${deps.rootUrl}/${tusPath}`;
  // Position atteinte, ou null s'il faut la demander au serveur.
  let offset: number | null = null;
  if (!opts.resume) {
    // Jamais rejouée : si le serveur l'avait reçue sans que sa réponse
    // arrive, la seconde donnerait un faux « ce fichier existe déjà ».
    await createUpload(deps, tusPath, size, opts.override === true);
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
        const reached = await resumeUpload(deps, tusPath, remotePath, size, signal);
        opts.onCreated?.();
        opts.onProgress?.(reached === 'complete' ? size : reached, size);
        if (reached === 'complete') return;
        offset = reached;
      }
      offset = await sendChunk(deps, url, localUri, offset, size, opts);
      failures = 0;
      opts.onProgress?.(offset, size);
      // Vérifié après l'envoi d'un morceau : un fichier vide est tout de
      // même envoyé (un PATCH vide).
      if (offset >= size) return;
    } catch (e) {
      checkCancelled(signal);
      if (!isRecoverableChunkError(e) || failures >= deps.retryDelaysMs.length) throw e;
      await delay(deps.retryDelaysMs[failures], signal);
      failures += 1;
      offset = null;
    }
  }
}

// Envoie le morceau qui commence à `start` et rend la position atteinte.
async function sendChunk(
  deps: UploadDeps,
  url: string,
  localUri: string,
  start: number,
  size: number,
  { onProgress, signal }: UploadOptions
): Promise<number> {
  const length = Math.min(deps.chunkSize, size - start);
  const reached = await deps.withRetries(
    async (headers) => {
      const res = await deps.transfer.upload(url, localUri, {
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
async function resumeUpload(
  deps: UploadDeps,
  tusPath: string,
  remotePath: string,
  size: number,
  signal?: AbortSignal
): Promise<number | 'complete'> {
  const state = await uploadState(deps, tusPath, remotePath, size);
  if (state !== null) return state;
  checkCancelled(signal);
  await createUpload(deps, tusPath, size, true);
  return 0;
}

// Création de l'envoi (POST TUS).
async function createUpload(
  deps: UploadDeps,
  tusPath: string,
  size: number,
  override: boolean
): Promise<void> {
  try {
    await deps.request('POST', `${tusPath}?override=${override}`, {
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
async function uploadState(
  deps: UploadDeps,
  tusPath: string,
  remotePath: string,
  size: number
): Promise<number | 'complete' | null> {
  try {
    const res = await deps.request('HEAD', tusPath, { headers: { 'Tus-Resumable': '1.0.0' } });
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
  const item = await deps.stat(remotePath);
  if (item && !item.isDir && item.size === size) return 'complete';
  return null;
}

// Valeur numérique d'un en-tête, ou null s'il est absent ou vide.
function headerNumber(value: string | null): number | null {
  if (value === null || value.trim() === '') return null;
  return Number(value);
}
