// Identifiants enregistrés, branchés sur le trousseau de l'appareil
// (expo-secure-store : Keychain iOS, Keystore Android). La logique est
// dans credentials.ts.
import * as SecureStore from 'expo-secure-store';
import { createCredentialStore } from './credentials';

export { UnlockError } from './credentials';

const store = createCredentialStore(SecureStore, SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY);

export const {
  isBiometricLockEnabled,
  hasSavedConfig,
  saveConfig,
  loadConfig,
  verifyBiometricUnlock,
  clearConfig,
} = store;

// Vrai si l'appareil a un capteur biométrique configuré (empreinte/visage).
export function biometricsAvailable(): boolean {
  try {
    return SecureStore.canUseBiometricAuthentication();
  } catch {
    return false;
  }
}
