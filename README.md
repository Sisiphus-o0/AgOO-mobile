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
- **Navigation** dans l'arborescence, tri dossiers d'abord, tirer pour rafraîchir.
- **Envoi** de fichiers (protocole TUS), avec proposition de remplacement si le fichier existe déjà.
- **Téléchargement** puis partage via la feuille de partage native.
- **Rappel depuis l'archive** des fichiers hors ligne (bande).
- **Synchronisation** à la demande (archivage des envois / récupération des rappels).
- **Suppression** et **déplacement** de fichiers *(déplacement expérimental)*.
- **Réveil automatique** de l'instance serveur lorsqu'elle est en veille (HTTP 502).
- **Mode démo** — données factices en mémoire, aucun serveur contacté.

## Démarrage

Prérequis : [Node.js](https://nodejs.org) LTS et l'app [Expo Go](https://expo.dev/go) sur le téléphone (ou un émulateur).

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
| `npm run typecheck` | Vérification TypeScript              |

> Pas de compte agOO ? Appuie sur **« Voir une démo (sans serveur) »** sur l'écran de connexion.

## Architecture

```
App.tsx                      Machine à états : checking → locked/connecting → settings → browser
src/
├── agoo.ts                  Client REST agOO (AgooClient) + interface AgooApi
├── mockClient.ts            Client de démonstration en mémoire (MockAgooClient)
├── storage.ts               Persistance SecureStore + option biométrique
└── screens/
    ├── SettingsScreen.tsx   Connexion
    ├── LockScreen.tsx       Déverrouillage biométrique annulé / échoué
    ├── BrowserScreen.tsx    Explorateur de fichiers et actions
    └── FolderPickerModal.tsx  Choix du dossier de destination
```

L'UI ne dépend que de l'interface `AgooApi` : le vrai client et le client de démo sont interchangeables.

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

**Robustesse** : délai de 60 s par requête ; sur HTTP 502 l'instance est réveillée via `/cgi-bin/start-fb.cgi` puis la requête est rejouée (4 tentatives max) ; sur HTTP 401 la session est considérée expirée et l'utilisateur est renvoyé à l'écran de connexion.

## Sécurité

- Seules les URL **HTTPS** sont acceptées.
- Les identifiants ne quittent jamais l'appareil, hormis vers le serveur agOO configuré.
- Stockage via `expo-secure-store` (Keychain iOS / Keystore Android), optionnellement verrouillé par biométrie.

## État du projet

L'app est un **prototype fonctionnel**. Avant une diffusion publique, il reste notamment :

### Sécurité (prioritaire)

- [ ] Audit de sécurité complet du client et du stockage des identifiants.
- [ ] Éviter de conserver le mot de passe en clair dans SecureStore (privilégier un jeton de rafraîchissement si le serveur le permet).
- [ ] Épinglage de certificat (certificate pinning) pour se prémunir des attaques de type man-in-the-middle.
- [ ] Nettoyage des fichiers téléchargés dans le cache après partage.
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
- [ ] Ne plus détecter le conflit d'envoi en cherchant « existe déjà » dans le message d'erreur : utiliser un code d'erreur typé.
- [ ] Éviter de charger le fichier entier en mémoire lors de l'envoi (lecture en flux / par morceaux).
- [ ] Mettre en cache les listes de dossiers et limiter les rechargements complets.
- [ ] Ajouter un linter et un formateur (ESLint, Prettier) et les faire tourner en intégration continue.

### Publication

- [ ] Tests automatisés (client API, stockage, écrans).
- [ ] Icônes, écran de démarrage et identifiants d'application définitifs.
- [ ] Builds de production via EAS, politique de confidentialité, fiches App Store / Play Store.

## Limites connues

- L'envoi se fait en un seul `PATCH`, sans reprise sur coupure : adapté aux fichiers de taille raisonnable.
- Le déplacement de fichiers généralise un endpoint que le client de référence n'utilise que pour changer de niveau de stockage : **à valider sur un vrai serveur**.

## Licence

[MIT](./LICENSE)
