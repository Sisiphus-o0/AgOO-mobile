import { useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';
import {
  AgooError,
  isInFolder,
  isSamePath,
  isSessionExpiredError,
  type AgooApi,
  type ResourceItem,
} from '../agoo';
import { runBatch, type BatchResult } from '../batch';
import type { DownloadManager } from '../download';
import { pickSaveFolder } from '../files';
import { fileState } from '../folderView';
import type { SaveFolder } from '../saveFolder';
import type { Sheets } from '../sheets';
import { requestTransferNotificationPermission } from '../transferNotification';
import type { IconName } from '../ui/Button';
import {
  DELETE_TEXTS,
  deleteQuestion,
  describeIncomplete,
  RECALL_TEXTS,
  recallQuestion,
  SAVE_TEXTS,
  type BatchTexts,
  type ChangeTexts,
} from './selectionTexts';
import { busyDownload } from './transferTexts';
import type { MeasureRoom } from './useCacheRoom';
import type { useFolder } from './useFolder';
import type { Selection } from './useSelection';

// Bouton du bas de l'écran : ce qu'il fait, et de combien de fichiers.
export type SelectionAction = {
  label: string;
  icon: IconName;
  files: ResourceItem[];
  destructive?: boolean;
  run: () => void;
};

type Options = {
  client: AgooApi;
  sheets: Sheets;
  selection: Selection;
  downloads: DownloadManager;
  measureRoom: MeasureRoom;
  folder: ReturnType<typeof useFolder>;
  refreshUsage: () => void;
  onDone: (message: string) => void;
};

// Dernière vérification avant de supprimer : un fichier, directement dans le
// dossier où il a été choisi. Jamais un dossier (d'après son choix ou la
// dernière liste lue) ni la racine (un chemin vide) : tout leur contenu
// partirait avec.
function checkDeletable(file: ResourceItem, folder: string, latest: ResourceItem[]): void {
  const isFolderNow = latest.some((item) => item.isDir && isSamePath(item.path, file.path));
  if (file.isDir || isFolderNow || !isInFolder(file.path, folder)) {
    throw new AgooError(`« ${file.name} » n'est pas un fichier de ce dossier.`);
  }
}

// Actions sur les fichiers choisis, une seule à la fois.
export function useSelectionActions(options: Options) {
  const { client, sheets, selection, downloads, measureRoom, folder, refreshUsage, onDone } =
    options;
  // Action en cours, question qui la précède comprise.
  const abort = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);

  // Écran disparu (déconnexion, session perdue) : les fichiers suivants ne
  // partent pas.
  useEffect(() => () => abort.current?.abort(), [client]);

  // Arrête tout : le choix des fichiers, et l'action qui serait en cours.
  function cancel() {
    abort.current?.abort();
    selection.stop();
  }

  // Bouton retour Android. Le dernier enregistré est appelé en premier, donc
  // avant de fermer la recherche ou de remonter d'un dossier.
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;
  useEffect(() => {
    if (!selection.active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      cancelRef.current();
      return true;
    });
    return () => sub.remove();
  }, [selection.active]);

  // signal : action annulée, ou écran disparu.
  async function oneAtATime(action: (signal: AbortSignal) => Promise<void>) {
    if (abort.current) return;
    abort.current = new AbortController();
    setBusy(true);
    try {
      await action(abort.current.signal);
    } finally {
      abort.current = null;
      setBusy(false);
    }
  }

  // Dit comment une action s'est terminée. Session perdue : l'écran de
  // connexion s'en charge.
  function report(texts: BatchTexts, result: BatchResult<ResourceItem>) {
    const { done, remaining, error } = result;
    if (isSessionExpiredError(error)) return;
    if (error !== undefined) {
      const kept = remaining.some(selection.hasNow);
      sheets.ask({ title: texts.incomplete, message: describeIncomplete(texts, result, kept) });
    } else if (remaining.length > 0) {
      onDone(`Arrêté : ${texts.count(done.length)} sur ${done.length + remaining.length}.`);
    } else {
      onDone([`${texts.count(done.length)}.`, texts.next].filter(Boolean).join(' '));
    }
  }

  // Change chaque fichier sur le serveur, dit ce qu'il en est, puis relit le
  // dossier et l'espace.
  async function changeAll(
    signal: AbortSignal,
    texts: ChangeTexts,
    files: ResourceItem[],
    change: (file: ResourceItem) => Promise<void>
  ) {
    const path = folder.currentPath();
    selection.keep(files);
    const result = await runBatch(files, change, {
      signal,
      onStart: (rank) => setBatchProgress(`${texts.doing} : ${rank} sur ${files.length}`),
      onDone: selection.settle,
    });
    setBatchProgress(null);
    report(texts, result);
    if (isSessionExpiredError(result.error)) return;
    refreshUsage();
    folder.folderChanged(path);
  }

  const archived = selection.items.filter((item) => fileState(item) === 'archived');

  async function recall(signal: AbortSignal) {
    const room = await measureRoom();
    // Le choix a pu changer pendant ce temps.
    const files = archived.filter(selection.hasNow);
    if (files.length === 0) return;
    const others = selection.items.filter(selection.hasNow).length - files.length;
    if (!(await sheets.ask(recallQuestion(files, others, room)))) return;
    await changeAll(signal, RECALL_TEXTS, files, (file) => client.requestUnarchive(file.path));
  }

  // Supprime exactement les fichiers annoncés par la question.
  async function remove(signal: AbortSignal) {
    const files = selection.items;
    const path = folder.currentPath();
    if (!(await sheets.ask(deleteQuestion(files)))) return;
    await changeAll(signal, DELETE_TEXTS, files, async (file) => {
      checkDeletable(file, path, folder.currentItems());
      try {
        await client.deleteFile(file.path);
      } catch (e) {
        // Déjà absent du serveur : c'est ce qu'on voulait.
        if (!(e instanceof AgooError && e.status === 404)) throw e;
      }
    });
  }

  const online = selection.items.filter((item) => fileState(item) === 'online');

  // Enregistre les fichiers disponibles dans un dossier du téléphone.
  async function save(signal: AbortSignal) {
    if (downloads.busyWith !== null) {
      sheets.ask(busyDownload(downloads.busyWith));
      return;
    }
    let target: SaveFolder | null;
    try {
      target = await pickSaveFolder();
    } catch {
      sheets.ask({
        title: 'Dossier inutilisable',
        message: "Impossible d'enregistrer dans ce dossier. Essaie avec un autre.",
      });
      return;
    }
    if (!target) return;
    await requestTransferNotificationPermission();
    if (signal.aborted) return;
    selection.keep(online);
    const stop = () => downloads.cancel();
    signal.addEventListener('abort', stop);
    const result = await downloads.saveAll(client, online, target, selection.settle);
    signal.removeEventListener('abort', stop);
    if (result === 'busy') sheets.ask(busyDownload(downloads.busyWith));
    else report(SAVE_TEXTS, result);
  }

  const actions: SelectionAction[] = [
    {
      label: 'Enregistrer',
      icon: 'download-outline',
      files: online,
      run: () => oneAtATime(save),
    },
    {
      label: 'Rappeler',
      icon: 'arrow-undo-outline',
      files: archived,
      run: () => oneAtATime(recall),
    },
    {
      label: 'Supprimer',
      icon: 'trash-outline',
      destructive: true,
      files: selection.items,
      run: () => oneAtATime(remove),
    },
  ];

  return { actions, busy, batchProgress, cancel };
}
