// File d'envois de l'app : la file (transferQueue.ts) branchée sur le
// stockage de l'appareil, la notification Android et le cycle de vie de
// l'app.
//
// - La liste des envois est enregistrée dans Documents/agoo-transfers.json
//   (compte, nom, taille, dossier de destination, état ; aucun identifiant).
// - Les fichiers en attente sont rangés dans Documents/agoo-uploads :
//   contrairement au cache, ce dossier n'est jamais vidé par l'app ni par
//   le système. Chaque fichier y est supprimé dès qu'il est envoyé ou que
//   son envoi est annulé.
import { Directory, File, Paths } from 'expo-file-system';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { AgooApi } from './agoo';
import { isInside } from './files';
import { createQueueStore } from './queueStore';
import { setTransferNotification } from './transferNotification';
import {
  TransferQueue,
  type QueueFiles,
  type UploadEntry,
  type UploadProgress,
} from './transferQueue';
import { UploadRetry } from './uploadRetry';

export { accountKey, DEMO_ACCOUNT } from './transferQueue';
export type { UploadEntry, UploadProgress } from './transferQueue';

// La liste, et sa copie le temps d'une écriture (voir queueStore.ts).
const QUEUE_FILES = { main: 'agoo-transfers.json', copy: 'agoo-transfers.new.json' };
const UPLOADS_DIR = 'agoo-uploads';

function queueFile(name: keyof typeof QUEUE_FILES): File {
  return new File(Paths.document, QUEUE_FILES[name]);
}

function uploadsDirectory(): Directory {
  return new Directory(Paths.document, UPLOADS_DIR);
}

const store = createQueueStore({
  read(name) {
    const file = queueFile(name);
    return file.exists ? file.textSync() : null;
  },
  writeCopy(content) {
    const file = queueFile('copy');
    if (!file.exists) file.create({ intermediates: true });
    file.writeSync(content);
  },
  replaceWithCopy() {
    queueFile('copy').moveSync(queueFile('main'), { overwrite: true });
  },
  remove(name) {
    const file = queueFile(name);
    if (file.exists) file.delete();
  },
});

const files: QueueFiles = {
  keep(pickedUri, id) {
    const dir = uploadsDirectory();
    dir.create({ intermediates: true, idempotent: true });
    const destination = new File(dir, id);
    const picked = new File(pickedUri);
    // La copie faite par le sélecteur (cache de l'app) est déplacée, sans
    // nouvelle copie ; un fichier situé ailleurs est copié.
    if (isInside(pickedUri, Paths.cache)) {
      try {
        picked.moveSync(destination, { overwrite: true });
        return destination.uri;
      } catch {
        // déplacement impossible : copie, puis suppression de l'original
      }
      picked.copySync(destination, { overwrite: true });
      picked.delete();
    } else {
      picked.copySync(destination, { overwrite: true });
    }
    return destination.uri;
  },
  discard(localUri) {
    // Uniquement nos propres copies, jamais un fichier de l'utilisateur.
    if (!isInside(localUri, uploadsDirectory())) return;
    const file = new File(localUri);
    if (file.exists) file.delete();
  },
  removeOrphans(keep) {
    const dir = uploadsDirectory();
    if (!dir.exists) return;
    // Comparaison par nom (l'identifiant de l'envoi) : l'écriture d'une
    // même URI peut varier d'une API à l'autre.
    const kept = new Set(keep.map((uri) => uri.replace(/\/+$/, '').split('/').pop()));
    for (const item of dir.list()) {
      if (!kept.has(item.name)) item.delete();
    }
  },
};

let queue: TransferQueue | null = null;

export function uploadQueue(): TransferQueue {
  if (!queue) {
    queue = new TransferQueue({
      store,
      files,
      notifier: {
        update: (info) => setTransferNotification('uploads', { ...info, kind: 'upload' }),
        stop: () => setTransferNotification('uploads', null),
      },
    });
  }
  return queue;
}

// Branche la file sur le client connecté (App). Au retour dans l'app, les
// envois coupés (réseau, serveur indisponible) repartent d'eux-mêmes ; tant
// qu'elle reste ouverte, uploadRetry.ts s'en charge.
export function useUploadQueue(client: AgooApi | null, account: string | null): TransferQueue {
  const q = uploadQueue();
  useEffect(() => {
    q.setClient(client, account);
  }, [q, client, account]);
  useEffect(() => {
    const retry = new UploadRetry(q);
    const sub = AppState.addEventListener('change', (state) => {
      retry.setActive(state === 'active');
      if (state === 'active') q.retryNetworkFailures();
    });
    return () => {
      sub.remove();
      retry.stop();
    };
  }, [q]);
  return q;
}

// Envois du compte connecté et avancement de celui en cours (écrans).
export function useUploads(
  q: TransferQueue,
  account: string
): { entries: UploadEntry[]; progress: Record<string, UploadProgress> } {
  const snapshot = useSyncExternalStore(q.subscribe, q.getSnapshot);
  const entries = useMemo(
    () => snapshot.entries.filter((e) => e.account === account),
    [snapshot.entries, account]
  );
  return { entries, progress: snapshot.progress };
}
