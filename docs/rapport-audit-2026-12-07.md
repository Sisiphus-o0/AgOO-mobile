# Rapport — audit du 2026-12-07

> [!NOTE]
> Audit de `master` au commit `e2d9360`. Les numéros de ligne renvoient à ce commit. La colonne « Sur `suite` » donne l'état de chaque point sur la branche `suite` au commit `9c72aeb` (elle contient aussi `securite` et `stockage`), vérifié dans le code de cette branche.
>
> Depuis, `suite` a été fusionnée dans `master` : la colonne « Sur `suite` » décrit donc maintenant `master`. Le point 1 y est corrigé, avec ses tests (`test/transferQueue.test.ts`) ; les points « Ouvert » l'étaient encore. L'état à jour est dans le [README](../README.md).
>
> La [phase 1 « Fiabilité »](phases/phase-1-fiabilite.md), le même jour, a corrigé les points 2, 3 et 5. Restent ouverts les points 8 et 9, et la sauvegarde iCloud (point 6).

Aucun code n'a été modifié pendant cet audit.

Vérifications passées sur `master` :

- `npm run typecheck` : OK (app et tests).
- `npm test` : 68 tests, 68 réussis.
- `npm audit --omit=dev` : 3 vulnérabilités modérées, déjà connues (`minimatch` via `@expo/fingerprint`, outil de build ; la seule correction proposée rétrograde expo en 52).

Rien n'a été essayé sur un téléphone, et la compilation native n'a pas été relancée (le workflow GitHub Actions s'en charge).

## Synthèse

| # | Point | Gravité | Sur `suite` |
| --- | --- | --- | --- |
| 1 | Session expirée pendant une file d'envois : tous les envois passent « en échec » | **Bug** | **Toujours présent** (reproduit) ; depuis, corrigé (`f00cff9`) |
| 2 | Jeton expiré : retour à l'écran de connexion au lieu d'une reconnexion silencieuse | Moyen | Ouvert ; depuis, corrigé (phase 1, lot 3) |
| 3 | « Se déconnecter » depuis l'écran verrouillé, sans confirmation | Moyen | Ouvert ; depuis, corrigé (phase 1, lot 7) |
| 4 | Mauvais mot de passe : message brut avec l'URL et « HTTP 403 » | Moyen | Corrigé (`503c0e1`) |
| 5 | « Déplacer » possible vers le dossier où le fichier se trouve déjà | Mineur | Ouvert ; depuis, corrigé (phase 1, lot 1), plus grave que prévu |
| 6 | Sauvegarde Android active (`allowBackup` non défini, donc `true`) | Sécurité | Corrigé (`6eb8cfe`) |
| 7 | Trousseau iOS en `WHEN_UNLOCKED` (migre vers un nouvel iPhone) | Sécurité | Corrigé (`6eb8cfe`) |
| 8 | Copie de chaque morceau d'envoi qui bloque le code JavaScript | Performance | Ouvert |
| 9 | Type de service Android `dataSync` appelé à disparaître | À terme | Non vérifié |

## 1. Bug : session expirée pendant une file d'envois

**Symptôme.** Si la session expire pendant un envoi (401, ou reconnexion impossible après le réveil du serveur), tous les envois de la file passent « en échec » avec le message « Non connecté : appelle login() avant. » (« Non connecté : reconnecte-toi. » sur `suite`). Ce type d'échec (`failure: 'error'`) n'est pas relancé à la reconnexion : il faut réessayer chaque envoi à la main.

**Cause** (`src/transferQueue.ts:290`, puis `:300`). Sur une session expirée, le client efface son jeton et l'envoi en cours est bien remis en attente. Mais le `finally` de `run()` appelle aussitôt `pump()`, qui relance la file avec **le même client** : l'app ne le retire (`setClient(null)`) qu'au rendu React suivant, via l'effet de `useUploadQueue`. Chaque envoi échoue alors sur `ensureAuth()`, l'un après l'autre.

**Pourquoi les tests ne le voient pas.** Le test « erreur « session expirée » pendant l'envoi » (`test/transferQueue.test.ts:306`) retire le client *avant* l'erreur. L'app fait l'inverse : l'erreur d'abord, le retrait du client ensuite.

**Reproduction.** Avec le vrai `AgooClient` et la vraie `TransferQueue` (test en annexe), 3 envois en file donnent 3 échecs, sur `master` comme sur `suite`.

**Correctif proposé.**

- Dans le `catch` de `run()`, sur `e?.sessionExpired`, oublier le client : `if (this.client === client) this.client = null;`. La file attend alors le prochain `setClient(nouveauClient)`.
- Ajouter un test dans l'ordre réel (celui de l'annexe, adapté).
- Ne **pas** se contenter de marquer l'erreur de `ensureAuth()` comme `sessionExpired` : l'envoi serait remis en attente puis relancé avec le même client, en boucle.

