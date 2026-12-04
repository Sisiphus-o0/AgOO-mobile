import { Ionicons } from '@react-native-vector-icons/ionicons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { isSessionExpiredError, type AgooApi, type ResourceItem } from '../agoo';

type Props = {
  visible: boolean;
  client: AgooApi;
  title: string;
  initialPath: string;
  onCancel: () => void;
  onConfirm: (destinationPath: string) => void;
};

function parentPath(path: string): string {
  return path.split('/').slice(0, -1).join('/');
}

// Le contenu d'un Modal est rendu dans sa propre fenêtre native : il lui
// faut son propre SafeAreaProvider pour mesurer l'encoche et la barre
// d'accueil.
export default function FolderPickerModal(props: Props) {
  const [path, setPath] = useState(props.initialPath);

  // Bouton retour Android : remonte d'un dossier, ou ferme à la racine.
  function handleRequestClose() {
    if (path !== '') setPath(parentPath(path));
    else props.onCancel();
  }

  return (
    <Modal visible={props.visible} animationType="slide" onRequestClose={handleRequestClose}>
      <SafeAreaProvider>
        <FolderPicker {...props} path={path} setPath={setPath} />
      </SafeAreaProvider>
    </Modal>
  );
}

function FolderPicker({
  visible,
  client,
  title,
  initialPath,
  onCancel,
  onConfirm,
  path,
  setPath,
}: Props & { path: string; setPath: (p: string) => void }) {
  const insets = useSafeAreaInsets();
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
      setFolders(
        list.filter((i) => i.isDir).sort((a, b) => a.name.localeCompare(b.name))
      );
    } catch (e: any) {
      if (!isCurrent() || isSessionExpiredError(e)) return;
      setError(e?.message ?? String(e));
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

  const breadcrumb = path ? `/${path}` : '/ (racine)';

  return (
    <View style={styles.flex}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity onPress={onCancel}>
          <Text style={styles.headerLink}>Annuler</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {title}
        </Text>
        <View style={{ width: 60 }} />
      </View>

      <Text style={styles.breadcrumb} numberOfLines={1}>
        {breadcrumb}
      </Text>

      {path !== '' && (
        <TouchableOpacity style={styles.backRow} onPress={() => setPath(parentPath(path))}>
          <Text style={styles.backText}>.. (remonter)</Text>
        </TouchableOpacity>
      )}

      {error && <Text style={styles.error}>{error}</Text>}

      <FlatList
        data={folders}
        keyExtractor={(item) => item.path}
        ListEmptyComponent={
          !loading && !error ? <Text style={styles.empty}>Aucun sous-dossier</Text> : null
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.row}
            onPress={() => setPath(item.path.replace(/^\/+/, ''))}
          >
            <Ionicons name="folder" size={22} color="#2563eb" style={styles.rowIcon} />
            <Text style={styles.rowName} numberOfLines={1}>
              {item.name}
            </Text>
          </TouchableOpacity>
        )}
      />

      {loading && <ActivityIndicator style={styles.loader} />}

      <TouchableOpacity
        style={[styles.confirmButton, { marginBottom: insets.bottom + 16 }]}
        onPress={() => onConfirm(path)}
      >
        <Text style={styles.confirmButtonText}>Déplacer ici</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#fff' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ddd',
  },
  headerTitle: { flex: 1, textAlign: 'center', fontWeight: '600' },
  headerLink: { color: '#2563eb', fontSize: 14, width: 60 },
  breadcrumb: { textAlign: 'center', color: '#888', fontSize: 12, paddingVertical: 8 },
  backRow: { padding: 12, backgroundColor: '#f3f4f6' },
  backText: { color: '#374151' },
  error: { color: '#dc2626', padding: 12 },
  empty: { textAlign: 'center', color: '#888', marginTop: 40 },
  loader: { marginVertical: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#eee',
  },
  rowIcon: { marginRight: 12 },
  rowName: { fontSize: 16, flex: 1 },
  confirmButton: {
    backgroundColor: '#2563eb',
    paddingVertical: 14,
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: 8,
  },
  confirmButtonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
