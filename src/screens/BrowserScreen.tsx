import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isSessionExpiredError, userMessage, type AgooApi, type ResourceItem } from '../agoo';
import BrowserHeader from '../browser/BrowserHeader';
import FileList from '../browser/FileList';
import FileSheet from '../browser/FileSheet';
import FolderTools from '../browser/FolderTools';
import MenuSheets, { logoutLabel, type Account } from '../browser/MenuSheets';
import NameSheet from '../browser/NameSheet';
import SelectionBar from '../browser/SelectionBar';
import SendButton, { SEND_BUTTON_HEIGHT } from '../browser/SendButton';
import { busyDownload, describeDownload, downloadTitle } from '../browser/transferTexts';
import UploadsBar from '../browser/UploadsBar';
import UploadSheets from '../browser/UploadSheets';
import { useCacheRoom } from '../browser/useCacheRoom';
import { useFilePicker } from '../browser/useFilePicker';
import { useFolder } from '../browser/useFolder';
import { useFolderView } from '../browser/useFolderView';
import { canRename, useNaming } from '../browser/useNaming';
import { useSelection } from '../browser/useSelection';
import { useSelectionActions } from '../browser/useSelectionActions';
import { useUsage } from '../browser/useUsage';
import ViewSheet from '../browser/ViewSheet';
import { describeView } from '../browser/viewTexts';
import { downloadFraction } from '../download';
import { useDownloads } from '../downloads';
import { useSyncWatcher } from '../syncs';
import { cancelledUploads } from '../texts';
import { makeStyles, space } from '../theme';
import type { TransferQueue } from '../transferQueue';
import FileRow from '../ui/FileRow';
import { parentPath } from '../ui/FolderHeader';
import QuestionSheet from '../ui/QuestionSheet';
import { DownloadBar, ErrorNotice, Tag, TransferBar, WarningNotice } from '../ui/States';
import { useSheets } from '../ui/useSheets';
import { useUploads, type UploadEntry } from '../uploads';
import { meter } from '../usage';
import FolderPickerModal from './FolderPickerModal';

