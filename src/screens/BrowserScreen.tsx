import { Ionicons } from '@react-native-vector-icons/ionicons';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  formatBytes,
  isSessionExpiredError,
  isUploadConflictError,
  joinPath,
  type AgooApi,
  type ResourceItem,
} from '../agoo';
import { discardPickedFile } from '../files';
import FolderPickerModal from './FolderPickerModal';

type Props = {
  client: AgooApi;
  onLogout: () => void;
  isDemo?: boolean;
};

function errorMessage(e: any): string {
  return e?.message ?? String(e);
}

// Alerte d'erreur, sauf si la session est perdue : l'app est déjà revenue
// à l'écran de connexion, qui affiche lui-même le message.
function showError(e: unknown) {
  if (isSessionExpiredError(e)) return;
  Alert.alert('Erreur', errorMessage(e));
}

function parentPath(path: string): string {
  return path.split('/').slice(0, -1).join('/');
}

export default function BrowserScreen({ client, onLogout, isDemo }: Props) {
  const insets = useSafeAreaInsets();
  const [path, setPath] = useState('');
  const [items, setItems] = useState<ResourceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyName, setBusyName] = useState<string | null>(null);
  const [uploadingName, setUploadingName] = useState<string | null>(null);
  const [movingItem, setMovingItem] = useState<ResourceItem | null>(null);
  const [syncing, setSyncing] = useState(false);

  // Dossier affiché et numéro du dernier chargement lancé : une réponse
  // qui arrive pour un autre dossier (navigation rapide) ou après un
  // chargement plus récent est ignorée. La liste n'affiche donc jamais le
  // contenu d'un autre dossier que le dossier en cours.
  const pathRef = useRef(path);
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const target = path;
    // Rechargement demandé par une action lancée dans un dossier qu'on a
    // quitté depuis : sans objet, et il ne doit pas annuler le
    // chargement du dossier en cours.
    if (target !== pathRef.current) return;
    const seq = ++loadSeq.current;
    const isCurrent = () => seq === loadSeq.current && pathRef.current === target;
    setLoading(true);
    setError(null);
    try {
      const list = await client.listResources(target);
      if (!isCurrent()) return;
      // Dossiers d'abord, puis tri alphabétique.
      list.sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      setItems(list);
    } catch (e: any) {
      if (!isCurrent() || isSessionExpiredError(e)) return;
      setError(errorMessage(e));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [client, path]);

  // Changement de dossier : on vide la liste immédiatement plutôt que de
  // laisser l'ancien contenu sous le nouveau titre pendant le chargement.
  const navigate = useCallback((next: string) => {
    if (next === pathRef.current) return;
    pathRef.current = next;
    setItems([]);
    setError(null);
    setPath(next);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Bouton retour Android : remonte d'un dossier ; à la racine, le
  // comportement par défaut (quitter l'app) s'applique.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (pathRef.current === '') return false;
      navigate(parentPath(pathRef.current));
      return true;
    });
    return () => sub.remove();
  }, [navigate]);

  function openItem(item: ResourceItem) {
    if (item.isDir) {
      navigate(item.path.replace(/^\/+/, ''));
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
    actions.push(() => confirmDelete(item));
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
      // Le fichier reste dans le cache de l'app jusqu'au prochain
      // téléchargement, à la déconnexion ou au prochain démarrage : le
      // supprimer dès la fermeture de la feuille de partage casserait les
      // apps qui le lisent en différé (Android).
      const file = await client.downloadFile(item.path, item.name);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri);
      } else {
        Alert.alert('Téléchargé', `Fichier enregistré : ${file.uri}`);
      }
    } catch (e: any) {
      showError(e);
    } finally {
      setBusyName(null);
    }
  }

  function confirmDelete(item: ResourceItem) {
    Alert.alert(
      'Supprimer le fichier ?',
      `« ${item.name} » sera supprimé définitivement du serveur.`,
      [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Supprimer', style: 'destructive', onPress: () => deleteItem(item) },
      ]
    );
  }

  async function deleteItem(item: ResourceItem) {
    setBusyName(item.name);
    try {
      await client.deleteFile(item.path);
      await load();
    } catch (e: any) {
      showError(e);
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
      showError(e);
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
      showError(e);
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
              showError(e);
            } finally {
              setSyncing(false);
            }
          },
        },
      ]
    );
  }

  // Envoi (ou remplacement) du fichier choisi, avec indicateur de
  // chargement. La copie temporaire du fichier (cache du sélecteur) est
  // supprimée dès que l'envoi est terminé, abandonné ou en échec.
  async function sendFile(name: string, remotePath: string, localUri: string, override: boolean) {
    setUploadingName(name);
    try {
      await client.uploadFile(remotePath, localUri, override);
      discardPickedFile(localUri);
      Alert.alert('Envoyé', override ? `${name} a été remplacé.` : `${name} a été envoyé.`);
      await load();
    } catch (e: any) {
      if (!override && isUploadConflictError(e)) {
        // On garde la copie temporaire le temps que l'utilisateur choisisse.
        Alert.alert('Fichier existant', `${errorMessage(e)}\n\nRemplacer le fichier distant ?`, [
          { text: 'Annuler', style: 'cancel', onPress: () => discardPickedFile(localUri) },
          {
            text: 'Remplacer',
            style: 'destructive',
            onPress: () => sendFile(name, remotePath, localUri, true),
          },
        ], { cancelable: true, onDismiss: () => discardPickedFile(localUri) });
      } else {
        discardPickedFile(localUri);
        showError(e);
      }
    } finally {
      setUploadingName(null);
    }
  }

  async function handleUpload() {
    const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (picked.canceled || !picked.assets?.length) return;
    const asset = picked.assets[0];
    await sendFile(asset.name, joinPath(path, asset.name), asset.uri, false);
  }

  const breadcrumb = path ? `/${path}` : '/ (racine)';
  const uploading = uploadingName !== null;

  return (
    <View style={styles.flex}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity onPress={onLogout}>
          <Text style={styles.headerLink}>Déconnexion</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {breadcrumb}
        </Text>
        <TouchableOpacity onPress={handleUpload} disabled={busyName !== null || uploading}>
          <Text style={[styles.headerLink, (busyName !== null || uploading) && styles.disabled]}>
            Envoyer
          </Text>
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

      {uploading && (
        <View style={styles.uploadBanner}>
          <ActivityIndicator size="small" color="#1d4ed8" />
          <Text style={styles.uploadBannerText} numberOfLines={1}>
            Envoi de « {uploadingName} »…
          </Text>
        </View>
      )}

      {path !== '' && (
        <TouchableOpacity style={styles.backRow} onPress={() => navigate(parentPath(path))}>
          <Text style={styles.backText}>.. (remonter)</Text>
        </TouchableOpacity>
      )}

      {error && <Text style={styles.error}>{error}</Text>}

      <FlatList
        data={items}
        keyExtractor={(item) => item.path}
        contentContainerStyle={{ paddingBottom: insets.bottom }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        ListEmptyComponent={
          !loading && !error ? <Text style={styles.empty}>Dossier vide</Text> : null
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
    paddingBottom: 12,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ddd',
  },
  headerTitle: { flex: 1, textAlign: 'center', fontWeight: '600' },
  headerLink: { color: '#2563eb', fontSize: 14 },
  disabled: { opacity: 0.4 },
  backRow: { padding: 12, backgroundColor: '#f3f4f6' },
  backText: { color: '#374151' },
  syncRow: { paddingVertical: 10, alignItems: 'center', backgroundColor: '#eff6ff' },
  syncContent: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  syncText: { color: '#1d4ed8', fontSize: 13, fontWeight: '500' },
  demoBanner: { padding: 10, backgroundColor: '#fef3c7' },
  demoBannerText: { color: '#92400e', fontSize: 12, textAlign: 'center' },
  uploadBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 10,
    backgroundColor: '#dbeafe',
  },
  uploadBannerText: { color: '#1d4ed8', fontSize: 13, flexShrink: 1 },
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
