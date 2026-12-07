import { Ionicons } from '@react-native-vector-icons/ionicons';
import * as DocumentPicker from 'expo-document-picker';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  formatBytes,
  isSessionExpiredError,
  joinPath,
  userMessage,
  type AgooApi,
  type ResourceItem,
  type Usage,
} from '../agoo';
import { downloadFraction, type DownloadSnapshot } from '../download';
import { useDownloads } from '../downloads';
import { discardPickedFile, localFileSize } from '../files';
import { FolderCache } from '../folderCache';
import { requestTransferNotificationPermission } from '../transferNotification';
import { pendingBytes, shouldDeleteRemoteAfterCancel, type TransferQueue } from '../transferQueue';
import { useUploads, type UploadEntry, type UploadProgress } from '../uploads';
import { useSyncWatcher } from '../syncs';
import { fitsInCache, meter, uploadRoom, USAGE_CHECK_MS, within, type UsageState } from '../usage';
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
import FolderHeader, { folderTitle, HeaderIconButton, parentPath } from '../ui/FolderHeader';
import {
  DownloadBar,
  EmptyState,
  ErrorNotice,
  Tag,
  TransferBar,
  UploadBar,
  WarningNotice,
} from '../ui/States';
import StorageSummary from '../ui/StorageSummary';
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
  // App verrouillée, ou masquée parce qu'elle n'est plus au premier plan :
  // rien ne doit s'ouvrir par-dessus.
  hidden: boolean;
  // File d'envois (enregistrée, voir uploads.ts) et compte connecté.
  uploads: TransferQueue;
  uploadAccount: string;
};

// Alerte d'erreur, sauf si la session est perdue : l'app est déjà revenue
// à l'écran de connexion, qui affiche lui-même le message. Seuls les
// messages rédigés pour l'utilisateur sont montrés (voir userMessage).
function showError(e: unknown) {
  if (isSessionExpiredError(e)) return;
  Alert.alert('Erreur', userMessage(e));
}

const APPEARANCE_LABELS: Record<ThemePreference, string> = {
  light: 'Clair',
  dark: 'Sombre',
  system: 'Système',
};

const APPEARANCE_OPTIONS: { value: ThemePreference; icon: SheetAction['icon']; hint?: string }[] = [
  { value: 'light', icon: 'sunny-outline' },
  { value: 'dark', icon: 'moon-outline' },
  { value: 'system', icon: 'phone-portrait-outline', hint: 'Suit le réglage du téléphone.' },
];

// Durée d'affichage d'une confirmation (« Envoyé », « Rappel demandé »...).
const DONE_NOTICE_MS = 4000;

type PickedFile = { name: string; uri: string; size: number };

function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}

// « 50 % · 512 o sur 1,0 Ko »
function describeProgress(done: number, total: number): string {
  return `${Math.floor((done / total) * 100)} % · ${formatBytes(done)} sur ${formatBytes(total)}`;
}

// État d'un envoi, en une ligne (liste des envois).
function describeUpload(entry: UploadEntry, progress?: UploadProgress): string {
  const destination = `vers ${folderTitle(entry.folder)}`;
  if (entry.state === 'running') {
    if (!progress || progress.total <= 0) return `Envoi en cours, ${destination}`;
    return `${describeProgress(progress.sent, progress.total)}, ${destination}`;
  }
  if (entry.state === 'queued') return `En attente, ${destination}`;
  if (entry.failure === 'conflict')
    return `Un fichier du même nom existe déjà dans ${folderTitle(entry.folder)}.`;
  if (entry.failure === 'network') return "Connexion perdue. Nouvel essai au retour dans l'app.";
  if (entry.failure === 'unavailable')
    return "Le serveur ne répond pas. Nouvel essai au retour dans l'app.";
  return `Échec : ${entry.error ?? 'erreur inconnue'}`;
}

