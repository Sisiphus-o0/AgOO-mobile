# Phase 3 — Socle : SDK 58, navigation, et ce qui manquait encore

> **Statut** : en cours (goal lancé le 08/12/2026 à 15:11)
> **Lancer** : `/clear`, puis `/goal lis et applique docs/phases/phase-3-socle.md ; le goal est fini quand chaque lot est « fait », « bloqué » ou « pas commencé » et que le bilan est poussé (un lot bloqué compte comme fini, rien n'attend de réponse de ma part)`
>
> **Chaque lot se termine par** : tests → factoriser → sous-agent `/simplify` → la barrière verte (plus bas) → relecture de
> confidentialité → lot coché et journal → commit et push sur `master`.
> Règles complètes : `CLAUDE.md`, section « Phases lancées en goal ». Ici, un lot « bloqué » est celui que ces règles marquent
> d'un avertissement : il compte comme fini et n'est pas repris pendant le goal.

## Objectif

| Point | Lots |
| --- | --- |
| 1. **Passer au SDK 58 d'Expo** (React Native 0.88) | 1 |
| 2. **Créer un dossier, renommer un fichier** | 2 |
| 3. **Reprendre un téléchargement coupé** là où il en était (Android) | 3 |
| 4. **Bloquer les captures d'écran** quand le verrouillage est activé | 4 |
| 5. **React Compiler** activé, sans aucune fonction ignorée | 5 |
| 6. **Expo Router** à la place de l'aiguillage d'écrans fait à la main dans `App.tsx` | 6 |
| 7. Documentation, bilan | 7 |

Le SDK passe **en premier** : Expo Router en dépend (voir « Décisions »), et les lots suivants doivent lire le code natif de la
version qui sera livrée. React Compiler passe **avant** Expo Router : le code nouveau du lot 6 est ainsi écrit avec ses règles
déjà actives. Expo Router vient **en dernier** : c'est le lot le plus risqué, et rien n'en dépend.

**Tout se fait ici**, sans téléphone, sans le vrai serveur agOO et sans réponse. La compilation native ne se vérifie que dans la
CI : il n'y a pas de SDK Android sur la machine.

## Décisions du propriétaire du dépôt (08/12/2026)

Prises par Sisiphus-o0 avant le lancement. Elles ne sont donc plus « réservées » pour cette phase :

- **Passer au SDK 58**, d'abord parce que sur le SDK 57, `expo-router/testing-library` ne fonctionne qu'avec la version 13 de
  `@testing-library/react-native`, et le projet utilise la 14. Le SDK 58 demande la 14.
- **Expo Router**, **React Compiler** et **`FLAG_SECURE`** (captures bloquées quand le verrouillage est activé).
- **Renommer : seulement les fichiers disponibles.** Ni un fichier archivé, ni un rappel en cours, ni un dossier : on ne sait pas
  comment le serveur garde le lien avec l'archive quand un chemin change.

## Règles contre les boucles (elles passent avant tout le reste)

1. **Première commande : `date`**, notée en tête du journal. Puis `date` au début et à la fin de chaque lot.
2. **Limite de 4 h** : après début + 4 h, aucun nouveau lot ne commence, sauf le lot 7. Les lots restants sont marqués
   « pas commencé » et comptent comme finis.
3. **Un lot : 1 h au plus**, relecture comprise. L'attente de la CI du lot 1 ne compte pas dans son heure. Passé ce temps, ce qui
   est vert est commité, le reste va au journal, le lot est bloqué.
4. **Un problème : 3 approches au plus**, puis le lot est bloqué et l'on passe au suivant. On ne revient jamais sur un lot bloqué
   pendant le goal.
5. **Dépendances** : le lot 6 demande le lot 1 fait, sinon il est bloqué d'office. Les autres lots sont indépendants. Si le lot 1
   est bloqué (et annulé, voir le lot), ils se font sur le SDK 57.
