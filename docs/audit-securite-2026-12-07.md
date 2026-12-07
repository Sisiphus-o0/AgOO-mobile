# Audit de sécurité — 2026-12-07

> [!NOTE]
> La branche `securite` a été fusionnée dans `master`, avec les branches `stockage` et `suite` qui la prolongent (130 tests après la fusion, contre 100 ici). L'état à jour est dans le [README](../README.md).
>
> Depuis, la [phase 1 « Fiabilité »](phases/phase-1-fiabilite.md) a corrigé les points 7 et 8 de « Reste à faire ».

Branche `securite`, partie de `master` @ `e2d9360`. Première passe sur le client API, le stockage des identifiants, les fichiers locaux, la configuration native et les écrans. Ce rapport liste ce qui a été corrigé, ce qui a été vérifié sans problème, et ce qui reste à faire, en particulier les points qui demandent une décision du propriétaire du dépôt.

Vérifications passées sur la branche :

- `npm run typecheck` : OK (app et tests).
- `npm test` : 100 tests, 100 réussis (68 avant cette branche : 32 nouveaux tests, tous de sécurité).
- `npx expo export --platform ios --platform android` : bundles construits.
- `npx expo prebuild --platform android` (copie de travail) : manifeste contrôlé (`allowBackup="false"`, pas de trafic en clair hors debug).
- Pas de compilation native ni d'essai sur un téléphone : voir « À tester sur un téléphone ».

## Corrigé

