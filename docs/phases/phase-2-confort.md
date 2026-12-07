# Phase 2 — Confort : plusieurs fichiers d'un coup, et les retrouver

> **Statut** : ✅ terminée le 07/12/2026 (22:20 – 23:18) : les huit lots sont faits
> **Lancer** : `/clear`, puis `/goal lis et applique docs/phases/phase-2-confort.md ; le goal est fini quand chaque lot est ✅, ⚠️ ou « pas commencé » et que le bilan est poussé (un lot ⚠️ compte comme fini, rien n'attend de réponse de ma part)`
>
> **Chaque lot se termine par** : tests → factoriser → sous-agent `/simplify` → la barrière verte (plus bas) → relecture de
> confidentialité → lot coché et journal → commit et push sur `master`.
> Règles complètes : `CLAUDE.md`, section « Phases lancées en goal ».

## Objectif

| Point | Lots |
| --- | --- |
| 1. **Réparer la reprise des envois** : une coupure de quelques secondes ne met plus un envoi en échec | 1 |
| 2. **Sélection multiple** : rappeler, supprimer ou enregistrer plusieurs fichiers d'un coup | 3, 4 et 5 |
| 3. **Recherche et tri** dans un dossier | 2 |
| 4. **Petits défauts** vus en phase 1 | 6 |
| 5. **Ménage** : `src/agoo.ts` (1 071 lignes) découpé | 7 |

La recherche passe **avant** la sélection : « Tout sélectionner » ne doit prendre que ce qui est à l'écran, il faut donc d'abord savoir
ce qui y est.

**Tout se fait ici**, sans téléphone, sans le vrai serveur agOO et sans réponse. Une réserve : le lot 5 écrit dans un dossier du
téléphone, ce que des tests ne peuvent qu'imiter. Il est à part, pour ne rien abîmer d'autre s'il se trompe.

## Règles contre les boucles (elles passent avant tout le reste)

1. **Première commande : `date`**, notée en tête du journal. Puis `date` au début et à la fin de chaque lot.
2. **Limite de 4 h** : après début + 4 h, aucun nouveau lot ne commence, sauf le lot 8. Les lots restants sont marqués
   « pas commencé » et comptent comme finis.
3. **Un lot : 1 h au plus**, relecture comprise. Passé ce temps, ce qui est vert est commité, le reste va au journal, le lot
   est ⚠️.
4. **Un problème : 3 approches au plus**, puis ⚠️ et lot suivant. On ne revient jamais sur un lot ⚠️ pendant le goal.
5. **Dépendances** : les lots 4 et 5 demandent le lot 3 ✅, sinon ils sont ⚠️ d'office. Si le lot 2 est ⚠️, le lot 3 se fait quand
   même, sur la liste entière du dossier. Les autres lots sont indépendants.
6. **`timeout` sur toute commande longue** : `npm ci` 5 min, la barrière 10 min, la CI 20 min. Ni `sleep` en boucle, ni
   `/loop`, ni cron.
7. **La CI** part à chaque push sur `master` et **annule la précédente**. On ne l'attend qu'une fois : après le **dernier push de
   code**, quel que soit le lot, et **avant** tout push du lot 8 (`timeout 590 gh run watch <id> --exit-status`, deux fois au plus).
   3 corrections au plus si elle est rouge, puis ⚠️ et le bilan dit pourquoi.
8. **Le sous-agent `/simplify`** travaille seul (le skill propose d'en lancer d'autres : non), 10 min au plus, sans commit.
9. **Une fois le bilan poussé et les preuves affichées, s'arrêter net.**

## Point de départ (07/12/2026)

- `master` à `2484f83` : 272 tests Node, 121 tests d'écran, types et lint verts, CI verte. Une seule branche, aucune PR ouverte.
- `node_modules` manquant : `timeout 300 npm ci`.
- **La barrière** : `timeout 600 sh -c 'npm run typecheck && npm run lint && npm test'`. Le lint ne tolère aucun avertissement.
- **Le principe à garder** : la logique nouvelle va dans un module sans dépendance native, testé avec Node (`src/sheets.ts`,
  `src/download.ts`... en sont des exemples), puis branché ailleurs.
- **Les tests d'écran** (`test-ecrans/`) passent par `App` et par les textes visibles. `outils.tsx` a de quoi ouvrir, toucher, avancer
  l'horloge, répondre à une question ; `faux-serveur.ts` et `faux-fichiers.ts` font échouer ce qu'un test n'a pas prévu.
