// Faux expo-secure-store, en mémoire.
import { BIOMETRIC_FLAG_KEY, CONFIG_KEY, type KeychainOptions } from '../src/credentials';
import type { AgooConfig } from '../src/agoo';

const items = new Map<string, string>();

// Capteur d'empreinte : présent ou non, et réponse de la personne.
export const sensor = { available: false, accepts: true };

// Trousseau en panne, à la lecture ou à l'effacement.
export const broken = { read: () => false, erase: () => false };

export function resetKeychain(): void {
  broken.read = broken.erase = () => false;
  items.clear();
  sensor.available = false;
  sensor.accepts = true;
}

// Identifiants enregistrés par une session précédente.
export function saveCredentials(config: AgooConfig, biometric = false): void {
  items.set(CONFIG_KEY, JSON.stringify(config));
  items.set(BIOMETRIC_FLAG_KEY, String(biometric));
  sensor.available = biometric;
}

export function hasCredentials(): boolean {
  return items.has(CONFIG_KEY);
}

// --- L'interface d'expo-secure-store ---

export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 1;

export async function getItemAsync(key: string, options?: KeychainOptions) {
  if (broken.read()) throw new Error('Could not decrypt the value for SecureStore');
  if (options?.requireAuthentication && !sensor.accepts) throw new Error('User canceled');
  return items.get(key) ?? null;
}

export async function setItemAsync(key: string, value: string) {
  items.set(key, value);
}

export async function deleteItemAsync(key: string) {
  if (broken.erase()) throw new Error('Could not delete the value for SecureStore');
  items.delete(key);
}

export function canUseBiometricAuthentication() {
  return sensor.available;
}
