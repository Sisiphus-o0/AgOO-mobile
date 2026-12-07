// Identifiants enregistrés sur l'appareil : la logique, sans dépendance à
// l'exécution (testée sous Node, voir test/credentials.test.ts). Le
// trousseau lui est fourni : expo-secure-store dans l'app (storage.ts),
// un faux en mémoire dans les tests.
import type { AgooConfig } from './agoo';

export type KeychainOptions = {
  keychainAccessible?: number;
  requireAuthentication?: boolean;
  authenticationPrompt?: string;
};

// Le sous-ensemble d'expo-secure-store utilisé ici.
export interface Keychain {
  getItemAsync(key: string, options?: KeychainOptions): Promise<string | null>;
  setItemAsync(key: string, value: string, options?: KeychainOptions): Promise<void>;
  deleteItemAsync(key: string, options?: KeychainOptions): Promise<void>;
}

export const CONFIG_KEY = 'agoo_config_v1';
// Indicateur en clair (non protégé) qui dit comment lire CONFIG_KEY. On
// ne peut pas savoir à l'avance si l'entrée protégée exige une
// authentification sans déclencher le capteur, donc ce drapeau reste
// toujours lisible.
export const BIOMETRIC_FLAG_KEY = 'agoo_config_biometric_v1';

export const UNLOCK_PROMPT = 'Déverrouille agOO pour continuer';

// Échec du déverrouillage dont le message peut être montré tel quel.
export class UnlockError extends Error {}

function isAgooConfig(v: unknown): v is AgooConfig {
  const c = v as Record<string, unknown> | null;
  return (
    !!c &&
    typeof c === 'object' &&
    typeof c.baseUrl === 'string' &&
    typeof c.user === 'string' &&
    typeof c.login === 'string' &&
    typeof c.password === 'string'
  );
}

// deviceOnlyAccess : constante d'accessibilité iOS des entrées
// (WHEN_UNLOCKED_THIS_DEVICE_ONLY dans l'app) : lisibles seulement quand
// l'appareil est déverrouillé, et jamais transférées vers un autre
// appareil (restauration d'une sauvegarde, migration). Par défaut,
// SecureStore utilise WHEN_UNLOCKED, qui les laisse partir avec la
// sauvegarde chiffrée. S'applique aux entrées écrites à partir de
// maintenant : celles d'une version précédente restent lisibles et sont
// réécrites à la prochaine connexion. Sans effet sur Android (clés du
// Keystore, jamais sauvegardées).
export function createCredentialStore(keychain: Keychain, deviceOnlyAccess: number) {
  const baseOptions: KeychainOptions = { keychainAccessible: deviceOnlyAccess };

  function options(useBiometrics: boolean): KeychainOptions {
    return useBiometrics
      ? { ...baseOptions, requireAuthentication: true, authenticationPrompt: UNLOCK_PROMPT }
      : baseOptions;
  }

  // L'utilisateur a-t-il choisi de protéger ses identifiants par
  // biométrie ? Lecture toujours libre (pas de prompt) car non protégée.
  async function isBiometricLockEnabled(): Promise<boolean> {
    return (await keychain.getItemAsync(BIOMETRIC_FLAG_KEY)) === 'true';
  }

  // Un identifiant est-il déjà enregistré, sans déclencher de prompt
  // biométrique (utile pour choisir l'écran initial à afficher).
  async function hasSavedConfig(): Promise<boolean> {
    return (await keychain.getItemAsync(BIOMETRIC_FLAG_KEY)) !== null;
  }

  // Peut échouer (et déclencher le prompt biométrique sur Android) : par
  // exemple si l'utilisateur annule l'empreinte. L'erreur est propagée
  // pour être affichée à l'écran ; l'état enregistré reste alors
  // cohérent (plus rien d'enregistré plutôt qu'un drapeau sans
  // identifiants).
  async function saveConfig(cfg: AgooConfig, useBiometrics: boolean): Promise<void> {
    // On supprime puis recrée l'entrée : changer de mode de protection sur
    // une entrée existante a un comportement peu fiable sur Android.
    await keychain.deleteItemAsync(CONFIG_KEY).catch(() => {});
    try {
      await keychain.setItemAsync(CONFIG_KEY, JSON.stringify(cfg), options(useBiometrics));
      await keychain.setItemAsync(
        BIOMETRIC_FLAG_KEY,
        useBiometrics ? 'true' : 'false',
        baseOptions
      );
    } catch (e) {
      await keychain.deleteItemAsync(CONFIG_KEY).catch(() => {});
      await keychain.deleteItemAsync(BIOMETRIC_FLAG_KEY).catch(() => {});
      throw e;
    }
  }

  // Peut déclencher le prompt biométrique si la protection est activée
  // (et rejeter si l'utilisateur l'annule). Une entrée illisible ou
  // incomplète vaut « rien d'enregistré » : l'app propose alors de se
  // reconnecter, au lieu de rester sur l'écran verrouillé.
  async function loadConfig(): Promise<AgooConfig | null> {
    const raw = await keychain.getItemAsync(CONFIG_KEY, options(await isBiometricLockEnabled()));
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return isAgooConfig(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  // Déverrouillage en cours de session : relit l'entrée protégée, ce qui
  // demande l'empreinte ou le visage. Rejette si l'utilisateur annule ou
  // échoue (erreur native), ou si les identifiants ont disparu
  // (UnlockError).
  async function verifyBiometricUnlock(): Promise<void> {
    if (!(await isBiometricLockEnabled())) {
      throw new UnlockError("Le verrouillage par empreinte n'est plus activé : reconnecte-toi.");
    }
    const raw = await keychain.getItemAsync(CONFIG_KEY, options(true));
    if (!raw) throw new UnlockError('Identifiants introuvables : reconnecte-toi.');
  }

  // Rejette si les identifiants n'ont pas pu être effacés. Le drapeau d'abord,
  // au mieux : sans lui, l'app ne se reconnecte plus seule, même dans ce cas.
  async function clearConfig(): Promise<void> {
    await keychain.deleteItemAsync(BIOMETRIC_FLAG_KEY).catch(() => {});
    await keychain.deleteItemAsync(CONFIG_KEY);
  }

  return {
    isBiometricLockEnabled,
    hasSavedConfig,
    saveConfig,
    loadConfig,
    verifyBiometricUnlock,
    clearConfig,
  };
}
