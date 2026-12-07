import * as DocumentPicker from 'expo-document-picker';
import { useRef } from 'react';
import { formatBytes, joinPath, userMessage, type ResourceItem } from '../agoo';
import { discardPickedFile, localFileSize } from '../files';
import type { Sheets } from '../sheets';
import { requestTransferNotificationPermission } from '../transferNotification';
import type { TransferQueue } from '../transferQueue';
import { describeRoom, type MeasureRoom } from './useCacheRoom';

type PickedFile = { name: string; uri: string; size: number };

type Options = {
  queue: TransferQueue;
  sheets: Sheets;
  // Dossier affiché : c'est là que partent les fichiers.
  path: string;
  items: ResourceItem[];
  measureRoom: MeasureRoom;
};

function discardFiles(files: PickedFile[]): void {
  files.forEach((file) => discardPickedFile(file.uri));
}

// Choix de fichiers du téléphone, et leur ajout à la file d'envois.
export function useFilePicker(options: Options) {
  const { queue, sheets, path, items, measureRoom } = options;
  const picking = useRef(false);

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

  // Pas assez de place dans le cache du serveur : on prévient, et
  // l'utilisateur choisit.
  async function confirmCacheRoom(files: PickedFile[]): Promise<boolean> {
    const total = files.reduce((sum, f) => sum + f.size, 0);
    const { fits, room, waiting } = await measureRoom();
    if (fits(total)) return true;
    const what =
      files.length > 1 ? `Les ${files.length} fichiers choisis font` : 'Le fichier choisi fait';
    const waitingText =
      waiting > 0 ? `, en plus des ${formatBytes(waiting)} qui attendent déjà de partir` : '';
    return sheets.ask({
      title: 'Pas assez de place dans le cache',
      message: `${what} ${formatBytes(total)}${waitingText}, mais le cache du serveur ${describeRoom(room)} pour les envois (10 % sont gardés en réserve). L'envoi risque d'être refusé.`,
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

  // Sélecteur de fichiers du téléphone : un seul à la fois (un second toucher
  // pendant qu'il s'ouvre le ferait échouer).
  async function openPicker() {
    if (picking.current) return null;
    picking.current = true;
    try {
      return await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: true });
    } catch {
      sheets.ask({
        title: 'Impossible de choisir un fichier',
        message: "Le sélecteur du téléphone n'a pas répondu. Réessaie.",
      });
      return null;
    } finally {
      picking.current = false;
    }
  }

  // Le dossier et son contenu sont ceux du moment où l'on a touché
  // « Envoyer », même si l'on navigue entre-temps.
  async function pickFiles() {
    const picked = await openPicker();
    if (!picked || picked.canceled || !picked.assets?.length) return;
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

  return { pickFiles };
}
