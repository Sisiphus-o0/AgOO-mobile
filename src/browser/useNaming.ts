import { useState } from 'react';
import { isSamePath, type AgooApi, type ResourceItem } from '../agoo';
import { fileState } from '../folderView';
import type { Sheets } from '../sheets';
import type { UploadEntry } from '../uploads';

// Ce que la feuille du nom doit faire : créer un dossier, ou renommer un
// fichier.
export type NameRequest =
  { kind: 'folder'; parent: string } | { kind: 'rename'; item: ResourceItem };

type Deps = {
  client: AgooApi;
  sheets: Sheets;
  folder: { currentPath: () => string; folderChanged: (folder: string) => Promise<void> };
  // Action sur un fichier du dossier (voir BrowserScreen).
  runFileAction: (
    item: ResourceItem,
    action: () => Promise<unknown>,
    doneMessage: string
  ) => Promise<void>;
  refreshUsage: () => void;
  onActivity: (text: string | null) => void;
  onDone: (text: string) => void;
  onError: (e: unknown) => void;
};

// « Renommer » : seulement un fichier disponible, qui n'est ni dans la file
// d'envois ni en cours de téléchargement.
export function canRename(
  item: ResourceItem,
  uploads: readonly UploadEntry[],
  downloadingPath: string | undefined
): boolean {
  return (
    fileState(item) === 'online' &&
    !(downloadingPath !== undefined && isSamePath(downloadingPath, item.path)) &&
    !uploads.some((entry) => isSamePath(entry.remotePath, item.path))
  );
}

// Nouveau dossier (menu ⋯) et nouveau nom d'un fichier (sa feuille). Le nom
// se saisit dans NameSheet ; ensuite, le dossier et l'espace sont relus.
export function useNaming(deps: Deps) {
  const { client, sheets, folder, runFileAction, refreshUsage, onActivity, onDone, onError } = deps;
  const [request, setRequest] = useState<NameRequest | null>(null);
  // Change à chaque ouverture : la feuille repart d'un champ neuf.
  const [opening, setOpening] = useState(0);

  function ask(next: NameRequest) {
    setRequest(next);
    setOpening((n) => n + 1);
    sheets.open('name');
  }

  async function createFolder(parent: string, name: string) {
    onActivity('Création du dossier…');
    try {
      await client.createFolder(parent, name);
      onDone(`Le dossier « ${name} » a été créé.`);
      refreshUsage();
      await folder.folderChanged(parent);
    } catch (e) {
      onError(e);
    } finally {
      onActivity(null);
    }
  }

  function confirm(chosen: NameRequest, name: string) {
    if (chosen.kind === 'folder') return createFolder(chosen.parent, name);
    const { item } = chosen;
    return runFileAction(
      item,
      async () => {
        await client.renameFile(item.path, name);
        refreshUsage();
      },
      `« ${item.name} » s'appelle maintenant « ${name} ».`
    );
  }

  return {
    request,
    opening,
    newFolder: () => ask({ kind: 'folder', parent: folder.currentPath() }),
    rename: (item: ResourceItem) => ask({ kind: 'rename', item }),
    confirm,
  };
}
