# Phase 1 — Fiabilité : rien ne se perd, rien ne s'arrête sans raison

> **Statut** : ✅ terminée le 07/12/2026 (18:25 – 19:33) : les neuf lots sont faits
> **Lancer** : `/clear`, puis `/goal lis et applique docs/phases/phase-1-fiabilite.md ; le goal est fini quand chaque lot est ✅, ⚠️ ou « pas commencé » et que le bilan est poussé (un lot ⚠️ compte comme fini, rien n'attend de réponse de ma part)`
>
> **Chaque lot se termine par** : tests → factoriser → sous-agent `/simplify` → la barrière verte (plus bas) → relecture de
> confidentialité → lot coché et journal → commit et push sur `master`.
> Règles complètes : `CLAUDE.md`, section « Phases lancées en goal ».

## Objectif

Rendre l'app fiable, avec ce qui se fait **dans le dépôt seul** :

1. **Ne rien perdre** (lots 1 et 4) : un déplacement qui ne peut plus abîmer un fichier, une file d'envois qui survit à tout.
2. **Ne plus s'arrêter sans raison** (lot 3) : la session se renouvelle seule.
3. **Un écran verrouillé vraiment fermé** (lot 7).
4. **Un filet** (lots 2 et 8) : des tests d'écran, qui n'existent pas aujourd'hui, puis `BrowserScreen.tsx` (973 lignes) découpé.
5. **Deux nouveautés** (lots 5 et 6) : un téléchargement se suit et s'annule, une synchronisation dit quand elle est finie.

Les lots 1, 3 et 7 viennent des audits du 07/12 ([général](../rapport-audit-2026-12-07.md),
[sécurité](../audit-securite-2026-12-07.md)), les autres de la relecture du code et du README. Un lot rayé avant le lancement ne
gêne pas les autres (voir « Dépendances »).

**Tout se fait et se teste ici.** Aucun lot ne dépend d'un téléphone, du vrai serveur agOO ni d'une réponse. Les essais sur
téléphone se font après, avec l'APK (« À tester par toi »).

## Règles contre les boucles (elles passent avant tout le reste)

1. **Première commande : `date`**, notée en tête du journal. Puis `date` au début et à la fin de chaque lot.
2. **Limite de 4 h** : après début + 4 h, aucun nouveau lot ne commence, sauf le lot 9. Les lots restants sont marqués
   « pas commencé » et comptent comme finis.
3. **Un lot : 1 h au plus**, relecture comprise. Passé ce temps, ce qui est vert est commité, le reste va au journal, le lot
   est ⚠️.
4. **Un problème : 3 approches au plus**, puis ⚠️ et lot suivant. On ne revient jamais sur un lot ⚠️ pendant le goal.
5. **Dépendances** : tout repose sur le lot 2. S'il n'est pas ✅, le lot 8 est ⚠️ d'office et le lot 7 se réduit à ses deux
   confirmations (sans filet, ni découpage ni réécriture des questions) ; les autres continuent avec les tests Node seuls.
6. **`timeout` sur toute commande longue** : `npm ci` 5 min, la barrière 10 min, la CI 20 min. Ni `sleep` en boucle, ni
   `/loop`, ni cron. Rien ne reste lancé en arrière-plan.
