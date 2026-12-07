// Enregistrement de la file d'envois : une app tuée au milieu d'une écriture
// ne perd pas la liste. Sans dépendance à l'exécution (testé sous Node, voir
// test/queueStore.test.ts) : le disque est fourni par uploads.ts.
//
// La nouvelle liste est d'abord écrite dans un fichier voisin, puis celui-ci
// remplace l'ancien. Ni l'écriture ni le remplacement ne sont d'un seul
// tenant (sur iOS, l'ancien fichier est supprimé avant le déplacement du
// nouveau), mais à chaque instant l'un des deux fichiers est complet.
import type { QueueStore, UploadEntry } from './transferQueue';

type QueueFile = 'main' | 'copy';

export interface QueueDisk {
  // Contenu d'un fichier, ou null s'il n'existe pas.
  read(file: QueueFile): string | null;
  writeCopy(content: string): void;
  // La copie prend la place de la liste.
  replaceWithCopy(): void;
  // Sans effet si le fichier n'existe pas.
  remove(file: QueueFile): void;
}

const STATES = new Set(['queued', 'running', 'failed']);

// Entrée relue depuis le fichier : on ne garde que ce qui est complet.
function isEntry(v: any): v is UploadEntry {
  return (
    v != null &&
    typeof v.id === 'string' &&
    typeof v.account === 'string' &&
    typeof v.name === 'string' &&
    typeof v.folder === 'string' &&
    typeof v.remotePath === 'string' &&
    typeof v.localUri === 'string' &&
    typeof v.override === 'boolean' &&
    typeof v.created === 'boolean' &&
    STATES.has(v.state) &&
    typeof v.addedAt === 'number'
  );
}

// Liste contenue dans un fichier, ou null s'il est absent ou illisible
// (écriture interrompue : un JSON tronqué n'est jamais valable).
function parse(content: string | null): UploadEntry[] | null {
  if (content === null) return null;
  try {
    const data = JSON.parse(content);
    return Array.isArray(data?.uploads) ? data.uploads.filter(isEntry) : null;
  } catch {
    return null;
  }
}

export function createQueueStore(disk: QueueDisk): QueueStore {
  // Copie complète qui n'a pas pu prendre la place de la liste (app tuée,
  // déplacement refusé). Elle le fait avant toute nouvelle écriture :
  // l'écraser d'abord pourrait ne laisser aucun fichier complet.
  let copyIsNewest = false;

  function settleCopy(): void {
    if (!copyIsNewest) return;
    disk.replaceWithCopy();
    copyIsNewest = false;
  }

  return {
    load() {
      // La copie d'abord : complète, elle est plus récente que la liste.
      const copy = disk.read('copy');
      const copied = parse(copy);
      if (copied) {
        copyIsNewest = true;
        try {
          settleCopy();
        } catch {
          // Nouvel essai à la prochaine écriture.
        }
        return copied;
      }
      const main = disk.read('main');
      const entries = parse(main);
      if (entries) return entries;
      if (copy !== null || main !== null) throw new Error("file d'envois illisible");
      return [];
    },
    save(entries) {
      if (entries.length === 0) {
        // La copie d'abord : restée seule, elle serait relue à la place de
        // la liste.
        disk.remove('copy');
        copyIsNewest = false;
        disk.remove('main');
        return;
      }
      settleCopy();
      disk.writeCopy(JSON.stringify({ version: 1, uploads: entries }));
      copyIsNewest = true;
      settleCopy();
    },
  };
}