6. **`timeout` sur toute commande longue** : `npm ci` 5 min, la barrière 10 min, `npx expo install` 5 min. Ni `sleep` en boucle,
   ni `/loop`, ni cron (sauf l'attente de la CI, règle 7).
7. **La CI** part à chaque push sur `master` et **annule la précédente**. On l'attend **deux fois seulement** :
   - à la fin du lot 1, sur son dernier commit (c'est la seule preuve que le code natif compile avec le SDK 58) ;
   - après le **dernier push de code**, quel que soit le lot, et **avant** tout push du lot 7.

   Avec `gh` : `timeout 590 gh run watch <id> --exit-status`, deux fois au plus. Sans `gh` (c'est le cas sur la machine du
   propriétaire), cette commande lit l'état du build d'un commit, sans compte :

   ```sh
   curl -fsS "https://api.github.com/repos/Sisiphus-o0/AgOO-mobile/actions/runs?head_sha=$(git rev-parse HEAD)" | node -p 'const r = JSON.parse(require("fs").readFileSync(0)).workflow_runs[0]; r ? `${r.status} ${r.conclusion} ${r.html_url}` : "aucun"'
   ```

   Elle se relance toutes les 30 s avec l'outil **Monitor** (attente jusqu'à ce que la sortie commence par `completed`),
   25 min au plus. Rouge : 3 corrections au plus, puis le lot est bloqué et le bilan dit pourquoi.
8. **Le sous-agent `/simplify`** travaille seul (le skill propose d'en lancer d'autres : non), 10 min au plus, sans commit.
9. **Une fois le bilan poussé et les preuves affichées, s'arrêter net.**

## Point de départ (08/12/2026)

- `master` à `e64911f` : 407 tests Node, 258 tests d'écran, types et lint verts, CI verte, APK construit. Une seule branche
  utilisée (`master`), aucune PR ouverte.
- `node_modules` n'est plus à jour après le dernier `git pull` : `timeout 300 npm ci`.
- **La barrière** : `timeout 600 sh -c 'npm run typecheck && npm run lint && npm test'`. Le lint ne tolère aucun avertissement.
- **Le principe à garder** : la logique nouvelle va dans un module sans dépendance native, testé avec Node (`src/sheets.ts`,
  `src/download.ts`, `src/api/upload.ts`... en sont des exemples), puis branché ailleurs.
- **Les tests d'écran** (`test-ecrans/`) passent par l'app entière et par les textes visibles. `outils.tsx` a de quoi ouvrir,
  toucher, avancer l'horloge, répondre à une question ; `faux-serveur.ts` et `faux-fichiers.ts` font échouer ce qu'un test n'a pas
  prévu.
- **Une feuille à la fois** (`src/sheets.ts`) : toute question passe par `sheets.ask`, toute nouvelle feuille s'ajoute à `SheetName`.
  Jamais d'`Alert.alert`.
- `AGENTS.md` : lire la doc d'Expo de la version **utilisée** avant d'écrire du code qui touche à Expo. Les pages existent en Markdown :
  ajouter `.md` à l'adresse (`https://docs.expo.dev/versions/v58.0.0/sdk/screen-capture.md`, par exemple).

## Déjà lu le 08/12 (à revérifier dans la version installée)

- **SDK 58** ([changelog](https://expo.dev/changelog/sdk-58), 15/10/2026) : React Native 0.88. Ce qui touche le projet :
  - l'**API TypeScript stricte** de React Native devient la règle (types des refs, imports profonds interdits). Une sortie de secours
    existe : `"customConditions": ["react-native", "react-native-legacy-deep-imports"]` dans `tsconfig.json` ;
  - `File.write()` d'expo-file-system devient **asynchrone** ; `File.writeSync()` garde l'ancien comportement. Utilisé dans
    `src/preferences.ts`, `src/uploads.ts` et `src/mockClient.ts` ;
  - **R8** est activé par défaut dans les builds de release ;
  - Node 22.13 au moins (la CI et la machine ont Node 22.22) ;
  - Expo Router : `expo-router/testing-library` demande `@testing-library/react-native` 14, et `renderRouter` rend une promesse.
- **Reprise d'un téléchargement** (code natif d'expo-file-system 57.0.7) :
  - `DownloadTask` sait faire pause et reprise. Après une **erreur**, la tâche est finie et ne reprend pas toute seule ;
  - **Android** : la « donnée de reprise » n'est que la taille déjà écrite. `resume()` envoie `Range: bytes=<taille>-`. Si le
    serveur répond 206, la suite est ajoutée au fichier ; s'il répond 200 (il ignore `Range`), le fichier est réécrit depuis le
    début, ce qui reste sûr. L'avancement repart de la taille reprise. On peut donc reconstruire une tâche en pause avec
    `DownloadTask.fromSavable({ url, fileUri, isDirectory: false, headers, resumeData: String(taille) }, { headers, signal, onProgress })`
    puis `resumeAsync()` ;
  - **iOS** : la donnée de reprise est opaque, et elle n'est pas rendue après une erreur. Un téléchargement coupé y repart de zéro.
- **Captures d'écran** : `expo-screen-capture`, incluse dans Expo Go.
  - `preventScreenCaptureAsync(clé)` et `allowScreenCaptureAsync(clé)` : sur Android, c'est `FLAG_SECURE`, qui bloque les
    captures et vide l'aperçu dans les apps récentes ;
  - sur iOS, l'aperçu se masque avec `enableAppSwitcherProtectionAsync()` et `disableAppSwitcherProtectionAsync()`.
- **React Compiler** :
  - rien à installer depuis le SDK 54. Il suffit de `"experiments": { "reactCompiler": true }` dans `app.json` ;
  - pour Jest, babel-preset-expo ne l'active que si l'appelant le déclare (`caller.supportsReactCompiler`). Sans cela, les tests
    d'écran testeraient du code non compilé ;
  - les règles `react-hooks/refs` et `react-hooks/set-state-in-effect`, coupées dans `eslint.config.js`, signalent **11 cas** :
    `src/autoLock.ts` (2), `src/browser/useFolder.ts` (3), `src/browser/useSelection.ts` (2), `src/browser/useSelectionActions.ts`
    (1), `src/screens/FolderPickerModal.tsx` (1), `src/syncs.ts` (2) ;
  - le compilateur **saute** aussi toute fonction qui contient un `eslint-disable` d'une règle `react-hooks`. Il y en a 4 :
    `App.tsx`, `src/browser/useFolder.ts`, `src/ui/useModalClosed.ts`, `src/screens/FolderPickerModal.tsx`.
- **Créer, renommer** : le client Python de référence n'a ni l'un ni l'autre. Le serveur dérive de File Browser, qui fait :
  - créer un dossier : `POST api/resources/<chemin>/` (barre finale), sans corps ;
  - renommer : `PATCH api/resources/<source>?action=rename&destination=/<cible>&override=false&rename=false`.

  Ce n'est **pas** `action=copy`, que le serveur agOO détourne pour l'archive (`schedule_migrate`, `schedule_unmigrate`). Ces deux
  requêtes sont **à valider sur un vrai serveur**, comme le déplacement.

## Hors périmètre (et pourquoi)

- **Renommer un dossier, un fichier archivé ou en cours de rappel** : décision du propriétaire (plus haut).
- **Une route par dossier** : le cache des dossiers, la recherche, la sélection et le bouton retour sont liés à un seul
  explorateur. Le lot 6 ne remplace que l'aiguillage des écrans principaux.
- **Reprise sur iOS**, et **reprise après la fermeture de l'app** (les téléchargements sont effacés au démarrage, c'est voulu).
- **« Nouveau dossier » dans le sélecteur de déplacement.**
- **R8** : laissé désactivé (lot 1), à réactiver avant les stores.
- **Décisions encore réservées au propriétaire** : épinglage de certificat, ne plus enregistrer le mot de passe, identifiants
  d'app, EAS et stores.
- Du code natif nouveau (Kotlin, Swift). Une retouche visuelle : les écrans nouveaux reprennent les composants, les couleurs et
  les espacements de `src/ui` et `src/theme.ts`.

## Lots

- [x] **Lot 1 — Passer au SDK 58**
  - Lire le [guide de montée de version](https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough.md) et les sections
    « Deprecations » et « Notable breaking changes » du changelog. Puis `timeout 300 npx expo install expo@^58.0.0 --fix` et
    `npx expo-doctor`. `jest-expo` et `eslint-config-expo` suivent. `@testing-library/react-native` reste en 14.
  - `AGENTS.md` pointe vers `https://docs.expo.dev/versions/v58.0.0/`.
  - `File.write` devient `File.writeSync` aux trois endroits, pour garder le même comportement.
  - **API TypeScript stricte** : migrer (types des refs, imports). Si cela ne tient pas dans l'heure, passer par la sortie de secours
    `customConditions` et le noter au journal : Expo prévoit de la retirer après React Native 0.89.
  - **Modules Kotlin locaux** :
    - `modules/network-config/android/build.gradle` prend la version d'OkHttp de
      `node_modules/react-native/gradle/libs.versions.toml` ;
    - relire dans `expo-modules-core` 58 les API qu'utilisent les deux modules (`Package`, `ApplicationLifecycleListener`, et le
      DSL de module de `transfer-notification`).
  - **R8 désactivé** : `npx expo install expo-build-properties`, avec `android.enableMinifyInReleaseBuilds: false` dans
    `app.json`. Rien n'a encore tourné sur un téléphone : on n'ajoute pas cette inconnue. À réactiver avant les stores (lot 7,
    `docs/publication.md`).
  - Vérifier : la barrière, puis `npx expo export --platform android --platform ios --output-dir <dossier temporaire>` (les deux
    bundles se construisent).
  - Push, puis **attendre la CI de ce commit** (règle 7).
    - Verte : lot fait.
    - Rouge après 3 corrections : `git revert` de tous les commits du lot (jamais `--force`), push, lot bloqué. Le lot 6 est
      alors bloqué d'office, et les autres lots continuent sur le SDK 57.
  - Tests : rien de nouveau, les 665 passent sans être affaiblis.

