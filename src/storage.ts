import * as SecureStore from 'expo-secure-store';
import type { AgooConfig } from './agoo';

const KEY = 'agoo_config_v1';
// Indicateur en clair (non protégé) qui dit comment lire KEY. On ne peut
// pas savoir à l'avance si l'entrée protégée exige une authentification
// sans déclencher le capteur, donc ce drapeau reste toujours lisible.
const BIOMETRIC_FLAG_KEY = 'agoo_config_biometric_v1';

const PROMPT = 'Déverrouille agOO pour continuer';

// iOS : entrées lisibles seulement quand l'appareil est déverrouillé, et
// jamais transférées vers un autre appareil (restauration d'une
// sauvegarde, migration). Par défaut, SecureStore utilise WHEN_UNLOCKED,
// qui les laisse partir avec la sauvegarde chiffrée. S'applique aux
// entrées écrites à partir de maintenant : celles d'une version
// précédente restent lisibles et sont réécrites à la prochaine connexion.
// Sans effet sur Android (clés du Keystore, jamais sauvegardées).
const BASE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

function biometricOptions(useBiometrics: boolean): SecureStore.SecureStoreOptions {
  return useBiometrics
    ? { ...BASE_OPTIONS, requireAuthentication: true, authenticationPrompt: PROMPT }
    : BASE_OPTIONS;
}

// Vrai si l'appareil a un capteur biométrique configuré (empreinte/visage).
export function biometricsAvailable(): boolean {
  try {
    return SecureStore.canUseBiometricAuthentication();
  } catch {
    return false;
  }
}

// Indique si l'utilisateur a choisi de protéger ses identifiants par
// biométrie. Lecture toujours libre (pas de prompt) car non protégée.
export async function isBiometricLockEnabled(): Promise<boolean> {
  const flag = await SecureStore.getItemAsync(BIOMETRIC_FLAG_KEY);
  return flag === 'true';
}

// Un identifiant est-il déjà enregistré, sans déclencher de prompt
// biométrique (utile pour choisir l'écran initial à afficher).
export async function hasSavedConfig(): Promise<boolean> {
  return (await SecureStore.getItemAsync(BIOMETRIC_FLAG_KEY)) !== null;
}

// Peut échouer (et déclencher le prompt biométrique sur Android) : par
// exemple si l'utilisateur annule l'empreinte. L'erreur est propagée pour
// être affichée à l'écran ; l'état enregistré reste alors cohérent (plus
// rien d'enregistré plutôt qu'un drapeau sans identifiants).
export async function saveConfig(cfg: AgooConfig, useBiometrics: boolean): Promise<void> {
  // On supprime puis recrée l'entrée : changer de mode de protection sur
  // une entrée existante a un comportement peu fiable sur Android.
  await SecureStore.deleteItemAsync(KEY).catch(() => {});
  try {
    await SecureStore.setItemAsync(KEY, JSON.stringify(cfg), biometricOptions(useBiometrics));
    await SecureStore.setItemAsync(
      BIOMETRIC_FLAG_KEY,
      useBiometrics ? 'true' : 'false',
      BASE_OPTIONS
    );
  } catch (e) {
    await SecureStore.deleteItemAsync(KEY).catch(() => {});
    await SecureStore.deleteItemAsync(BIOMETRIC_FLAG_KEY).catch(() => {});
    throw e;
  }
}

// Peut déclencher le prompt biométrique si la protection est activée.
export async function loadConfig(): Promise<AgooConfig | null> {
  const useBiometrics = await isBiometricLockEnabled();
  const raw = await SecureStore.getItemAsync(KEY, biometricOptions(useBiometrics));
  return raw ? (JSON.parse(raw) as AgooConfig) : null;
}

// Échec du déverrouillage dont le message peut être montré tel quel.
export class UnlockError extends Error {}

// Déverrouillage en cours de session : relit l'entrée protégée, ce qui
// demande l'empreinte ou le visage. Rejette si l'utilisateur annule ou
// échoue (erreur native), ou si les identifiants ont disparu (UnlockError).
export async function verifyBiometricUnlock(): Promise<void> {
  if (!(await isBiometricLockEnabled())) {
    throw new UnlockError("Le verrouillage par empreinte n'est plus activé : reconnecte-toi.");
  }
  const raw = await SecureStore.getItemAsync(KEY, biometricOptions(true));
  if (!raw) throw new UnlockError('Identifiants introuvables : reconnecte-toi.');
}

export async function clearConfig(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY);
  await SecureStore.deleteItemAsync(BIOMETRIC_FLAG_KEY);
}