- **Une feuille à la fois** (`src/sheets.ts`) : toute question passe par `sheets.ask`, toute nouvelle feuille s'ajoute à `SheetName`.
  Jamais d'`Alert.alert`.
- `AGENTS.md` : lire la doc d'Expo **v57** avant d'écrire du code qui touche à Expo.

## Hors périmètre (et pourquoi)

- **Décisions du propriétaire du dépôt** : SDK 58, épinglage de certificat, `FLAG_SECURE`, ne plus enregistrer le mot de passe,
  identifiants d'app, EAS et stores, Expo Router.
- **Demande le vrai serveur** : créer ou renommer un dossier, annuler un rappel, changer la requête de déplacement, **trier par date**
  (le client de référence ne documente aucune date dans la liste), chercher dans tout l'espace.
- **Déplacer plusieurs fichiers** : le déplacement est encore expérimental (README, « Limites connues »).
- **Sélectionner un dossier** : le supprimer effacerait tout son contenu.
- **Partager plusieurs fichiers à la fois** : `expo-sharing` n'en accepte qu'un. D'où l'enregistrement dans un dossier (lot 5).
- Du code natif (Kotlin, Swift), une nouvelle dépendance, une retouche visuelle : les écrans nouveaux reprennent les composants, les
  couleurs et les espacements de `src/ui` et `src/theme.ts`.

## Lots

- [x] **Lot 1 ✅ — La reprise des envois, réparée**
  - Le problème, reproduit le 07/12 : après une coupure pendant un morceau, `uploadFile` attend 2 s puis demande au serveur où il en
    est. Cette demande est faite **dans le `catch`** : si le réseau est encore coupé, son erreur sort aussitôt. L'envoi échoue au premier
    essai, pas au cinquième.
  - Une erreur passagère (`isRecoverableChunkError`) pendant cette demande, ou pendant la recréation qui peut suivre, compte comme un
    essai raté : on passe à l'attente suivante. Toujours 5 essais de suite au plus ; un morceau reçu remet le compteur à zéro. Une
    annulation, une session perdue ou un refus (403, 413...) sortent tout de suite, comme aujourd'hui.
  - Même règle au début d'un envoi **repris** (`resume`). **Pas** à la création d'un envoi neuf : si le serveur l'avait reçue sans que sa
    réponse arrive, la refaire donnerait un faux « ce fichier existe déjà ».
  - **App restée ouverte** : aujourd'hui, un envoi coupé ne repart qu'au retour dans l'app. Il repart aussi dès que l'explorateur a relu un
    dossier avec succès, et, pour une coupure **réseau** seulement, toutes les 2 min, app au premier plan, 30 min au plus. Le minuteur ne
    relance pas un envoi « serveur indisponible » : il réveillerait le serveur en boucle.
  - Tests : coupure qui dure 1, 4 et 5 essais ; pendant la demande, pendant la recréation, au début d'une reprise ; compteur remis à
    zéro ; création neuve non rejouée ; minuteur (2 min, 30 min, arrière-plan, rien à relancer) ; aucune boucle.

- [x] **Lot 2 ✅ — Chercher et trier dans un dossier**
  - Un module sans dépendance (`src/folderView.ts`, par exemple) reçoit la liste du dossier et rend ce qu'il faut afficher.
  - **Chercher** : une loupe dans l'en-tête ouvre un champ « Rechercher dans ce dossier ». Sans majuscules ni accents (« ete » trouve
    « Été »), mots dans n'importe quel ordre, dossiers compris. Changer de dossier l'efface ; le bouton retour d'Android le ferme avant de
    remonter d'un dossier.
  - **Trier** : menu ⋯ › « Trier et filtrer ». Par nom (par défaut) ou par taille, du plus gros au plus petit. Dossiers toujours en tête,
    nombres dans l'ordre (« photo2 » avant « photo10 »). **Comparaison écrite à la main** (accents retirés, chiffres comparés en
    nombres), sans les options de `localeCompare` ni `Intl` : Node les connaît, le moteur du téléphone (Hermes) pas toujours, et les
    tests n'en diraient rien. Le tri est enregistré dans les préférences ; celles d'avant restent lisibles.
  - **Filtrer par état** : tous, disponibles, archivés, rappel en cours. Les dossiers restent visibles. Jamais enregistré, et effacé en
    changeant de dossier : un fichier caché par un oubli passerait pour perdu. Un filtre actif se voit, avec de quoi l'enlever.
  - Rien ne correspond : le dire, au lieu de « Ce dossier est vide ».
  - **Piège** : le choix de fichiers à envoyer (`useFilePicker`) compare leurs noms à la liste du dossier, pour proposer de remplacer. Il
    lui faut la liste **entière**, pas celle affichée.
  - Tests : accents, mots, nombres, tailles égales ; chaque filtre ; préférences anciennes ou illisibles ; le piège ci-dessus ; retour et
    changement de dossier.

