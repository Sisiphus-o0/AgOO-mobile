import { Ionicons } from '@react-native-vector-icons/ionicons';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { AgooApi, formatBytes, joinPath, ResourceItem } from '../agoo';
import FolderPickerModal from './FolderPickerModal';

type Props = {
  client: AgooApi;
  onLogout: () => void;
  isDemo?: boolean;
};

export default function BrowserScreen({ client, onLogout, isDemo }: Props) {
  const [path, setPath] = useState('');
  const [items, setItems] = useState<ResourceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyName, setBusyName] = useState<string | null>(null);
  const [movingItem, setMovingItem] = useState<ResourceItem | null>(null);
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await client.listResources(path);
      // Dossiers d'abord, puis tri alphabétique.
      list.sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      setItems(list);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [client, path]);

  useEffect(() => {
    load();
  }, [load]);

  function openItem(item: ResourceItem) {
    if (item.isDir) {
      setPath(item.path.replace(/^\/+/, ''));
      return;
    }

    const options: string[] = [];
    const actions: Array<() => void> = [];

    if (item.isOffline) {
      options.push('Demander le rappel depuis l\'archive');
      actions.push(() => requestUnarchive(item));
    } else {
      options.push('Télécharger');
      actions.push(() => downloadItem(item));
    }
    options.push('Déplacer vers… (expérimental)');
    actions.push(() => setMovingItem(item));
    options.push('Supprimer');
    actions.push(() => deleteItem(item));
    options.push('Annuler');
    actions.push(() => {});

    Alert.alert(item.name, item.isOffline ? 'Fichier archivé (hors ligne)' : formatBytes(item.size), [
      ...options.map((text, i) => ({
        text,
        style: text === 'Supprimer' ? ('destructive' as const) : undefined,
        onPress: actions[i],
      })),
    ]);
  }

  async function downloadItem(item: ResourceItem) {
    setBusyName(item.name);
    try {
      const file = await client.downloadFile(item.path, item.name);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri);
      } else {
        Alert.alert('Téléchargé', `Fichier enregistré : ${file.uri}`);
      }
    } catch (e: any) {
      Alert.alert('Erreur', e?.message ?? String(e));
    } finally {
      setBusyName(null);
    }
  }

  async function deleteItem(item: ResourceItem) {
    setBusyName(item.name);
    try {
      await client.deleteFile(item.path);
      await load();
    } catch (e: any) {
      Alert.alert('Erreur', e?.message ?? String(e));
    } finally {
      setBusyName(null);
    }
  }

  async function requestUnarchive(item: ResourceItem) {
    setBusyName(item.name);
    try {
      await client.requestUnarchive(item.path);
      Alert.alert(
        'Rappel demandé',
        "Le fichier sera de nouveau accessible après synchronisation côté serveur (peut prendre un moment)."
      );
      await load();
    } catch (e: any) {
      Alert.alert('Erreur', e?.message ?? String(e));
    } finally {
      setBusyName(null);
    }
  }

  async function confirmMove(destinationFolder: string) {
    if (!movingItem) return;
    const item = movingItem;
    setMovingItem(null);
    setBusyName(item.name);
    try {
      await client.moveFile(item.path, destinationFolder);
      await load();
    } catch (e: any) {
      Alert.alert('Erreur', e?.message ?? String(e));
    } finally {
      setBusyName(null);
    }
  }

  function handleSync() {
    Alert.alert(
      'Synchroniser',
      "Déclenche l'archivage des fichiers envoyés et la récupération des fichiers dont le rappel a été demandé. Le serveur t'avertira (email/Telegram) une fois terminé — pas besoin d'attendre ici.",
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Synchroniser',
          onPress: async () => {
            setSyncing(true);
            try {
              await client.synchronize();
              Alert.alert('Synchronisation demandée', 'Tu seras notifié une fois terminée.');
            } catch (e: any) {
              Alert.alert('Erreur', e?.message ?? String(e));
            } finally {
              setSyncing(false);
            }
          },
        },
      ]
    );
  }

  async function handleUpload() {
    const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (picked.canceled || !picked.assets?.length) return;
    const asset = picked.assets[0];
    const remotePath = joinPath(path, asset.name);

    setBusyName(asset.name);
    try {
      await client.uploadFile(remotePath, asset.uri, asset.size ?? 0, false);
      Alert.alert('Envoyé', `${asset.name} a été envoyé.`);
      await load();
    } catch (e: any) {
      const message = e?.message ?? String(e);
      if (message.includes('existe déjà')) {
        Alert.alert('Fichier existant', message + '\n\nRemplacer le fichier distant ?', [
          { text: 'Annuler', style: 'cancel' },
          {
            text: 'Remplacer',
            style: 'destructive',
            onPress: async () => {
              try {
                await client.uploadFile(remotePath, asset.uri, asset.size ?? 0, true);
                Alert.alert('Envoyé', `${asset.name} a été remplacé.`);
                await load();
              } catch (e2: any) {
                Alert.alert('Erreur', e2?.message ?? String(e2));
              }
            },
          },
        ]);
      } else {
        Alert.alert('Erreur', message);
      }
    } finally {
      setBusyName(null);
    }
  }

  const breadcrumb = path ? `/${path}` : '/ (racine)';

  return (
    <View style={styles.flex}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onLogout}>
          <Text style={styles.headerLink}>Déconnexion</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {breadcrumb}
        </Text>
        <TouchableOpacity onPress={handleUpload} disabled={busyName !== null}>
          <Text style={styles.headerLink}>Envoyer</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity style={styles.syncRow} onPress={handleSync} disabled={syncing}>
        {syncing ? (
          <ActivityIndicator size="small" />
        ) : (
          <View style={styles.syncContent}>
            <Ionicons name="sync" size={16} color="#1d4ed8" />
            <Text style={styles.syncText}>Synchroniser (archiver / récupérer)</Text>
          </View>
        )}
      </TouchableOpacity>

      {isDemo && (
        <View style={styles.demoBanner}>
          <Text style={styles.demoBannerText}>
            Mode démo — données factices, aucun serveur contacté
          </Text>
        </View>
      )}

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
        data={items}
        keyExtractor={(item) => item.path}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        ListEmptyComponent={
          !loading ? <Text style={styles.empty}>Dossier vide</Text> : null
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.row}
            onPress={() => openItem(item)}
            disabled={busyName === item.name}
          >
            <Ionicons
              name={item.isDir ? 'folder' : item.isOffline ? 'archive' : 'document-outline'}
              size={22}
              color={item.isDir ? '#2563eb' : item.isOffline ? '#b45309' : '#6b7280'}
              style={styles.rowIcon}
            />
            <View style={styles.rowInfo}>
              <Text style={styles.rowName} numberOfLines={1}>
                {item.name}
              </Text>
              {!item.isDir && (
                <Text style={styles.rowMeta}>
                  {formatBytes(item.size)}
                  {item.isOffline ? ' · archivé' : ''}
                </Text>
              )}
            </View>
            {busyName === item.name && <ActivityIndicator />}
          </TouchableOpacity>
        )}
      />

      {movingItem && (
        <FolderPickerModal
          visible
          client={client}
          title={`Déplacer « ${movingItem.name} »`}
          initialPath={path}
          onCancel={() => setMovingItem(null)}
          onConfirm={confirmMove}
        />
      )}
    </View>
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
  headerLink: { color: '#2563eb', fontSize: 14 },
  backRow: { padding: 12, backgroundColor: '#f3f4f6' },
  backText: { color: '#374151' },
  syncRow: { paddingVertical: 10, alignItems: 'center', backgroundColor: '#eff6ff' },
  syncContent: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  syncText: { color: '#1d4ed8', fontSize: 13, fontWeight: '500' },
  demoBanner: { padding: 10, backgroundColor: '#fef3c7' },
  demoBannerText: { color: '#92400e', fontSize: 12, textAlign: 'center' },
  error: { color: '#dc2626', padding: 12 },
  empty: { textAlign: 'center', color: '#888', marginTop: 40 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#eee',
  },
  rowIcon: { marginRight: 12 },
  rowInfo: { flex: 1 },
  rowName: { fontSize: 16 },
  rowMeta: { fontSize: 12, color: '#888', marginTop: 2 },
});