## 2. Jeton expiré : reconnexion silencieuse

`src/agoo.ts:324` (`:493` sur `suite`). Sur un 401, le client abandonne tout de suite la session et l'app revient à l'écran de connexion. Pourtant il a le mot de passe en mémoire et sait déjà se reconnecter seul après un 502 (réveil de l'instance).

Si agOO garde le réglage par défaut de File Browser (jeton valable 2 h), une longue file d'envois s'arrête au bout de 2 h, jusqu'à ce que l'utilisateur revienne se reconnecter.

Proposition : sur un 401, une reconnexion silencieuse (une seule) avant d'abandonner la session, ou un renouvellement du jeton (`POST /api/renew` côté File Browser). **À vérifier sur le serveur agOO** : durée réelle du jeton, existence de `/api/renew`.

## 3. « Se déconnecter » depuis l'écran verrouillé

`App.tsx:285` (`:298` sur `suite`). Le bouton appelle directement `handleLogout`, qui annule tous les envois et efface les fichiers en attente (`uploads.clear()`). Dans l'explorateur, la même action demande confirmation quand des envois sont en cours (`confirmLogout`, `BrowserScreen.tsx:499`). Or l'écran verrouillé est justement celui qu'une autre personne peut toucher sans empreinte.

Proposition : la même confirmation que dans l'explorateur.

## 4. Message d'erreur au mauvais mot de passe

`src/agoo.ts:351`, affiché tel quel par `SettingsScreen.tsx:98` : « https://…/api/login : échec HTTP 403 » (File Browser répond 403 à de mauvais identifiants).

**Corrigé sur `suite`** (`503c0e1`) : 401 et 403 au login donnent un message clair (`BAD_CREDENTIALS_MESSAGE`).

## 5. Déplacer vers le dossier d'origine

`src/screens/FolderPickerModal.tsx:139`. Le bouton « Déplacer dans « … » » est actif dans le dossier où se trouve déjà le fichier. Avec la requête actuelle (`action=copy&rename=true`), le serveur risque de créer une copie renommée.

Proposition : désactiver le bouton quand le dossier choisi est celui du fichier.

## 6. Sauvegarde Android

`app.json` ne définit pas `android.allowBackup`, et Expo met alors `true` (`getAllowBackup` dans `@expo/config-plugins`). Le dossier Documents de l'app part dans la sauvegarde Google : liste des envois, préférences, et surtout les fichiers en attente d'envoi (`agoo-uploads`), qui sont des documents de l'utilisateur. SecureStore s'exclut lui-même (`configureAndroidBackup`).

**Corrigé sur `suite`** (`6eb8cfe`) : `"allowBackup": false`.

Reste ouvert, non vérifié sur `suite` : sur iOS, le dossier Documents est inclus dans la sauvegarde iCloud.

## 7. Trousseau iOS

`src/storage.ts:248`. `setItemAsync` est appelé sans `keychainAccessible`, donc avec `WHEN_UNLOCKED` : quand la biométrie n'est pas activée, le mot de passe suit les sauvegardes chiffrées vers un nouvel iPhone.

**Corrigé sur `suite`** (`6eb8cfe`) : `WHEN_UNLOCKED_THIS_DEVICE_ONLY` (`src/storage.ts`, `src/credentials.ts`).

## 8. Copie des morceaux d'envoi

`src/files.ts:71` (`writeChunk`). Chaque morceau de 10 Mo est recopié dans un fichier temporaire par `readBytes` / `writeBytes`, des appels synchrones qui bloquent le code JavaScript de l'app pendant la copie. L'interface risque de saccader pendant un envoi. À mesurer sur un téléphone avant d'y toucher. Inchangé sur `suite`.

## 9. Service Android `dataSync`

La documentation Android prévient que le type de service `dataSync` pourrait disparaître dans une future version, et recommande l'API des transferts lancés par l'utilisateur (*user-initiated data transfer jobs*, Android 14+). Pas urgent ; à garder en tête avant la publication sur le Play Store.

## Points du README, état sur `suite`

| Point du README | Sur `suite` |
| --- | --- |
| ESLint et Prettier en intégration continue | Fait (`b61a72f`) |
| Mettre en cache les listes de dossiers | Fait (`e0a8b98`, cache en mémoire) |
| Affichage de l'espace utilisé | Fait (`3b0ca96`) |
| Factoriser les actions de `BrowserScreen` | Fait en partie (`743220c`) ; le fichier passe de 764 à 973 lignes ; depuis, découpé (phase 1, lot 8) |
| Tests du stockage | Fait pour les identifiants (`f7afc7c`) |
| Tests sur téléphone (notification, coupure, reprise TUS, déplacement) | Ouvert (essais en émulateur : `9c72aeb`) |
| Épinglage de certificat | Ouvert |
| Mot de passe conservé dans SecureStore | Ouvert ; difficile à éviter sans jeton de rafraîchissement côté serveur, car l'app en a besoin pour se reconnecter après chaque réveil de l'instance |
| Création de dossiers, renommage | Ouvert |
| Expo Router | Ouvert |
| SDK 58 | Décision réservée au propriétaire du dépôt |
| Builds EAS, identifiants définitifs, fiches des stores | Ouvert |

Détail : `docs/rapport-audit-2026-12-04.md` parle de « 58 tests aujourd'hui » ; il y en a 68 sur `master`.

## Annexe : test de reproduction du point 1

À placer dans `test/` (par exemple `test/sessionQueue.test.ts`) puis `npm test`. Il échoue tant que le bug est là.

```ts
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { AgooClient, type FileTransfer } from '../src/agoo.ts';
import { TransferQueue, type UploadEntry } from '../src/transferQueue.ts';

it('session expirée pendant une file : les envois attendent la reconnexion', async () => {
  // Chaque morceau reçoit 401 : la session expire au premier envoi.
  const transfer: FileTransfer = {
    fileSize: async () => 100,
    upload: async () => ({ status: 401 }),
    download: async () => ({ status: 200 }),
  };
  const fetchImpl = async (url: string) => {
    if (url.endsWith('/api/login')) return new Response('jeton', { status: 200 });
    return new Response('', { status: 201 }); // création TUS
  };
  let queue!: TransferQueue;
  const client = new AgooClient(
    { baseUrl: 'https://agoo.example.com', user: 'u', login: 'l', password: 'p' },
    {
      transfer,
      fetch: fetchImpl as any,
      // Comme dans l'app : le client est retiré plus tard, au rendu React.
      onSessionExpired: () => setTimeout(() => queue.setClient(null, null), 0),
    }
  );
  await client.login();
  let n = 0;
  queue = new TransferQueue({
    store: { load: () => [], save: (_entries: UploadEntry[]) => {} },
    files: { keep: (_uri, id) => `file:///docs/agoo-uploads/${id}`, discard() {}, removeOrphans() {} },
    newId: () => `id${++n}`,
  });
  queue.setClient(client, 'compte');
  for (const name of ['a', 'b', 'c']) {
    queue.enqueue({ name, folder: '', remotePath: name, pickedUri: `file:///cache/${name}`, override: false });
  }
  await new Promise((r) => setTimeout(r, 50));
  for (const entry of queue.getSnapshot().entries) {
    assert.equal(entry.state, 'queued', `${entry.name} : ${entry.error ?? ''}`);
  }
});
```