7. **La CI** part à chaque push sur `master` (elle construit un APK et annule la précédente). On l'attend
   **deux fois** : après le lot 2, avant le push du lot 3 (Jest s'ajoute, et la CI tourne sur Node 22), et au lot 9.
   3 corrections au plus si elle est rouge, puis ⚠️ et le bilan dit pourquoi.
8. **Une fois le bilan poussé et les preuves affichées, s'arrêter net.**

## Point de départ (07/12/2026)

- `master` à `f00cff9` : 134 tests Node, types et lint verts. Une seule branche, aucune PR ouverte.
- `node_modules` n'est peut-être pas installé : `timeout 300 npm ci` (le dossier est ignoré par git).
- **La barrière** : `timeout 600 sh -c 'npm run typecheck && npm run lint && npm test'`. Le lint ne tolère aucun avertissement.
- `src/agoo.ts`, `src/transferQueue.ts`, `src/credentials.ts` et `src/usage.ts` n'importent rien de natif : ils se testent avec
  Node. **Garder ce principe** : la logique nouvelle va dans un module sans dépendance native, branché ailleurs.
- `AGENTS.md` : lire la doc d'Expo **v57** avant d'écrire du code qui touche à Expo.
- Le client de référence, public : [`saitis-net/agOO-python`](https://github.com/saitis-net/agOO-python) (`agoo/client.py`).
  S'en servir pour **comprendre l'API** ; ne pas en recopier le code.

## Hors périmètre (et pourquoi)

- **Décisions du propriétaire du dépôt** : SDK 58, épinglage de certificat, `FLAG_SECURE`, ne plus enregistrer le mot de passe,
  identifiants d'app, EAS et stores, Expo Router.
- **Demande le vrai serveur** : changer la requête de déplacement, créer ou renommer un dossier (le client de référence ne fait
  ni l'un ni l'autre), relever les en-têtes TUS, annuler un rappel (le client de référence le fait avec la requête que le lot 1
  interdit : à essayer d'abord à la main sur un fichier sans valeur).
- **Demande un téléphone** : la copie des morceaux d'envoi (audit, point 8), le service `dataSync` (point 9), la sauvegarde iCloud.
- **Reprendre un téléchargement coupé** : expo-file-system ne donne de quoi reprendre qu'après une pause, pas après une coupure.
- Du code natif (Kotlin, Swift), une nouvelle dépendance **de l'app** (le lot 2 n'ajoute que des outils de développement), une
  retouche visuelle.

## Lots

- [x] ✅ **Lot 1 — « Déplacer » ne peut plus abîmer un fichier** (audit, point 5, plus grave que prévu)
  - Le problème : vers son propre dossier, `moveFile` envoie **exactement** la requête `schedule_migrate` du client de référence,
    celle qui **retire le fichier du cache** pour ne garder que l'archive. Pour un fichier pas encore archivé, la suite est
    inconnue. Or le sélecteur s'ouvre justement sur ce dossier, bouton actif.
  - `AgooClient.moveFile` refuse, **avant toute requête**, une destination égale au chemin d'origine (barre initiale, racine et
    barres doubles comprises). Il refuse aussi, après un `stat`, une destination où un fichier du même nom existe : la requête
    porte `override=true`. Un message clair dans les deux cas ; même comportement dans `MockAgooClient`.
  - Le sélecteur : bouton désactivé dans le dossier du fichier, avec la raison écrite (« Le fichier est déjà dans ce dossier »).
    Ce dossier se déduit du chemin **du fichier**, pas de `initialPath`.
  - La requête elle-même ne change pas. Le commentaire de `moveFile` et « Limites connues » du README disent ce risque.
  - Tests : aucune requête envoyée vers le même dossier, sous toutes ses écritures ; nom déjà pris refusé ; autre dossier, la même
    requête qu'aujourd'hui.

- [x] ✅ **Lot 2 — Des tests d'écran**
  - Essayé le 07/12 hors du dépôt, ça marche : l'app entière s'affiche, passe en démo et ouvre le menu d'un fichier, en 6 s.
    En `devDependencies` : `jest@^29.7`, `jest-expo@~57.0.6`, `@testing-library/react-native@^14.1`, `test-renderer@~1.2.0` (la
    version pour React 19.2, **pas** 1.3), `@react-native/jest-preset@^0.86.3`, `@types/jest@^29`.
  - **Partir de la configuration de l'annexe**, qui a tourné telle quelle (Node 26). Ce qu'elle évite :
    - `babel-preset-expo` est rangé sous `node_modules/expo/node_modules` : il faut le désigner dans `jest.config.js`. **Pas de
      `babel.config.js`** : il changerait aussi la construction de l'app ;
    - `expo-font` non simulé échoue (`expo-asset` introuvable) ;
    - le preset est **`jest-expo/android`** : d'après le code, sur iOS, `ActionSheet` ne lance l'action choisie qu'à `onDismiss`, que
      les tests n'émettent sans doute pas ;
    - avec cette version de la bibliothèque, `render` et les gestes s'attendent (`await`).
  - Les tests vont dans `test-ecrans/`, avec leur `tsconfig.json` (`types: ["jest"]`), exclus du principal. `npm test` lance les
    deux familles, `npm run test:ecrans` celle-ci seule, `npm run typecheck` les couvre ; la CI n'a rien à changer.
  - Parcours : lien invalide et mauvais mot de passe ; mot de passe enregistré jamais affiché ; démo, navigation et retour ; menu
    d'un fichier et suppression ; session expirée ; verrouillage et déverrouillage ; déconnexion avec des envois en attente ; le
    bouton du lot 1.
  - **30 s au plus** en tout (horloge simulée pour les attentes de la démo).
  - Attendu, à noter sans corriger : `npm audit --omit=dev` passe de 3 à 11 vulnérabilités modérées (npm ne classe pas
    `@react-native/jest-preset` comme outil de développement). Rien de cela n'entre dans l'app.

- [x] ✅ **Lot 3 — La session se renouvelle seule** (audit, point 2)
  - Sur un 401 hors connexion : **une** reconnexion silencieuse avec le mot de passe en mémoire, puis la requête est rejouée
    **une** fois. Un second 401, ou un mot de passe refusé : session perdue, comme aujourd'hui.
  - **Une seule reconnexion à la fois** : les requêtes simultanées (liste, espace, morceau d'envoi) attendent la même. Une requête
    partie avec un jeton déjà remplacé est rejouée sans reconnexion.
  - Le réseau qui tombe **pendant** la reconnexion est une erreur réseau, pas une session perdue ; vrai aussi après un réveil (502),
    où tout échec renvoie aujourd'hui à l'écran de connexion.
  - Après `logout()`, une réponse en retard ne reconnecte jamais.
  - `App.tsx` : la session perdue d'un **ancien** client ne déconnecte pas le nouveau.
  - Tests : chaque règle ci-dessus, pour une requête, un envoi et un téléchargement ; le nombre exact d'appels à `/api/login` ; la
    file d'envois continue sans échec.

- [x] ✅ **Lot 4 — Une file d'envois qui ne perd rien**
  - **Écriture sûre** de `agoo-transfers.json` : un fichier voisin, puis un remplacement. Aujourd'hui, une app tuée pendant l'écriture
    laisse une liste illisible, et tous les envois en attente sont oubliés. À la lecture, la copie voisine sert de secours. La
    logique sort de `uploads.ts` dans un module testé avec Node, comme `credentials.ts`.
  - **Serveur qui ne se réveille pas** (502, 503, 504) : l'envoi repart de lui-même au retour dans l'app, comme après une coupure
    réseau ; aujourd'hui il faut le relancer à la main. Un message qui le dit.
  - **L'espace avant un envoi** compte aussi les envois déjà en file : leur taille est enregistrée (champ facultatif, les anciennes
    listes se lisent telles quelles). L'attente se voit (« Vérification de l'espace… ») et dure **10 s au plus** ; au-delà,
    l'espace est inconnu et rien n'est bloqué.
  - Tests : écriture interrompue à chaque étape, secours lu, ancienne liste ; reprise après 502 ; calcul avec une file ; délai
    dépassé.

