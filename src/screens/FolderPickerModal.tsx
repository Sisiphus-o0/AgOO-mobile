import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  isInFolder,
  isSessionExpiredError,
  SAME_FOLDER_MESSAGE,
  userMessage,
  type AgooApi,
  type ResourceItem,
} from '../agoo';
import { sortItems } from '../folderView';
import { makeStyles, space, useTheme } from '../theme';
import Button from '../ui/Button';
import FileRow, { RowSeparator } from '../ui/FileRow';
import FolderHeader, { folderTitle, HeaderTextButton, parentPath } from '../ui/FolderHeader';
import { EmptyState, ErrorNotice } from '../ui/States';
import { useModalClosed } from '../ui/useModalClosed';

type Props = {
  visible: boolean;
  client: AgooApi;
  fileName: string; // fichier à déplacer
  filePath: string; // et son chemin : on ne le déplace pas dans son propre dossier
  initialPath: string;
  onClose: () => void;
  onClosed: () => void; // tout à fait fermé
  onConfirm: (destinationPath: string) => void;
};

// Le contenu d'un Modal est rendu dans sa propre fenêtre native : il lui
// faut son propre SafeAreaProvider pour mesurer l'encoche et la barre
// d'accueil.
export default function FolderPickerModal(props: Props) {
  const [path, setPath] = useState(props.initialPath);
  const handleClosed = useModalClosed(props.visible, props.onClosed);

  // Bouton retour Android : remonte d'un dossier, ou ferme à la racine.
  function handleRequestClose() {
    if (path !== '') setPath(parentPath(path));
    else props.onClose();
  }

  return (
    <Modal
      visible={props.visible}
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={handleRequestClose}
      onDismiss={handleClosed}
    >
      <SafeAreaProvider>
        <FolderPicker {...props} path={path} setPath={setPath} />
      </SafeAreaProvider>
    </Modal>
  );
}

function FolderPicker({
  visible,
  client,
  fileName,
  filePath,
  initialPath,
  onClose,
  onConfirm,
  path,
  setPath,
}: Props & { path: string; setPath: (p: string) => void }) {
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  const styles = useStyles();
  const [folders, setFolders] = useState<ResourceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Même garde que BrowserScreen : seule la réponse du dernier chargement
  // du dossier affiché est prise en compte.
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const target = path;
    const seq = ++loadSeq.current;
    const isCurrent = () => seq === loadSeq.current;
    setFolders([]);
    setLoading(true);
    setError(null);
    try {
      const list = await client.listResources(target);
      if (!isCurrent()) return;
      const subfolders = list.filter((i) => i.isDir);
      setFolders(sortItems(subfolders, 'name'));
    } catch (e: any) {
      if (!isCurrent() || isSessionExpiredError(e)) return;
      setError(userMessage(e));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [client, path]);

  useEffect(() => {
    if (visible) {
      setPath(initialPath);
    }
    // On ne réinitialise le chemin que lorsque le picker s'ouvre.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(() => {
    if (visible) load();
  }, [visible, load]);

  const alreadyHere = isInFolder(filePath, path);

  return (
    <View style={styles.flex}>
      <FolderHeader
        path={path}
        onBack={() => setPath(parentPath(path))}
        right={<HeaderTextButton label="Annuler" onPress={onClose} />}
      >
        <Text style={[type.body, styles.subtitle]} numberOfLines={2}>
          Choisis le dossier où déplacer « {fileName} ».
        </Text>
      </FolderHeader>

      {error && <ErrorNotice message={error} onRetry={load} />}

      <FlatList
        style={styles.flex}
        data={folders}
        keyExtractor={(item) => item.path}
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={RowSeparator}
        ListEmptyComponent={
          error ? undefined : loading ? (
            <ActivityIndicator style={styles.loader} color={colors.petrol} />
          ) : (
            <EmptyState
              icon="folder-outline"
              title="Aucun sous-dossier"
              text={alreadyHere ? undefined : 'Tu peux déplacer le fichier ici.'}
            />
          )
        }
        renderItem={({ item }) => (
          <FileRow item={item} compact onPress={() => setPath(item.path.replace(/^\/+/, ''))} />
        )}
      />

      <View style={[styles.bar, { paddingBottom: insets.bottom + space.md }]}>
        {alreadyHere && <Text style={[type.meta, styles.reason]}>{SAME_FOLDER_MESSAGE}</Text>}
        <Button
          label={`Déplacer dans « ${folderTitle(path)} »`}
          icon="checkmark"
          onPress={() => onConfirm(path)}
          disabled={alreadyHere || (loading && folders.length === 0 && !error)}
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  flex: { flex: 1, backgroundColor: colors.mist },
  listContent: { flexGrow: 1 },
  subtitle: { color: colors.inkSoft },
  loader: { marginTop: 64 },
  bar: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    gap: space.sm,
    backgroundColor: colors.paper,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  reason: { textAlign: 'center' },
}));
