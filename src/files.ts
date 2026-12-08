// Fichiers locaux : transferts natifs (expo-file-system) pour le client
// agOO, et nettoyage des fichiers temporaires de l'app.
import {
  Directory,
  DownloadTask,
  File,
  FileMode,
  Paths,
  UploadType,
  type DownloadTaskOptions,
} from 'expo-file-system';
import { Platform } from 'react-native';
import {
  AgooClient,
  AgooError,
  httpStatusFromDownloadError,
  safeLocalFileName,
  type AgooConfig,
  type FileTransfer,
  type PartialDownload,
} from './agoo';
import { untilAborted } from './download';
import { SaveFolder } from './saveFolder';

// Sous-dossier du cache réservé aux téléchargements, un dossier pour chacun :
// il est vidé avant chaque nouveau téléchargement, à la déconnexion et au
// démarrage.
const DOWNLOADS_DIR = 'agoo-downloads';
// Dossier où expo-document-picker copie les fichiers choisis
// (copyToCacheDirectory: true), sur iOS comme sur Android.
const PICKER_CACHE_DIR = 'DocumentPicker';
// Morceaux d'un envoi en cours (copie temporaire d'une partie du fichier).
const CHUNKS_DIR = 'agoo-chunks';
// Taille des blocs lus puis écrits pour préparer un morceau : la mémoire
// utilisée reste faible quelle que soit la taille du morceau.
const COPY_BLOCK_SIZE = 1024 * 1024;

