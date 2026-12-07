import React, { type ReactNode } from 'react';
import FolderHeader, {
  HeaderButtons,
  HeaderIconButton,
  HeaderTextButton,
} from '../ui/FolderHeader';
import { selectionTitle } from './selectionTexts';
import type { Selection } from './useSelection';

type Props = {
  path: string;
  selection: Selection;
  onBack: () => void;
  onSearch: () => void;
  onMenu: () => void;
  onCancelSelection: () => void;
  children?: ReactNode;
};

// En-tête de l'explorateur : le dossier, ou les fichiers qu'on y choisit.
export default function BrowserHeader(props: Props) {
  const { path, selection, onBack, onSearch, onMenu, onCancelSelection, children } = props;
  if (selection.active) {
    return (
      <FolderHeader
        path={path}
        title={selectionTitle(selection.items.length)}
        left={<HeaderTextButton label="Annuler" onPress={onCancelSelection} />}
        right={
          <HeaderTextButton
            label={selection.allChosen ? 'Tout désélectionner' : 'Tout sélectionner'}
            onPress={selection.toggleAll}
          />
        }
      >
        {children}
      </FolderHeader>
    );
  }
  return (
    <FolderHeader
      path={path}
      onBack={onBack}
      right={
        <HeaderButtons>
          <HeaderIconButton icon="search-outline" label="Rechercher" onPress={onSearch} />
          <HeaderIconButton
            icon="ellipsis-horizontal-circle-outline"
            label="Menu"
            onPress={onMenu}
          />
        </HeaderButtons>
      }
    >
      {children}
    </FolderHeader>
  );
}