- [x] **Lot 3 ✅ — Sélectionner plusieurs fichiers, et les rappeler**
  - **Entrer** : un appui long sur un fichier, ou menu ⋯ › « Sélectionner des fichiers ». **Sortir** : « Annuler », le bouton retour
    d'Android, un changement de dossier ou le verrouillage.
  - L'en-tête dit combien de fichiers sont choisis et propose « Tout sélectionner ». Les lignes deviennent des cases à cocher, annoncées
    comme telles aux lecteurs d'écran. Les dossiers ne se choisissent ni ne s'ouvrent. Les actions remplacent « Envoyer ».
  - **Règle de sûreté** : un fichier qui n'est plus à l'écran (recherche, filtre, liste relue) sort de la sélection. On n'agit jamais sur
    ce qu'on ne voit pas.
  - Un module sans dépendance fait l'action fichier par fichier, **l'un après l'autre**, en suivant l'avancement (« 3 sur 10 »). Une erreur
    sur un fichier n'arrête pas les autres ; un réseau coupé, un serveur indisponible ou une session perdue arrête tout. La déconnexion
    aussi. À la fin : combien ont réussi, combien non. Ceux qui ont échoué restent choisis.
  - **Rappeler** ne prend que les fichiers archivés. Comme un rappel ne s'annule pas, il demande confirmation, avec leur nombre et leur
    taille, et prévient s'ils ne tiennent pas dans le cache (le calcul des envois, `src/usage.ts`).
  - Tests : entrer et sortir de chaque façon ; « Tout sélectionner » avec un filtre ; fichier disparu ; réussite, échec d'un seul, arrêt
    sur coupure, déconnexion au milieu ; verrouillage pendant la question ; rien de choisi.

- [x] **Lot 4 ✅ — Supprimer la sélection** (demande le lot 3 ✅)
  - Une question, destructive : le nombre, les cinq premiers noms et « et 12 autres », et que c'est définitif. Au verrouillage, elle vaut
    « Annuler ».
  - Ce qui est supprimé est **exactement** la liste annoncée par la question, figée à ce moment-là : ni plus, même si la liste change
    pendant qu'elle est ouverte. **Jamais un dossier** : vérifié une dernière fois avant chaque requête.
  - Un fichier déjà absent (404) compte comme supprimé. Les gardes du lot 3 s'appliquent ; le dossier et l'espace sont relus à la fin.
  - Tests : les requêtes envoyées, une à une, égales à la liste annoncée ; liste changée pendant la question ; dossier glissé dans la
    sélection : aucune requête ; 404 ; arrêt sur coupure au milieu ; refus et verrouillage : aucune requête.

