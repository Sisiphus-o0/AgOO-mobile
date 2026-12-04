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
> L'application fonctionne, mais elle demande encore du travail pour être réellement utilisable au quotidien et publiable sur les stores, son code doit être optimisé, et surtout elle doit être **sécurisée**. Voir [État du projet](#état-du-projet).

---

## Fonctionnalités

- **Connexion simple** — un seul champ pour le lien personnel reçu (`https://agoo.saitis.net/<identifiant>`), plus identifiant et mot de passe.
- **Déverrouillage biométrique** — identifiants chiffrés dans le trousseau de l'appareil (SecureStore), protégeables par empreinte / visage.
- **Navigation** dans l'arborescence, tri dossiers d'abord, tirer pour rafraîchir, bouton retour Android pour remonter d'un dossier.
- **Envoi** de fichiers (protocole TUS), avec proposition de remplacement si le fichier existe déjà. Le contenu est envoyé nativement depuis le fichier : pas de limite de durée, pas de copie en mémoire.
- **Téléchargement** puis partage via la feuille de partage native.
- **Rappel depuis l'archive** des fichiers hors ligne (bande).
- **Synchronisation** à la demande (archivage des envois / récupération des rappels).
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
| `npm run test:client` | Tests du client API (`node:test`, sans serveur ni téléphone) |

Pour vérifier que l'app se construit (bundles JavaScript iOS et Android) sans téléphone ni émulateur :

```bash
npx expo export --platform ios --platform android --output-dir /tmp/agoo-export
```

Cette commande ne compile pas le code natif. La compilation complète demande le SDK Android (`npx expo run:android`) ou macOS avec Xcode (`npx expo run:ios`), ou un build EAS.

> Pas de compte agOO ? Appuie sur **« Voir une démo (sans serveur) »** sur l'écran de connexion.

## Architecture

```
App.tsx                      Machine à états : checking → locked/connecting → settings → browser
src/
├── agoo.ts                  Client REST agOO (AgooClient) + interface AgooApi (sans dépendance native)
├── files.ts                 Transferts natifs (expo-file-system) et nettoyage des fichiers temporaires
├── mockClient.ts            Client de démonstration en mémoire (MockAgooClient)
├── storage.ts               Persistance SecureStore + option biométrique
└── screens/
    ├── SettingsScreen.tsx   Connexion
    ├── LockScreen.tsx       Déverrouillage biométrique annulé / échoué
    ├── BrowserScreen.tsx    Explorateur de fichiers et actions
    └── FolderPickerModal.tsx  Choix du dossier de destination
test/
└── agoo.test.ts             Tests du client API (faux serveur, faux transferts)
```

L'UI ne dépend que de l'interface `AgooApi` : le vrai client et le client de démo sont interchangeables.

`src/agoo.ts` n'importe aucun module natif : les accès aux fichiers locaux (taille, envoi, téléchargement) passent par l'interface `FileTransfer`, implémentée avec `expo-file-system` dans `src/files.ts` et par un faux en mémoire dans les tests. C'est ce qui permet de tester le client directement avec Node.

### API agOO

