// Téléchargement, avec reprise après une coupure (même principe que les
// envois, voir upload.ts).
//
//  1. Le fichier arrive dans le cache de l'app (FileTransfer.download), avec
//     réveil du serveur sur 502 et reconnexion sur 401 (withRetries) : un
//     jeton expiré pendant une reprise ne fait pas repartir de zéro.
//  2. Coupure réseau : le fichier partiel est gardé. Après une attente
//     (retryDelaysMs), on demande au serveur la taille du fichier (stat).
//     Inchangée, le téléchargement reprend à partir de la taille déjà reçue
//     (en-tête Range, sur Android seulement : canResume) ; changée, il repart
//     de zéro. Une coupure pendant cette demande est un essai raté comme un
//     autre.
//  3. Au plus retryDelaysMs.length nouveaux essais ratés de suite ; des
//     octets reçus remettent le compte à zéro.
//  4. Toute autre erreur (annulation, session perdue, 403, 404...) arrête
//     tout, et le fichier partiel est effacé.
import { delay } from './delay.ts';
import { AgooError, checkCancelled, httpErrorMessage } from './errors.ts';
import { encodePath } from './names.ts';
import type {
  Attempt,
  DownloadOptions,
  FileTransfer,
  LocalFile,
  PartialDownload,
  RequestOptions,
  ResourceItem,
} from './types.ts';

export type DownloadDeps = {
  rootUrl: string;
  transfer: FileTransfer;
  withRetries<T>(
    send: (headers: Record<string, string>) => Promise<Attempt<T>>,
    opts?: RequestOptions & { signal?: AbortSignal }
  ): Promise<T>;
  stat(path: string): Promise<ResourceItem | null>;
  retryDelaysMs: number[];
};

// Coupure réseau : la seule erreur après laquelle on reprend.
function isNetworkError(e: unknown): boolean {
  return e instanceof AgooError && e.network === true && !e.cancelled && !e.sessionExpired;
}

export async function downloadFile(
  deps: DownloadDeps,
  path: string,
  fileName: string,
  opts: DownloadOptions = {}
): Promise<LocalFile> {
  const { transfer } = deps;
  const { signal } = opts;
  const url = `${deps.rootUrl}/api/raw/${encodePath(path)}`;
  // Fichier partiel gardé après une coupure, et taille du fichier sur le
  // serveur, telle qu'il l'a annoncée. (« as » : les deux changent aussi dans
  // les fonctions ci-dessous, ce que TypeScript ne suit pas.)
  let partial = null as PartialDownload | null;
  let serverSize = null as number | null;
  const drop = () => {
    if (partial) transfer.discardDownload(partial.uri);
    partial = null;
  };

  // Essais ratés de suite : des octets reçus remettent le compte à zéro.
  let failures = 0;
  try {
    for (;;) {
      checkCancelled(signal);
      let received = false;
      try {
        if (partial && !transfer.canResume) drop();
        if (partial) {
          const item = await deps.stat(path);
          if (!item) throw new AgooError(httpErrorMessage(404), { status: 404 });
          // Un fichier partiel aussi grand que le fichier : rien à demander
          // après lui (le serveur répondrait 416), on repart de zéro.
          const unchanged =
            serverSize !== null && item.size === serverSize && partial.size < item.size;
          serverSize = item.size;
          if (!unchanged) drop();
        }
        const from = partial?.size ?? 0;
        const file = await deps.withRetries(
          async (headers) => {
            const res = await transfer.download(url, fileName, headers, {
              signal,
              resume: partial ?? undefined,
              onPartial: (kept) => (partial = kept),
              onProgress: (got, total) => {
                if (got > from) received = true;
                if (total > 0) serverSize = total;
                opts.onProgress?.(got, total);
              },
            });
            return { status: res.status, value: res.file };
          },
          { signal }
        );
        if (!file) throw new AgooError('Téléchargement interrompu');
        return file;
      } catch (e) {
        checkCancelled(signal);
        if (received) failures = 0;
        if (!isNetworkError(e) || failures >= deps.retryDelaysMs.length) throw e;
        opts.onWaiting?.(true);
        await delay(deps.retryDelaysMs[failures], signal);
        checkCancelled(signal);
        opts.onWaiting?.(false);
        failures += 1;
      }
    }
  } catch (e) {
    drop();
    throw e;
  }
}