- [x] ✅ **Lot 5 — Un téléchargement qui se suit et s'annule**
  - L'avancement (bandeau et notification Android) et un bouton « Annuler », par les options `onProgress` et `signal` de
    `File.createDownloadTask`. `totalBytes` vaut `-1` si le serveur ne donne pas la taille : prendre celle du fichier listé.
  - Annulé : aucune alerte, le fichier partiel est supprimé, un autre téléchargement peut partir aussitôt. La déconnexion et la
    session perdue annulent aussi.
  - **App verrouillée pendant le téléchargement** : la feuille de partage ne s'ouvre plus par-dessus l'écran verrouillé, elle attend
    le déverrouillage.
  - Tests : avancement, taille inconnue, annulation avant, pendant et après ; reconnexion (lot 3) ; verrouillage.

- [x] ✅ **Lot 6 — La synchronisation dit quand elle est finie**
  - Le client de référence lit `_sgbdb/finished.<identifiant>` (`api/raw/…`) : absent (404), le travail continue ; `Status: 0`, réussi ;
    un autre nombre, échec. `synchronize()` rend l'identifiant, une nouvelle méthode lit l'état.
  - Suivi **toutes les 30 s, app au premier plan, 30 min au plus** ; une nouvelle synchronisation remplace le suivi précédent ; la
    déconnexion l'arrête. **Le suivi ne réveille jamais le serveur** : un 502 l'arrête.
  - Fini : une confirmation, puis le dossier et l'espace relus. Échec : le dire, avec le code. Suivi abandonné : rien à l'écran. Le
    message de lancement ne promet plus que « le serveur te préviendra ».
  - Tests : les trois états et une réponse illisible ; l'horloge simulée (30 s, 30 min, arrière-plan) ; aucun réveil.

