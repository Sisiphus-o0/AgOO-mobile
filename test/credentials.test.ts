// Tests des identifiants enregistrés (src/credentials.ts), avec un faux
// trousseau en mémoire qui note les options de chaque écriture.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AgooConfig } from '../src/agoo.ts';
import {
  BIOMETRIC_FLAG_KEY,
  CONFIG_KEY,
  createCredentialStore,
  UnlockError,
  type Keychain,
  type KeychainOptions,
} from '../src/credentials.ts';

const DEVICE_ONLY = 6; // valeur fictive de WHEN_UNLOCKED_THIS_DEVICE_ONLY
const CFG: AgooConfig = {
  baseUrl: 'https://agoo.example.com',
  user: 'alice',
  login: 'alice',
  password: 'secret',
};

function fakeKeychain(failOn?: (key: string, value: string) => Error | null) {
  const items = new Map<string, { value: string; options?: KeychainOptions }>();
  const reads: { key: string; options?: KeychainOptions }[] = [];
  const keychain: Keychain = {
    async getItemAsync(key, options) {
      reads.push({ key, options });
      return items.get(key)?.value ?? null;
    },
    async setItemAsync(key, value, options) {
      const error = failOn?.(key, value);
      if (error) throw error;
      items.set(key, { value, options });
    },
    async deleteItemAsync(key) {
      items.delete(key);
    },
  };
  return { keychain, items, reads };
}

describe('enregistrement des identifiants', () => {
  it('sans biométrie : entrées liées à l’appareil, sans authentification', async () => {
    const { keychain, items } = fakeKeychain();
    await createCredentialStore(keychain, DEVICE_ONLY).saveConfig(CFG, false);
    assert.deepEqual(JSON.parse(items.get(CONFIG_KEY)!.value), CFG);
    assert.deepEqual(items.get(CONFIG_KEY)!.options, { keychainAccessible: DEVICE_ONLY });
    assert.equal(items.get(BIOMETRIC_FLAG_KEY)!.value, 'false');
    assert.deepEqual(items.get(BIOMETRIC_FLAG_KEY)!.options, { keychainAccessible: DEVICE_ONLY });
  });

  it('avec biométrie : l’entrée exige l’empreinte ou le visage', async () => {
    const { keychain, items } = fakeKeychain();
    await createCredentialStore(keychain, DEVICE_ONLY).saveConfig(CFG, true);
    const options = items.get(CONFIG_KEY)!.options!;
    assert.equal(options.requireAuthentication, true);
    assert.equal(options.keychainAccessible, DEVICE_ONLY);
    assert.ok(options.authenticationPrompt);
    assert.equal(items.get(BIOMETRIC_FLAG_KEY)!.value, 'true');
    // Le drapeau reste lisible sans authentification.
    assert.equal(items.get(BIOMETRIC_FLAG_KEY)!.options?.requireAuthentication, undefined);
  });

  it('empreinte annulée à l’enregistrement : rien ne reste, l’erreur remonte', async () => {
    const cancelled = new Error('User canceled');
    const { keychain, items } = fakeKeychain((key) => (key === CONFIG_KEY ? cancelled : null));
    const store = createCredentialStore(keychain, DEVICE_ONLY);
    await assert.rejects(store.saveConfig(CFG, true), (e) => e === cancelled);
    assert.equal(items.size, 0);
    assert.equal(await store.hasSavedConfig(), false);
  });

  it('échec à l’écriture du drapeau : les identifiants sont retirés aussi', async () => {
    const { keychain, items } = fakeKeychain((key) =>
      key === BIOMETRIC_FLAG_KEY ? new Error('disque plein') : null
    );
    await assert.rejects(createCredentialStore(keychain, DEVICE_ONLY).saveConfig(CFG, false));
    assert.equal(items.size, 0);
  });

  it('nouvel enregistrement : remplace l’ancien, change de protection', async () => {
    const { keychain, items } = fakeKeychain();
    const store = createCredentialStore(keychain, DEVICE_ONLY);
    await store.saveConfig(CFG, true);
    await store.saveConfig({ ...CFG, password: 'nouveau' }, false);
    assert.equal(JSON.parse(items.get(CONFIG_KEY)!.value).password, 'nouveau');
    assert.equal(items.get(CONFIG_KEY)!.options?.requireAuthentication, undefined);
    assert.equal(await store.isBiometricLockEnabled(), false);
  });
});