// Avancement d'un téléchargement, en une ligne.
function describeDownload(download: DownloadSnapshot): string | undefined {
  const { received, total } = download;
  if (received === 0) return undefined;
  if (total === null || downloadFraction(download) === null) return formatBytes(received);
  return describeProgress(received, total);
}

const UPLOAD_ICONS: Record<UploadEntry['state'], SheetAction['icon']> = {
  running: 'cloud-upload-outline',
  queued: 'time-outline',
  failed: 'alert-circle-outline',
};

export default function BrowserScreen({
  client,
  onLogout,
  isDemo,
  account,
  locked = false,
  hidden,
  uploads: queue,
  uploadAccount,
}: Props) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useStyles();
  const [path, setPath] = useState('');
  const [items, setItems] = useState<ResourceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Fichier visé par une action en cours (indicateur sur sa ligne). Par
  // chemin et non par nom : un homonyme dans un autre dossier n'est pas
  // concerné.
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [movingItem, setMovingItem] = useState<ResourceItem | null>(null);
  // Action longue en cours (bandeau du bas) et confirmation qui suit.
  const [activity, setActivity] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Espace en cours de vérification avant un envoi : à part, pour ne pas
  // effacer le bandeau d'une autre action.
  const [checkingRoom, setCheckingRoom] = useState(false);

  // Feuilles d'actions : elles restent montées et l'on bascule `visible`
  // (voir ActionSheet). Le fichier ciblé est gardé à part pour que le
  // contenu ne disparaisse pas pendant l'animation de fermeture.
  const [sheetItem, setSheetItem] = useState<ResourceItem | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  // Espace sur le serveur (cache, archive), affiché dans le menu.
  const [usage, setUsage] = useState<UsageState>({ status: 'loading' });
  const usageSeq = useRef(0);
  const themePreference = useThemePreference();

  // Envois : liste (feuille) et envoi choisi dans la liste.
  const { entries: uploads, progress } = useUploads(queue, uploadAccount);
  const [uploadsOpen, setUploadsOpen] = useState(false);
  const [uploadItem, setUploadItem] = useState<UploadEntry | null>(null);
  const [uploadItemOpen, setUploadItemOpen] = useState(false);
  // Hauteur du bas de l'écran (bouton, bandeaux) : la liste s'arrête
  // au-dessus.
  const [bottomHeight, setBottomHeight] = useState(TOUCH + 12);

  // Faux dès que l'écran n'est plus là (déconnexion, session perdue) : une
  // action encore en cours n'y affiche alors plus rien.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Dossier affiché et numéro du dernier chargement lancé : une réponse
  // qui arrive pour un autre dossier (navigation rapide) ou après un
  // chargement plus récent est ignorée. La liste n'affiche donc jamais le
  // contenu d'un autre dossier que le dossier en cours.
  const pathRef = useRef(path);
  const loadSeq = useRef(0);
  // Contenu des derniers dossiers ouverts : affiché aussitôt quand on y
  // revient, puis relu sur le serveur (le rafraîchissement se voit en
  // haut de la liste). Lié au client : un nouveau client (nouvelle
  // connexion, autre compte) repart d'un cache vide.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const folderCache = useMemo(() => new FolderCache<ResourceItem>(), [client]);
  const { downloads, download } = useDownloads(client, hidden);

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
      folderCache.set(target, list);
      setItems(list);
    } catch (e) {
      if (!isCurrent() || isSessionExpiredError(e)) return;
      setError(userMessage(e));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [client, path, folderCache]);

  // Changement de dossier : la liste prend tout de suite le contenu déjà
  // connu de ce dossier (cache), ou se vide, plutôt que de laisser
  // l'ancien contenu sous le nouveau titre pendant le chargement. Le
  // chargement est signalé dès maintenant : sinon, une liste vide
  // afficherait « Ce dossier est vide » le temps que load démarre.
  const navigate = useCallback(
    (next: string) => {
      if (next === pathRef.current) return;
      pathRef.current = next;
      setItems(folderCache.get(next) ?? []);
      setError(null);
      setLoading(true);
      setPath(next);
    },
    [folderCache]
  );

  useEffect(() => {
    load();
  }, [load]);

  // Dernière version de load, pour les rappels de la file d'envois.
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  // Contenu d'un dossier modifié (action, envoi terminé) : relu s'il est
  // affiché, sinon oublié du cache, pour être relu à la prochaine visite
  // au lieu de montrer un contenu périmé.
  const folderChanged = useCallback(
    async (folder: string) => {
      if (folder === pathRef.current) await loadRef.current();
      else folderCache.delete(folder);
    },
    [folderCache]
  );

  // Espace sur le serveur : relu à l'arrivée, à chaque ouverture du menu
  // et après ce qui le change (envoi, suppression, synchronisation). Les
  // valeurs déjà affichées restent pendant la relecture ; seule la
  // dernière réponse compte.
  const readUsage = useCallback(
    async (seq = ++usageSeq.current) => {
      const value = await client.getUsage();
      if (seq === usageSeq.current) setUsage({ status: 'ready', usage: value });
      return value;
    },
    [client]
  );
  const refreshUsage = useCallback(async () => {
    const seq = ++usageSeq.current;
    try {
      await readUsage(seq);
    } catch (e) {
      if (seq !== usageSeq.current || isSessionExpiredError(e)) return;
      setUsage({ status: 'error', message: userMessage(e) });
    }
  }, [readUsage]);
  const refreshUsageRef = useRef(refreshUsage);
  useEffect(() => {
    refreshUsageRef.current = refreshUsage;
    refreshUsage();
  }, [refreshUsage]);

  function openMenu() {
    setMenuOpen(true);
    refreshUsage();
  }

  // Envoi terminé : confirmation, et le fichier apparaît s'il a été
  // envoyé dans le dossier affiché.
  useEffect(
    () =>
      queue.addDoneListener((entry) => {
        if (entry.account !== uploadAccount) return;
        setDone(`« ${entry.name} » a été envoyé.`);
        folderChanged(entry.folder);
        refreshUsageRef.current();
      }),
    [queue, uploadAccount, folderChanged]
  );

  // L'envoi affiché dans sa feuille suit la file (avancement, état) ; la
  // feuille se ferme s'il n'y est plus (terminé).
  const uploadItemLive = uploadItem ? uploads.find((e) => e.id === uploadItem.id) : undefined;
  useEffect(() => {
    if (uploadItem && !uploadItemLive) setUploadItemOpen(false);
  }, [uploadItem, uploadItemLive]);
  useEffect(() => {
    if (uploads.length === 0) setUploadsOpen(false);
  }, [uploads.length]);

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
    setUploadsOpen(false);
    setUploadItemOpen(false);
    setMovingItem(null);
  }, [locked]);

  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(null), DONE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [done]);

  // Fin d'une action longue (bandeau du bas) : confirmation ou erreur.
  function finish(message: string) {
    setActivity(null);
    setDone(message);
  }

  function fail(e: unknown) {
    setActivity(null);
    showError(e);
  }

  // Action sur un fichier du dossier affiché : indicateur sur sa ligne
  // pendant la demande, puis confirmation et dossier relu, ou alerte
  // d'erreur. Le dossier est rafraîchi même si l'on en est sorti
  // entre-temps (voir folderChanged).
  async function runFileAction(
    item: ResourceItem,
    action: () => Promise<unknown>,
    doneMessage: string
  ) {
    const folder = pathRef.current;
    setBusyPath(item.path);
    try {
      await action();
      setDone(doneMessage);
      await folderChanged(folder);
    } catch (e) {
      showError(e);
    } finally {
      setBusyPath(null);
    }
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
      actions.push({
        label: 'Télécharger et partager',
        icon: 'share-outline',
        onPress: () => downloadItem(item),
      });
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
    actions.push({
      label: 'Supprimer',
      icon: 'trash-outline',
      destructive: true,
      onPress: () => confirmDelete(item),
    });
    return actions;
  }

  async function downloadItem(item: ResourceItem) {
    try {
      const outcome = await downloads.start(client, item);
      if (outcome === 'busy') {
        Alert.alert(
          'Téléchargement en cours',
          `Attends la fin du téléchargement de « ${downloads.busyWith} » avant d'en lancer un autre.`
        );
      } else if (outcome === 'unavailable') {
        Alert.alert(
          'Téléchargé',
          "Le fichier a été téléchargé, mais le partage n'est pas disponible sur cet appareil."
        );
      }
    } catch (e) {
      showError(e);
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

  function deleteItem(item: ResourceItem) {
    return runFileAction(
      item,
      async () => {
        await client.deleteFile(item.path);
        refreshUsage();
      },
      `« ${item.name} » a été supprimé.`
    );
  }

  function requestUnarchive(item: ResourceItem) {
    return runFileAction(
      item,
      () => client.requestUnarchive(item.path),
      `Rappel demandé. « ${item.name} » sera disponible après la synchronisation.`
    );
  }

  function confirmMove(destinationFolder: string) {
    if (!movingItem) return;
    const item = movingItem;
    setMovingItem(null);
    return runFileAction(
      item,
      async () => {
        await client.moveFile(item.path, destinationFolder);
        folderCache.delete(destinationFolder);
      },
      `« ${item.name} » a été déplacé.`
    );
  }

  // L'état des fichiers (archivé, rappel) et l'espace changent partout.
  async function reloadEverything() {
    folderCache.clear();
    refreshUsage();
    await loadRef.current();
  }

  const syncWatcher = useSyncWatcher(client, (status) => {
    if (status === 0) {
      setDone('Synchronisation terminée.');
    } else {
      Alert.alert(
        'La synchronisation a échoué',
        `Le serveur ne l'a pas menée au bout (code ${status}). Réessaie plus tard.`
      );
    }
    reloadEverything();
  });

  async function handleSync() {
    setActivity('Demande de synchronisation…');
    try {
      const jobId = await client.synchronize();
      if (!mounted.current) return;
      syncWatcher.start(() => client.syncStatus(jobId));
      finish('Synchronisation lancée. Elle peut prendre plusieurs minutes.');
      await reloadEverything();
    } catch (e) {
      fail(e);
    }
  }

  // Fichiers choisis ajoutés à la file d'envois : ils partent l'un après
  // l'autre, même si l'on change de dossier, et reprennent après une
  // coupure ou au prochain lancement de l'app.
  function enqueueFiles(files: PickedFile[], folder: string, override: boolean) {
    const errors: string[] = [];
    for (const file of files) {
      try {
        queue.enqueue({
          name: file.name,
          folder,
          remotePath: joinPath(folder, file.name),
          pickedUri: file.uri,
          override,
          size: file.size,
        });
      } catch (e) {
        discardPickedFile(file.uri);
        errors.push(
          `${file.name} : ${userMessage(e, 'copie impossible sur le téléphone (espace plein ?)')}`
        );
      }
    }
    if (errors.length > 0 && mounted.current) {
      Alert.alert("Impossible d'ajouter à la file d'envoi", errors.join('\n'));
    }
  }

  function discardFiles(files: PickedFile[]) {
    files.forEach((file) => discardPickedFile(file.uri));
  }

  async function handleUpload() {
    const picked = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: true,
    });
    if (picked.canceled || !picked.assets?.length) return;
    const files: PickedFile[] = picked.assets.map((a) => ({
      name: a.name,
      uri: a.uri,
      size: localFileSize(a.uri) ?? a.size ?? 0,
    }));
    const folder = path;
    if (!(await confirmCacheRoom(files))) {
      discardFiles(files);
      return;
    }
    // Android 13+ : autorisation de la notification de transfert, demandée
    // une seule fois.
    await requestTransferNotificationPermission();

    // Fichiers du même nom déjà dans le dossier : on demande avant de les
    // remplacer. Les autres partent tout de suite.
    const existing = new Set(items.filter((i) => !i.isDir).map((i) => i.name));
    const conflicts = files.filter((f) => existing.has(f.name));
    enqueueFiles(
      files.filter((f) => !existing.has(f.name)),
      folder,
      false
    );
    if (conflicts.length === 0) return;
    const single = conflicts.length === 1;
    Alert.alert(
      single ? 'Ce fichier existe déjà' : `${conflicts.length} fichiers existent déjà`,
      single
        ? `Un fichier « ${conflicts[0].name} » est déjà dans ce dossier. Le remplacer par celui de ton téléphone ? L'ancien peut être effacé dès le début de l'envoi, même si celui-ci n'aboutit pas.`
        : `${conflicts.map((f) => `« ${f.name} »`).join(', ')} sont déjà dans ce dossier. Les remplacer par ceux de ton téléphone ? Les anciens peuvent être effacés dès le début de l'envoi, même si celui-ci n'aboutit pas.`,
      [
        {
          text: single ? 'Annuler' : 'Ne pas les envoyer',
          style: 'cancel',
          onPress: () => discardFiles(conflicts),
        },
        {
          text: 'Remplacer',
          style: 'destructive',
          onPress: () => enqueueFiles(conflicts, folder, true),
        },
      ],
      { cancelable: true, onDismiss: () => discardFiles(conflicts) }
    );
  }

  // Place dans le cache du serveur, vérifiée comme le fait le client
  // Python de référence (10 % gardés en réserve), envois déjà en file
  // compris. S'il n'y en a pas assez, on prévient et l'utilisateur choisit ;
  // si l'espace est inconnu (réponse trop longue à venir), rien n'est bloqué.
  async function confirmCacheRoom(files: PickedFile[]): Promise<boolean> {
    let current: Usage | null = usage.status === 'ready' ? usage.usage : null;
    setCheckingRoom(true);
    try {
      current = await within(readUsage(), USAGE_CHECK_MS);
    } catch {
      // Espace illisible : on garde la dernière valeur connue.
    } finally {
      setCheckingRoom(false);
    }
    const total = files.reduce((sum, f) => sum + f.size, 0);
    // La file a pu avancer pendant l'attente : on lit son état du moment.
    const snapshot = queue.getSnapshot();
    const waiting = pendingBytes(
      snapshot.entries.filter((e) => e.account === uploadAccount),
      snapshot.progress
    );
    if (fitsInCache(current, waiting + total) !== false) return true;
    const room = uploadRoom(current) ?? 0;
    const what =
      files.length > 1 ? `Les ${files.length} fichiers choisis font` : 'Le fichier choisi fait';
    const waitingText =
      waiting > 0 ? `, en plus des ${formatBytes(waiting)} qui attendent déjà de partir` : '';
    const roomText =
      room > 0 ? `n'a plus que ${formatBytes(room)} de libre` : "n'a plus de place libre";
    return new Promise((resolve) => {
      Alert.alert(
        'Pas assez de place dans le cache',
        `${what} ${formatBytes(total)}${waitingText}, mais le cache du serveur ${roomText} pour les envois (10 % sont gardés en réserve). L'envoi risque d'être refusé.`,
        [
          { text: 'Annuler', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Envoyer quand même', onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) }
      );
    });
  }

  function openUpload(entry: UploadEntry) {
    setUploadItem(entry);
    setUploadItemOpen(true);
  }

  // Annule un envoi. S'il avait commencé, le fichier incomplet est
  // supprimé du serveur (au mieux), une fois l'envoi arrêté ; sauf pour un
  // remplacement, où la suppression effacerait aussi le fichier d'origine
  // (voir shouldDeleteRemoteAfterCancel).
  function cancelUpload(entry: UploadEntry) {
    const removed = queue.remove(entry.id);
    if (!removed || !shouldDeleteRemoteAfterCancel(removed)) return;
    setTimeout(() => {
      client
        .deleteFile(removed.remotePath)
        .then(() => folderChanged(removed.folder))
        .catch(() => {});
    }, 1000);
  }

  function uploadActions(entry: UploadEntry | undefined): SheetAction[] {
    if (!entry) return [];
    const actions: SheetAction[] = [];
    if (entry.state === 'failed' && entry.failure === 'conflict') {
      actions.push({
        label: 'Remplacer le fichier existant',
        icon: 'swap-horizontal-outline',
        hint: "L'ancien fichier peut être effacé dès le début de l'envoi.",
        onPress: () => queue.retry(entry.id, { override: true }),
      });
    } else if (entry.state === 'failed') {
      actions.push({ label: 'Réessayer', icon: 'refresh', onPress: () => queue.retry(entry.id) });
    }
    actions.push({
      label: "Annuler l'envoi",
      icon: 'close-circle-outline',
      destructive: true,
      hint: shouldDeleteRemoteAfterCancel(entry)
        ? 'Le fichier incomplet sera supprimé du serveur.'
        : entry.created
          ? "Rien n'est supprimé du serveur. Si l'ancien fichier a déjà été remplacé en partie, renvoie-le."
          : undefined,
      onPress: () => cancelUpload(entry),
    });
    return actions;
  }

  function confirmLogout() {
    if (uploads.length === 0) {
      onLogout();
      return;
    }
    Alert.alert(
      'Des envois ne sont pas terminés',
      `${plural(uploads.length, 'envoi sera annulé', 'envois seront annulés')} et les fichiers en attente retirés de ce téléphone.`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: isDemo ? 'Quitter la démo' : 'Se déconnecter',
          style: 'destructive',
          onPress: onLogout,
        },
      ]
    );
  }

  const ongoing = activity ?? (checkingRoom ? "Vérification de l'espace…" : null);
  const notice = ongoing ?? done;

  // Bandeau des envois : celui en cours, sinon ceux en attente ou en échec.
  const runningUpload = uploads.find((e) => e.state === 'running');
  const waitingCount = uploads.filter((e) => e.state === 'queued').length;
  const failedUploads = uploads.filter((e) => e.state === 'failed');
  let uploadBar: React.ReactNode = null;
  if (uploads.length > 0) {
    const others = [
      waitingCount > 0 && `${waitingCount} en attente`,
      failedUploads.length > 0 && `${failedUploads.length} en échec`,
    ].filter(Boolean);
    if (runningUpload) {
      const p = progress[runningUpload.id];
      const fraction = p && p.total > 0 ? p.sent / p.total : null;
      uploadBar = (
        <UploadBar
          state="running"
          title={`Envoi de « ${runningUpload.name} »`}
          detail={[fraction !== null && `${Math.floor(fraction * 100)} %`, ...others]
            .filter(Boolean)
            .join(' · ')}
          progress={fraction}
          onPress={() => setUploadsOpen(true)}
        />
      );
    } else if (failedUploads.length > 0) {
      uploadBar = (
        <UploadBar
          state="failed"
          title={
            failedUploads.length === 1
              ? "Un envoi n'a pas abouti"
              : `${failedUploads.length} envois n'ont pas abouti`
          }
          detail={
            failedUploads.length === 1
              ? `« ${failedUploads[0].name} »`
              : 'Touche pour voir la liste.'
          }
          progress={null}
          onPress={() => setUploadsOpen(true)}
        />
      );
    } else {
      uploadBar = (
        <UploadBar
          state="waiting"
          title={`${plural(waitingCount, 'envoi', 'envois')} en attente`}
          progress={null}
          onPress={() => setUploadsOpen(true)}
        />
      );
    }
  }

  // Cache du serveur plein : prévenu dans l'explorateur, car les envois
  // risquent d'être refusés. Le détail est dans le menu.
  const cacheMeter = usage.status === 'ready' ? meter(usage.usage.used, usage.usage.total) : null;
  const cacheFull = cacheMeter?.level === 'full';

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
      onPress: confirmLogout,
    },
  ];

  return (
    <View style={styles.flex}>
      <FolderHeader
        path={path}
        onBack={() => navigate(parentPath(path))}
        right={
          <HeaderIconButton
            icon="ellipsis-horizontal-circle-outline"
            label="Menu"
            onPress={openMenu}
          />
        }
      >
        {isDemo && <Tag text="Démo : fichiers fictifs, aucun serveur contacté" />}
      </FolderHeader>

      {cacheFull && cacheMeter && (
        <WarningNotice
          message={`Cache du serveur plein à ${cacheMeter.percent} % : les prochains envois risquent d'être refusés.`}
          onPress={openMenu}
          accessibilityHint="Ouvre le menu, avec le détail de l'espace."
        />
      )}

      {error && <ErrorNotice message={error} onRetry={load} />}

      <FlatList
        style={styles.flex}
        data={items}
        keyExtractor={(item) => item.path}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: insets.bottom + bottomHeight + space.xl },
        ]}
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
          <FileRow
            item={item}
            onPress={() => openItem(item)}
            busy={item.path === busyPath || item.path === download?.path}
          />
        )}
      />

      <View
        style={[styles.bottom, { bottom: insets.bottom + space.lg }]}
        pointerEvents="box-none"
        onLayout={(e) => setBottomHeight(e.nativeEvent.layout.height)}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Envoyer des fichiers dans ce dossier"
          onPress={handleUpload}
          style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
        >
          <Ionicons name="cloud-upload-outline" size={22} color={colors.onPetrol} />
          <Text style={styles.fabLabel}>Envoyer</Text>
        </Pressable>
        {notice && <TransferBar text={notice} done={ongoing === null} />}
        {download && (
          <DownloadBar
            title={`Téléchargement de « ${download.name} »`}
            detail={describeDownload(download)}
            progress={downloadFraction(download)}
            onCancel={() => downloads.cancel()}
          />
        )}
        {uploadBar}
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
      >
        <StorageSummary state={usage} />
      </ActionSheet>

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

      <ActionSheet
        visible={uploadsOpen}
        title="Envois"
        subtitle={[
          runningUpload && '1 en cours',
          waitingCount > 0 && `${waitingCount} en attente`,
          failedUploads.length > 0 && `${failedUploads.length} en échec`,
        ]
          .filter(Boolean)
          .join(' · ')}
        cancelLabel="Fermer"
        actions={uploads.map((entry) => ({
          key: entry.id,
          label: entry.name,
          icon: UPLOAD_ICONS[entry.state],
          hint: describeUpload(entry, progress[entry.id]),
          onPress: () => openUpload(entry),
        }))}
        onClose={() => setUploadsOpen(false)}
      />

      <ActionSheet
        visible={uploadItemOpen}
        title={uploadItem?.name}
        subtitle={
          uploadItem
            ? describeUpload(uploadItemLive ?? uploadItem, progress[uploadItem.id])
            : undefined
        }
        cancelLabel="Fermer"
        actions={uploadActions(uploadItemLive)}
        onClose={() => setUploadItemOpen(false)}
      />

      {movingItem && (
        <FolderPickerModal
          visible
          client={client}
          fileName={movingItem.name}
          filePath={movingItem.path}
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
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.line,
    marginLeft: space.lg + 40 + space.md,
  },
  loader: { marginTop: 64 },
  bottom: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    alignItems: 'flex-end',
    gap: space.sm,
  },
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
