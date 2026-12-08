import React from 'react';
import type { ResourceItem } from '../agoo';
import { fileState } from '../folderView';
import ActionSheet, { type SheetAction } from '../ui/ActionSheet';
import { describeFile, FileTile } from '../ui/FileRow';
import type { SheetControls } from '../ui/useSheets';

type FileAction = (item: ResourceItem) => void;

type Props = Pick<SheetControls, 'sheetProps'> & {
  // Gardé après la fermeture, pour que le contenu ne disparaisse pas pendant
  // l'animation.
  item: ResourceItem | null;
  // « Renommer » proposé (voir canRename).
  renamable: boolean;
  onDownload: FileAction;
  onRename: FileAction;
  onUnarchive: FileAction;
  onMove: FileAction;
  onDelete: FileAction;
};

// Menu d'un fichier.
export default function FileSheet(props: Props) {
  const { sheetProps, item, renamable, onDownload, onRename, onUnarchive, onMove, onDelete } =
    props;

  function actionsFor(file: ResourceItem): SheetAction[] {
    const state = fileState(file);
    const actions: SheetAction[] = [];
    if (state === 'online') {
      actions.push({
        label: 'Télécharger et partager',
        icon: 'share-outline',
        onPress: () => onDownload(file),
      });
      if (renamable) {
        actions.push({
          label: 'Renommer',
          icon: 'create-outline',
          hint: 'Expérimental.',
          onPress: () => onRename(file),
        });
      }
    } else if (state === 'archived') {
      actions.push({
        label: "Rappeler depuis l'archive",
        icon: 'arrow-undo-outline',
        hint: 'Il sera de nouveau téléchargeable après la prochaine synchronisation.',
        onPress: () => onUnarchive(file),
      });
    }
    actions.push({
      label: 'Déplacer vers un autre dossier',
      icon: 'folder-open-outline',
      hint: "Expérimental : le fichier d'origine peut rester en place.",
      onPress: () => onMove(file),
    });
    actions.push({
      label: 'Supprimer',
      icon: 'trash-outline',
      destructive: true,
      onPress: () => onDelete(file),
    });
    return actions;
  }

  return (
    <ActionSheet
      {...sheetProps('file')}
      title={item?.name}
      subtitle={item ? describeFile(item) : undefined}
      leading={item ? <FileTile item={item} size={44} /> : undefined}
      actions={item ? actionsFor(item) : []}
    />
  );
}