describe('lecture et déverrouillage', () => {
  it('relit les identifiants, avec l’empreinte si elle protège l’entrée', async () => {
    const { keychain, reads } = fakeKeychain();
    const store = createCredentialStore(keychain, DEVICE_ONLY);
    await store.saveConfig(CFG, true);
    assert.deepEqual(await store.loadConfig(), CFG);
    assert.equal(reads.find((r) => r.key === CONFIG_KEY)?.options?.requireAuthentication, true);
  });

  it('rien d’enregistré : null', async () => {
    const store = createCredentialStore(fakeKeychain().keychain, DEVICE_ONLY);
    assert.equal(await store.hasSavedConfig(), false);
    assert.equal(await store.loadConfig(), null);
  });

  it('entrée illisible ou incomplète : null (reconnexion), pas une erreur', async () => {
    for (const raw of ['{pas du json', '"texte"', '{"baseUrl":"https://a"}', 'null']) {
      const { keychain, items } = fakeKeychain();
      items.set(BIOMETRIC_FLAG_KEY, { value: 'false' });
      items.set(CONFIG_KEY, { value: raw });
      assert.equal(await createCredentialStore(keychain, DEVICE_ONLY).loadConfig(), null, raw);
    }
  });

  it('déverrouillage : relit l’entrée protégée', async () => {
    const { keychain, reads } = fakeKeychain();
    const store = createCredentialStore(keychain, DEVICE_ONLY);
    await store.saveConfig(CFG, true);
    await store.verifyBiometricUnlock();
    assert.equal(reads.at(-1)?.options?.requireAuthentication, true);
  });

  it('déverrouillage impossible : message montrable (UnlockError)', async () => {
    const { keychain, items } = fakeKeychain();
    const store = createCredentialStore(keychain, DEVICE_ONLY);
    await store.saveConfig(CFG, false);
    await assert.rejects(store.verifyBiometricUnlock(), UnlockError);
    items.set(BIOMETRIC_FLAG_KEY, { value: 'true' });
    items.delete(CONFIG_KEY);
    await assert.rejects(store.verifyBiometricUnlock(), UnlockError);
  });

  it('empreinte refusée : l’erreur native remonte telle quelle', async () => {
    const { keychain } = fakeKeychain();
    const store = createCredentialStore(keychain, DEVICE_ONLY);
    await store.saveConfig(CFG, true);
    const refused = new Error('Authentication failed');
    keychain.getItemAsync = async (key) => {
      if (key === CONFIG_KEY) throw refused;
      return 'true';
    };
    await assert.rejects(
      store.verifyBiometricUnlock(),
      (e) => e === refused && !(e instanceof UnlockError)
    );
  });

  it('effacement : identifiants et drapeau', async () => {
    const { keychain, items } = fakeKeychain();
    const store = createCredentialStore(keychain, DEVICE_ONLY);
    await store.saveConfig(CFG, true);
    await store.clearConfig();
    assert.equal(items.size, 0);
    assert.equal(await store.hasSavedConfig(), false);
  });

  it('effacement des identifiants impossible : le dit, et efface quand même le drapeau', async () => {
    const { keychain, items } = fakeKeychain();
    const store = createCredentialStore(keychain, DEVICE_ONLY);
    await store.saveConfig(CFG, true);
    const erase = keychain.deleteItemAsync;
    const broken = new Error('Could not delete');
    keychain.deleteItemAsync = async (key, options) => {
      if (key === CONFIG_KEY) throw broken;
      return erase(key, options);
    };
    await assert.rejects(store.clearConfig(), (e) => e === broken);
    // Sans lui, l'app ne se reconnecte plus seule au prochain démarrage.
    assert.deepEqual([...items.keys()], [CONFIG_KEY]);
    assert.equal(await store.hasSavedConfig(), false);
  });
});
