import * as DocumentPicker from 'expo-document-picker';
import { useState } from 'react';
import { formatBytes, joinPath, userMessage, type ResourceItem, type Usage } from '../agoo';
import { discardPickedFile, localFileSize } from '../files';
import type { Sheets } from '../sheets';
import { requestTransferNotificationPermission } from '../transferNotification';
import { pendingBytes, type TransferQueue } from '../transferQueue';
import { fitsInCache, uploadRoom, USAGE_CHECK_MS, within, type UsageState } from '../usage';

type PickedFile = { name: string; uri: string; size: number };

type Options = {
  queue: TransferQueue;
  uploadAccount: string;
  sheets: Sheets;
  // Dossier affiché : c'est là que partent les fichiers.
  path: string;
  items: ResourceItem[];
  usage: UsageState;
  readUsage: () => Promise<Usage>;
};

function discardFiles(files: PickedFile[]): void {
  files.forEach((file) => discardPickedFile(file.uri));
}

// Choix de fichiers du téléphone, et leur ajout à la file d'envois.
export function useFilePicker(options: Options) {
  const { queue, uploadAccount, sheets, path, items, usage, readUsage } = options;
  // Espace en cours de vérification avant un envoi.
  const [checkingRoom, setCheckingRoom] = useState(false);

  // Fichiers choisis ajoutés à la file d'envois : ils partent l'un après
  // l'autre, même si l'on change de dossier, et reprennent après une
  // coupure ou au prochain lancement de l'app.
  function enqueueFiles(files: PickedFile[], folder: string, override: boolean) {
    const errors: string[] = [];
    for (const file of files) {
      try {
        queue.enqueue({
          name: file.name,
          folder,
          remotePath: joinPath(folder, file.name),
          pickedUri: file.uri,
          override,
          size: file.size,
        });
      } catch (e) {
        discardPickedFile(file.uri);
        errors.push(
          `${file.name} : ${userMessage(e, 'copie impossible sur le téléphone (espace plein ?)')}`
        );
      }
    }
    if (errors.length === 0) return;
    sheets.ask({ title: "Impossible d'ajouter à la file d'envoi", message: errors.join('\n') });
  }

  // Place dans le cache du serveur, vérifiée comme le fait le client
  // Python de référence (10 % gardés en réserve), envois déjà en file
  // compris. S'il n'y en a pas assez, on prévient et l'utilisateur choisit ;
  // si l'espace est inconnu (réponse trop longue à venir), rien n'est bloqué.
  async function confirmCacheRoom(files: PickedFile[]): Promise<boolean> {
    let current: Usage | null = usage.status === 'ready' ? usage.usage : null;
    setCheckingRoom(true);
    try {
      current = await within(readUsage(), USAGE_CHECK_MS);
    } catch {
      // Espace illisible : on garde la dernière valeur connue.
    } finally {
      setCheckingRoom(false);
    }
    const total = files.reduce((sum, f) => sum + f.size, 0);
    // La file a pu avancer pendant l'attente : on lit son état du moment.
    const snapshot = queue.getSnapshot();
    const waiting = pendingBytes(
      snapshot.entries.filter((e) => e.account === uploadAccount),
      snapshot.progress
    );
    if (fitsInCache(current, waiting + total) !== false) return true;
    const room = uploadRoom(current) ?? 0;
    const what =
      files.length > 1 ? `Les ${files.length} fichiers choisis font` : 'Le fichier choisi fait';
    const waitingText =
      waiting > 0 ? `, en plus des ${formatBytes(waiting)} qui attendent déjà de partir` : '';
    const roomText =
      room > 0 ? `n'a plus que ${formatBytes(room)} de libre` : "n'a plus de place libre";
    return sheets.ask({
      title: 'Pas assez de place dans le cache',
      message: `${what} ${formatBytes(total)}${waitingText}, mais le cache du serveur ${roomText} pour les envois (10 % sont gardés en réserve). L'envoi risque d'être refusé.`,
      accept: { label: 'Envoyer quand même', icon: 'cloud-upload-outline' },
    });
  }

  function confirmReplace(conflicts: PickedFile[]): Promise<boolean> {
    const single = conflicts.length === 1;
    return sheets.ask({
      title: single ? 'Ce fichier existe déjà' : `${conflicts.length} fichiers existent déjà`,
      message: single
        ? `Un fichier « ${conflicts[0].name} » est déjà dans ce dossier. Le remplacer par celui de ton téléphone ? L'ancien peut être effacé dès le début de l'envoi, même si celui-ci n'aboutit pas.`
        : `${conflicts.map((f) => `« ${f.name} »`).join(', ')} sont déjà dans ce dossier. Les remplacer par ceux de ton téléphone ? Les anciens peuvent être effacés dès le début de l'envoi, même si celui-ci n'aboutit pas.`,
      accept: { label: 'Remplacer', icon: 'swap-horizontal-outline', destructive: true },
      cancelLabel: single ? 'Annuler' : 'Ne pas les envoyer',
    });
  }

  // Le dossier et son contenu sont ceux du moment où l'on a touché
  // « Envoyer », même si l'on navigue entre-temps.
  async function pickFiles() {
    const picked = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: true,
    });
    if (picked.canceled || !picked.assets?.length) return;
    const files: PickedFile[] = picked.assets.map((a) => ({
      name: a.name,
      uri: a.uri,
      size: localFileSize(a.uri) ?? a.size ?? 0,
    }));
    if (!(await confirmCacheRoom(files))) {
      discardFiles(files);
      return;
    }
    // Android 13+ : autorisation de la notification de transfert, demandée
    // une seule fois.
    await requestTransferNotificationPermission();

    // Fichiers du même nom déjà dans le dossier : on demande avant de les
    // remplacer. Les autres partent tout de suite.
    const existing = new Set(items.filter((i) => !i.isDir).map((i) => i.name));
    const conflicts = files.filter((f) => existing.has(f.name));
    const others = files.filter((f) => !existing.has(f.name));
    enqueueFiles(others, path, false);
    if (conflicts.length === 0) return;
    if (await confirmReplace(conflicts)) enqueueFiles(conflicts, path, true);
    else discardFiles(conflicts);
  }

  return { pickFiles, checkingRoom };
}