Le client est un portage TypeScript du client Python de référence [`saitis-net/agOO-python`](https://github.com/saitis-net/agOO-python).

| Opération          | Requête                                                        |
| ------------------ | -------------------------------------------------------------- |
| Connexion          | `POST /api/login` → jeton texte, renvoyé dans le header `X-Auth` |
| Lister             | `GET /api/resources/<chemin>/`                                 |
| Télécharger        | `GET /api/raw/<chemin>`                                        |
| Supprimer          | `DELETE /api/resources/<chemin>`                               |
| Envoyer            | `POST` + `PATCH /api/tus/<chemin>` (TUS 1.0.0)                 |
| Rappel / déplacer  | `PATCH /api/resources/<chemin>?action=copy&destination=…`      |
| Synchroniser       | Dépôt TUS d'un fichier sentinelle `_sgbdb/archUnarchAsked`     |

**Robustesse** (identique pour les requêtes d'API, les envois et les téléchargements) :

- délai de 60 s par requête d'API ; les transferts de fichiers (contenu envoyé, téléchargements) sont gérés nativement, sans délai global (seuls les délais d'inactivité du système s'appliquent) ;
- sur HTTP 502, l'instance est réveillée via `/cgi-bin/start-fb.cgi`, l'app se reconnecte puis rejoue la requête (4 tentatives max) ;
- sur HTTP 401, ou si la reconnexion échoue après le réveil, la session est considérée perdue : retour à l'écran de connexion, avec les identifiants enregistrés pré-remplis et un message explicatif ;
- la taille annoncée à l'envoi (`Upload-Length`) est la taille réelle du fichier local.

## Sécurité

- Seules les URL **HTTPS** sont acceptées.
- Les identifiants ne quittent jamais l'appareil, hormis vers le serveur agOO configuré.
- Stockage via `expo-secure-store` (Keychain iOS / Keystore Android), optionnellement verrouillé par biométrie. Un échec d'enregistrement (empreinte annulée...) est affiché à l'écran.
- Les noms de fichiers reçus du serveur sont assainis : un téléchargement ne peut pas écrire en dehors de son dossier dans le cache.
- Fichiers temporaires nettoyés : la copie d'un fichier envoyé est supprimée après l'envoi ; les téléchargements (dossier `agoo-downloads` du cache) sont effacés avant le téléchargement suivant, à la déconnexion et au démarrage.
- Permissions Android réduites au strict nécessaire (Internet et biométrie) ; message Face ID en français.

## État du projet

L'app est un **prototype fonctionnel**. Avant une diffusion publique, il reste notamment :

### Sécurité (prioritaire)

- [ ] Audit de sécurité complet du client et du stockage des identifiants.
- [ ] Éviter de conserver le mot de passe en clair dans SecureStore (privilégier un jeton de rafraîchissement si le serveur le permet).
- [ ] Épinglage de certificat (certificate pinning) pour se prémunir des attaques de type man-in-the-middle.
- [x] Nettoyage des fichiers téléchargés dans le cache (au téléchargement suivant, à la déconnexion et au démarrage).
- [ ] Verrouillage automatique de l'app en arrière-plan / après inactivité.
- [ ] Revue des messages d'erreur (ne pas exposer d'URL ni de détails internes).

### Utilisabilité

- [ ] Envoi par morceaux avec reprise sur coupure (TUS complet) et barre de progression.
- [ ] Validation du déplacement de fichiers sur un vrai serveur.
- [ ] Affichage de l'espace utilisé (`getUsage()` existe déjà côté client).
- [ ] Création de dossiers, renommage, envoi multiple.
- [ ] Gestion du mode sombre et polissage de l'interface.

### Optimisation du code

- [ ] Factoriser la gestion des erreurs et des états de chargement, aujourd'hui répétée dans chaque action de `BrowserScreen`.
- [ ] Remplacer l'aiguillage d'écrans fait à la main dans `App.tsx` par une vraie navigation (Expo Router).
- [x] Ne plus détecter le conflit d'envoi en cherchant « existe déjà » dans le message d'erreur : utiliser un code d'erreur typé.
- [x] Éviter de charger le fichier entier en mémoire lors de l'envoi (envoi natif depuis le fichier).
- [ ] Mettre en cache les listes de dossiers et limiter les rechargements complets.
- [ ] Ajouter un linter et un formateur (ESLint, Prettier) et les faire tourner en intégration continue.

### Publication

- [x] Tests automatisés du client API (`npm run test:client`).
- [ ] Tests automatisés du stockage et des écrans.
- [ ] Icônes, écran de démarrage et identifiants d'application définitifs.
- [ ] Builds de production via EAS, politique de confidentialité, fiches App Store / Play Store.

## Limites connues

- L'envoi se fait en un seul `PATCH`, sans reprise sur coupure : une coupure réseau oblige à tout renvoyer.
- **Déplacement (expérimental)** — le client de référence n'a pas d'opération « déplacer ». L'app réutilise l'endpoint de changement de niveau de stockage (`PATCH …?action=copy&rename=true&destination=…`), que le client Python n'appelle qu'avec une destination égale au chemin d'origine. Avec une autre destination, le résultat n'est pas garanti : l'action demandée au serveur est une **copie**, le fichier d'origine peut donc rester en place (à supprimer à la main) ; et avec `rename=true`, si un fichier du même nom existe déjà à destination, le serveur peut créer une copie renommée au lieu de le remplacer. Seuls les fichiers peuvent être déplacés, pas les dossiers. Comportement volontairement inchangé, **à valider sur un vrai serveur** (détail dans `moveFile()`, `src/agoo.ts`).

## Licence

[MIT](./LICENSE)