function uniqueName(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function stripTrailingSlashes(uri: string): string {
  return uri.replace(/\/+$/, '');
}

export function isInside(childUri: string, parent: Directory): boolean {
  return stripTrailingSlashes(childUri).startsWith(`${stripTrailingSlashes(parent.uri)}/`);
}

function removeDirectory(dir: Directory): void {
  try {
    if (dir.exists) dir.delete();
  } catch {
    // Nettoyage au mieux : un échec ne doit pas bloquer l'app.
  }
}

export function downloadsDirectory(): Directory {
  return new Directory(Paths.cache, DOWNLOADS_DIR);
}

// Supprime les fichiers téléchargés précédemment (déjà partagés).
export function clearDownloads(): void {
  removeDirectory(downloadsDirectory());
}

// Supprime les copies laissées par le sélecteur de documents (envois
// interrompus, app fermée en cours d'envoi...).
export function clearPickedFiles(): void {
  removeDirectory(new Directory(Paths.cache, PICKER_CACHE_DIR));
}

function chunksDirectory(): Directory {
  return new Directory(Paths.cache, CHUNKS_DIR);
}

// Nettoyage complet des fichiers temporaires de l'app. Les fichiers en
// attente d'envoi n'en font pas partie : ils sont rangés à part (voir
// uploads.ts) et supprimés une fois envoyés.
export function clearTemporaryFiles(): void {
  clearDownloads();
  clearPickedFiles();
  removeDirectory(chunksDirectory());
}

// Copie la partie [offset, offset + length) d'un fichier dans un fichier
// temporaire, envoyé ensuite tel quel (un envoi natif lit un fichier
// entier). Lecture par blocs : la mémoire utilisée reste faible.
function writeChunk(source: File, offset: number, length: number): File {
  const dir = chunksDirectory();
  dir.create({ intermediates: true, idempotent: true });
  const chunk = new File(dir, uniqueName('chunk'));
  chunk.create({ overwrite: true });
  const input = source.open(FileMode.ReadOnly);
  const output = chunk.open(FileMode.WriteOnly);
  try {
    input.offset = offset;
    let remaining = length;
    while (remaining > 0) {
      const bytes = input.readBytesSync(Math.min(COPY_BLOCK_SIZE, remaining));
      if (bytes.length === 0) throw new Error('fichier local plus court que prévu');
      output.writeBytesSync(bytes);
      remaining -= bytes.length;
    }
  } catch (e) {
    deleteQuietly(chunk);
    throw e;
  } finally {
    input.close();
    output.close();
  }
  return chunk;
}

function deleteQuietly(file: File): void {
  try {
    if (file.exists) file.delete();
  } catch {
    // nettoyage au mieux
  }
}

// En-tête de réponse, sans tenir compte de la casse (elle varie selon la
// plateforme).
function headerValue(
  headers: Record<string, string> | undefined,
  name: string
): string | undefined {
  if (!headers) return undefined;
  const wanted = name.toLowerCase();
  const key = Object.keys(headers).find((k) => k.toLowerCase() === wanted);
  return key === undefined ? undefined : headers[key];
}

// Taille d'un fichier local en octets, ou null s'il est illisible.
export function localFileSize(uri: string): number | null {
  try {
    const file = new File(uri);
    return file.exists ? file.size : null;
  } catch {
    return null;
  }
}

// Supprime la copie temporaire d'un fichier choisi pour l'envoi. Ne
// touche qu'aux fichiers situés dans le cache de l'app, jamais à un
// fichier original de l'utilisateur.
export function discardPickedFile(uri: string): void {
  try {
    if (!isInside(uri, Paths.cache)) return;
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // idem : nettoyage au mieux
  }
}

// Fichier de destination d'un téléchargement : nom assaini et dossier
// vérifié, pour qu'un nom venu du serveur (« ../../x », « a/b »...) ne
// puisse pas faire écrire en dehors du dossier des téléchargements.
function downloadDestination(dir: Directory, fileName: string): File {
  const destination = new File(dir, safeLocalFileName(fileName));
  if (stripTrailingSlashes(destination.parentDirectory.uri) !== stripTrailingSlashes(dir.uri)) {
    throw new AgooError(`Nom de fichier refusé : ${fileName}`);
  }
  return destination;
}

// Prépare un dossier vide et renvoie la destination. Ce dossier ne sert qu'à
// ce téléchargement : un précédent, annulé mais pas encore arrêté, ne peut
// pas toucher à son fichier (même nom compris).
export function prepareDownload(fileName: string): File {
  clearDownloads();
  const dir = new Directory(downloadsDirectory(), uniqueName('download'));
  dir.create({ intermediates: true, idempotent: true });
  return downloadDestination(dir, fileName);
}

// Supprime un fichier téléchargé, avec son dossier.
export function discardDownload(uri: string): void {
  if (isInside(uri, downloadsDirectory())) removeDirectory(new File(uri).parentDirectory);
}

// Dossier du téléphone, choisi dans le sélecteur du système ; null si la
// personne y renonce. Rejette si le dossier est inutilisable.
export async function pickSaveFolder(): Promise<SaveFolder | null> {
  let folder: Directory;
  try {
    folder = await Directory.pickDirectoryAsync();
  } catch (e: any) {
    if (/cancel/i.test(`${e?.code} ${e?.message}`)) return null;
    throw e;
  }
  return new SaveFolder({
    names: () => folder.list().flatMap(possibleNames),
    // Vers le dossier lui-même : sur Android, son adresse (content://) ne
    // permet pas de construire le chemin d'un fichier. `copy` et non copySync,
    // qui bloquerait l'écran.
    copy: (uri) => new File(uri).copy(folder),
    rename(uri, name) {
      const file = new File(uri);
      file.moveSync(new File(file.parentDirectory, name));
      return file.uri;
    },
  });
}

// Nom d'un élément d'un dossier choisi. Sur Android, il se lit dans une adresse
// comme « primary:Download/a.pdf », ou « primary:a.pdf » à la racine du
// stockage : dans le doute, les deux lectures.
function possibleNames(entry: File | Directory): string[] {
  try {
    const { name } = entry;
    return [name, name.slice(name.lastIndexOf(':') + 1)];
  } catch {
    return []; // adresse indéchiffrable
  }
}

export const nativeTransfer: FileTransfer = {
  async fileSize(localUri: string): Promise<number> {
    const file = new File(localUri);
    if (!file.exists) throw new Error('fichier introuvable');
    return file.size;
  },

  // Sur iOS, l'envoi natif passe par une session d'arrière-plan (réglage
  // par défaut d'expo-file-system) : le morceau en cours continue de
  // partir quand l'app est mise en pause.
  async upload(url, localUri, { offset, length, headers, onProgress, signal }) {
    const source = new File(localUri);
    // Fichier envoyé en un seul morceau : pas de copie.
    const whole = offset === 0 && length === source.size;
    const body = whole ? source : writeChunk(source, offset, length);
    try {
      const result = await body.upload(url, {
        httpMethod: 'PATCH',
        uploadType: UploadType.BINARY_CONTENT,
        headers,
        signal,
        onProgress: onProgress ? (p) => onProgress(p.bytesSent) : undefined,
      });
      const reached = Number(headerValue(result.headers, 'Upload-Offset'));
      return {
        status: result.status,
        uploadOffset: Number.isFinite(reached) ? reached : undefined,
      };
    } finally {
      if (!whole) deleteQuietly(body);
    }
  },

  // Un nouveau téléchargement a son propre dossier (prepareDownload). Une
  // reprise complète le fichier partiel dans le sien : seul Android sait le
  // faire (sa « donnée de reprise » est la taille déjà écrite, envoyée en
  // Range ; un serveur qui l'ignore renvoie tout, et le fichier est réécrit).
  canResume: Platform.OS === 'android',

  async download(url, fileName, headers, { onProgress, signal, resume, onPartial } = {}) {
    const destination = resume ? new File(resume.uri) : prepareDownload(fileName);
    try {
      const options: DownloadTaskOptions = {
        headers,
        signal,
        onProgress: onProgress && ((p) => onProgress(p.bytesWritten, p.totalBytes)),
      };
      const downloading = resume
        ? DownloadTask.fromSavable(
            {
              url,
              fileUri: destination.uri,
              isDirectory: false,
              resumeData: String(resume.size),
            },
            options
          ).resumeAsync()
        : File.createDownloadTask(url, destination, options).downloadAsync();
      // Annulé : ce que le transfert écrit encore avant de s'arrêter vraiment
      // est supprimé à son tour.
      const cleanUp = () => {
        if (signal?.aborted) discardDownload(destination.uri);
      };
      downloading.then(cleanUp, cleanUp);
      const file = await untilAborted(downloading, signal);
      return { status: 200, file: file ?? undefined };
    } catch (e: any) {
      if (onPartial && !signal?.aborted) {
        // Gardé pour une reprise : c'est le client qui le supprimera.
        onPartial(partialDownload(destination));
      } else {
        discardDownload(destination.uri); // fichier partiel éventuel
      }
      // Une réponse HTTP d'erreur (401, 502...) est rapportée par un
      // statut, comme pour fetch, afin que le client applique le même
      // traitement (session expirée, réveil du serveur).
      const status = httpStatusFromDownloadError(e?.message);
      if (status === null) throw e;
      return { status };
    }
  },

  discardDownload,
};

// Ce qu'un téléchargement coupé a laissé, ou null s'il n'y a rien à reprendre.
function partialDownload(file: File): PartialDownload | null {
  try {
    if (file.exists && file.size > 0) return { uri: file.uri, size: file.size };
  } catch {
    // illisible : rien à reprendre
  }
  discardDownload(file.uri);
  return null;
}

// onSessionExpired reçoit le client dont la session est perdue : ce n'est
// peut-être plus celui de l'app.
export function createAgooClient(
  cfg: AgooConfig,
  onSessionExpired: (client: AgooClient, message: string) => void
): AgooClient {
  const client = new AgooClient(cfg, {
    transfer: nativeTransfer,
    onSessionExpired: (message) => onSessionExpired(client, message),
  });
  return client;
}