| # | Problème | Gravité | Correction | Vérifié par |
| --- | --- | --- | --- | --- |
| 1 | **Mot de passe enregistré lisible et détournable.** Après une session expirée, l'écran de connexion pré-remplissait le mot de passe : le bouton « œil » l'affichait en clair. En changeant le lien vers un autre serveur puis en appuyant sur « Se connecter », on le lui envoyait. Il suffisait de tenir le téléphone quelques secondes, sans empreinte si le verrouillage était désactivé. | Haute | Le champ reste vide (« Mot de passe enregistré »). Laissé vide, le mot de passe enregistré n'est utilisé que pour le même serveur, le même espace et le même identifiant (`savedPasswordFor`, `src/loginForm.ts`). | `test/loginForm.test.ts` |
| 2 | **Redirections.** Une redirection vers un autre serveur, ou vers `http`, était suivie avec le mot de passe (307/308 renvoient le corps) et le jeton `X-Auth` (OkHttp ne retire que `Authorization`). | Moyenne | Requêtes d'API envoyées avec `redirect: 'manual'`, pris en charge par `expo/fetch`, le `fetch` global du SDK 57 (code natif lu, iOS et Android). Le client suit lui-même les redirections, et seulement vers la même origine. Une réponse venue d'une autre origine est refusée. Le réveil du serveur, qui ne porte aucun secret, suit les redirections comme avant. | 9 tests (autre serveur, `http`, même serveur, 303/307, boucle) |
| 3 | **Messages d'erreur.** Ils contenaient l'URL complète, donc le lien personnel, et le texte brut des erreurs système (chemins de l'app, détails en anglais). Ces messages étaient affichés, et enregistrés dans `agoo-transfers.json` pour les envois en échec. | Basse | Messages rédigés pour l'utilisateur, sans URL ; le code HTTP reste affiché. Pour un mauvais mot de passe : « Identifiant ou mot de passe incorrect ». Les écrans n'affichent plus que les messages des `AgooError` (`userMessage`), sinon un message générique ; l'erreur d'origine reste dans `cause`. | 7 tests |
| 4 | **Sauvegarde Android.** `allowBackup` valait `true` : les fichiers en attente d'envoi (copies des fichiers de l'utilisateur), la file d'envois et les préférences partaient dans la sauvegarde Google. | Moyenne | `android.allowBackup: false`. Les identifiants en étaient déjà exclus par expo-secure-store. | Manifeste généré par `expo prebuild` |
| 5 | **Trousseau iOS.** Les identifiants étaient en `WHEN_UNLOCKED` (défaut de SecureStore), donc inclus dans une sauvegarde chiffrée et restaurables sur un autre appareil. | Basse | `WHEN_UNLOCKED_THIS_DEVICE_ONLY`. Les entrées existantes restent lisibles (l'accessibilité ne fait pas partie de la recherche, code natif lu) et sont réécrites à la prochaine connexion. | Vérification TypeScript ; à essayer sur iPhone |
| 6 | **Notification sur l'écran verrouillé.** « Envoi de rapport.pdf » s'affichait même quand l'utilisateur avait activé le verrouillage de l'app. Si le réglage du système montre tout le contenu des notifications, elle apparaît sur l'écran verrouillé du téléphone. | Basse | Quand le verrouillage de l'app est activé, la notification devient « Envoi en cours » / « Téléchargement en cours ». C'est la même règle que le masquage dans le sélecteur d'apps. | Vérification TypeScript ; à essayer sur Android |
| 7 | **Chemins `..`.** `encodeURIComponent` laisse `..` tel quel, et l'analyseur d'URL le résout, même écrit `%2E%2E`. Un chemin forgé sortait de l'espace de l'utilisateur, sur le même serveur. | Basse | Segments `.` et `..` refusés avant toute requête. Aucun vrai fichier ne porte ces noms. | 6 tests |
| 8 | **Réponse de connexion non vérifiée.** N'importe quel texte non vide était pris pour un jeton, par exemple la page HTML d'un portail Wi-Fi ou d'un intermédiaire. | Basse | Le jeton doit être un `token68` (RFC 7235 : lettres, chiffres, `-._~+/`, puis `=` éventuels), ce qui couvre les JWT de File Browser, et faire au plus 8 Ko. | 2 tests |

Corrigé au passage (bug, pas une faille) : `expo/fetch` rejette un délai dépassé avec une `FetchError`, pas une `AbortError`. L'app affichait donc « connexion impossible » au lieu de « délai d'attente dépassé ». Le délai est maintenant reconnu au signal d'annulation (test dédié).

## Vérifié, sans problème

- **HTTPS imposé** par le formulaire et par le client (`AgooClient` refuse un lien `http`).
- **Trafic en clair bloqué** en production : `usesCleartextTraffic` n'apparaît que dans les manifestes `debug` générés par Expo, pas dans le manifeste principal (Android bloque alors le clair, cible ≥ 28). Sur iOS, ATS est actif.
- **Composants Android** : le service de transfert n'est pas exporté, l'intention de la notification est immuable, aucun schéma d'URL (lien profond) n'est déclaré.
- **Journaux** : aucun `console.*` dans le code de l'app.
- **Noms de fichiers reçus du serveur** assainis (audit du 2026-12-04, toujours en place).
- **Identifiants hors de la sauvegarde Android** : règles de sauvegarde ajoutées par expo-secure-store.
- **Dépendances** : `npm audit --omit=dev` donne 3 vulnérabilités modérées, toutes dans `minimatch` via `@expo/fingerprint` (outil de build, absent de l'app). La seule correction proposée rétrograde expo en 52 ; elle n'est pas appliquée.

## Reste à faire

### Décisions du propriétaire

1. **Épinglage de certificat.** Il protège contre un certificat frauduleux émis pour le serveur. Il peut être fait sans dépendance : `network_security_config.xml` (Android) et `NSPinnedDomains` (iOS), ajoutés par un config plugin. Le risque : un épinglage mal choisi bloque l'app au prochain changement de certificat, jusqu'à une mise à jour. Recommandation : épingler les clés des autorités de certification plutôt que celle du serveur (les racines ISRG X1 et X2 si `agoo.saitis.net` est chez Let's Encrypt), avec une clé de secours. Avant de le faire, il faut savoir quelle autorité émet le certificat, et si d'autres serveurs agOO existent (les liens personnels peuvent pointer ailleurs que `agoo.saitis.net`).
2. **Captures d'écran (`FLAG_SECURE`).** Le masquage dans le sélecteur d'apps n'est garanti sur Android qu'avec `FLAG_SECURE`, qui bloque aussi les captures d'écran. Possible avec `expo-screen-capture` (nouvelle dépendance), seulement quand le verrouillage est activé. L'inconvénient : l'utilisateur ne peut plus faire de capture volontaire.
3. **Mot de passe enregistré.** Il sert à la reconnexion automatique : réveil de l'instance, expiration du jeton. File Browser n'a pas de jeton de rafraîchissement : `/api/renew` ne prolonge qu'un jeton encore valide. Trois options :
   - le garder, comme aujourd'hui : Keystore/Keychain, biométrie proposée par défaut ;
   - ne plus l'enregistrer : saisie à chaque expiration ;
   - exiger la biométrie pour l'enregistrer.

   Une vraie solution demande un changement côté serveur (jeton de rafraîchissement révocable).

### Limites techniques

4. **Redirections des transferts natifs.** Les envois par morceaux et les téléchargements passent par expo-file-system, qui suit les redirections sans option pour l'empêcher. Le jeton `X-Auth` peut donc suivre une redirection vers un autre serveur, mais pas le mot de passe, qui ne passe que par `fetch`. Il faudrait une option en amont (expo-file-system) ou un module natif.
5. **Sauvegarde iCloud (iOS).** Les fichiers en attente d'envoi et la file sont dans `Documents`, inclus dans la sauvegarde iCloud. expo-file-system n'expose pas `NSURLIsExcludedFromBackupKey`. Il faudrait un peu de code natif, ou ranger ces fichiers dans un dossier exclu.
6. **Jeton non révoqué à la déconnexion.** File Browser utilise des JWT sans révocation : un jeton reste valable jusqu'à son expiration (2 h par défaut côté serveur). C'est une limite du serveur.
7. **« Utiliser un autre compte » sur l'écran verrouillé au démarrage.** Ce bouton efface les identifiants sans empreinte, et une connexion à un autre compte abandonne les envois en attente. Il n'y a pas de fuite de données, mais un tiers peut provoquer cette perte. On pourrait ajouter une confirmation. **Corrigé** (phase 1, lot 7) : la confirmation est toujours demandée, avec le nombre d'envois perdus.
8. **Alerte native au-dessus de l'écran verrouillé** (déjà dans le README) : une confirmation ouverte au moment du verrouillage reste visible. **Corrigé** (phase 1, lot 7) : plus d'alerte native ; les questions se ferment au verrouillage.

## À tester sur un téléphone

1. **Connexion normale** sur le vrai serveur : la connexion, la liste, l'envoi et le téléchargement marchent toujours avec `redirect: 'manual'`. Si le serveur redirige une requête d'API vers une autre adresse, le message « Le serveur a renvoyé vers une autre adresse » l'indique.
2. **Serveur en veille** : le réveil puis la reconnexion marchent toujours.
3. **Session expirée** : sur l'écran de connexion, le champ mot de passe est vide (« Mot de passe enregistré »). « Se connecter » réussit sans retaper le mot de passe. Si on change le lien ou l'identifiant, le mot de passe est demandé.
4. **Mauvais mot de passe** : « Identifiant ou mot de passe incorrect ».
5. **Mode avion** pendant une action : « Connexion au serveur impossible… », sans URL.
6. **Android, verrouillage activé** : la notification d'envoi affiche « Envoi en cours » sans le nom du fichier. Verrouillage désactivé : le nom revient.
7. **Android** : Paramètres › Système › Sauvegarde, l'app n'apparaît pas dans les données sauvegardées.
8. **iOS, mise à jour depuis la version précédente** : les identifiants enregistrés sont toujours lus (avec et sans Face ID).
