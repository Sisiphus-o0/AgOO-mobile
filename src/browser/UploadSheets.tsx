import React, { useEffect, useState } from 'react';
import { shouldDeleteRemoteAfterCancel, type TransferQueue } from '../transferQueue';
import ActionSheet, { type SheetAction } from '../ui/ActionSheet';
import type { SheetControls } from '../ui/useSheets';
import type { UploadEntry, UploadProgress } from '../uploads';
import { countUploads, describeUpload, sortUploads } from './transferTexts';

type Props = Pick<SheetControls, 'sheets' | 'sheetProps'> & {
  queue: TransferQueue;
  uploads: UploadEntry[];
  progress: Record<string, UploadProgress>;
  // Supprime du serveur le fichier incomplet d'un envoi annulé.
  onDeleteRemote: (entry: UploadEntry) => void;
};

const ICONS: Record<UploadEntry['state'], SheetAction['icon']> = {
  running: 'cloud-upload-outline',
  queued: 'time-outline',
  failed: 'alert-circle-outline',
};

// Ce que devient le fichier distant d'un envoi qu'on annule.
function cancelHint(entry: UploadEntry): string | undefined {
  if (shouldDeleteRemoteAfterCancel(entry)) return 'Le fichier incomplet sera supprimé du serveur.';
  if (!entry.created) return undefined;
  return "Rien n'est supprimé du serveur. Si l'ancien fichier a déjà été remplacé en partie, renvoie-le.";
}

// Feuilles des envois : leur liste, puis celui qu'on y choisit.
export default function UploadSheets(props: Props) {
  const { sheets, sheetProps, queue, uploads, progress, onDeleteRemote } = props;

  // L'envoi affiché dans sa feuille suit la file (avancement, état) ; la
  // feuille se ferme s'il n'y est plus (terminé).
  const [chosen, setChosen] = useState<UploadEntry | null>(null);
  const live = chosen ? uploads.find((e) => e.id === chosen.id) : undefined;
  useEffect(() => {
    if (chosen && !live) sheets.close('upload');
  }, [sheets, chosen, live]);
  useEffect(() => {
    if (uploads.length === 0) sheets.close('uploads');
  }, [sheets, uploads.length]);

  // Annule un envoi. S'il avait commencé, le fichier incomplet est
  // supprimé du serveur ; sauf pour un remplacement, où la suppression
  // effacerait aussi le fichier d'origine (voir shouldDeleteRemoteAfterCancel).
  function cancel(entry: UploadEntry) {
    const removed = queue.remove(entry.id);
    if (removed && shouldDeleteRemoteAfterCancel(removed)) onDeleteRemote(removed);
  }

  function actionsFor(entry: UploadEntry | undefined): SheetAction[] {
    if (!entry) return [];
    const actions: SheetAction[] = [];
    if (entry.state === 'failed' && entry.failure === 'conflict') {
      actions.push({
        label: 'Remplacer le fichier existant',
        icon: 'swap-horizontal-outline',
        hint: "L'ancien fichier peut être effacé dès le début de l'envoi.",
        onPress: () => queue.retry(entry.id, { override: true }),
      });
    } else if (entry.state === 'failed') {
      actions.push({ label: 'Réessayer', icon: 'refresh', onPress: () => queue.retry(entry.id) });
    }
    actions.push({
      label: "Annuler l'envoi",
      icon: 'close-circle-outline',
      destructive: true,
      hint: cancelHint(entry),
      onPress: () => cancel(entry),
    });
    return actions;
  }

  const { running } = sortUploads(uploads);
  return (
    <>
      <ActionSheet
        {...sheetProps('uploads')}
        title="Envois"
        subtitle={[...(running ? ['1 en cours'] : []), ...countUploads(uploads)].join(' · ')}
        cancelLabel="Fermer"
        actions={uploads.map((entry) => ({
          key: entry.id,
          label: entry.name,
          icon: ICONS[entry.state],
          hint: describeUpload(entry, progress[entry.id]),
          onPress: () => {
            setChosen(entry);
            sheets.open('upload');
          },
        }))}
      />
      <ActionSheet
        {...sheetProps('upload')}
        title={chosen?.name}
        subtitle={chosen ? describeUpload(live ?? chosen, progress[chosen.id]) : undefined}
        cancelLabel="Fermer"
        actions={actionsFor(live)}
      />
    </>
  );
}