- [x] ✅ **Lot 7 — Un écran verrouillé vraiment fermé** (audit, point 3 ; sécurité, points 7 et 8)
  - « Se déconnecter » et « Utiliser un autre compte » depuis l'écran verrouillé demandent **toujours** confirmation, en disant ce
    qui sera perdu (nombre d'envois en attente).
  - **Seulement si le lot 2 est ✅** : les huit `Alert.alert` de `BrowserScreen.tsx` deviennent des feuilles de l'app (sur la base d'`ActionSheet`) : une alerte native
    reste visible par-dessus l'écran verrouillé, avec des noms de fichiers. Au verrouillage, une question ouverte se ferme et **vaut
    « Annuler »**, nettoyage compris (les fichiers choisis sont bien jetés).
  - Mêmes textes, mêmes choix qu'aujourd'hui. Deux feuilles ne s'ouvrent jamais en même temps (sur iOS, la seconde ne s'afficherait
    pas).
  - Tests d'écran : chaque question, ses deux réponses, et sa fermeture au verrouillage.

- [x] ✅ **Lot 8 — `BrowserScreen.tsx` découpé** (demande le lot 2 ✅)
  - Moins de 500 lignes : le dossier affiché, l'espace, les envois et les téléchargements sortent en hooks ou en modules. **Aucun
    changement visible** : les tests d'écran passent sans être modifiés.

- [x] ✅ **Lot 9 — Documentation, CI, bilan**
  - README (fonctions, architecture, limites, cases cochées) ; l'état des points dans les deux audits ; la CI de la fin ; le bilan.

## Contraintes propres à cette phase

- **Ne jamais contacter un vrai serveur agOO.** Les tests utilisent `agoo.example.com` et des comptes inventés.
- **Messages** : en français, tutoiement, **sans URL ni texte d'erreur système** (le lien personnel identifie l'espace).
- **Aucun test existant affaibli ou supprimé** pour passer. Chaque test d'un bug est d'abord vu échouer ; un test qui tournerait sans
  fin en cas de régression est à réécrire.
- Les données enregistrées par la version d'avant (identifiants, préférences, file d'envois) restent lisibles.

## Fini quand

- Chaque lot est ✅, ⚠️ (raison au journal) ou « pas commencé » (limite de 4 h).
- La CI du dernier push de code a tourné (verte, ou ⚠️ avec la raison).
- Le journal et le bilan sont remplis et poussés.
- La fin affiche `date`, la sortie de la barrière, `git status -sb` et `git log --oneline` des commits du goal.

Rien d'autre : pas de question, pas de reprise d'un lot ⚠️.

## À tester par toi après le goal

Avec l'APK de la CI (onglet **Actions › APK Android**, artefact du dernier build) :

- **En démo** : déplacer un fichier (bouton grisé dans son dossier), annuler un téléchargement, verrouiller l'app pendant une
  question ouverte, se déconnecter depuis l'écran verrouillé.
