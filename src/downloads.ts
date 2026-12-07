// Téléchargements de l'app : le téléchargement en cours (download.ts) branché
// sur la feuille de partage, la notification Android et les fichiers.
import * as Sharing from 'expo-sharing';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AgooApi } from './agoo';
import { DownloadManager } from './download';
import { discardDownload } from './files';
import { setTransferNotification } from './transferNotification';

// hidden : l'app est verrouillée ou masquée (voir DownloadManager.setHidden).
// Le téléchargement est annulé quand l'écran disparaît (déconnexion, session
// perdue).
export function useDownloads(client: AgooApi, hidden: boolean) {
  const [manager] = useState(
    () =>
      new DownloadManager({
        // Le fichier reste dans le cache de l'app jusqu'au prochain
        // téléchargement, à la déconnexion ou au prochain démarrage : le
        // supprimer dès la fermeture de la feuille de partage casserait les
        // apps qui le lisent en différé (Android).
        async share(uri) {
          if (!(await Sharing.isAvailableAsync())) return false;
          await Sharing.shareAsync(uri);
          return true;
        },
        discard: discardDownload,
        // Android : l'app peut passer en arrière-plan sans que le transfert
        // soit coupé.
        notifier: {
          update: (info) => setTransferNotification('download', { ...info, kind: 'download' }),
          stop: () => setTransferNotification('download', null),
        },
      })
  );
  useEffect(() => manager.setHidden(hidden), [manager, hidden]);
  useEffect(() => () => manager.cancel(), [manager, client]);
  const download = useSyncExternalStore(manager.subscribe, manager.getSnapshot);
  return { downloads: manager, download };
}