- [x] **Lot 5 ✅ — Enregistrer la sélection sur le téléphone** (demande le lot 3 ✅)
  - « Enregistrer » demande un dossier du téléphone (`Directory.pickDirectoryAsync`), puis télécharge les fichiers disponibles l'un après
    l'autre, par le `DownloadManager` : un seul téléchargement à la fois reste la règle. Bandeau et notification : « 2 sur 5 » et
    l'avancement ; « Annuler » arrête tout, ce qui est déjà enregistré reste.
  - Chaque fichier arrive dans le cache sous son nom définitif, est copié dans le dossier choisi (`copy`, **pas** `copySync`, qui
    bloquerait l'écran), puis effacé du cache. **Jamais d'écrasement** : les noms pris se lisent avec `dossier.list()`, et l'on enregistre
    « rapport (1).pdf ».
  - Lu dans le code natif le 07/12, à respecter :
    - sur Android, le dossier choisi est une adresse `content://` : un chemin construit (`new File(dossier, nom)`) n'y mène pas. On copie
      vers **le dossier lui-même** (`fichier.copy(dossier)`) ;
    - ne pas passer par `createFile` : sans type, il vaut `text/plain`, et Android peut ajouter « .txt » au nom ;
    - annuler le sélecteur **rejette** la promesse : aucun message alors. Copier sur un nom pris échoue, sans écraser.
  - App verrouillée au milieu : l'enregistrement continue, rien ne s'ouvre. « Télécharger et partager » un seul fichier ne change pas.
  - Tests : `faux-fichiers.ts` étendu, avec un dossier choisi qui **refuse un chemin construit**, comme Android ; noms pris, noms à
    assainir (`safeLocalFileName`) ; sélecteur annulé ; copie refusée (disque plein) ; annulation au milieu ; déconnexion ; verrouillage ;
    rien ne reste dans le cache.
  - « Limites connues » du README : jamais essayé sur un téléphone.

- [x] **Lot 6 ✅ — Petits défauts**
  - **Lien invalide** : aujourd'hui, le bouton « Se connecter » est grisé sans dire pourquoi, et le message prévu ne peut pas s'afficher.
    Dire ce qui ne va pas sous le champ, une fois qu'on l'a quitté.
  - **Trousseau en panne** : `hasSavedConfig` au démarrage et `clearConfig` à la déconnexion peuvent échouer sans être rattrapés. Le
    premier cas laisse une roue qui tourne sans fin, le second un écran vide. Revenir à l'écran de connexion ; si les identifiants n'ont
    pas pu être effacés, **le dire**.
  - **Sélecteur de fichiers** : s'il échoue, ou si l'on touche deux fois « Envoyer », rien ne le rattrape. Un seul à la fois, et un message.
  - **Taille arrondie** : 1 048 500 octets s'affichent « 1024 Ko » au lieu de « 1,0 Mo ».
  - **Suivi de synchronisation** : une lecture de plus de 30 s suivie d'un aller-retour hors de l'app en lance une seconde.
  - Chaque défaut est d'abord vu échouer dans un test.

- [x] **Lot 7 ✅ — `src/agoo.ts` découpé**
  - Moins de 500 lignes par fichier : erreurs et messages, chemins et noms, redirections, envois. La classe `AgooClient` en fait à elle
    seule 610 : ses envois sortent en fonctions, qui reçoivent ce dont elles ont besoin (`request`, `withRetries`). `src/agoo.ts` reste la porte d'entrée : **aucun import de l'app ni des tests ne change**. Aucun changement de comportement : les tests
    passent sans être modifiés.
  - Essayé le 07/12 : Node charge ces fichiers sans rien ajouter si les imports entre eux portent l'extension (`from './erreurs.ts'`), avec
    `"allowImportingTsExtensions": true` dans `tsconfig.json`. Types, lint, Node 26, Jest et Metro passent. La CI le dira pour Node 22 (règle 7).

- [x] **Lot 8 ✅ — Documentation, bilan**
  - README (fonctions, architecture, limites, cases cochées) ; le bilan, avec le résultat de la CI.

## Contraintes propres à cette phase

- **Ne jamais contacter un vrai serveur agOO.** Les tests utilisent `agoo.example.com` et des comptes inventés.
- **Messages** : en français, tutoiement, **sans URL ni texte d'erreur système**.
- **`BrowserScreen.tsx` reste sous 500 lignes** (493 aujourd'hui) : ce qui est nouveau va dans `src/browser/`.
- **La démo suit** : chaque nouveauté s'y essaie, avec assez de fichiers fictifs pour que la recherche et la sélection aient un sens.
- **Aucun test existant affaibli ou supprimé** pour passer. Un test qui tournerait sans fin en cas de régression est à réécrire.
- Les données enregistrées par la version d'avant (identifiants, préférences, file d'envois) restent lisibles.

## Fini quand

- Chaque lot est ✅, ⚠️ (raison au journal) ou « pas commencé » (limite de 4 h).
- La CI du dernier push de code a tourné (verte, ou ⚠️ avec la raison).
- Le journal et le bilan sont remplis et poussés.
- La fin affiche `date`, la sortie de la barrière, `git status -sb` et `git log --oneline` des commits du goal.

Rien d'autre : pas de question, pas de reprise d'un lot ⚠️.

## À tester par toi après le goal

Quand tu pourras, avec l'APK de la CI (onglet **Actions › APK Android**). Rien n'attend ces essais.

- **En démo** : chercher un fichier, filtrer les archivés, tout sélectionner, rappeler ; supprimer deux fichiers ; en enregistrer deux
  dans un dossier du téléphone, deux fois de suite : quatre fichiers, lisibles, avec leur bonne extension.
- **Avec un vrai compte, sur des fichiers sans valeur** : couper le réseau 10 s pendant un gros envoi (il doit continuer seul) ; rappeler
  deux fichiers, synchroniser.
- **Ajouté pendant le goal** : en démo, un appui long sur un fichier (il doit rester coché une fois le doigt relevé) et chercher « ete » dans
  « Photos » (les quatre « Été ») ; avec un vrai compte, supprimer deux fichiers sans valeur d'un coup.

## Journal du goal

**Début : 07/12/2026, 22:20.** Aucun nouveau lot après 02:20, sauf le lot 8. Au départ : 272 tests Node, 121 tests d'écran, tout vert.

**Lot 1** (22:20 – 22:30) ✅
- Une coupure pendant la demande de position ou la recréation compte comme un essai raté ; 14 des nouveaux tests échouent sur l'ancien code.
- Trouvé en chemin : un envoi annulé pendant la demande de position pouvait être recréé sur le serveur juste après. Corrigé.
- Le minuteur est dans `src/uploadRetry.ts`. Choix fait seul : ses 30 minutes repartent de zéro quand un envoi avance (un gros envoi peut être
  coupé plusieurs fois) ou quand il est relancé autrement ; jamais parce qu'un essai du minuteur a échoué.
- La liste des envois dit « Connexion perdue. L'envoi repartira de lui-même. », au lieu de promettre le seul retour dans l'app.

**Lot 2** (22:31 – 22:36) ✅
- La logique est dans `src/folderView.ts` ; la liste de l'explorateur est sortie dans `src/browser/FileList.tsx` (`BrowserScreen.tsx` : 457 lignes).
- Choix faits seul : le tri n'a plus de `localeCompare` du tout, sélecteur de dossier compris ; « œ » se trouve en tapant « oe » ; le clavier de
  la recherche se ferme quand l'app se verrouille (il serait resté par-dessus l'écran verrouillé).
