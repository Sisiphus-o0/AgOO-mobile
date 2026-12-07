// Notification de transfert (Android) : « Envoi de rapport.pdf », avec
// l'avancement, affichée tant qu'un envoi ou un téléchargement est en
// cours. Elle accompagne un service de premier plan, seul moyen pour
// qu'Android n'arrête pas l'app au milieu d'un long transfert quand elle
// passe en arrière-plan (code natif : modules/transfer-notification).
//
// Sans le module natif (iOS, web, Expo Go), ces fonctions ne font rien.
import { requireOptionalNativeModule } from 'expo';
import { PermissionsAndroid, Platform } from 'react-native';
import { loadPreferences, savePreferences } from './preferences';

type NativeTransferNotification = {
  show(title: string, text: string, progress: number, kind: string): void;
  hide(): void;
};

const native =
  Platform.OS === 'android'
    ? requireOptionalNativeModule<NativeTransferNotification>('TransferNotification')
    : null;

export type TransferNotificationInfo = {
  title: string;
  text: string;
  // Avancement de 0 à 1, null s'il est inconnu.
  progress: number | null;
  kind: 'upload' | 'download';
};

// Plusieurs transferts peuvent vouloir la notification (file d'envois,
// téléchargement) : le premier arrivé l'affiche, elle disparaît quand
// plus aucun n'en a besoin.
const owners = new Map<string, TransferNotificationInfo>();
let shown = false;
let lastUpdate = 0;
// Mode discret (verrouillage de l'app activé) : pas de nom de fichier
// dans la notification. Elle peut s'afficher sur l'écran verrouillé du
// téléphone, avec tout son contenu si c'est le réglage du système ; or
// l'utilisateur qui verrouille l'app veut que ses fichiers restent privés
// (l'app masque déjà son contenu dans le sélecteur d'apps).
let discreet = false;

const DISCREET_TITLES: Record<TransferNotificationInfo['kind'], string> = {
  upload: 'Envoi en cours',
  download: 'Téléchargement en cours',
};
let pending: ReturnType<typeof setTimeout> | null = null;
// Android limite le rythme des mises à jour d'une notification.
const MIN_UPDATE_INTERVAL_MS = 1000;

function render(): void {
  pending = null;
  if (!native) return;
  const info = owners.values().next().value;
  try {
    if (!info) {
      if (shown) native.hide();
      shown = false;
      return;
    }
    const progress =
      info.progress === null ? -1 : Math.round(Math.min(1, Math.max(0, info.progress)) * 100);
    // Le texte (avancement, nombre en attente) ne contient aucun nom.
    const title = discreet ? DISCREET_TITLES[info.kind] : info.title;
    native.show(title, info.text, progress, info.kind);
    shown = true;
    lastUpdate = Date.now();
  } catch {
    // Notification indisponible : le transfert continue sans.
  }
}

export function setTransferNotification(
  owner: string,
  info: TransferNotificationInfo | null
): void {
  if (!native) return;
  if (info) owners.set(owner, info);
  else owners.delete(owner);
  // Apparition et disparition immédiates, mises à jour espacées.
  const immediate = !shown || owners.size === 0;
  if (immediate) {
    if (pending) clearTimeout(pending);
    render();
  } else if (!pending) {
    pending = setTimeout(render, Math.max(0, MIN_UPDATE_INTERVAL_MS - (Date.now() - lastUpdate)));
  }
}

// Active ou non le mode discret ; la notification affichée est mise à
// jour aussitôt.
export function setTransferNotificationDiscreet(value: boolean): void {
  if (discreet === value) return;
  discreet = value;
  if (shown) {
    if (pending) clearTimeout(pending);
    render();
  }
}

// Android 13+ : demande l'autorisation d'afficher des notifications, une
// seule fois (au premier transfert). Un refus n'empêche pas l'envoi : la
// notification n'apparaît alors que dans le gestionnaire de tâches.
export async function requestTransferNotificationPermission(): Promise<void> {
  if (!native || Platform.OS !== 'android' || Number(Platform.Version) < 33) return;
  if (loadPreferences().notificationsAsked) return;
  try {
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    if (!(await PermissionsAndroid.check(permission))) {
      await PermissionsAndroid.request(permission);
    }
  } catch {
    // Demande impossible : sans conséquence pour le transfert.
  }
  savePreferences({ notificationsAsked: true });
}
