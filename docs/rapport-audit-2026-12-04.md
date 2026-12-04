# Rapport — corrections de l'audit du 2026-12-04

> [!NOTE]
> Ce rapport décrit l'état du dépôt au commit `886e6e4`. Sont venus ensuite, hors de cet audit : la refonte de l'interface, le mode sombre, l'envoi par morceaux avec reprise, la notification Android et la file d'envois enregistrée (58 tests aujourd'hui, contre 31 ici). L'état à jour est dans le [README](../README.md).

Branche : `claude/confident-darwin-nkzq7w` (partie de `master` @ `d875aff`), fusionnée dans `master` puis supprimée. Pas de PR.

| Commit | Contenu |
| --- | --- |
| `a4d7346` | Client API testable et corrections du client et de l'interface (points 1 à 11, 13 à 15) |
| `09d947b` | Permissions Android et message Face ID (point 12) |
| `d8de559` | Mise à jour des dépendances dans le SDK 57 (point 16) |
| `79b5d17` | README (points 11 et 17) |
| `509feb2` + suivant | Ce rapport (point 18) |

## Bilan

**17 points faits (dont ce rapport), 1 point bloqué : le 17, après deux essais.** Raison : le proxy de l'environnement refuse `dl.google.com` (SDK Android), et le conteneur Linux ne permet pas de compiler pour iOS. La vérification TypeScript, la construction des bundles iOS/Android et la mise à jour du README, qui font aussi partie du point 17, sont faites. Aucun point sauté. Deux essais au plus par point (colonne « Essais »).

« Vérifié par » distingue ce qui est prouvé par un test automatisé de ce qui ne l'est que par la vérification TypeScript et la construction des bundles. Aucun point n'a pu être essayé sur un appareil : c'est la liste « À tester sur un téléphone ».

Vérifications passées dans ce conteneur :

- `npm run typecheck` : OK (app + tests).
- `npm run test:client` : 31 tests, 31 réussis.
- `npx expo export --platform ios --platform android` : bundles iOS (634 modules) et Android (636 modules) construits.
- `npx expo prebuild` (dans une copie de travail) : projets natifs générés ; permissions Android et `Info.plist` contrôlés.

## Statut par point

| # | Point | Statut | Essais | Ce qui a été fait | Vérifié par |
| --- | --- | --- | --- | --- | --- |
| 1 | Script de test du client API | Fait | 2 — essai 1 : le fichier de test ne passait pas la vérification TypeScript (TypeScript 6 n'inclut plus `@types/node` automatiquement) ; essai 2 : `test/tsconfig.json` dédié + `@types/node` → OK | `test/agoo.test.ts`, lancé par `npm run test:client` (`node:test`, aucune dépendance ajoutée hormis `@types/node` en dev). Pour être chargé par Node, `src/agoo.ts` n'importe plus rien à l'exécution : les fichiers locaux passent par l'interface `FileTransfer` (`src/files.ts` pour expo-file-system, un faux dans les tests). | 31/31 |
| 2 | Envois de plus de 60 s non coupés | Fait | 1 | Le contenu est envoyé par un transfert natif (`File.upload`, `BINARY_CONTENT`, `PATCH`) au lieu de `fetch`. Il n'est donc plus soumis au délai global de 60 s, et le fichier n'est plus chargé en mémoire. Le délai de 60 s reste pour les requêtes d'API courtes. | Test : envoi 4× plus long que le délai → OK |
| 3 | Reconnexion ratée au réveil → écran de connexion, identifiants conservés | Fait | 1 | Si la reconnexion échoue après le réveil, la session est déclarée perdue : retour à l'écran de connexion, champs pré-remplis, message explicatif. Rien n'est effacé du SecureStore. Avant, l'app restait sur l'explorateur sans jeton (« Non connecté »). | Test dédié |
| 4 | Taille déclarée = taille réelle | Fait | 1 | `Upload-Length` = taille du fichier local (`File.size`), et non plus celle du sélecteur. Le paramètre `size` est retiré de `uploadFile`. | Test |
| 5 | Erreurs de téléchargement gérées comme les autres | Fait | 1 | Le téléchargement passe par la même boucle que les autres requêtes : 401 → session expirée, 502 → réveil, reconnexion, nouvel essai. Le code HTTP est lu dans le message d'erreur d'expo-file-system (format contrôlé dans le code natif 57.0.7, iOS et Android). | Tests 401 / 502 / réseau + formats de message |
| 6 | Confirmation de suppression | Fait | 1 | Alerte « Supprimer le fichier ? » avec Annuler / Supprimer. | Vérification TypeScript + bundles ; non essayé sur appareil |
| 7 | Échec d'enregistrement des identifiants affiché | Fait | 1 | `onConnected` est maintenant attendu : en cas d'échec (empreinte annulée...), l'écran de connexion reste ouvert et affiche l'erreur. `saveConfig` ne laisse plus un état à moitié enregistré. | Vérification TypeScript + bundles ; non essayé sur appareil |
| 8 | La liste n'affiche que le dossier en cours | Fait | 1 | La liste est vidée au changement de dossier. Une réponse arrivée pour un autre dossier, ou dépassée par un chargement plus récent, est ignorée. Même garde dans le sélecteur de dossier. | Vérification TypeScript + bundles ; non essayé sur appareil |
| 9 | Indicateur pendant le remplacement | Fait | 1 | Bandeau « Envoi de « … »… » pendant l'envoi et le remplacement ; bouton Envoyer désactivé. | Vérification TypeScript + bundles ; non essayé sur appareil |
| 10 | Encoche / barre d'accueil, retour Android | Fait | 2 — essai 1 : `npx expo install` refusé (`api.expo.dev` bloqué) ; essai 2 : `EXPO_OFFLINE=1 npx expo install` (versions du SDK 57) → OK | `react-native-safe-area-context` ~5.7.0 (version prévue par le SDK 57). Marges calculées dans les en-têtes, en bas de liste et dans la modale (qui a son propre `SafeAreaProvider`). Le bouton retour Android remonte d'un dossier (quitte à la racine) ; dans le sélecteur, il remonte puis ferme. | Vérification TypeScript + bundles ; non essayé sur appareil |
| 11 | « Déplacer » inchangé, limite documentée | Fait | 1 | Requête inchangée. Limite décrite dans `moveFile()` et dans le README : l'action envoyée est une copie, donc la source peut rester ; `rename=true` peut créer une copie renommée ; fichiers seulement ; à valider sur un vrai serveur. | Test : requête identique |
| 12 | Permissions Android, Face ID en français | Fait | 1 | `android.blockedPermissions` : READ/WRITE_EXTERNAL_STORAGE, SYSTEM_ALERT_WINDOW, VIBRATE. Restent INTERNET et la biométrie. `faceIDPermission` traduit. | `expo prebuild` : manifeste et `Info.plist` contrôlés |
| 13 | Nom de fichier serveur ne peut écrire hors du cache | Fait | 1 | `safeLocalFileName` supprime séparateurs, `..`, point initial, `% ? #`, caractères de contrôle et noms trop longs. Destination dans `cache/agoo-downloads/`, dossier parent vérifié avant écriture. | 14 tests (noms malveillants, ordinaires, trop longs) |
| 14 | Fichiers temporaires nettoyés | Fait | 1 | Envoi : la copie du sélecteur est supprimée après envoi, échec ou abandon (cache `DocumentPicker` vidé au démarrage). Téléchargements : `agoo-downloads` vidé avant chaque téléchargement, à la déconnexion et au démarrage (voir remarque 3). | Vérification TypeScript + bundles ; code natif d'expo-document-picker lu pour le dossier `DocumentPicker` ; non essayé sur appareil |
| 15 | `stat()` rattrape les erreurs JSON | Fait | 1 | Le JSON est lu hors du `try` réseau mais attendu : une réponse illisible devient une `AgooError` claire. Même traitement pour la liste et l'usage. | Test |
| 16 | Dépendances à jour sans changer de SDK | Fait | 1 | expo 57.0.20 → 57.0.34, modules alignés par `expo install --fix`, `npm update`, `npm audit fix` sans `--force`. Vulnérabilités : 17 (2 critiques, 7 hautes) → 3 modérées. | `npm outdated` : il ne reste que des versions du SDK 58 ou des majeures |
| 17 | TypeScript, construction iOS/Android, README | **Bloqué** (compilation native) — TypeScript, bundles et README faits | 2 (natif) — essai 1 : pas de SDK Android ; essai 2 : téléchargement du SDK et du dépôt Maven de Google refusé par le proxy (403 sur `dl.google.com`) → bloqué | TypeScript OK. Bundles iOS et Android OK (`expo export`). Projets natifs générés (`expo prebuild`). README à jour. **Compilation native bloquée** : le proxy refuse `dl.google.com` (403), qui héberge le SDK Android et le dépôt Maven de Google (plugin Gradle Android) ; aucun SDK n'est préinstallé. La compilation iOS exige macOS/Xcode (conteneur Linux). | typecheck, `expo export`, `expo prebuild` |
| 18 | Rapport | Fait | 1 | Ce document. | — |

Corrections apportées en plus, au passage : le conflit d'envoi est détecté par un code typé (409) au lieu du texte « existe déjà », et une erreur de session expirée n'ouvre plus d'alerte en double par-dessus l'écran de connexion.

## Bloqué ou non vérifié ici

- **Compilation native (point 17), bloquée après 2 essais.** Java et Gradle sont présents, mais pas le SDK Android. Le proxy de l'environnement refuse `dl.google.com` (403), qui héberge le SDK et le dépôt Maven de Google nécessaire à Gradle. Pas de macOS pour iOS. Pour lever le blocage : autoriser `dl.google.com` dans le réseau de l'environnement (Android), ou lancer `npx expo run:android` / `npx expo run:ios` sur une machine équipée, ou un build EAS.
- **Documentation Expo en ligne.** `AGENTS.md` demande de lire `docs.expo.dev/versions/v57.0.0/`, mais le site est refusé par le réseau de l'environnement. J'ai utilisé à la place les types, le README et le code natif des paquets installés (versions exactes du SDK 57).
- **`expo-doctor`** n'a pas été lancé (refusé dans cette session).
- **3 vulnérabilités modérées** restent (`minimatch` via `@expo/fingerprint`, outil de build). La seule correction proposée rétrograde expo en 52 (`--force`), donc elle n'a pas été appliquée.

## À tester sur un téléphone (iOS et Android)

1. **Gros envoi** (plusieurs centaines de Mo, plus de 60 s) : il va au bout et la taille côté serveur est identique à celle du fichier local.
2. **Envoi d'une photo PNG/JPEG** : pas de retour de l'erreur 415. Le `Content-Type` est maintenant fixé par l'en-tête du transfert natif.
3. **Serveur en veille** : ouvrir l'app, lister, télécharger. L'instance doit être réveillée puis l'opération réussir.
4. **Reconnexion ratée au réveil** : par exemple, changer le mot de passe côté serveur pendant que l'instance dort. Attendu : retour à l'écran de connexion, champs pré-remplis, message, et identifiants toujours là au redémarrage de l'app.
5. **Session expirée pendant un téléchargement** : retour à l'écran de connexion, sans alerte en double.
6. **Suppression** : la confirmation s'affiche et « Annuler » ne supprime rien.
7. **Biométrie** : sur Android, annuler l'empreinte à l'enregistrement doit afficher le message et laisser l'écran de connexion ouvert. Sur iOS, le texte de la demande Face ID doit être en français.
8. **Navigation rapide sur réseau lent** : jamais le contenu d'un autre dossier sous le titre courant.
9. **Remplacement d'un fichier** : le bandeau d'envoi est visible pendant toute l'opération.
10. **Encoche et barre d'accueil** (iPhone à Dynamic Island, Android 15+ bord à bord), y compris dans le sélecteur de dossier.
11. **Bouton retour Android** : remonte d'un dossier ; à la racine, quitte l'app ; dans le sélecteur, remonte puis ferme.
12. **Partage** vers une autre app (Drive, Mail...) : le fichier est bien reçu. Il n'est supprimé qu'au téléchargement suivant, à la déconnexion ou au démarrage.
13. **Déplacer**, sur un vrai serveur : le fichier source reste-t-il en place ? Que se passe-t-il si le nom existe déjà à destination ?
14. **Permissions** du build Android de production : seules Internet et la biométrie doivent apparaître (Paramètres > Applications > agOO).
15. **Mode démo** : envoi, téléchargement et partage fonctionnent toujours.

## Remarques

1. Le transfert natif n'a plus de délai global, mais les délais d'**inactivité** du système restent : 60 s sans données échangées, sur iOS (URLSession) comme sur Android (OkHttp). Une connexion figée finit donc toujours par échouer.
2. Sur iOS, `File.upload` utilise par défaut une session « background » : l'envoi peut se poursuivre si l'app passe en arrière-plan. En revanche, le résultat est perdu si l'app est tuée pendant l'envoi.
3. Les téléchargements ne sont pas supprimés dès la fermeture de la feuille de partage : sur Android, l'app qui reçoit le fichier peut le lire plus tard. Ils sont supprimés au téléchargement suivant, à la déconnexion et au démarrage.
4. `expo prebuild` affiche un avertissement qui existait déjà : `userInterfaceStyle` demande `expo-system-ui` sur Android. Hors du périmètre de l'audit, non traité.
5. Les tests demandent Node 22.18 ou plus récent (suppression des types TypeScript intégrée à Node). C'est indiqué dans le README.