- La démo a un dossier « Photos » de huit fichiers, archivés ou non.

**Lot 3** (22:36 – 22:44) ✅
- L'action fichier par fichier est dans `src/batch.ts` ; le choix et ses actions dans `src/browser/useSelection.ts` et `useSelectionActions.ts`.
- Choix faits seul : « Annuler » (ou le bouton retour) pendant une action l'arrête aussi, une fois le fichier en cours terminé ; le verrouillage,
  lui, la laisse finir, comme pour un envoi. Après un rappel, les fichiers choisis qui n'étaient pas archivés ne le sont plus.
- Vu dans le code de React Native : si l'appui long n'était plus géré une fois le choix commencé, relever le doigt décocherait le fichier. Les
  tests ne le reproduisent pas, un commentaire le dit dans `BrowserScreen.tsx`. À vérifier sur un téléphone.

**Lot 4** (22:43 – 22:48) ✅
- Avant chaque requête, le fichier est revérifié : pas un dossier d'après la liste où il a été choisi ni d'après la dernière lue, et directement
  dans le dossier affiché. Un « fichier » annoncé par le serveur au chemin « / » (la racine) est donc refusé.
- Vu par la relecture : la suppression d'un seul fichier n'avait pas cette dernière garde. `deleteFile` refuse maintenant lui-même la racine.

**Lot 5** (22:48 – 23:03) ✅
- Les noms et la copie sont dans `src/saveFolder.ts`, l'enchaînement dans le `DownloadManager`. `download.ts` et `saveFolder.ts` importent déjà
  d'autres modules avec l'extension `.ts`, comme le prévoit le lot 7.
- Choix faits seul :
  - rien n'est jamais supprimé dans le dossier de la personne, même une copie interrompue par un disque plein : le message dit que le fichier
    est incomplet. Effacer à une adresse `content://` sans pouvoir l'essayer serait trop risqué ;
  - la notification ne disparaît pas entre deux fichiers : Android interdit de la relancer depuis l'arrière-plan ;
  - « Annuler » pendant une copie la laisse finir, sinon le téléchargement suivant viderait le cache sous elle ;
  - app verrouillée au retour du sélecteur de dossier (il la met en arrière-plan) : l'enregistrement se fait quand même.
- Un test mal écrit tournait sans fin quand on cassait exprès le code : réécrit (5 minutes perdues).

**Lot 6** (23:03 – 23:07) ✅
- Les cinq défauts ont d'abord été vus échouer dans un test.
- Trouvé en chemin : si l'écran de connexion était déjà affiché sous le verrou (session perdue), « Se déconnecter » y laissait l'ancien message
  et l'ancien lien. Il repart maintenant de zéro.
- Choix fait seul : à la déconnexion, le drapeau du verrouillage est effacé en premier. Si les identifiants, eux, ne peuvent pas l'être, l'app ne
  se reconnecte au moins plus toute seule.