- [x] **Lot 2 — Créer un dossier, renommer un fichier disponible**
  - **Client** (`src/agoo.ts`, `AgooApi` dans `src/api/types.ts`, et `src/mockClient.ts` pour la démo) :
    - `createFolder(parent, name)` : `stat` du chemin d'abord. S'il existe, `NAME_TAKEN_MESSAGE` (`src/api/errors.ts`), sinon le
      `POST`. Un 409 du serveur veut dire la même chose ;
    - `renameFile(path, newName)` : refuse la racine, le même nom et un nom pris (`stat` de la cible). Juste avant la requête,
      `stat` de la source : refus si c'est un dossier, un fichier archivé (`isOffline`) ou un rappel en cours
      (`unarchiveAsked`). Dans le doute (réponse illisible, erreur), rien n'est renommé. Même principe que `moveFile` et
      `deleteFile`, qui vérifient eux-mêmes ;
    - chemins encodés par `encodePath` (`src/api/names.ts`) avant la première requête.
  - **Le nom** : un module sans dépendance (`src/newName.ts`, par exemple) rend le nom nettoyé, ou la raison du refus.
    - Espaces de début et de fin retirés.
    - Refusés : vide, `/` ou `\`, `.` et `..`, plus de 255 octets en UTF-8, déjà dans la liste **entière** du dossier (pas
      seulement ce que la recherche ou le filtre affichent).
    - Le message est dit sous le champ, une fois qu'on a commencé à écrire.
  - **Interface** :
    - menu ⋯ › « Nouveau dossier » ;
    - feuille d'un fichier › « Renommer », seulement pour un fichier à l'état `online` (`fileState`, `src/folderView.ts`). Jamais
      pour un fichier en cours d'envoi (file d'envois) ou de téléchargement (`busyWith`) ;
    - une feuille avec un champ (`src/ui/TextField.tsx`), ajoutée à `SheetName`. Pour renommer, elle est pré-remplie avec le nom
      actuel. Au verrouillage, elle se ferme sans rien faire ;
    - ensuite, le dossier est relu (`folderChanged`, `src/browser/useFolder.ts`), et l'espace aussi. Un fichier renommé sort de la
      sélection (règle existante) ;
    - le code nouveau va dans `src/browser/`. `BrowserScreen.tsx` reste sous 500 lignes.
  - **Démo** : les deux fonctionnent sur les fichiers fictifs.
  - **README**, « Limites connues » : création et renommage expérimentaux, requêtes à valider sur un vrai serveur. Le détail est en
    commentaire dans `src/agoo.ts`, comme pour `moveFile`.
  - **Tests Node** :
    - les requêtes exactes ;
    - chaque refus arrive **avant toute requête** de modification : nom vide, `..`, nom pris, racine, dossier, archivé, rappel en
      cours ;
    - 409, réseau coupé, session perdue.
  - **Tests d'écran** :
    - créer un dossier puis l'ouvrir ; renommer un fichier ;
    - nom pris dans le dossier, y compris caché par un filtre ;
    - « Renommer » absent pour un fichier archivé, un dossier, un envoi en cours ;
    - verrouillage pendant la saisie : rien n'est envoyé.

- [x] **Lot 3 — Reprendre un téléchargement coupé**
  - **Relire d'abord le code natif d'expo-file-system installé** (`android/.../FileSystemDownloadTask.kt` et `src/NetworkTasks.ts`) :
    ce qu'est la donnée de reprise, l'en-tête `Range`, ce qui se passe sur 206 et 200, et l'avancement après une reprise. Si l'une
    des conclusions de « Déjà lu le 08/12 » ne tient plus, le noter au journal et adapter.
  - **La logique** va dans un module sans dépendance native (`src/api/download.ts`, sur le modèle de `src/api/upload.ts`), et
    `AgooClient.downloadFile` l'appelle :
    - sur une erreur réseau, le fichier partiel est gardé. Après une attente (délais `uploadRetryDelaysMs`), le téléchargement
      reprend à partir de sa taille ;
    - **5 échecs de suite au plus** ; le compteur repart à zéro dès que des octets arrivent (même règle que les envois,
      `isRecoverableChunkError`) ;
    - avant chaque reprise, `stat` du fichier sur le serveur. Si sa taille a changé, on repart de zéro (fichier partiel effacé).
      Une erreur réseau pendant ce `stat` compte comme un essai raté ;
    - annulation, session perdue, 403 ou 404 : on sort tout de suite, fichier partiel effacé ;
    - un 401 passe par `withRetries` (reconnexion), et l'on reprend avec le nouveau jeton, **sans** recommencer depuis le début.
  - **Côté natif** (`src/files.ts`, `FileTransfer` dans `src/api/types.ts`) :
    - `nativeTransfer.download` ne supprime plus le fichier partiel sur une erreur réseau ;
    - une reprise par `DownloadTask.fromSavable(...).resumeAsync()`, dans le même dossier, **sans** appeler `prepareDownload` (qui
      vide les téléchargements) ;
    - `canResume` vaut `Platform.OS === 'android'`. Sur iOS, chaque nouvel essai repart de zéro, ce qui vaut mieux qu'aujourd'hui
      (un échec au premier essai).
  - **Écran** : le bandeau et la notification disent « Connexion perdue. Reprise dans un instant. » pendant l'attente.
    L'enregistrement de plusieurs fichiers (`saveAll`) en profite sans autre changement.
  - **Tests Node** :
    - coupure à 40 % puis reprise : `Range` attendu, fichier final identique ;
    - 5 coupures de suite : échec ; compteur remis à zéro par des octets reçus ;
    - taille changée sur le serveur ; serveur qui ignore `Range` (200) ;
    - 401 pendant une reprise ; annulation pendant l'attente : fichier partiel effacé, plus aucune requête ;
    - `canResume` faux : repart de zéro.
  - **Tests d'écran** : `faux-fichiers.ts` étendu (`fromSavable`, `resumeAsync`, coupure simulée). Une coupure pendant « Télécharger
    et partager » puis pendant « Enregistrer » plusieurs fichiers : le bandeau le dit, et le fichier final est complet.

- [x] **Lot 4 — Bloquer les captures d'écran quand le verrouillage est activé**
  - `timeout 300 npx expo install expo-screen-capture`. Lire le manifeste Android du paquet
    (`node_modules/expo-screen-capture/android/src/main/AndroidManifest.xml`) : si `READ_MEDIA_IMAGES` y est, l'ajouter à
    `blockedPermissions` (`app.json`). On n'écoute pas les captures, on les bloque.
  - Un module (`src/screenCapture.ts`) : `setScreenCaptureBlocked(blocked)`, avec une clé à lui (`agoo-lock`).
    - Sur iOS, il active aussi `enableAppSwitcherProtectionAsync` (et le désactive) ;
    - erreurs ignorées (Expo Go, appareil qui ne le permet pas) ;
    - n'appelle le natif qu'à un changement.
  - Appelé quand `lockEnabled` change, à côté de `setTransferNotificationDiscreet` (`App.tsx`). Le cache « agOO » qui masque l'app
    hors du premier plan reste en place : sur iOS, c'est lui qui couvre les versions où la protection native manque.
  - Faux dans `test-ecrans/preparation.ts`, qui retient les appels.
  - **Tests d'écran** : bloqué au démarrage d'un compte avec verrouillage ; autorisé après la déconnexion ; jamais en démo ni sans
    verrouillage ; suit l'activation à la connexion.
  - **README** (« Verrouillage », « Sécurité », case cochée) : sur Android, l'aperçu dans les apps récentes est maintenant vide à coup
    sûr. Aucune capture ni enregistrement de l'écran n'est possible tant que le verrouillage est activé : pour les captures des
    fiches des stores, le désactiver.

- [ ] **Lot 5 — React Compiler**
  - Corriger les 11 cas et retirer les 4 `eslint-disable` de `react-hooks`, **sans changer le comportement** :
    - une « dernière valeur » rangée dans une ref pendant le rendu (`onReadRef.current = onRead`...) devient `useEffectEvent`
      (React 19.2), ou une ref mise à jour dans un effet ;
    - un état remis à zéro dans un effet quand une prop change devient un calcul pendant le rendu, ou une `key` ;
    - un effet « une seule fois au démarrage » garde ce comportement, écrit pour que la règle l'accepte.
  - Puis retirer les `'off'` de `react-hooks/refs` et `react-hooks/set-state-in-effect` dans `eslint.config.js`, et le commentaire
    qui les explique.
  - `app.json` : `"experiments": { "reactCompiler": true }`. `jest.config.js` : `caller: { supportsReactCompiler: true }` dans les
    options du transform babel-jest. Vérifier sur la sortie transformée d'un écran qu'elle importe `react/compiler-runtime`.
  - **Aucune fonction ignorée** : un script jetable, dans le dossier temporaire de la session et pas dans le dépôt, passe `src/` et
    `App.tsx` dans `@babel/core` avec `babel-plugin-react-compiler` (déjà installés avec Expo) et un `logger`. Il compte les
    événements `CompileError` et `CompileSkip`. Attendu : 0. Sa sortie va au journal.
  - Tests : les tests d'écran tournent maintenant sur le code compilé. Tous passent sans être affaiblis. Un défaut que le
    compilateur révélerait (état périmé, effet qui ne repart pas) est d'abord vu échouer dans un test.

- [ ] **Lot 6 — Expo Router** (demande le lot 1 fait)
  - Suivre l'[installation](https://docs.expo.dev/router/installation.md), l'[authentification](https://docs.expo.dev/router/advanced/authentication.md),
    les [routes protégées](https://docs.expo.dev/router/advanced/protected.md) et les [tests](https://docs.expo.dev/router/reference/testing.md) :
    - `timeout 300 npx expo install expo-router react-native-screens expo-linking expo-constants` ;
    - `"main": "expo-router/entry"` dans `package.json` ;
    - `"scheme": "agoo"` et le plugin `expo-router` dans `app.json`.
  - **Écrans principaux seulement**, routes dans `src/app/` :
    - `_layout.tsx` : polices, thème, fond natif, cache « agOO », écran verrouillé **par-dessus** la navigation (sans la démonter,
      comme aujourd'hui), `StatusBar`, puis un `Stack` sans en-tête, avec `Stack.Protected` selon l'état de la session ;
    - `index.tsx` (l'explorateur), `login.tsx` (`SettingsScreen`), `unlock.tsx` (le `LockScreen` du démarrage), `loading.tsx`
      (« Connexion… »).
  - La machine à états d'`App.tsx` passe dans un fournisseur de session (`src/session.tsx`) : connexion automatique, démo,
    déconnexion, session perdue, verrouillage, file d'envois, et ce que le lot 4 y a ajouté. **Aucun changement de comportement.**
    `App.tsx` et `index.ts` disparaissent.
  - Le bouton retour d'Android garde exactement son comportement : l'explorateur remonte d'un dossier, ferme la recherche ou la
    sélection, et ne fait rien sous l'écran verrouillé.
  - **Tests d'écran** : seul `startApp()` (`test-ecrans/outils.tsx`) change. Il passe par `renderRouter('./src/app')`
    (`expo-router/testing-library`). Tous les tests existants passent sans autre modification. On en ajoute pour le passage
    connexion ↔ explorateur et pour une session perdue (retour à la connexion, explorateur démonté).
  - 3 approches au plus. Sinon, `git revert` de tout le lot, et il est bloqué : l'ancien aiguillage ne doit jamais rester à moitié
    remplacé.

- [ ] **Lot 7 — Documentation, bilan**
  - README :
    - fonctions ;
    - architecture : `src/app/`, `src/session.tsx`, `src/newName.ts`, `src/api/download.ts`, `src/screenCapture.ts` ;
    - « Limites connues » ;
    - cases cochées : création et renommage, Expo Router, React Compiler, `FLAG_SECURE`, SDK 58.
  - `docs/publication.md` : réactiver R8 et l'essayer sur un téléphone avant les stores.
  - Le bilan, avec le résultat de la CI.

## Contraintes propres à cette phase

- **Ne jamais contacter un vrai serveur agOO.** Les tests utilisent `agoo.example.com` et des comptes inventés.
- **Dépendances** : seulement celles que `npx expo install` choisit pour les lots 1, 4 et 6, plus `expo-build-properties`. Aucune
  autre. Jamais `npm install` d'une version choisie à la main pour un paquet d'Expo.
- **Messages** : en français, tutoiement, **sans URL ni texte d'erreur système**.
- **`BrowserScreen.tsx` reste sous 500 lignes** (449 aujourd'hui) : ce qui est nouveau va dans `src/browser/`.
- **La démo suit** : chaque nouveauté s'y essaie.
- **Aucun test existant affaibli ou supprimé** pour passer. Un test qui tournerait sans fin en cas de régression est à réécrire.
- Les données enregistrées par la version d'avant (identifiants, préférences, file d'envois) restent lisibles.

## Fini quand

- Chaque lot est fait, bloqué (raison au journal) ou « pas commencé » (limite de 4 h).
- La CI du dernier push de code a tourné (verte, ou bloquée avec la raison).
- Le journal et le bilan sont remplis et poussés, et le statut en tête de ce fichier est à jour.
- La fin affiche `date`, la sortie de la barrière, `git status -sb` et `git log --oneline` des commits du goal.

Rien d'autre : pas de question, pas de reprise d'un lot bloqué.

## À tester par toi après le goal

Quand tu pourras, avec l'APK de la CI (onglet **Actions › APK Android**) et Expo Go pour le SDK 58. Rien n'attend ces essais.

- **L'app démarre**, avec ton compte et en démo. La connexion puis l'explorateur, la déconnexion, et le bouton retour d'Android
  (remonter d'un dossier, quitter l'app depuis « Mes fichiers »).
- **Avec un vrai compte, sur des fichiers sans valeur** :
  - créer un dossier, y envoyer un fichier, le renommer. Puis, après une synchronisation, vérifier que le fichier renommé
    s'archive et se rappelle normalement ;
  - un gros téléchargement : mode avion 10 s au milieu. Il doit reprendre seul et le fichier doit s'ouvrir.
- **Verrouillage activé** : une capture d'écran est refusée et l'aperçu dans les apps récentes est vide. Verrouillage désactivé :
  la capture marche.

## Journal du goal

**Début : 08/12/2026, 15:11.** Aucun nouveau lot après 19:11, sauf le lot 7. Au départ : 407 tests Node, 258 tests d'écran, tout vert.

**Lot 1** (15:13 – 15:22) ✅
- `expo` 58.1.1, React Native 0.88.1, React 19.3.0, Jest 30. `npx expo install expo@^58.0.0 --fix` échouait : `jest-expo` 58 demande
  `@react-native/jest-preset` 0.88, que `expo install` ne connaît pas. Il passe à `^0.88.1` dans `package.json` (la version de React Native),
  puis `npm install`. `expo-doctor` : 20 vérifications sur 20.
- Le fichier de verrouillage gardé rangeait `expo-modules-core` sous `node_modules/expo/`, où `jest-expo` ne le trouve pas : aucun test
  d'écran ne démarrait, et `npm dedupe` n'y changeait rien. Il est régénéré. Les versions des dépendances directes ne bougent pas, sauf
  `eslint-config-prettier` (10.1.9 → 10.2.0, dans sa fourchette).
- **API TypeScript stricte** : migrée, sans la sortie de secours. Seuls changements : `StyleSheet.NamedStyles` n'existe plus (`makeStyles`,
  `src/theme.ts`, a son propre type), et `ListEmptyComponent` refuse `null` (deux listes rendent `undefined`). Ni import profond, ni API
  retirée (`InteractionManager`, props de `StatusBar`...) dans le code.
- expo-file-system 58 : en plus de `File.write`, `FileHandle.readBytes` et `writeBytes` deviennent asynchrones. Les trois `write` passent à
  `writeSync`, la copie d'un morceau d'envoi (`src/files.ts`) à `readBytesSync` et `writeBytesSync`. Le faux disque des tests d'écran
  n'a plus que `writeSync` : un `write` oublié y échouerait.
- Modules Kotlin : OkHttp reste en 4.9.2 dans React Native 0.88 ; `Package`, `ApplicationLifecycleListener`, `OkHttpClientProvider`, le DSL
  de module et `appContext.reactContext` existent toujours, inchangés. JDK 17 toujours visé.
- R8 laissé désactivé : `expo-build-properties`, `android.enableMinifyInReleaseBuilds: false`. Vérifié dans un `expo prebuild` fait dans le
  dossier temporaire : `gradle.properties` le reprend. `expo install` a aussi ajouté le plugin `expo-status-bar` à `app.json`.
- Bundles iOS et Android construits (`expo export`). 665 tests verts, aucun touché.
- **CI du commit du lot (`10f12cf`) verte**, APK construit (38 Mo) : le code natif compile avec le SDK 58. Le lot 2 a commencé pendant
  cette attente, en local, sans rien pousser avant le résultat.

**Lot 2** (15:22 – 15:33) ✅
- Le nom est vérifié par `src/newName.ts` (où `utf8Length` est rangé, `src/api/names.ts` le reprend), sous le champ comme dans le client.
  Les requêtes sont dans `src/api/naming.ts`, appelé par `src/agoo.ts` (489 lignes) ; la feuille et son hook dans `src/browser/`
  (`NameSheet.tsx`, `useNaming.ts`). `BrowserScreen.tsx` : 473 lignes.
- Choix faits seul :
  - les noms se comparent à la lettre près (« photos » n'est pas « Photos ») ;
  - un seul message quand le serveur dit que la source n'est plus un fichier disponible (dossier, archivé ou rappel) ;
  - « Renommer » et « Nouveau dossier » sont dits « Expérimental », comme « Déplacer » ;
  - la touche du clavier ne fait que fermer le clavier : on confirme avec le bouton de la feuille, grisé tant que le nom ne va pas ;
  - un fichier en cours de téléchargement : sa ligne est déjà occupée, son menu ne s'ouvre pas. `canRename` le vérifie quand même, par
    chemin plutôt que par nom (`busyWith`), pour ne pas cacher « Renommer » à un homonyme d'un autre dossier.
- La feuille d'actions sait maintenant griser une action, et remonte au-dessus du clavier (`KeyboardAvoidingView`). **À vérifier sur un
  téléphone**, surtout sur Android, où les fenêtres de l'app vont d'un bord à l'autre.
- 49 tests Node et 17 tests d'écran de plus (456 et 275).

**Lot 3** (15:33 – 15:44) ✅
- Code natif relu dans la version installée (`FileSystemDownloadTask.kt`, `NetworkTasks.ts`) : les conclusions de « Déjà lu le 08/12 »
  tiennent. La donnée de reprise est la taille écrite ; `resume` envoie `Range: bytes=<taille>-` avec les en-têtes ; sur 206 le fichier
  est tronqué à cette taille puis complété, sur 200 il est réécrit ; l'avancement repart de la taille reprise. `fromSavable` fusionne
  les en-têtes de l'état et des options : ils ne sont passés qu'une fois, dans les options.
- La logique est dans `src/api/download.ts`, sur le modèle des envois ; `AgooClient.downloadFile` l'appelle (`rawUrl`, qui ne servait
  plus, est retiré). `FileTransfer` gagne `canResume` et `discardDownload`, et `download` les options `resume` et `onPartial`.
- Choix faits seul :
  - seule une coupure réseau fait attendre et reprendre ; toute autre erreur arrête tout et efface le fichier partiel ;
  - un fichier disparu au moment du `stat` compte comme un 404 ;
  - la taille annoncée au premier essai sert de référence : inconnue (serveur muet), on repart de zéro plutôt que de deviner ;
  - un fichier partiel déjà aussi grand que le fichier repart de zéro : `Range` au-delà de la fin vaudrait un 416 ;
  - pendant l'attente, la notification n'a plus de barre d'avancement (indéterminée) et dit « Connexion perdue. Reprise dans un
    instant. ».
- `delay` (`src/api/delay.ts`) n'attendait pas moins si l'annulation était déjà arrivée : corrigé, il rend la main tout de suite.
- **Test existant adapté**, sans rien retirer : « réseau coupé : tout s'arrête, le reste est encore choisi » (enregistrement) supposait
  qu'une coupure arrête l'enregistrement aussitôt. La règle du lot (5 nouveaux essais) en change la prémisse : le réseau y reste coupé
  pendant les 5 reprises, puis les mêmes vérifications qu'avant (« 1 fichier enregistré sur 3 », le reste encore choisi, cache vide,
  c.pdf jamais demandé).
- Sous-agent `/simplify` : 4 petits nettoyages relus (type `DownloadTaskOptions`, en-têtes en double, helper `fraction` retiré,
  `rawUrl` retiré).
- **Jamais essayé sur un téléphone** : la reprise native n'est qu'imitée par les tests. 18 tests Node et 3 tests d'écran de plus (474 et
  278).

**Lot 4** (15:44 – 15:50) ✅
- `expo-screen-capture` 58.0.6 (`npx expo install`). Son manifeste Android demande `READ_EXTERNAL_STORAGE` (déjà retirée),
  `READ_MEDIA_IMAGES` (Android 13) et `DETECT_SCREEN_CAPTURE` (Android 14+). `READ_MEDIA_IMAGES` rejoint `blockedPermissions` ; vérifié
  dans un `expo prebuild` fait dans le dossier temporaire (`tools:node="remove"`). **`DETECT_SCREEN_CAPTURE` est gardée** : le module
  appelle `registerScreenCaptureCallback` au démarrage sans vérifier l'autorisation, ce qui lèverait une `SecurityException` sur Android
  14+ si elle manquait. C'est une autorisation « normale », accordée à l'installation, sans question à l'utilisateur.
- `src/screenCapture.ts`, appelé à côté de `setTransferNotificationDiscreet` dans `App.tsx`. Erreurs ignorées, levées tout de suite ou
  rendues par la promesse.
- Tests d'écran : bloquées au démarrage d'un compte verrouillé (clé `agoo-lock`), autorisées après la déconnexion, jamais sans
  verrouillage ni en démo, activées par l'interrupteur à la connexion, inchangées quand la session se verrouille, l'app continue si le
  module refuse. iOS (protection du sélecteur d'apps) et « le natif seulement à un changement » : sur le module seul, dans un registre à
  part. Changer `Platform.OS` pour toute l'app ferait passer les feuilles d'actions au comportement iOS, que Jest ne joue pas.
- README : « Verrouillage », « Sécurité » (dont les permissions), case cochée dans « État du projet ».
- Sous-agent `/simplify` : les accès aux faux du module deviennent des constantes. Il a aussi relevé que `Platform.OS` restait sur
  iOS après le test iOS : rendu dans un `finally`.
- **Jamais essayé sur un téléphone.** 9 tests d'écran de plus (287).

## Bilan

(vide)
