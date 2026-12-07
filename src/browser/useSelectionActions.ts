import { useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';
import { isSessionExpiredError, type AgooApi, type ResourceItem } from '../agoo';
import { runBatch } from '../batch';
import { fileState } from '../folderView';
import type { Sheets } from '../sheets';
import type { IconName } from '../ui/Button';
import {
  describeIncomplete,
  RECALL_TEXTS,
  recallQuestion,
  type BatchTexts,
} from './selectionTexts';
import type { MeasureRoom } from './useCacheRoom';
import type { Selection } from './useSelection';

// Bouton du bas de l'écran : ce qu'il fait, et de combien de fichiers.
export type SelectionAction = {
  label: string;
  icon: IconName;
  files: ResourceItem[];
  run: () => void;
};

type Options = {
  client: AgooApi;
  sheets: Sheets;
  selection: Selection;
  measureRoom: MeasureRoom;
  // Dossier affiché au moment de l'appel.
  currentPath: () => string;
  folderChanged: (folder: string) => void;
  onDone: (message: string) => void;
};

// Actions sur les fichiers choisis, une seule à la fois.
export function useSelectionActions(options: Options) {
  const { client, sheets, selection, measureRoom, currentPath, folderChanged, onDone } = options;
  // Action en cours, question qui la précède comprise.
  const busy = useRef(false);
  const abort = useRef<AbortController | null>(null);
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

  async function oneAtATime(action: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    try {
      await action();
    } finally {
      busy.current = false;
    }
  }

  // Fait l'action sur chaque fichier, dit ce qu'il en est, puis relit le
  // dossier.
  async function runAll(
    texts: BatchTexts,
    files: ResourceItem[],
    action: (file: ResourceItem) => Promise<void>
  ) {
    const folder = currentPath();
    const controller = new AbortController();
    abort.current = controller;
    selection.keep(files);
    const result = await runBatch(files, action, {
      signal: controller.signal,
      onStart: (rank) => setBatchProgress(`${texts.doing} : ${rank} sur ${files.length}`),
      onDone: selection.settle,
    });
    abort.current = null;
    setBatchProgress(null);
    const { done, remaining, error } = result;
    if (isSessionExpiredError(error)) return;
    if (error !== undefined) {
      const kept = remaining.some(selection.hasNow);
      sheets.ask({ title: texts.incomplete, message: describeIncomplete(texts, result, kept) });
    } else if (remaining.length > 0) {
      onDone(`Arrêté : ${texts.count(done.length)} sur ${files.length}.`);
    } else {
      onDone([`${texts.count(done.length)}.`, texts.next].filter(Boolean).join(' '));
    }
    folderChanged(folder);
  }

  const archived = selection.items.filter((item) => fileState(item) === 'archived');

  async function recall() {
    const room = await measureRoom();
    // Le choix a pu changer pendant ce temps.
    const files = archived.filter(selection.hasNow);
    if (files.length === 0) return;
    const others = selection.items.filter(selection.hasNow).length - files.length;
    if (!(await sheets.ask(recallQuestion(files, others, room)))) return;
    await runAll(RECALL_TEXTS, files, (file) => client.requestUnarchive(file.path));
  }

  const actions: SelectionAction[] = [
    {
      label: 'Rappeler',
      icon: 'arrow-undo-outline',
      files: archived,
      run: () => oneAtATime(recall),
    },
  ];

  return { actions, batchProgress, cancel };
}