- **Avec un vrai compte, sur un fichier sans valeur** : synchroniser et attendre la confirmation ; envoyer plusieurs
  fichiers, couper le réseau, tuer l'app, la rouvrir ; laisser l'app ouverte plus de 2 h puis ouvrir un
  dossier (aucun retour à l'écran de connexion).

## Journal du goal

Début : lundi 07/12/2026, 18:25. Aucun nouveau lot (sauf le 9) après 22:25.

**Lot 1** (18:28 – 18:32) ✅
- 18 des 20 nouveaux tests vus échouer avant le correctif (les deux autres couvrent ce qui marchait déjà).
- Une destination occupée par un **dossier** du même nom est refusée comme un fichier ; une destination impossible à vérifier
  (erreur, réponse illisible) aussi. Dans le doute, rien ne bouge.
- Le test existant de la requête de déplacement répond maintenant 404 au `stat` qui la précède ; l'URL comparée est la même.
- Le message de la démo pour un nom déjà pris devient celui du vrai client (« Un élément du même nom… »).
- L'écran (bouton désactivé) et la démo sont testés au lot 2, qui apporte de quoi le faire.

**Lot 2** (18:31 – 18:41) ✅
- 40 tests d'écran, en 1,5 s (5,5 s sans cache) : connexion, explorateur, verrouillage, envois. Essayés contre des régressions
  introduites exprès (bouton réactivé, mot de passe pré-rempli, feuille laissée ouverte au verrouillage…) : chacune est vue.
- Écarts à l'annexe : `react-native-safe-area-context` est simulé une fois pour toutes (`setupFilesAfterEnv`) ; le trousseau, le
  disque et le serveur sont de vrais faux en mémoire, pour que les lots suivants s'en servent.
- Une requête vers une adresse non prévue fait échouer le test : aucun test ne peut joindre un vrai serveur.
- Les gestes passent par `userEvent` : `fireEvent.press` attend la fin de l'action lancée, que l'horloge simulée n'amène jamais.
- Lien invalide : le message « Lien invalide » du formulaire ne peut pas s'afficher (le bouton est désactivé avant). Noté, pas touché.
- `npm audit --omit=dev` : 11 vulnérabilités modérées, comme annoncé.
- CI attendue avant le push du lot 3 : verte (Jest tourne aussi sur Node 22).

**Lot 3** (18:42 – 18:54) ✅
- « Mot de passe refusé » = 401 ou 403 à la reconnexion. Toute autre erreur (réseau, 5xx, page d'un portail Wi-Fi) est passagère :
  elle s'affiche, la session reste, la requête suivante réessaie.
- Une opération en plusieurs requêtes (envoi, déplacement) s'arrête aussi à la déconnexion : sans cela, sa requête suivante partait
  sans jeton, recevait un 401 et se reconnectait.
- « Non connecté » compte maintenant comme une session perdue : une file dont la session est perdue par une **autre** requête
  attend la reconnexion au lieu d'échouer (variante du point 1 de l'audit, vue en relisant).
- Au 4ᵉ 502 de suite, le message est enfin « Le serveur reste indisponible… » : il existait, mais ne pouvait pas s'afficher.
- Les faux serveurs des tests refusent au-delà d'un nombre de requêtes : une régression qui boucle échoue au lieu de tourner sans fin.

**Lot 4** (18:54 – 19:02) ✅
- Nouveau module `src/queueStore.ts`. Le remplacement n'est pas d'un seul tenant sur iOS (expo-file-system supprime l'ancien
  fichier avant de déplacer le nouveau) : une copie complète est donc **plus récente** que la liste, elle est relue en premier et
  prend sa place avant toute nouvelle écriture. Sans cela, une app tuée deux fois de suite pouvait encore tout perdre (vu par un test).
- La file est maintenant enregistrée **avant** la suppression d'une copie locale : une app tuée entre les deux ne laisse plus un envoi
  sans fichier.
- Nouvelle cause d'échec, « serveur indisponible » (502, 503, 504), relancée seule ; 500 et 507 restent des échecs ordinaires.
- La place compte ce qui partira tout seul : en attente, reste de l'envoi en cours, échecs passagers. Pas les conflits ni les erreurs.
- Ajouté en relisant : après une **déconnexion**, plus rien n'entre dans la file (un fichier choisi juste avant partait après coup).
  Après une **session perdue**, le fichier choisi attend la reconnexion.

**Lot 5** (19:02 – 19:10) ✅
- Lu dans le code natif d'expo-file-system (Android) : un téléchargement annulé **ne répond parfois jamais**. L'annulation prend donc
  effet tout de suite dans l'app, sans attendre le transfert, et chaque téléchargement a son propre dossier : un transfert qui traîne
  ne peut pas toucher au fichier du suivant.
- La feuille de partage attend aussi quand l'app est **masquée** (arrière-plan, verrouillage activé) : le verrouillage ne se décide
  qu'au retour, la feuille se serait ouverte avant.
- Nouveaux modules : `src/download.ts` (la logique, testée avec Node) et `src/downloads.ts` (le branchement).
- La démo simule un téléchargement de 3 s, pour pouvoir l'annuler.

**Lot 6** (19:10 – 19:13) ✅
- Une réponse illisible vaut « pas encore finie » : le fichier de résultat peut être en cours d'écriture. Le client de référence y voit
  un échec (code 255) ; ici, mieux vaut se taire que d'annoncer un faux échec.
- Les lectures du suivi ne réveillent pas le serveur **et** ne renouvellent pas la session : se reconnecter pourrait le réveiller. Si
  le jeton expire, le suivi réessaie 30 s plus tard, la prochaine action de l'utilisateur l'ayant renouvelé.
- Après un retour dans l'app, la lecture suivante part aussitôt si 30 s sont passées.
- En cas d'échec aussi, le dossier et l'espace sont relus (une partie du travail a pu être faite).

**Lot 7** (19:14 – 19:21) ✅
- Neuf questions et messages, et non huit : l'échec d'une synchronisation (lot 6) en a ajouté un.
- Nouveau module `src/sheets.ts` (testé avec Node) : il décide quelle feuille est à l'écran. Une seule à la fois, fermeture comprise ;
  une question attend que le menu ouvert se ferme.
- Une question qui **arrive** pendant le verrouillage (une erreur, par exemple) n'est pas refusée : elle est posée au déverrouillage.
- Écran disparu (session perdue) : la question ouverte est refusée aussi, et les fichiers choisis jetés.
- « Utiliser un autre compte » n'efface les envois qu'à la connexion d'un **autre** compte : le message le dit ainsi.
- Non testé ici : la fin de l'animation sur iOS (`onDismiss`), que Jest ne joue pas. Même mécanisme qu'avant pour les menus.

**Lot 8** (19:21 – 19:26) ✅
- De 1 010 à 493 lignes (973 au départ, plus ce que les lots 4 à 7 y avaient ajouté). Le reste est dans `src/browser/`.
- Les tests d'écran passent sans avoir été touchés. La relecture a comparé l'ancien écran au nouveau : un seul écart, sans effet visible,
  corrigé.

**Lot 9** (19:26 – 19:33) ✅
- README et audits accordés avec le code, affirmation par affirmation. Les bundles iOS et Android se construisent (`expo export`).
- La CI du dernier push de code (`831ef20`, lot 8) est verte, APK construit. Celles des lots 5 et 7 ont été annulées par le push suivant, les autres sont vertes.

## Bilan

### Fait

Les neuf lots, en une heure environ. De 134 tests à **393** : 272 avec Node, 121 sur les écrans.

| Lot | Commit | Ce qui change pour l'utilisateur |
| --- | --- | --- |
| 1 | `d735100` | « Déplacer » refuse le dossier du fichier et un nom déjà pris |
| 2 | `ff6a914` | (tests d'écran) |
| 3 | `e018aa3` | Plus de retour à l'écran de connexion quand le jeton expire |
| 4 | `db2d2eb` | La file d'envois survit à une app tuée ; un serveur endormi ne l'arrête plus |
| 5 | `13aa11c` | Un téléchargement se suit et s'annule |
| 6 | `a2fc771` | La fin d'une synchronisation est annoncée |
| 7 | `c3da956` | Plus rien ne dépasse de l'écran verrouillé, qui demande confirmation |
| 8 | `831ef20` | (`BrowserScreen.tsx` : 493 lignes) |

**CI** : La CI du dernier push de code (`831ef20`, lot 8) est verte, APK construit. Celles des lots 5 et 7 ont été annulées par le push suivant, les autres sont vertes.

### Reste

Rien des lots. Tout ce qui précède est vérifié par des tests, **rien ne l'est encore sur un téléphone ni sur le vrai serveur** : voir
« À tester par toi », plus haut, et les deux essais ajoutés ci-dessous.

- **iPhone** : fermer un menu, en ouvrir un autre, puis « Supprimer » et répondre à la question. Depuis le lot 7, toutes les feuilles
  attendent le signal de fin de fermeture d'iOS (`onDismiss`) : s'il ne venait pas, plus aucune ne s'ouvrirait. Avant, seule l'action
  choisie aurait été perdue.
- **Vrai serveur** : la fin d'une synchronisation. Le fichier `_sgbdb/finished.<identifiant>` vient du client de référence et n'a jamais
  été observé.

### Choix faits seul

Le détail est au journal. Les plus discutables :

- une réponse illisible sur la fin d'une synchronisation vaut « pas encore finie », alors que le client de référence y voit un échec ;
- le suivi d'une synchronisation ne renouvelle pas la session, pour ne jamais risquer de réveiller le serveur ;
- une question qui arrive pendant le verrouillage attend le déverrouillage, au lieu d'être refusée ;
- après une session perdue, un fichier choisi juste avant reste en file ; après une déconnexion, il est jeté.

### Questions

Aucune qui bloque.

### Remarques pour la phase suivante

- **Reprise d'un envoi** (code d'avant cette phase, vu en relisant) : après une coupure, l'app devait essayer 5 fois. Mais si le réseau
  est encore coupé quand elle demande au serveur où il en est (`HEAD`), l'envoi échoue dès le premier essai. Rien n'est perdu (il repart
  au retour dans l'app), mais une coupure de quelques secondes suffit. Correction courte, dans `uploadFile()`.
- `src/agoo.ts` (1 071 lignes) est maintenant le plus gros fichier.
- Le message « Lien invalide » du formulaire de connexion ne peut pas s'afficher.
- Suivi d'une synchronisation : une lecture de plus de 30 s suivie d'un aller-retour hors de l'app en lance une seconde. Sans effet.

### État des lieux du dépôt

- `master`, une seule branche, poussée. Aucune dépendance **de l'app** ajoutée ; six outils de développement (Jest et sa suite).
- `npm audit --omit=dev` : 11 vulnérabilités modérées, contre 3 avant, comme annoncé au lot 2. Rien de cela n'entre dans l'app.
- Audits du 07/12 : il reste la copie des morceaux d'envoi, le service `dataSync` et la sauvegarde iCloud, plus les décisions du
  propriétaire du dépôt. Aucune n'a été prise ici.

## Annexe : la configuration de test du lot 2

Essayée le 07/12/2026 hors du dépôt. À mettre en forme (le lint ne tolère rien), pas à réinventer.

`jest.config.js` :

```js
// babel-preset-expo est rangé sous node_modules/expo : on le désigne ici
// plutôt que par un babel.config.js, qui changerait aussi la construction
// de l'app (Metro).
const preset = require('jest-expo/android/jest-preset');
const babelExpo = require.resolve('babel-preset-expo', { paths: [require.resolve('expo/package.json')] });
const transform = Object.fromEntries(
  Object.entries(preset.transform).map(([k, v]) =>
    Array.isArray(v) && v[0] === 'babel-jest' ? [k, ['babel-jest', { ...v[1], presets: [babelExpo] }]] : [k, v]
  )
);
module.exports = { ...preset, transform, testMatch: ['<rootDir>/test-ecrans/**/*.test.tsx'], setupFiles: [...preset.setupFiles, '<rootDir>/test-ecrans/preparation.ts'] };
```

`test-ecrans/preparation.ts` :

```ts
// Modules natifs remplacés par des faux.
jest.mock('expo-font', () => ({ useFonts: () => [true, null] }));
jest.mock('expo-system-ui', () => ({ setBackgroundColorAsync: async () => {} }));
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
  canUseBiometricAuthentication: () => false,
}));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn(async () => ({ canceled: true })) }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: async () => false, shareAsync: async () => {} }));
jest.mock('@react-native-vector-icons/ionicons', () => ({ Ionicons: () => null }));
jest.mock('@expo-google-fonts/ibm-plex-sans', () => new Proxy({}, { get: () => 1 }));
jest.mock('expo-file-system', () => {
  class Entry { uri: string; exists = false; size = 0; constructor(...p: any[]) { this.uri = p.map((x) => x?.uri ?? x).join('/'); }
    get parentDirectory() { return { uri: this.uri.replace(/\/[^/]*$/, '') }; }
    create() {} delete() {} write() {} textSync() { return '{}'; } list() { return []; } }
  return { File: Entry, Directory: Entry, FileMode: {}, UploadType: {}, Paths: { cache: new Entry('file:///cache'), document: new Entry('file:///docs') } };
});
```

En tête de chaque test qui affiche un écran :

```ts
jest.mock('react-native-safe-area-context', () => {
  const actual = jest.requireActual('react-native-safe-area-context/jest/mock');
  return { __esModule: true, ...(actual.default ?? actual) };
});
```
