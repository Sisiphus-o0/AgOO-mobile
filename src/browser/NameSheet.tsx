import React, { useState } from 'react';
import { View } from 'react-native';
import { checkNewName } from '../newName';
import { makeStyles, space } from '../theme';
import ActionSheet from '../ui/ActionSheet';
import { folderTitle } from '../ui/FolderHeader';
import TextField from '../ui/TextField';
import type { SheetControls } from '../ui/useSheets';
import type { NameRequest } from './useNaming';

type Props = Pick<SheetControls, 'sheetProps'> & {
  // Gardée après la fermeture, pour que le contenu ne disparaisse pas pendant
  // l'animation.
  request: NameRequest | null;
  // Noms de TOUT le dossier, et non ce qu'une recherche ou un filtre laisse
  // voir.
  folderNames: string[];
  onConfirm: (request: NameRequest, name: string) => void;
};

// Nom d'un nouveau dossier, ou nouveau nom d'un fichier. À monter avec une
// `key` qui change à chaque ouverture : le champ repart alors de zéro (vide,
// ou le nom actuel du fichier). L'app qui se verrouille ferme la feuille sans
// rien faire, comme « Annuler ».
export default function NameSheet({ sheetProps, request, folderNames, onConfirm }: Props) {
  const styles = useStyles();
  const currentName = request?.kind === 'rename' ? request.item.name : undefined;
  const [text, setText] = useState(currentName ?? '');
  // Le refus n'est dit qu'une fois qu'on a commencé à écrire.
  const [typed, setTyped] = useState(false);
  const check = checkNewName(text, folderNames, currentName);
  const creating = request?.kind !== 'rename';

  return (
    <ActionSheet
      {...sheetProps('name')}
      testID="name-sheet"
      title={creating ? 'Nouveau dossier' : 'Renommer le fichier'}
      subtitle={
        request?.kind === 'folder' ? `Dans « ${folderTitle(request.parent)} »` : currentName
      }
      actions={[
        {
          label: creating ? 'Créer le dossier' : 'Renommer',
          icon: creating ? 'folder-outline' : 'create-outline',
          disabled: !check.ok,
          onPress: () => {
            if (request && check.ok) onConfirm(request, check.name);
          },
        },
      ]}
    >
      <View style={styles.field}>
        <TextField
          label={creating ? 'Nom du dossier' : 'Nouveau nom'}
          value={text}
          onChangeText={(value) => {
            setText(value);
            setTyped(true);
          }}
          error={typed && !check.ok ? check.problem : null}
          autoFocus
          autoCorrect={false}
          returnKeyType="done"
        />
      </View>
    </ActionSheet>
  );
}

const useStyles = makeStyles(() => ({
  field: { paddingHorizontal: space.md, paddingBottom: space.md },
}));
