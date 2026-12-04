// Fichiers locaux : transferts natifs (expo-file-system) pour le client
// agOO, et nettoyage des fichiers temporaires de l'app.
import { Directory, File, Paths, UploadType } from 'expo-file-system';
import {
  AgooClient,
  httpStatusFromDownloadError,
  safeLocalFileName,
  type AgooConfig,
  type FileTransfer,
} from './agoo';

// Sous-dossier du cache réservé aux téléchargements : il est vidé avant
// chaque nouveau téléchargement, à la déconnexion et au démarrage.
const DOWNLOADS_DIR = 'agoo-downloads';
// Dossier où expo-document-picker copie les fichiers choisis
// (copyToCacheDirectory: true), sur iOS comme sur Android.
const PICKER_CACHE_DIR = 'DocumentPicker';

function stripTrailingSlashes(uri: string): string {
  return uri.replace(/\/+$/, '');
}

function isInside(childUri: string, parent: Directory): boolean {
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

// Nettoyage complet des fichiers temporaires de l'app.
export function clearTemporaryFiles(): void {
  clearDownloads();
  clearPickedFiles();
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
export function downloadDestination(fileName: string): File {
  const dir = downloadsDirectory();
  const destination = new File(dir, safeLocalFileName(fileName));
  if (stripTrailingSlashes(destination.parentDirectory.uri) !== stripTrailingSlashes(dir.uri)) {
    throw new Error(`Nom de fichier refusé : ${fileName}`);
  }
  return destination;
}

// Prépare un dossier de téléchargements vide et renvoie la destination.
export function prepareDownload(fileName: string): File {
  clearDownloads();
  downloadsDirectory().create({ intermediates: true, idempotent: true });
  return downloadDestination(fileName);
}

export const nativeTransfer: FileTransfer = {
  async fileSize(localUri: string): Promise<number> {
    const file = new File(localUri);
    if (!file.exists) throw new Error('fichier introuvable');
    return file.size;
  },

  async upload(url, localUri, { method, headers }) {
    const result = await new File(localUri).upload(url, {
      httpMethod: method,
      uploadType: UploadType.BINARY_CONTENT,
      headers,
    });
    return { status: result.status };
  },

  async download(url, fileName, headers) {
    const destination = prepareDownload(fileName);
    try {
      const file = await File.createDownloadTask(url, destination, { headers }).downloadAsync();
      return { status: 200, file: file ?? undefined };
    } catch (e: any) {
      // Une réponse HTTP d'erreur (401, 502...) est rapportée par un
      // statut, comme pour fetch, afin que le client applique le même
      // traitement (session expirée, réveil du serveur).
      const status = httpStatusFromDownloadError(e?.message);
      if (status === null) throw e;
      clearDownloads(); // fichier partiel éventuel (Android)
      return { status };
    }
  },
};

export function createAgooClient(
  cfg: AgooConfig,
  onSessionExpired: (message: string) => void
): AgooClient {
  return new AgooClient(cfg, { transfer: nativeTransfer, onSessionExpired });
}
