import React from 'react';
import { ActivityIndicator, FlatList, RefreshControl } from 'react-native';
import type { ResourceItem } from '../agoo';
import { makeStyles, useTheme } from '../theme';
import { RowSeparator } from '../ui/FileRow';
import { EmptyState } from '../ui/States';
import type { useFolder } from './useFolder';
import type { FolderView } from './useFolderView';
import { describeNoMatch } from './viewTexts';

type Props = {
  folder: ReturnType<typeof useFolder>;
  view: FolderView;
  // Place laissée sous la liste, pour ce qui la recouvre.
  bottomSpace: number;
  renderItem: (item: ResourceItem) => React.ReactElement;
};

// Contenu du dossier affiché, ou la raison pour laquelle il n'y a rien à voir.
export default function FileList({ folder, view, bottomSpace, renderItem }: Props) {
  const { items, loading, error, load } = folder;
  const { colors } = useTheme();
  const styles = useStyles();

  function renderEmpty() {
    if (items.length > 0) {
      return (
        <EmptyState icon="search-outline" title="Aucun résultat" text={describeNoMatch(view)} />
      );
    }
    if (error) return undefined;
    if (loading) return <ActivityIndicator style={styles.loader} color={colors.petrol} />;
    return (
      <EmptyState
        icon="folder-open-outline"
        title="Ce dossier est vide"
        text="Touche « Envoyer » pour y ajouter un fichier de ton téléphone."
      />
    );
  }

  return (
    <FlatList
      testID="fichiers"
      style={styles.list}
      data={view.visible}
      keyExtractor={(item) => item.path}
      contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
      // Clavier ouvert (recherche) : toucher un résultat l'ouvre du premier
      // coup.
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={loading && items.length > 0}
          onRefresh={load}
          tintColor={colors.petrol}
          colors={[colors.petrol]}
        />
      }
      ItemSeparatorComponent={RowSeparator}
      ListEmptyComponent={renderEmpty()}
      renderItem={({ item }) => renderItem(item)}
    />
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { flex: 1, backgroundColor: colors.mist },
  content: { flexGrow: 1 },
  loader: { marginTop: 64 },
}));
