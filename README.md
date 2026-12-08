<div align="center">

# agOO Mobile

**Client mobile iOS / Android pour le service de stockage et d'archivage [agOO](https://agoo.saitis.net).**

Parcourir ses fichiers, envoyer, télécharger, rappeler depuis l'archive — depuis son téléphone.

![Expo](https://img.shields.io/badge/Expo-SDK%2057-000020?logo=expo&logoColor=white)
![React Native](https://img.shields.io/badge/React%20Native-0.86-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-green)

</div>

> [!WARNING]
> **Projet en cours de développement — pas encore prêt pour le public.**
> L'application fonctionne, mais elle demande encore du travail pour être réellement utilisable au quotidien et publiable sur les stores, son code doit être optimisé, et surtout elle doit être **sécurisée**. Voir [État du projet](#état-du-projet) et [Avant de publier sur les stores](docs/publication.md).

---

## Fonctionnalités

- **Connexion simple** — un seul champ pour le lien personnel reçu (`https://agoo.saitis.net/<identifiant>`), plus identifiant et mot de passe.
- **Verrouillage par empreinte / visage** — identifiants chiffrés dans le trousseau de l'appareil (SecureStore). Si l'option est activée, l'app se verrouille à l'ouverture, après 1 min en arrière-plan et après 5 min sans activité (voir [Verrouillage](#verrouillage)).
- **Navigation** dans l'arborescence, tirer pour rafraîchir, bouton retour Android pour remonter d'un dossier. Un dossier déjà ouvert s'affiche aussitôt quand on y revient, puis se met à jour depuis le serveur. L'état de chaque fichier se lit d'un coup d'œil : disponible, **Archivé** (sur SSD, hors ligne) ou **Rappel en cours**.
- **Recherche, tri et filtre** dans un dossier — une loupe cherche sans tenir compte des majuscules ni des accents ; le menu ⋯ trie par nom ou par taille, et ne montre au besoin que les fichiers disponibles, archivés ou en cours de rappel.
- **Plusieurs fichiers d'un coup** — un appui long (ou menu ⋯ › Sélectionner des fichiers) permet d'en choisir plusieurs, pour les **enregistrer** dans un dossier du téléphone, les **rappeler** ou les **supprimer** (voir [Plusieurs fichiers à la fois](#plusieurs-fichiers-à-la-fois)) *(enregistrement jamais essayé sur un téléphone, voir [Limites connues](#limites-connues))*.
- **Menu d'un fichier** en feuille d'actions (bas de l'écran), identique sur iOS et Android.
- **Session renouvelée seule** — quand le jeton du serveur expire, l'app se reconnecte sans rien demander et reprend où elle en était.
- **Apparence claire, sombre ou système** — menu ⋯ › Apparence ; « Système » (par défaut) suit le réglage du téléphone.
- **Envoi** d'un ou plusieurs fichiers, avec proposition de remplacement si un fichier du même nom existe déjà, et avertissement s'ils ne tiennent pas dans le cache du serveur (envois déjà en file compris). Les envois passent par une **file d'attente enregistrée** : ils partent l'un après l'autre, par morceaux, et **reprennent là où ils s'étaient arrêtés** après une coupure réseau ou une panne du serveur, même si l'app a été fermée entre-temps. Avancement affiché en bas de l'écran (voir [Transferts](#transferts)).
- **Notification Android pendant les transferts** (« Envoi de rapport.pdf », avec l'avancement), pour qu'Android ne coupe pas un long envoi quand l'app passe en arrière-plan.
- **Téléchargement**, avec son avancement et un bouton pour l'annuler, puis partage via la feuille de partage native.
- **Rappel depuis l'archive** des fichiers hors ligne (SSD débranché).
- **Synchronisation** à la demande (archivage des envois / récupération des rappels) ; l'app dit quand elle est finie.
- **Espace sur le serveur** — menu ⋯ : remplissage du **cache** (où arrivent les envois avant l'archivage) et du **disque d'archive** (SSD), en jauges avec les chiffres. Un bandeau prévient dans l'explorateur quand le cache est plein (voir [Espace de stockage](#espace-de-stockage)).
- **Suppression** (après confirmation) et **déplacement** de fichiers *(déplacement expérimental, voir [Limites connues](#limites-connues))*.
- **Réveil automatique** de l'instance serveur lorsqu'elle est en veille (HTTP 502).
- **Mode démo** — données factices en mémoire, aucun serveur contacté.

## Démarrage

Prérequis : [Node.js](https://nodejs.org) LTS (22.18 ou plus récent pour les tests) et l'app [Expo Go](https://expo.dev/go) sur le téléphone (ou un émulateur).

```bash
git clone git@github.com:Sisiphus-o0/AgOO-mobile.git
cd AgOO-mobile
npm install
npm start          # puis scanner le QR code avec Expo Go
```

| Script              | Description                          |
| ------------------- | ------------------------------------ |
| `npm start`         | Lance le serveur de développement    |
| `npm run android`   | Ouvre sur un appareil / émulateur Android |
| `npm run ios`       | Ouvre sur un simulateur iOS          |
| `npm run typecheck` | Vérification TypeScript (app et tests) |
| `npm run lint`      | ESLint (règles d'Expo) et mise en forme Prettier, sans avertissement toléré |
| `npm run lint:fix`  | Corrige ce qui peut l'être (mise en forme comprise) |
| `npm test`          | Tous les tests, sans serveur ni téléphone : la logique (`node:test`), puis les écrans (Jest) |
| `npm run test:ecrans` | Tests des écrans seuls |
| `npm run test:client` | Tests du client API seuls |

Pour vérifier que l'app se construit (bundles JavaScript iOS et Android) sans téléphone ni émulateur :

```bash
npx expo export --platform ios --platform android --output-dir /tmp/agoo-export
```

Cette commande ne compile pas le code natif. La compilation complète demande le SDK Android (`npx expo run:android`) ou macOS avec Xcode (`npx expo run:ios`), ou un build EAS. Pour Android, l'intégration continue s'en charge (voir ci-dessous).

### APK Android (intégration continue)

Le workflow GitHub Actions [`.github/workflows/android-apk.yml`](.github/workflows/android-apk.yml) construit un APK à chaque push sur `master`, à chaque pull request, et à la demande (onglet **Actions › APK Android › Run workflow**). Il lance la vérification des types, le lint et les tests, génère le projet Android (`npx expo prebuild`), puis compile avec Gradle (`assembleRelease`).

Pour installer l'APK : ouvrir le build dans l'onglet **Actions**, télécharger l'artefact `agoo-<version>-<commit>` (une archive zip qui contient l'APK, gardée 30 jours), le décompresser sur le téléphone et autoriser l'installation d'apps de source inconnue.

- L'APK est **signé avec la clé de debug** du modèle Expo, la même à chaque build : une nouvelle version s'installe par-dessus l'ancienne. Il ne peut pas être publié sur le Play Store, qui demande une clé de signature propre et un bundle AAB (EAS Build les gère).
- Seules les architectures des téléphones sont incluses (`arm64-v8a`, `armeabi-v7a`). Pour un émulateur x86, ajouter `x86_64` à `reactNativeArchitectures` dans le workflow.
- En cas d'échec de compilation, les erreurs sont recopiées dans le résumé du build.
- Nom de paquet Android : `io.github.sisiphus_o0.agoo` (`android.package` dans `app.json`). Il peut encore changer, mais une app installée sous l'ancien nom devra être désinstallée. Après la première publication sur le Play Store, il ne pourra plus changer.

> Pas de compte agOO ? Appuie sur **« Essayer la démo, sans compte »** sur l'écran de connexion.

Dans Expo Go, tout fonctionne sauf :

- la notification de transfert Android, qui demande du code natif ;
- l'**envoi de fichiers sur Android** : Expo Go cloisonne les fichiers de chaque projet (`cache/ExperienceData/<projet>/`), mais le sélecteur de fichiers copie hors de ce dossier (`cache/DocumentPicker/`). La copie dans la file d'envois est alors refusée (« Missing 'READ' permission »), et l'app affiche « copie impossible sur le téléphone ». Dans l'APK, les deux sont dans le même cache de l'app et l'envoi fonctionne.

Pour tester ces deux points, il faut un build de développement (`npx expo run:android`, ou un build EAS) ou l'APK de l'intégration continue.

## Interface

Une seule couleur d'action (bleu pétrole), du texte sombre sur fond clair, une seule police ([IBM Plex Sans](https://github.com/IBM/plex), trois graisses, chargée avec `expo-font`). La couleur forte est réservée à l'état des fichiers : neutre quand le fichier est disponible, indigo quand il est **archivé** sur SSD, ambre pendant le **rappel**.

- **Explorateur** : le nom du dossier en grand titre, le dossier parent en bouton retour, une loupe et le menu ⋯, la liste des fichiers, et un bouton **Envoyer** toujours au même endroit (bas à droite). Pendant qu'on choisit des fichiers, l'en-tête dit combien, les lignes deviennent des cases à cocher et les actions remplacent « Envoyer ». Les actions longues (synchronisation, vérification de l'espace) et les confirmations s'affichent dans un bandeau en bas de l'écran, sans bloquer la navigation. Le téléchargement a le sien (avancement, « Annuler »), les envois aussi (fichier en cours, pourcentage, nombre en attente ou en échec) ; toucher celui des envois ouvre leur liste. On peut continuer à naviguer et à ajouter des fichiers pendant un envoi.
- **Menu d'un fichier** et **menu général** (⋯ : espace sur le serveur, synchroniser, sélectionner des fichiers, trier et filtrer, apparence, se déconnecter) en feuille d'actions. Elles remplacent les menus faits avec `Alert.alert` : sur Android, une alerte n'affiche que 3 boutons et ignorait les suivants (le menu d'un fichier en a 4 : « Annuler » disparaissait et le menu ne pouvait plus être fermé sans choisir une action). La feuille se ferme avec « Annuler », en touchant à côté ou avec le bouton retour.
- Les **questions** (supprimer, remplacer un fichier existant...) et les messages d'erreur d'une action sont aussi des feuilles de l'app : une alerte native resterait visible par-dessus l'écran verrouillé, avec des noms de fichiers. Une seule feuille est à l'écran à la fois (`src/sheets.ts`) : une question qui arrive pendant qu'un menu est ouvert attend sa fermeture.

**Apparence** : Clair, Sombre ou Système (menu ⋯ › Apparence). En mode Système (par défaut), l'app suit le réglage du téléphone et change de thème dès qu'il change (`userInterfaceStyle: "automatic"` dans `app.json` ; `expo-system-ui` est requis pour qu'Android en tienne compte). Le choix est enregistré dans un petit fichier de préférences (`src/preferences.ts`) et appliqué aussi aux éléments natifs (clavier...) via `Appearance.setColorScheme`. Le thème sombre est volontairement simple : gris neutres et bleu classique pour les actions ; les couleurs d'état gardent leurs familles (violet pour l'archive, ambre pour le rappel). Les contrastes texte / fond atteignent le niveau AA du WCAG dans les deux thèmes.

Thème (couleurs claires et sombres, typographie, espacements) : `src/theme.ts`. Un composant lit le thème courant avec `useTheme()` et déclare ses styles avec `makeStyles()`, qui les crée une fois par thème. Composants : `src/ui/`.

### Recherche, tri et filtre

Ils ne portent que sur le **dossier affiché**. La recherche trouve les éléments, dossiers compris, dont le nom contient tous les mots tapés, dans n'importe quel ordre, sans majuscules ni accents (« ete » trouve « Été »). Les dossiers sont toujours en tête, et les nombres dans l'ordre (« photo2 » avant « photo10 »).

Le tri est retenu d'une fois sur l'autre (`src/preferences.ts`). La recherche et le filtre s'effacent en changeant de dossier : un fichier caché par un filtre oublié passerait pour perdu. Un filtre actif se voit sous le titre, avec de quoi l'enlever. Pour savoir si un fichier envoyé existe déjà, c'est le dossier entier qui compte, pas ce qui est affiché.

Règles : `src/folderView.ts`, testées dans `test/folderView.test.ts`. Les comparaisons sont écrites à la main : `Intl` et les options de `localeCompare`, que Node connaît, manquent parfois au moteur du téléphone.

### Plusieurs fichiers à la fois

**On n'agit jamais sur ce qu'on ne voit pas** : un fichier qui n'est plus à l'écran (recherche, filtre, dossier relu) n'est plus choisi. On cesse de choisir avec « Annuler », avec le bouton retour d'Android ou quand l'app se verrouille. D'ici là, les dossiers ne se choisissent ni ne s'ouvrent.

| Action | Fichiers concernés | Avant |
| --- | --- | --- |
| **Enregistrer** | disponibles | le choix d'un dossier du téléphone (voir [Transferts](#transferts)) |
| **Rappeler** | archivés | une question : leur nombre, leur taille, et s'ils ne tiennent pas dans le cache du serveur. Un rappel ne s'annule pas |
| **Supprimer** | tous | une question : leur nombre et les cinq premiers noms. Ce qui est supprimé est exactement la liste annoncée |

Les fichiers sont traités l'un après l'autre (`src/batch.ts`), avec l'avancement dans un bandeau. Une erreur sur un fichier n'arrête pas les autres ; un réseau coupé, un serveur indisponible ou une session perdue arrête tout, la déconnexion aussi. À la fin, l'app dit combien ont réussi ; après une erreur, ce qui reste à faire est encore choisi. « Annuler » arrête aussi l'action en cours : aussitôt pour un enregistrement, sinon une fois terminé le fichier commencé.

## Verrouillage

Actif uniquement si **« Verrouiller avec l'empreinte ou le visage »** est coché à la connexion (les identifiants sont alors protégés par la biométrie de l'appareil). L'app demande l'empreinte ou le visage :

- à l'ouverture ;
- au retour au premier plan après **1 min** en arrière-plan (un aller-retour rapide, vers le sélecteur de fichiers ou la feuille de partage, ne verrouille pas) ;
- après **5 min** sans toucher l'écran.

L'écran verrouillé recouvre l'app sans la fermer : le dossier ouvert est conservé, et les envois ou l'action en cours sur plusieurs fichiers continuent. Les menus et les questions ouverts se ferment (une question vaut alors « Annuler »), et la feuille de partage d'un téléchargement terminé attend le déverrouillage. L'écran verrouillé propose aussi « Se déconnecter » ; comme n'importe qui peut toucher cet écran, une question dit d'abord ce qui sera perdu (identifiants, nombre d'envois en attente). Même question pour « Utiliser un autre compte », à l'ouverture. Quand l'app passe en arrière-plan, son contenu est masqué pour l'aperçu du sélecteur d'apps.

**Captures d'écran bloquées** tant que le verrouillage est activé (`src/screenCapture.ts`, avec `expo-screen-capture`) : aucune capture ni enregistrement de l'écran n'est possible, du démarrage d'un compte verrouillé à sa déconnexion, ni en démo ni sans verrouillage. Sur Android (`FLAG_SECURE`), l'aperçu dans les apps récentes est donc vide à coup sûr ; sur iOS, celui du sélecteur d'apps est flouté, et le cache « agOO » reste là pour les versions où cette protection manque. Pour faire les captures des fiches des stores, désactiver le verrouillage. L'app bloque les captures sans les écouter : l'autorisation de lire les photos que le module demande sur Android 13 est retirée (`blockedPermissions`).

Délais : `src/lockPolicy.ts` (testés dans `test/lock.test.ts`). Déverrouillage : relecture des identifiants protégés (`verifyBiometricUnlock()`, `src/credentials.ts`, testé), sans dépendance supplémentaire.

Limites : sans verrouillage, le masquage dans le sélecteur d'apps n'existe pas ; avec, il est garanti sur Android et fait au mieux sur iOS. Le blocage des captures n'a jamais été essayé sur un téléphone.

## Espace de stockage

Le menu ⋯ affiche, sous le compte, l'espace du serveur (`GET /api/usage`, `getUsage()`) :

- **Cache** : l'espace temporaire où arrivent les envois avant d'être archivés (`used` / `total`) ;
- **Archive** : le disque SSD des fichiers archivés (`usedArch` / `totalArch`), si le serveur le donne.

Pour chacun : le pourcentage utilisé, une jauge, l'espace utilisé, le total et l'espace libre. La jauge passe à l'ambre à 80 % (« Presque plein ») et au rouge à 90 % (« Plein »). Ce seuil est celui du client Python de référence, qui garde 10 % de marge et refuse au-delà un envoi qui ne tient pas. L'état est toujours écrit, la couleur ne le porte jamais seule. Quand le cache est plein, un bandeau le signale aussi en haut de l'explorateur ; le toucher ouvre le menu.

**Avant un envoi**, l'app relit l'espace et fait le même calcul que le client Python (`temp_put`) : place utilisable = 90 % du cache moins l'espace utilisé. Les envois de la file qui doivent encore partir comptent aussi. Si les fichiers choisis n'y tiennent pas, une question le dit (taille des fichiers, place restante) et propose « Annuler » ou « Envoyer quand même ». Cette vérification s'affiche dans le bandeau et dure **10 s au plus** (un serveur en veille met bien plus longtemps à répondre) : au-delà, l'espace est inconnu et rien n'est bloqué. Le rappel de plusieurs fichiers fait la même vérification, et prévient dans sa question.

L'espace est relu à l'arrivée dans l'explorateur, à chaque ouverture du menu, et après un envoi, une suppression, un rappel de plusieurs fichiers ou une synchronisation. Règles et seuils : `src/usage.ts` (testés dans `test/usage.test.ts`) ; jauges : `src/ui/StorageSummary.tsx`. En mode démo, les chiffres sont fictifs et suivent les fichiers de la démo.

## Transferts

**Envoi par morceaux, avec reprise** (`src/api/upload.ts`). Le fichier part par morceaux de 10 Mo (un `PATCH` TUS chacun, envoyé nativement depuis le fichier, sans le charger en mémoire). Après une coupure, l'app attend un peu (2 s, puis 5, 10, 20, 30 s), demande au serveur où il en est (`HEAD`) et continue à partir de là. Si le serveur ne connaît plus l'envoi (instance redémarrée après une mise en veille), il recommence depuis le début ; s'il l'a déjà reçu en entier, il est considéré comme terminé. Une demande qui échoue à son tour est un essai raté comme un autre : une coupure de quelques secondes n'arrête donc pas un envoi commencé. Après 5 essais ratés de suite, il passe « en échec ».

Un envoi en échec à cause du réseau ou d'un serveur indisponible (HTTP 502, 503 ou 504) **repart de lui-même** au retour dans l'app, ou dès que l'explorateur a relu un dossier. Après une coupure réseau, l'app au premier plan essaie aussi toutes les 2 min, pendant 30 min au plus (`src/uploadRetry.ts`) ; pas pour un serveur indisponible, que chaque essai réveillerait.

**File d'attente enregistrée** (`src/transferQueue.ts`, branchée sur l'appareil dans `src/uploads.ts`). Les fichiers choisis sont rangés dans le dossier Documents de l'app (`agoo-uploads`, que ni l'app ni le système ne vident) et la liste des envois est enregistrée dans `agoo-transfers.json` (compte, nom, taille, dossier de destination, état ; aucun identifiant). Chaque écriture se fait d'abord dans un fichier voisin, qui remplace ensuite l'ancien : une app tuée au milieu ne perd pas la liste (`src/queueStore.ts`). Conséquences :

- app fermée, tuée par le système ou téléphone redémarré : les envois reprennent au lancement suivant, une fois connecté, là où le serveur s'était arrêté ;
- jeton expiré : la session se renouvelle seule et l'envoi continue ; session vraiment perdue (mot de passe changé) : les envois attendent la reconnexion ;
- un envoi peut être annulé depuis la liste des envois (bandeau du bas) ; s'il avait commencé, le fichier incomplet est supprimé du serveur, sauf pour un remplacement : rien n'est alors supprimé, car l'ancien fichier serait effacé avec (il a pu être remplacé en partie dès le début de l'envoi, selon le serveur) ;
- un envoi qui échoue reste dans la liste avec la cause : « Réessayer », ou « Remplacer le fichier existant » si un fichier du même nom est apparu entre-temps ;
- déconnexion : les envois en attente sont annulés (l'app demande confirmation) ; connexion avec un autre compte : ceux de l'ancien compte sont abandonnés, ils ne partent jamais vers un autre compte ;
- mode démo : rien n'est enregistré.

Chaque fichier en attente est supprimé de l'appareil dès qu'il est envoyé ou que son envoi est annulé. Les téléchargements, eux, ne sont pas mis en file.

**Téléchargement** (`src/download.ts`, branché sur l'appareil dans `src/downloads.ts`). Un seul à la fois, immédiat, avec son avancement. **Après une coupure réseau, il reprend seul** (`src/api/download.ts`) : le bandeau et la notification disent « Connexion perdue. Reprise dans un instant. », l'app attend comme pour un envoi (2 s, puis 5, 10, 20, 30 s), vérifie que la taille du fichier n'a pas changé sur le serveur, puis reprend **là où il s'était arrêté** sur Android (en-tête `Range` ; un serveur qui l'ignore renvoie tout le fichier, qui est réécrit). Sur iOS, ou si la taille a changé, il repart du début. Après 5 nouveaux essais ratés de suite sans recevoir un octet, il échoue ; une session perdue, un fichier disparu (404) ou refusé (403) l'arrêtent tout de suite, et le fichier partiel est effacé. L'enregistrement de plusieurs fichiers en profite aussi. Un téléchargement ne reprend pas après la fermeture de l'app. « Annuler » prend effet tout de suite, sans attendre que le transfert natif s'arrête (sur Android, il ne répond parfois jamais) : chaque téléchargement a son propre dossier dans le cache, un transfert qui traîne ne peut donc pas toucher au fichier du suivant. Une déconnexion ou une session perdue l'annule aussi.

**Enregistrer plusieurs fichiers** (`src/saveFolder.ts`). Chaque fichier arrive dans le cache, est copié dans le dossier choisi, puis effacé du cache ; le bandeau et la notification disent « 2 sur 5 ». Rien n'est jamais écrasé ni supprimé dans ce dossier : si le nom est pris, le fichier s'appelle « rapport (1).pdf ». « Annuler » arrête tout (une copie commencée va à son terme), et ce qui est déjà enregistré le reste.

**Notification Android** (`src/transferNotification.ts` et le module local `modules/transfer-notification`, en Kotlin, lié automatiquement par Expo). Pendant un envoi ou un téléchargement, un service de premier plan (type `dataSync`) affiche « Envoi de rapport.pdf » avec l'avancement et les envois en attente ; toucher la notification rouvre l'app. Tant qu'il tourne, Android n'arrête pas l'app en arrière-plan. Détails :

- autorisations ajoutées au manifeste par le module : `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC` et `POST_NOTIFICATIONS` ;
- Android 13+ : l'autorisation d'afficher des notifications est demandée une seule fois, au premier envoi ou au premier enregistrement de plusieurs fichiers. En cas de refus, le transfert fonctionne et le service tourne quand même ; la notification n'apparaît que dans le gestionnaire de tâches d'Android ;
- le service ne peut démarrer que lorsque l'app est au premier plan (règle d'Android 12+) : la file le démarre à l'ajout des fichiers et le garde d'un fichier à l'autre, comme l'enregistrement de plusieurs fichiers ;
- Android 15 limite ce type de service à 6 h par 24 h ; au-delà, la notification disparaît et l'envoi continue tant que l'app reste ouverte ;
- Google Play demande de déclarer le type `dataSync` (formulaire « services de premier plan » de la Play Console) lors de la publication ;
- sans le module (Expo Go, iOS, web), ces fonctions ne font rien.

**iOS** : pas d'équivalent. Le morceau en cours continue de partir quand l'app est en arrière-plan (session d'arrière-plan d'iOS), mais le suivant ne part qu'au retour dans l'app. Si iOS ferme l'app, la file reprend au lancement suivant.

## Synchronisation

« Synchroniser maintenant » (menu ⋯) dépose un petit fichier sur le serveur, qui se met au travail pour plusieurs minutes. L'app suit cette synchronisation (`src/syncWatch.ts`) : elle cherche son fichier de résultat **toutes les 30 s, au premier plan seulement, 30 min au plus**. Réussie, une confirmation s'affiche et le dossier et l'espace sont relus ; ratée, l'app donne le code d'erreur. Au-delà de 30 min, ou si l'app a été fermée, le suivi s'arrête sans rien dire.

Ce suivi ne réveille jamais le serveur : s'il le trouve en veille (HTTP 502), il s'arrête.

## Architecture

```
App.tsx                      Machine à états (checking → locked/connecting → settings → browser), polices, verrouillage
src/
├── agoo.ts                  Client REST agOO (AgooClient), et porte d'entrée de src/api (sans dépendance native)
├── api/                     Morceaux du client, importés seulement par agoo.ts
│   ├── types.ts             Types échangés, dont l'interface AgooApi
│   ├── errors.ts            AgooError et messages montrés à l'utilisateur
│   ├── names.ts             Chemins sur le serveur, noms de fichiers locaux, tailles
│   ├── redirects.ts         Redirections, suivies vers le même serveur seulement
│   ├── upload.ts            Envoi par morceaux, avec reprise (TUS)
│   ├── sync.ts              Demande de synchronisation, et sa fin
│   └── delay.ts             Attente annulable
├── files.ts                 Transferts natifs (expo-file-system), choix d'un dossier du téléphone, nettoyage des fichiers temporaires
├── folderView.ts            Ce qu'un dossier montre (recherche, filtre, tri), sans dépendance native
├── folderCache.ts           Contenu des derniers dossiers ouverts (en mémoire), pour les réafficher aussitôt
├── transferQueue.ts         File d'envois (ordre, reprise, échecs), sans dépendance native
├── queueStore.ts            Enregistrement sûr de la file d'envois, sans dépendance native
├── uploadRetry.ts           Relance des envois coupés par le réseau, sans dépendance native
├── uploads.ts               File d'envois branchée sur l'appareil (fichiers, enregistrement, hooks)
├── download.ts              Téléchargement en cours (avancement, annulation, partage ou enregistrement), sans dépendance native
├── downloads.ts             Téléchargement branché sur l'appareil (feuille de partage, notification)
├── saveFolder.ts            Enregistrement dans un dossier du téléphone (noms libres), sans dépendance native
├── batch.ts                 Une même action sur plusieurs fichiers, sans dépendance native
├── syncWatch.ts             Suivi d'une synchronisation, sans dépendance native
├── syncs.ts                 Suivi branché sur le cycle de vie de l'app
├── sheets.ts                Quelle feuille (menu, question) est à l'écran, sans dépendance native
├── transferNotification.ts  Notification de transfert Android (no-op sans le module natif)
├── mockClient.ts            Client de démonstration en mémoire (MockAgooClient)
├── credentials.ts           Identifiants enregistrés : logique (protection, échecs), sans dépendance native
├── storage.ts               Identifiants branchés sur SecureStore + détection de la biométrie
├── loginForm.ts             Règles du formulaire de connexion (lien, mot de passe enregistré)
├── preferences.ts           Préférences non sensibles (apparence, tri, autorisation de notification déjà demandée)
├── lockPolicy.ts            Règles du verrouillage automatique (délais)
├── usage.ts                 Jauges de l'espace sur le serveur (cache, archive) : niveaux, seuils
├── autoLock.ts              Hook useAutoLock : arrière-plan et inactivité
├── texts.ts                 Textes communs à plusieurs écrans
├── theme.ts                 Couleurs (clair / sombre), typographie, espacements, useTheme / makeStyles
├── ui/
│   ├── ActionSheet.tsx      Feuille d'actions (menus)
│   ├── QuestionSheet.tsx    Question ou message, en feuille
│   ├── useSheets.ts         Feuilles d'un écran (sheets.ts branché sur React)
│   ├── useModalClosed.ts    Signale qu'une fenêtre modale est tout à fait fermée
│   ├── Button.tsx           Boutons (principal, secondaire, discret)
│   ├── FileRow.tsx          Ligne de fichier (ou case à cocher), vignette et état (archivé, rappel en cours)
│   ├── FolderHeader.tsx     En-tête de dossier (retour, titre)
│   ├── States.tsx           Dossier vide, erreur, avertissement, bandeaux d'action, de téléchargement et d'envoi
│   ├── StorageSummary.tsx   Espace sur le serveur (jauges du cache et de l'archive)
│   └── TextField.tsx        Champ de saisie avec libellé
├── browser/                 Morceaux de l'explorateur
│   ├── useFolder.ts         Dossier affiché et navigation
│   ├── useFolderView.ts     Recherche, filtre et tri de ce dossier
│   ├── useSelection.ts      Fichiers choisis
│   ├── useSelectionActions.ts  Ce qu'on fait des fichiers choisis
│   ├── useUsage.ts          Espace sur le serveur
│   ├── useCacheRoom.ts      Place dans le cache, avant un envoi ou un rappel
│   ├── useFilePicker.ts     Choix de fichiers et ajout à la file d'envois
│   ├── BrowserHeader.tsx    En-tête (dossier, ou fichiers choisis)
│   ├── FolderTools.tsx      Champ de recherche et filtre actif
│   ├── FileList.tsx         Liste des fichiers
│   ├── SendButton.tsx       Bouton « Envoyer »
│   ├── SelectionBar.tsx     Actions sur les fichiers choisis
│   ├── FileSheet.tsx        Menu d'un fichier
│   ├── ViewSheet.tsx        Tri et filtre
│   ├── MenuSheets.tsx       Menu général et apparence
│   ├── UploadsBar.tsx       Bandeau des envois
│   ├── UploadSheets.tsx     Liste des envois
│   ├── selectionTexts.ts    Questions et messages des actions sur plusieurs fichiers
│   ├── viewTexts.ts         Tri et filtre en mots
│   └── transferTexts.ts     Envois et téléchargements décrits en une ligne
└── screens/
    ├── SettingsScreen.tsx   Connexion
    ├── LockScreen.tsx       App verrouillée (ouverture ou en cours de session)
    ├── BrowserScreen.tsx    Explorateur de fichiers et actions
    └── FolderPickerModal.tsx  Choix du dossier de destination
modules/transfer-notification/  Module Expo local (Android) : service de premier plan et notification
modules/network-config/      Module Expo local (Android) : IPv4 d'abord et délai de connexion des requêtes d'API
docs/logo/                   Logo : sources SVG des trois pistes et export des icônes
test/                        Tests de la logique, par Node
├── agoo.test.ts             Tests du client API (faux serveur, faux transferts)
├── transferQueue.test.ts    Tests de la file d'envois (faux client, faux stockage)
├── queueStore.test.ts       Tests de son enregistrement (app tuée à chaque étape)
├── uploadRetry.test.ts      Tests de la relance des envois coupés (horloge simulée)
├── download.test.ts         Tests du téléchargement (avancement, annulation, verrouillage, plusieurs fichiers)
├── saveFolder.test.ts       Tests des noms dans le dossier du téléphone (jamais d'écrasement)
├── batch.test.ts            Tests de l'action sur plusieurs fichiers (erreurs, arrêt, annulation)
├── folderView.test.ts       Tests de la recherche, du filtre et du tri
├── syncWatch.test.ts        Tests du suivi d'une synchronisation (horloge simulée)
├── sheets.test.ts           Tests des feuilles (jamais deux à la fois)
├── loginForm.test.ts        Tests du formulaire de connexion
├── usage.test.ts            Tests de l'espace de stockage (réponse du serveur, jauges)
├── credentials.test.ts      Tests des identifiants enregistrés (faux trousseau)
├── folderCache.test.ts      Tests du cache des dossiers ouverts
└── lock.test.ts             Tests des règles de verrouillage
test-ecrans/                 Tests des écrans, par Jest : l'app entière, avec de faux modules natifs, trousseau, disque et serveur
```

L'UI ne dépend que de l'interface `AgooApi` : le vrai client et le client de démo sont interchangeables.

`src/agoo.ts` et `src/api` n'importent aucun module natif : les accès aux fichiers locaux (taille, envoi, téléchargement) passent par l'interface `FileTransfer`, implémentée avec `expo-file-system` dans `src/files.ts` et par un faux en mémoire dans les tests. C'est ce qui permet de tester le client directement avec Node, d'où aussi l'extension `.ts` dans les imports entre ces modules. Même principe pour les autres modules « sans dépendance native » : `src/transferQueue.ts`, par exemple, reçoit stockage, fichiers et notification de `src/uploads.ts`.

Les **tests d'écran** (`test-ecrans/`) affichent l'app entière et la pilotent comme le ferait un doigt, sur une horloge simulée. Seuls les modules natifs et le serveur sont remplacés (`preparation.ts`, `faux-serveur.ts`) ; une requête vers une adresse non prévue fait échouer le test. Ils tournent avec le préréglage Android : sur iOS, une feuille ne lance l'action choisie qu'à la fin de son animation, que Jest ne joue pas.

### API agOO

Le client est un portage TypeScript du client Python de référence [`saitis-net/agOO-python`](https://github.com/saitis-net/agOO-python).

| Opération          | Requête                                                        |
| ------------------ | -------------------------------------------------------------- |
| Connexion          | `POST /api/login` → jeton texte, renvoyé dans le header `X-Auth` |
| Lister             | `GET /api/resources/<chemin>/`                                 |
| Télécharger        | `GET /api/raw/<chemin>`                                        |
| Supprimer          | `DELETE /api/resources/<chemin>`                               |
| Envoyer            | `POST` puis `PATCH /api/tus/<chemin>` par morceaux, `HEAD` pour reprendre (TUS 1.0.0) |
| Rappel / déplacer  | `PATCH /api/resources/<chemin>?action=copy&destination=…`      |
| Créer un dossier   | `POST /api/resources/<chemin>/` (barre finale, sans corps)     |
| Renommer           | `PATCH /api/resources/<chemin>?action=rename&destination=…&override=false&rename=false` |
| Synchroniser       | Dépôt TUS d'un fichier sentinelle `_sgbdb/archUnarchAsked`     |
| Fin de synchronisation | `GET /api/raw/_sgbdb/finished.<identifiant>` : 404 tant qu'elle dure, puis `Status: 0` (réussie) ou un autre code |
| Espace             | `GET /api/usage` → cache (`total`, `used`) et archive (`totalArch`, `usedArch`), en octets |

**Robustesse** (identique pour les requêtes d'API, les envois et les téléchargements) :

- délai de 60 s par requête d'API ; les transferts de fichiers (contenu envoyé, téléchargements) sont gérés nativement, sans délai global (seuls les délais d'inactivité du système s'appliquent) ;
- sur Android, les requêtes d'API essaient IPv4 en premier et abandonnent une adresse injoignable après 10 s (`modules/network-config`) : sans cela, une adresse IPv6 injoignable bloquait la connexion jusqu'au délai de 60 s. Les envois et les téléchargements, qui passent par `expo-file-system`, ne sont pas concernés ;
- sur HTTP 502, l'instance est réveillée via `/cgi-bin/start-fb.cgi`, l'app se reconnecte puis rejoue la requête (4 tentatives max) ; si le réveil échoue, le message en donne la raison (code HTTP, délai dépassé, réseau) ;
- sur HTTP 401 (jeton expiré), l'app se reconnecte une fois, sans rien demander, puis rejoue la requête ; les requêtes simultanées partagent la même reconnexion, et rien ne se reconnecte après une déconnexion. Une panne de réseau ou de serveur pendant la reconnexion est une erreur ordinaire ;
- si le serveur refuse le nouveau jeton ou le mot de passe, la session est perdue : retour à l'écran de connexion, avec un message explicatif ; le lien et l'identifiant sont pré-remplis, et le mot de passe enregistré est réutilisé sans être affiché (voir [Sécurité](#sécurité)) ;
- la taille annoncée à l'envoi (`Upload-Length`) est la taille réelle du fichier local.

## Sécurité

Audit de sécurité du 2026-12-07 : [docs/audit-securite-2026-12-07.md](docs/audit-securite-2026-12-07.md) (corrections, points vérifiés, reste à faire). Audit général du même jour : [docs/rapport-audit-2026-12-07.md](docs/rapport-audit-2026-12-07.md).

- Seules les URL **HTTPS** sont acceptées ; Android et iOS bloquent le trafic en clair dans les builds de production.
- Les identifiants ne quittent jamais l'appareil, hormis vers le serveur agOO configuré. Les requêtes d'API ne suivent une redirection que vers ce même serveur : le mot de passe et le jeton ne partent jamais ailleurs (sauf limite des transferts natifs, voir l'audit).
- Stockage via `expo-secure-store` (Keychain iOS / Keystore Android), optionnellement verrouillé par biométrie. Sur iOS, les identifiants restent sur l'appareil (ni sauvegarde, ni migration vers un autre appareil). Un échec d'enregistrement (empreinte annulée...) est affiché à l'écran, comme des identifiants qui n'auraient pas pu être effacés à la déconnexion.
- Le mot de passe enregistré n'est jamais affiché : après une session perdue, le champ reste vide (« Mot de passe enregistré ») et, laissé vide, le mot de passe enregistré n'est utilisé que pour le même serveur, le même espace et le même identifiant (`src/loginForm.ts`).
- Pas de sauvegarde Android des données de l'app (`allowBackup: false`) : ni fichiers en attente d'envoi, ni file d'envois.
- Messages d'erreur sans URL ni texte d'erreur système (chemins, détails techniques) : seuls les messages rédigés pour l'utilisateur sont affichés ou enregistrés.
- Verrouillage activé : la notification de transfert Android n'affiche pas le nom des fichiers, et rien ne s'ouvre par-dessus l'écran verrouillé (questions, feuille de partage). Quitter cet écran sans déverrouiller (« Se déconnecter », « Utiliser un autre compte ») demande confirmation.
- Verrouillage automatique (arrière-plan, inactivité) et contenu masqué dans le sélecteur d'apps quand le verrouillage est activé ; captures et enregistrements de l'écran alors bloqués (voir [Verrouillage](#verrouillage)).
- Une suppression ne vise jamais la racine de l'espace ; celle de plusieurs fichiers revérifie avant chaque requête qu'il s'agit bien d'un fichier du dossier.
- Les noms de fichiers reçus du serveur sont assainis : un téléchargement ne peut pas écrire en dehors de son dossier dans le cache.
- Fichiers locaux nettoyés : un fichier en attente d'envoi (dossier `agoo-uploads`) est supprimé dès qu'il est envoyé, que son envoi est annulé, ou à la déconnexion ; les téléchargements (dossier `agoo-downloads` du cache) sont effacés avant le téléchargement suivant, à la déconnexion et au démarrage (aussitôt copiés, pour ceux qu'on enregistre dans un dossier du téléphone).
- Permissions Android réduites au nécessaire : Internet, biométrie, et pour les transferts le service de premier plan et la notification ; message Face ID en français. `expo-screen-capture` ajoute la détection des captures (Android 14+), que l'app n'utilise pas mais sans laquelle le module ne démarre pas ; sa lecture des photos est retirée.

## État du projet

L'app est un **prototype fonctionnel**. Avant une diffusion publique, il reste notamment :

### Sécurité (prioritaire)

- [x] Audit de sécurité du client et du stockage des identifiants ([2026-12-07](docs/audit-securite-2026-12-07.md)) : 8 problèmes corrigés.
- [ ] Éviter de conserver le mot de passe dans SecureStore : demande un jeton de rafraîchissement côté serveur (File Browser n'en a pas), **décision du propriétaire du dépôt**.
- [ ] Épinglage de certificat (certificate pinning) pour se prémunir des attaques de type man-in-the-middle : **décision du propriétaire du dépôt** (risque de blocage au renouvellement du certificat, voir l'audit).
- [x] Bloquer les captures d'écran quand le verrouillage est activé (`FLAG_SECURE`, seul masquage garanti dans le sélecteur d'apps Android).
- [ ] Exclure de la sauvegarde iCloud les fichiers en attente d'envoi (iOS, demande du code natif).
- [ ] Transferts natifs (envois, téléchargements) : ne pas suivre une redirection vers un autre serveur (expo-file-system n'a pas d'option).
- [x] Nettoyage des fichiers téléchargés dans le cache (au téléchargement suivant, à la déconnexion et au démarrage).
- [x] Verrouillage automatique de l'app en arrière-plan / après inactivité.
- [x] Revue des messages d'erreur (ne pas exposer d'URL ni de détails internes).

### Utilisabilité

- [x] Envoi par morceaux avec reprise sur coupure (TUS complet) et barre de progression.
- [x] Envoi multiple et file d'attente enregistrée (reprise au lancement suivant).
- [x] Notification de transfert sur Android (service de premier plan).
- [x] Session renouvelée seule quand le jeton expire.
- [x] Téléchargement suivi et annulable.
- [x] Fin d'une synchronisation annoncée.
- [x] Recherche, tri et filtre dans un dossier.
- [x] Plusieurs fichiers à la fois : enregistrer sur le téléphone, rappeler, supprimer.
- [ ] Tester sur téléphone : coupure réseau pendant un envoi, app tuée pendant un envoi, notification Android (13, 14 et 15), et ce qu'ont apporté la [phase 1](docs/phases/phase-1-fiabilite.md#à-tester-par-toi-après-le-goal) et la [phase 2](docs/phases/phase-2-confort.md#à-tester-par-toi-après-le-goal).
- [ ] Validation du déplacement de fichiers sur un vrai serveur.
- [x] Affichage de l'espace sur le serveur (cache et archive), dans le menu ⋯.
- [x] Prévenir avant un envoi qui ne tient pas dans le cache (même calcul que le client Python, envois en file compris).
- [ ] Création de dossiers, renommage.
- [x] Refonte de l'interface (thème, feuilles d'actions, états des fichiers).
- [x] Mode sombre (Clair / Sombre / Système).

### Optimisation du code

- [x] Gestion des erreurs et des états de chargement factorisée dans `BrowserScreen` : `runFileAction` (suppression, rappel, déplacement : indicateur sur la ligne, confirmation, dossier rafraîchi, erreur), et `folderChanged` (`src/browser/useFolder.ts`) pour rafraîchir un dossier modifié, même quitté entre-temps.
- [x] `BrowserScreen` découpé (de plus de 1 000 à moins de 500 lignes) : dossier, espace, envois et feuilles sont dans `src/browser/`.
- [x] `src/agoo.ts` découpé (de plus de 1 000 à moins de 500 lignes) : le reste est dans `src/api/`.
- [ ] Remplacer l'aiguillage d'écrans fait à la main dans `App.tsx` par une vraie navigation (Expo Router).
- [x] Ne plus détecter le conflit d'envoi en cherchant « existe déjà » dans le message d'erreur : utiliser un code d'erreur typé.
- [x] Éviter de charger le fichier entier en mémoire lors de l'envoi (envoi natif depuis le fichier).
- [x] Cache des listes de dossiers : les 30 derniers dossiers ouverts sont gardés en mémoire (jamais sur l'appareil) et réaffichés aussitôt, pendant que le serveur est relu. Un dossier modifié ailleurs (envoi terminé, déplacement) est oublié ; une synchronisation vide tout le cache.
- [x] Linter et formateur (ESLint avec les règles d'Expo, Prettier), lancés par l'intégration continue (`npm run lint`, aucun avertissement toléré). Configuration : `eslint.config.js`, `.prettierrc`.
- [ ] Rendre le code compatible avec React Compiler, puis l'activer : les règles `react-hooks/refs` et `react-hooks/set-state-in-effect` sont désactivées dans `eslint.config.js` en attendant (11 cas, voulus aujourd'hui).
- [ ] Passer au SDK 58 d'Expo (sorti) : **décision réservée au propriétaire du dépôt, Sisiphus-o0**. D'ici là, le projet reste sur le SDK 57, que cible `AGENTS.md`.

### Publication

- [x] Tests automatisés du client API, de la file d'envois, des règles de verrouillage et du formulaire de connexion (`npm test`).
- [x] Tests automatisés du stockage des identifiants (`test/credentials.test.ts` : protection des entrées, échec d'enregistrement, déverrouillage).
- [x] Tests automatisés des écrans (`npm run test:ecrans`) : connexion, navigation, recherche, sélection, transferts, questions, verrouillage.
- [x] Icônes de l'app : piste B « Le casier » ; les pistes A et C restent disponibles (voir [docs/logo](docs/logo/README.md)).
- [x] Écran de démarrage, clair et sombre, avec le logo.
- [x] APK Android de test construit par GitHub Actions (signé avec la clé de debug).
- [ ] Tout ce que liste [Avant de publier sur les stores](docs/publication.md) : essais sur téléphone, choix de l'éditeur et comptes développeur, identifiants définitifs (Android : `io.github.sisiphus_o0.agoo`, à confirmer ; iOS : aucun), builds de production signés, politique de confidentialité, fiches et déclarations des stores.

## Limites connues

- **Notification Android** : le code natif (`modules/transfer-notification`) compile (build GitHub Actions), mais n'a pas encore été essayé sur un téléphone. À vérifier avec l'APK de test avant de s'y fier.
- **iOS** : pas de notification ni de service équivalent ; un long envoi ne progresse en arrière-plan que pour le morceau en cours (voir [Transferts](#transferts)).
- **Reprise d'un téléchargement coupé, jamais essayée sur un téléphone** : elle repose sur le code natif d'expo-file-system (Android), lu mais que les tests ne font qu'imiter. Sur iOS, un téléchargement coupé repart du début.
- **Reprise des envois, à vérifier sur un vrai serveur** : elle repose sur les en-têtes TUS `Upload-Offset` et `Upload-Length` que le serveur renvoie à `HEAD`. Leur valeur réelle n'a pas encore été relevée (pendant un envoi, après sa fin, après une mise en veille de l'instance). Sans `Upload-Offset`, l'app considère la position comme inconnue et recommence l'envoi depuis le début.
- **Fin d'une synchronisation, à vérifier sur un vrai serveur** : le fichier de résultat que l'app attend (`_sgbdb/finished.<identifiant>`) est celui du client de référence ; il n'a pas encore été observé. S'il ne vient pas, l'app n'annonce rien.
- **Enregistrer sur le téléphone, jamais essayé sur un téléphone** : choisir un dossier et y copier des fichiers passe par le code natif d'Expo, que les tests ne font qu'imiter. Si une copie échoue en route (stockage plein), un fichier incomplet peut rester dans le dossier : l'app le dit, mais n'y supprime jamais rien.
- **Feuilles sur iOS, à essayer sur un iPhone** : les menus et les questions attendent qu'iOS signale la fermeture de la feuille précédente (`onDismiss`), ce que les tests ne peuvent pas jouer.
- **Déplacement (expérimental)** — le client de référence n'a pas d'opération « déplacer ». L'app réutilise l'endpoint de changement de niveau de stockage (`PATCH …?action=copy&rename=true&destination=…`), que le client Python n'appelle qu'avec une destination égale au chemin d'origine. Avec une autre destination, le résultat n'est pas garanti : l'action demandée au serveur est une **copie**, le fichier d'origine peut donc rester en place (à supprimer à la main) ; et si le nom est déjà pris à destination, le serveur peut remplacer l'élément qui s'y trouve (`override=true`) ou créer une copie renommée (`rename=true`). **Vers son propre dossier, la même requête retire le fichier du cache pour ne garder que son archive** : un fichier pas encore archivé pourrait être perdu. L'app refuse donc ces deux cas : le dossier du fichier avant toute requête (bouton désactivé dans le sélecteur), un nom déjà pris après l'avoir vérifié sur le serveur. Seuls les fichiers peuvent être déplacés, pas les dossiers. La requête elle-même est volontairement inchangée, **à valider sur un vrai serveur** (détail dans `moveFile()`, `src/agoo.ts`).
- **Création d'un dossier et renommage (expérimentaux)** — le client de référence n'a ni l'un ni l'autre. L'app envoie les requêtes de File Browser, dont dérive le serveur agOO (`POST …/<chemin>/` ; `PATCH …?action=rename`, sans jamais remplacer un élément existant), et non l'`action=copy` que le serveur détourne pour l'archive. Comme on ne sait pas comment le serveur garde le lien avec l'archive quand un chemin change, seuls les **fichiers disponibles** se renomment : ni un dossier, ni un fichier archivé ou en cours de rappel, ni un fichier en cours d'envoi ou de téléchargement. Le nom est vérifié avant toute requête (vide, « / », « .. », plus de 255 octets, déjà pris dans le dossier entier), puis sur le serveur, et l'état du fichier juste avant de le renommer. Ces deux requêtes sont **à valider sur un vrai serveur**, avec un fichier sans valeur : qu'un fichier renommé s'archive et se rappelle ensuite normalement (détail dans `src/api/naming.ts`).

## Licence

[MIT](./LICENSE)
