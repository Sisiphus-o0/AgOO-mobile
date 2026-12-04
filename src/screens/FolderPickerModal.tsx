import { Ionicons } from '@react-native-vector-icons/ionicons';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { AgooApi, ResourceItem } from '../agoo';

type Props = {
  visible: boolean;
  client: AgooApi;
  title: string;
  initialPath: string;
  onCancel: () => void;
  onConfirm: (destinationPath: string) => void;
};

export default function FolderPickerModal({
  visible,
  client,
  title,
  initialPath,
  onCancel,
  onConfirm,
}: Props) {
  const [path, setPath] = useState(initialPath);
  const [folders, setFolders] = useState<ResourceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await client.listResources(path);
      setFolders(
        list.filter((i) => i.isDir).sort((a, b) => a.name.localeCompare(b.name))
      );
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setLoading(false);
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
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel}>
      <View style={styles.flex}>
        <View style={styles.header}>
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
          <TouchableOpacity
            style={styles.backRow}
            onPress={() => setPath(path.split('/').slice(0, -1).join('/'))}
          >
            <Text style={styles.backText}>.. (remonter)</Text>
          </TouchableOpacity>
        )}

        {error && <Text style={styles.error}>{error}</Text>}

        <FlatList
          data={folders}
          keyExtractor={(item) => item.path}
          ListEmptyComponent={
            !loading ? <Text style={styles.empty}>Aucun sous-dossier</Text> : null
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

        <TouchableOpacity style={styles.confirmButton} onPress={() => onConfirm(path)}>
          <Text style={styles.confirmButtonText}>Déplacer ici</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#fff' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 56,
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
    margin: 16,
    borderRadius: 8,
  },
  confirmButtonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
