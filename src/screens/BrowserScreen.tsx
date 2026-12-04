import { Ionicons } from '@react-native-vector-icons/ionicons';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  isSessionExpiredError,
  isUploadConflictError,
  joinPath,
  type AgooApi,
  type ResourceItem,
} from '../agoo';
import { discardPickedFile } from '../files';
import {
  fonts,
  makeStyles,
  radius,
  setThemePreference,
  space,
  TOUCH,
  useTheme,
  useThemePreference,
  type ThemePreference,
} from '../theme';
import ActionSheet, { type SheetAction } from '../ui/ActionSheet';
import FileRow, { describeFile, fileState, FileTile } from '../ui/FileRow';
import FolderHeader, { HeaderIconButton, parentPath } from '../ui/FolderHeader';
import { EmptyState, ErrorNotice, Tag, TransferBar } from '../ui/States';
import FolderPickerModal from './FolderPickerModal';

type Props = {
  client: AgooApi;
  onLogout: () => void;
  isDemo?: boolean;
  // Compte connecté, affiché en tête du menu.
  account?: { name: string; detail?: string };
  // App verrouillée : l'écran de verrouillage recouvre l'explorateur, mais
  // pas les fenêtres modales, qu'il faut donc fermer.
  locked?: boolean;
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

const APPEARANCE_LABELS: Record<ThemePreference, string> = {
  light: 'Clair',
  dark: 'Sombre',
  system: 'Système',
};

const APPEARANCE_OPTIONS: Array<{ value: ThemePreference; icon: SheetAction['icon']; hint?: string }> = [
  { value: 'light', icon: 'sunny-outline' },
  { value: 'dark', icon: 'moon-outline' },
  { value: 'system', icon: 'phone-portrait-outline', hint: 'Suit le réglage du téléphone.' },
];

// Durée d'affichage d'une confirmation (« Envoyé », « Rappel demandé »...).
const DONE_NOTICE_MS = 4000;

export default function BrowserScreen({ client, onLogout, isDemo, account, locked = false }: Props) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useStyles();
  const [path, setPath] = useState('');
  const [items, setItems] = useState<ResourceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyName, setBusyName] = useState<string | null>(null);
  const [uploadingName, setUploadingName] = useState<string | null>(null);
  const [movingItem, setMovingItem] = useState<ResourceItem | null>(null);
  // Action longue en cours (bandeau du bas) et confirmation qui suit.
  const [activity, setActivity] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // Feuilles d'actions : elles restent montées et l'on bascule `visible`
  // (voir ActionSheet). Le fichier ciblé est gardé à part pour que le
  // contenu ne disparaisse pas pendant l'animation de fermeture.
  const [sheetItem, setSheetItem] = useState<ResourceItem | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const themePreference = useThemePreference();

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
  // comportement par défaut (quitter l'app) s'applique. Les feuilles
  // d'actions et le sélecteur de dossier gèrent eux-mêmes le retour.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (pathRef.current === '') return false;
      navigate(parentPath(pathRef.current));
      return true;
    });
    return () => sub.remove();
  }, [navigate]);

  useEffect(() => {
    if (!locked) return;
    setSheetOpen(false);
    setMenuOpen(false);
    setAppearanceOpen(false);
    setMovingItem(null);
  }, [locked]);

  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(null), DONE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [done]);

  function finish(message: string) {
    setActivity(null);
    setDone(message);
  }

  function openItem(item: ResourceItem) {
    if (item.isDir) {
      navigate(item.path.replace(/^\/+/, ''));
      return;
    }
    setSheetItem(item);
    setSheetOpen(true);
  }

  function fileActions(item: ResourceItem | null): SheetAction[] {
    if (!item) return [];
    const state = fileState(item);
    const actions: SheetAction[] = [];
    if (state === 'online') {
      actions.push({ label: 'Télécharger et partager', icon: 'share-outline', onPress: () => downloadItem(item) });
    } else if (state === 'archived') {
      actions.push({
        label: "Rappeler depuis l'archive",
        icon: 'arrow-undo-outline',
        hint: 'Il sera de nouveau téléchargeable après la prochaine synchronisation.',
        onPress: () => requestUnarchive(item),
      });
    }
    actions.push({
      label: 'Déplacer vers un autre dossier',
      icon: 'folder-open-outline',
      hint: "Expérimental : le fichier d'origine peut rester en place.",
      onPress: () => setMovingItem(item),
    });
    actions.push({ label: 'Supprimer', icon: 'trash-outline', destructive: true, onPress: () => confirmDelete(item) });
    return actions;
  }

  async function downloadItem(item: ResourceItem) {
    setBusyName(item.name);
    setActivity(`Téléchargement de « ${item.name} »…`);
    try {
      // Le fichier reste dans le cache de l'app jusqu'au prochain
      // téléchargement, à la déconnexion ou au prochain démarrage : le
      // supprimer dès la fermeture de la feuille de partage casserait les
      // apps qui le lisent en différé (Android).
      const file = await client.downloadFile(item.path, item.name);
      setActivity(null);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri);
      } else {
        Alert.alert('Téléchargé', `Fichier enregistré : ${file.uri}`);
      }
    } catch (e: any) {
      setActivity(null);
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
      setDone(`« ${item.name} » a été supprimé.`);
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
      setDone(`Rappel demandé. « ${item.name} » sera disponible après la synchronisation.`);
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
      setDone(`« ${item.name} » a été déplacé.`);
      await load();
    } catch (e: any) {
      showError(e);
    } finally {
      setBusyName(null);
    }
  }

  async function handleSync() {
    setActivity('Demande de synchronisation…');
    try {
      await client.synchronize();
      finish('Synchronisation lancée. Le serveur te préviendra une fois terminée.');
      await load();
    } catch (e: any) {
      setActivity(null);
      showError(e);
    }
  }

  // Envoi (ou remplacement) du fichier choisi, avec indicateur de
  // chargement. La copie temporaire du fichier (cache du sélecteur) est
  // supprimée dès que l'envoi est terminé, abandonné ou en échec.
  async function sendFile(name: string, remotePath: string, localUri: string, override: boolean) {
    setUploadingName(name);
    setActivity(override ? `Remplacement de « ${name} »…` : `Envoi de « ${name} »…`);
    try {
      await client.uploadFile(remotePath, localUri, { override });
      discardPickedFile(localUri);
      finish(override ? `« ${name} » a été remplacé.` : `« ${name} » a été envoyé.`);
      await load();
    } catch (e: any) {
      setActivity(null);
      if (!override && isUploadConflictError(e)) {
        // On garde la copie temporaire le temps que l'utilisateur choisisse.
        Alert.alert(
          'Ce fichier existe déjà',
          `Un fichier « ${name} » est déjà dans ce dossier. Le remplacer par celui de ton téléphone ?`,
          [
            { text: 'Annuler', style: 'cancel', onPress: () => discardPickedFile(localUri) },
            {
              text: 'Remplacer',
              style: 'destructive',
              onPress: () => sendFile(name, remotePath, localUri, true),
            },
          ],
          { cancelable: true, onDismiss: () => discardPickedFile(localUri) }
        );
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

  const working = busyName !== null || uploadingName !== null || activity !== null;
  const notice = activity ?? done;

  const menuActions: SheetAction[] = [
    {
      label: 'Synchroniser maintenant',
      icon: 'sync-outline',
      hint: 'Archive les fichiers envoyés et récupère ceux dont le rappel est demandé.',
      onPress: handleSync,
    },
    {
      label: 'Apparence',
      icon: 'contrast-outline',
      hint: APPEARANCE_LABELS[themePreference],
      onPress: () => setAppearanceOpen(true),
    },
    {
      label: isDemo ? 'Quitter la démo' : 'Se déconnecter',
      icon: 'log-out-outline',
      hint: isDemo ? undefined : 'Tes identifiants seront effacés de cet appareil.',
      onPress: onLogout,
    },
  ];

  return (
    <View style={styles.flex}>
      <FolderHeader
        path={path}
        onBack={() => navigate(parentPath(path))}
        right={<HeaderIconButton icon="ellipsis-horizontal-circle-outline" label="Menu" onPress={() => setMenuOpen(true)} />}
      >
        {isDemo && <Tag text="Démo : fichiers fictifs, aucun serveur contacté" />}
      </FolderHeader>

      {error && <ErrorNotice message={error} onRetry={load} />}

      <FlatList
        style={styles.flex}
        data={items}
        keyExtractor={(item) => item.path}
        contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 96 }]}
        refreshControl={
          <RefreshControl
            refreshing={loading && items.length > 0}
            onRefresh={load}
            tintColor={colors.petrol}
            colors={[colors.petrol]}
          />
        }
        ItemSeparatorComponent={Separator}
        ListEmptyComponent={
          error ? null : loading ? (
            <ActivityIndicator style={styles.loader} color={colors.petrol} />
          ) : (
            <EmptyState
              icon="folder-open-outline"
              title="Ce dossier est vide"
              text="Touche « Envoyer » pour y ajouter un fichier de ton téléphone."
            />
          )
        }
        renderItem={({ item }) => (
          <FileRow item={item} onPress={() => openItem(item)} busy={busyName === item.name} />
        )}
      />

      <View style={[styles.bottom, { bottom: insets.bottom + space.lg }]} pointerEvents="box-none">
        {notice ? (
          <TransferBar text={notice} done={activity === null} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Envoyer un fichier dans ce dossier"
            onPress={handleUpload}
            disabled={working}
            style={({ pressed }) => [styles.fab, pressed && styles.fabPressed, working && styles.fabDisabled]}
          >
            <Ionicons name="cloud-upload-outline" size={22} color={colors.onPetrol} />
            <Text style={styles.fabLabel}>Envoyer</Text>
          </Pressable>
        )}
      </View>

      <ActionSheet
        visible={sheetOpen}
        title={sheetItem?.name}
        subtitle={sheetItem ? describeFile(sheetItem) : undefined}
        leading={sheetItem ? <FileTile item={sheetItem} size={44} /> : undefined}
        actions={fileActions(sheetItem)}
        onClose={() => setSheetOpen(false)}
      />

      <ActionSheet
        visible={menuOpen}
        title={account?.name}
        subtitle={account?.detail}
        leading={account ? <AccountBadge /> : undefined}
        actions={menuActions}
        onClose={() => setMenuOpen(false)}
      />

      <ActionSheet
        visible={appearanceOpen}
        title="Apparence"
        actions={APPEARANCE_OPTIONS.map((option) => ({
          label: APPEARANCE_LABELS[option.value],
          icon: option.icon,
          hint: option.hint,
          selected: themePreference === option.value,
          onPress: () => setThemePreference(option.value),
        }))}
        onClose={() => setAppearanceOpen(false)}
      />

      {movingItem && (
        <FolderPickerModal
          visible
          client={client}
          fileName={movingItem.name}
          initialPath={path}
          onCancel={() => setMovingItem(null)}
          onConfirm={confirmMove}
        />
      )}
    </View>
  );
}

function Separator() {
  const styles = useStyles();
  return <View style={styles.separator} />;
}

function AccountBadge() {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.accountBadge}>
      <Ionicons name="person-outline" size={22} color={colors.petrol} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  flex: { flex: 1, backgroundColor: colors.mist },
  listContent: { flexGrow: 1 },
  // Le séparateur commence après la vignette, comme dans les listes natives.
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginLeft: space.lg + 40 + space.md },
  loader: { marginTop: 64 },
  bottom: { position: 'absolute', left: space.lg, right: space.lg, alignItems: 'flex-end' },
  fab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    height: TOUCH + 12,
    paddingHorizontal: space.xl,
    borderRadius: radius.pill,
    backgroundColor: colors.petrol,
    shadowColor: colors.shadow,
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  fabPressed: { backgroundColor: colors.petrolPressed },
  fabDisabled: { opacity: 0.5 },
  fabLabel: { fontFamily: fonts.semibold, fontSize: 16, color: colors.onPetrol },
  accountBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.petrolTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