type Props = {
  client: AgooApi;
  onLogout: () => void;
  isDemo?: boolean;
  // Compte connecté, affiché en tête du menu.
  account?: Account;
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

// Durée d'affichage d'une confirmation (« Envoyé », « Rappel demandé »...).
const DONE_NOTICE_MS = 4000;

// Attente avant de supprimer du serveur le fichier incomplet d'un envoi
// annulé, le temps que l'envoi s'arrête.
const CANCEL_CLEANUP_MS = 1000;

// Explorateur de fichiers. Les données (dossier, espace, transferts) viennent
// des hooks, le contenu des feuilles est dans src/browser ; ici, les actions
// et la disposition de l'écran.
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
  const styles = useStyles();

  // Le serveur répond : les envois coupés repartent.
  const folder = useFolder(client, () => queue.retryNetworkFailures());
  const { path, error, load, navigate, folderChanged } = folder;
  const view = useFolderView(path, folder.items, locked);
  const { usage, readUsage, refreshUsage } = useUsage(client);
  const { downloads, download } = useDownloads(client, hidden);
  const { entries: uploads, progress } = useUploads(queue, uploadAccount);
  // Feuilles d'actions et questions, une seule à la fois. Elles restent
  // montées et l'on bascule `visible` (voir ActionSheet).
  const { sheets, question, sheetProps } = useSheets(locked);
  const { measureRoom, checkingRoom } = useCacheRoom({ queue, uploadAccount, usage, readUsage });
  const { pickFiles } = useFilePicker({
    queue,
    sheets,
    path,
    // Tout le dossier, et non ce qu'un filtre laisse voir : un fichier caché
    // ne doit pas être remplacé sans question.
    items: folder.items,
    measureRoom,
  });

  // Fichier du menu ouvert, et fichier à déplacer.
  const [sheetItem, setSheetItem] = useState<ResourceItem | null>(null);
  const [movingItem, setMovingItem] = useState<ResourceItem | null>(null);
  // Fichier visé par une action en cours (indicateur sur sa ligne). Par
  // chemin et non par nom : un homonyme dans un autre dossier n'est pas
  // concerné.
  const [busyPath, setBusyPath] = useState<string | null>(null);
  // Action longue en cours (bandeau du bas) et confirmation qui suit.
  const [activity, setActivity] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Hauteur du bas de l'écran (bouton, bandeaux) : la liste s'arrête
  // au-dessus.
  const [bottomHeight, setBottomHeight] = useState(SEND_BUTTON_HEIGHT);

  const selection = useSelection(path, view.visible, locked);
  const { actions, busy, batchProgress, cancel } = useSelectionActions({
    client,
    sheets,
    selection,
    downloads,
    measureRoom,
    folder,
    refreshUsage,
    onDone: setDone,
  });

  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(null), DONE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [done]);

  // Envoi terminé : confirmation, et le fichier apparaît s'il a été
  // envoyé dans le dossier affiché.
  useEffect(
    () =>
      queue.addDoneListener((entry) => {
        if (entry.account !== uploadAccount) return;
        setDone(`« ${entry.name} » a été envoyé.`);
        folderChanged(entry.folder);
        refreshUsage();
      }),
    [queue, uploadAccount, folderChanged, refreshUsage]
  );

  // --- Messages ---

  // Simple message, à fermer.
  function tell(title: string, message: string) {
    sheets.ask({ title, message });
  }

  // Message d'erreur, sauf si la session est perdue : l'app est déjà revenue
  // à l'écran de connexion, qui affiche lui-même le message. Seuls les
  // messages rédigés pour l'utilisateur sont montrés (voir userMessage).
  function showError(e: unknown) {
    if (!isSessionExpiredError(e)) tell('Erreur', userMessage(e));
  }

  // --- Fichiers ---

  function openItem(item: ResourceItem) {
    if (item.isDir) {
      navigate(item.path.replace(/^\/+/, ''));
      return;
    }
    setSheetItem(item);
    sheets.open('file');
  }

  // Action sur un fichier du dossier affiché : indicateur sur sa ligne
  // pendant la demande, puis confirmation et dossier relu, ou message
  // d'erreur. Le dossier est rafraîchi même si l'on en est sorti
  // entre-temps (voir folderChanged).
  async function runFileAction(
    item: ResourceItem,
    action: () => Promise<unknown>,
    doneMessage: string
  ) {
    const changed = folder.currentPath();
    setBusyPath(item.path);
    try {
      await action();
      setDone(doneMessage);
      await folderChanged(changed);
    } catch (e) {
      showError(e);
    } finally {
      setBusyPath(null);
    }
  }

  async function downloadItem(item: ResourceItem) {
    try {
      const outcome = await downloads.start(client, item);
      if (outcome === 'busy') {
        sheets.ask(busyDownload(downloads.busyWith));
      } else if (outcome === 'unavailable') {
        tell(
          'Téléchargé',
          "Le fichier a été téléchargé, mais le partage n'est pas disponible sur cet appareil."
        );
      }
    } catch (e) {
      showError(e);
    }
  }

  async function deleteItem(item: ResourceItem) {
    const accepted = await sheets.ask({
      title: 'Supprimer le fichier ?',
      message: `« ${item.name} » sera supprimé définitivement du serveur.`,
      accept: { label: 'Supprimer', icon: 'trash-outline', destructive: true },
    });
    if (!accepted) return;
    await runFileAction(
      item,
      async () => {
        await client.deleteFile(item.path);
        refreshUsage();
      },
      `« ${item.name} » a été supprimé.`
    );
  }

  const naming = useNaming({
    client,
    sheets,
    folder,
    runFileAction,
    refreshUsage,
    onActivity: setActivity,
    onDone: setDone,
    onError: showError,
  });

  function requestUnarchive(item: ResourceItem) {
    return runFileAction(
      item,
      () => client.requestUnarchive(item.path),
      `Rappel demandé. « ${item.name} » sera disponible après la synchronisation.`
    );
  }

  function chooseDestination(item: ResourceItem) {
    setMovingItem(item);
    sheets.open('move');
  }

  function moveItem(item: ResourceItem, destinationFolder: string) {
    sheets.close('move');
    return runFileAction(
      item,
      async () => {
        await client.moveFile(item.path, destinationFolder);
        folder.forget(destinationFolder);
      },
      `« ${item.name} » a été déplacé.`
    );
  }

  // Fichier incomplet d'un envoi annulé : supprimé du serveur, au mieux.
  function deleteRemote(entry: UploadEntry) {
    setTimeout(() => {
      client
        .deleteFile(entry.remotePath)
        .then(() => folderChanged(entry.folder))
        .catch(() => {});
    }, CANCEL_CLEANUP_MS);
  }

  // --- Menu ---

  function openMenu() {
    sheets.open('menu');
    refreshUsage();
  }

  // L'état des fichiers (archivé, rappel) et l'espace changent partout.
  async function reloadEverything() {
    refreshUsage();
    await folder.allFoldersChanged();
  }

  const watchSync = useSyncWatcher(client, (status) => {
    if (status === 0) {
      setDone('Synchronisation terminée.');
    } else {
      tell(
        'La synchronisation a échoué',
        `Le serveur ne l'a pas menée au bout (code ${status}). Réessaie plus tard.`
      );
    }
    reloadEverything();
  });

  async function synchronize() {
    setActivity('Demande de synchronisation…');
    try {
      if (!watchSync(await client.synchronize())) return;
      setDone('Synchronisation lancée. Elle peut prendre plusieurs minutes.');
    } catch (e) {
      showError(e);
      return;
    } finally {
      setActivity(null);
    }
    await reloadEverything();
  }

  async function confirmLogout() {
    if (uploads.length > 0) {
      const accepted = await sheets.ask({
        title: 'Des envois ne sont pas terminés',
        message: cancelledUploads(uploads.length),
        accept: { label: logoutLabel(isDemo), icon: 'log-out-outline', destructive: true },
      });
      if (!accepted) return;
    }
    onLogout();
  }

  // --- Écran ---

  const ongoing = activity ?? batchProgress ?? (checkingRoom ? "Vérification de l'espace…" : null);
  const notice = ongoing ?? done;

  // Cache du serveur plein : prévenu dans l'explorateur, car les envois
  // risquent d'être refusés. Le détail est dans le menu.
  const cacheMeter = usage.status === 'ready' ? meter(usage.usage.used, usage.usage.total) : null;

  return (
    <View style={styles.flex}>
      <BrowserHeader
        path={path}
        selection={selection}
        onBack={() => navigate(parentPath(path))}
        onSearch={view.openSearch}
        onMenu={openMenu}
        onCancelSelection={cancel}
      >
        {isDemo && <Tag text="Démo : fichiers fictifs, aucun serveur contacté" />}
        <FolderTools view={view} />
      </BrowserHeader>

      {cacheMeter?.level === 'full' && (
        <WarningNotice
          message={`Cache du serveur plein à ${cacheMeter.percent} % : les prochains envois risquent d'être refusés.`}
          onPress={openMenu}
          accessibilityHint="Ouvre le menu, avec le détail de l'espace."
        />
      )}

      {error && <ErrorNotice message={error} onRetry={load} />}

      <FileList
        folder={folder}
        view={view}
        bottomSpace={insets.bottom + bottomHeight + space.xl}
        renderItem={(item) => (
          <FileRow
            item={item}
            onPress={() => (selection.active ? selection.toggle(item) : openItem(item))}
            // Gardé pendant le choix : sans lui, relever le doigt après l'appui
            // long qui l'a commencé décocherait le fichier.
            onLongPress={item.isDir ? undefined : () => selection.toggle(item)}
            checked={selection.active && !item.isDir ? selection.has(item) : undefined}
            disabled={selection.active && item.isDir}
            busy={item.path === busyPath || item.path === download?.path}
          />
        )}
      />

      <View
        style={[styles.bottom, { bottom: insets.bottom + space.lg }]}
        pointerEvents="box-none"
        onLayout={(e) => setBottomHeight(e.nativeEvent.layout.height)}
      >
        {selection.active ? (
          <SelectionBar actions={actions} busy={busy} />
        ) : (
          <SendButton onPress={pickFiles} />
        )}
        {notice && <TransferBar text={notice} done={ongoing === null} />}
        {download && (
          <DownloadBar
            title={downloadTitle(download)}
            detail={describeDownload(download)}
            progress={downloadFraction(download)}
            onCancel={() => downloads.cancel()}
          />
        )}
        <UploadsBar uploads={uploads} progress={progress} onPress={() => sheets.open('uploads')} />
      </View>

      <FileSheet
        sheetProps={sheetProps}
        item={sheetItem}
        renamable={sheetItem !== null && canRename(sheetItem, uploads, download?.path)}
        onDownload={downloadItem}
        onRename={naming.rename}
        onUnarchive={requestUnarchive}
        onMove={chooseDestination}
        onDelete={deleteItem}
      />

      <MenuSheets
        sheets={sheets}
        sheetProps={sheetProps}
        account={account}
        usage={usage}
        isDemo={isDemo}
        viewHint={describeView(view)}
        onSync={synchronize}
        onNewFolder={naming.newFolder}
        onSelect={selection.start}
        onLogout={confirmLogout}
      />

      <ViewSheet sheetProps={sheetProps} view={view} />

      <UploadSheets
        sheets={sheets}
        sheetProps={sheetProps}
        queue={queue}
        uploads={uploads}
        progress={progress}
        onDeleteRemote={deleteRemote}
      />

      {movingItem && (
        <FolderPickerModal
          {...sheetProps('move')}
          client={client}
          fileName={movingItem.name}
          filePath={movingItem.path}
          initialPath={path}
          onClosed={() => {
            setMovingItem(null);
            sheets.closed('move');
          }}
          onConfirm={(destination) => moveItem(movingItem, destination)}
        />
      )}

      <NameSheet
        key={naming.opening}
        sheetProps={sheetProps}
        request={naming.request}
        folderNames={folder.items.map((item) => item.name)}
        onConfirm={naming.confirm}
      />

      <QuestionSheet
        {...sheetProps('question')}
        question={question}
        onAccept={() => sheets.accept()}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  flex: { flex: 1, backgroundColor: colors.mist },
  bottom: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    alignItems: 'flex-end',
    gap: space.sm,
  },
}));