**Lot 7** (23:08 – 23:11) ✅
- `src/agoo.ts` : de 1 095 à 471 lignes. Le reste est dans `src/api/` (types, erreurs, noms et chemins, redirections, envois, synchronisation), 232
  lignes au plus. Aucun test n'a été touché ; ligne à ligne, seules les signatures changent. Les bundles iOS et Android se construisent.
- La CI du lot 5, qui importait déjà des modules en `.ts`, est verte : Node 22 les accepte.

**Lot 8** (23:12 – 23:18) ✅
- README relu affirmation par affirmation. La CI du dernier push de code (`e731226`, lot 7) est verte, APK construit.

## Bilan

### Fait

Les huit lots, en une heure environ. De 393 tests à **665** : 407 avec Node, 258 sur les écrans.

| Lot | Commit | Ce qui change pour l'utilisateur |
| --- | --- | --- |
| 1 | `5f1161e` | Une coupure de quelques secondes n'arrête plus un envoi ; coupé plus longtemps, il repart seul |
| 2 | `2c62485` | Chercher, trier et filtrer dans un dossier |
| 3 | `f73805f` | Choisir plusieurs fichiers, et les rappeler d'un coup |
| 4 | `cfc1226` | Les supprimer d'un coup |
| 5 | `18750e5` | Les enregistrer dans un dossier du téléphone |
| 6 | `b470226` | Cinq petits défauts (lien invalide, trousseau en panne, sélecteur de fichiers, tailles, suivi de synchronisation) |
| 7 | `e731226` | (`src/agoo.ts` : 471 lignes) |

**CI** : celle du dernier push de code (`e731226`, lot 7) est verte, APK construit. Celles des lots 1, 3 et 6 ont été annulées par le push suivant, les autres sont vertes.

### Reste

Rien des lots. Tout est vérifié par des tests, sauf le doigt relevé après un appui long, qu'ils ne reproduisent pas (lot 3). **Rien ne l'est
encore sur un téléphone ni sur le vrai serveur** : voir « À tester par toi », plus haut. Les trois points les plus incertains :

- **Enregistrer dans un dossier du téléphone** : les tests imitent le code natif d'Expo, lu mais jamais essayé.
- **Supprimer plusieurs fichiers** : l'app refuse un fichier dont le chemin, donné par le serveur, n'est pas dans le dossier affiché. Si le vrai
  serveur écrivait ses chemins autrement, elle refuserait tout (« n'est pas un fichier de ce dossier »), sans rien supprimer.
- **Chercher sans accents** : seul endroit qui dépend encore du moteur du téléphone (`normalize`).

### Choix faits seul

Le détail est au journal. Les plus discutables :

- « Annuler » pendant un rappel, une suppression ou un enregistrement l'arrête ; le verrouillage, lui, le laisse finir ;
- rien n'est jamais supprimé dans le dossier du téléphone, même une copie interrompue : le message dit que le fichier est incomplet ;
- les 30 minutes d'essais d'un envoi coupé repartent de zéro dès qu'il avance ;
- un envoi repris alors que le serveur dort essaie 5 fois, sur un peu plus d'une minute, avant d'échouer (c'est la règle du lot 1, appliquée au
  début d'une reprise) : chaque essai tente de le réveiller.

### Questions

Aucune qui bloque.

### Remarques pour la phase suivante

- **Un seul fichier ou plusieurs, deux comportements** : rappeler un seul fichier ne demande pas confirmation et ne vérifie pas la place dans
  le cache ; en rappeler plusieurs, si.
- Suppression de plusieurs fichiers : la vérification « ce n'est pas devenu un dossier » lit la dernière liste affichée. Si l'on ouvre un autre
  dossier pendant qu'elle continue (après un déverrouillage), il ne reste que l'état du fichier au moment où il a été choisi.
- Petits doublons laissés : les codes « serveur indisponible » (`batch.ts`, `transferQueue.ts`) et l'ombre des boutons du bas.

### État des lieux du dépôt

- `master`, une seule branche, poussée. **Aucune dépendance ajoutée** ; `tsconfig.json` accepte les imports en `.ts`.
- Plus aucun fichier de `src` au-dessus de 500 lignes (`BrowserScreen.tsx` : 449).
- `npm audit --omit=dev` : 11 vulnérabilités modérées, comme à la fin de la phase 1.
- Aucune décision du propriétaire du dépôt n'a été prise ici.
