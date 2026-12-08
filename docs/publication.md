# Avant de publier sur les stores

L'app n'est pas encore prête pour Google Play ni pour l'App Store. Tout ce qui suit est à faire **avant la première publication**.

Point fait le 08/12/2026, après les phases [1](phases/phase-1-fiabilite.md) et [2](phases/phase-2-confort.md). Les prix et les règles
des stores changent : les revérifier au moment de s'inscrire.

## 1. Essayer l'app pour de vrai

Les 665 tests automatiques vérifient le code. Rien n'a encore tourné sur un téléphone ni avec le vrai serveur.

- [ ] Sur un téléphone Android, avec l'APK de la CI (onglet **Actions › APK Android**) : les essais « À tester par toi » de la
      [phase 1](phases/phase-1-fiabilite.md#à-tester-par-toi-après-le-goal) et de la
      [phase 2](phases/phase-2-confort.md#à-tester-par-toi-après-le-goal).
- [ ] La notification de transfert, sur Android 13, 14 et 15.
- [ ] Avec un vrai compte, sur des fichiers sans valeur, les points les plus incertains (voir [Limites connues](../README.md#limites-connues)) :
      supprimer plusieurs fichiers, enregistrer sur le téléphone, la fin d'une synchronisation, la reprise d'un envoi coupé, le
      déplacement.
- [ ] Sur un iPhone, quand l'app y sera construite : fermer un menu, en ouvrir un autre, puis « Supprimer » et répondre à la question.
      Sur iOS, les menus attendent un signal de fin de fermeture que les tests ne peuvent pas imiter.

## 2. Décider qui publie l'app

- [ ] **Choisir l'éditeur.** Le compte qui publie apparaît comme éditeur de l'app sur les stores, et c'est lui qui la tient à jour.
      Les stores peuvent refuser une app qui porte le nom d'un service sans l'accord de son propriétaire : si ce n'est pas agOO qui
      publie, il faut son accord écrit.
- [ ] **Ouvrir les comptes développeur**, au nom de l'éditeur.

|                     | Google Play                                                                                   | App Store                                                         |
| ------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Prix                | 25 $, une seule fois                                                                          | 99 $ par an (en euros à l'inscription) ; sans renouvellement, l'app est retirée |
| Compte personnel    | Un compte récent doit faire tester l'app par au moins 12 personnes pendant 14 jours d'affilée | Le nom de la personne apparaît comme vendeur                      |
| Compte d'entreprise | Pas de test de 14 jours ; numéro D-U-N-S demandé                                              | Numéro D-U-N-S demandé                                            |

Le numéro D-U-N-S identifie une entreprise. Il est gratuit, mais l'obtenir prend de quelques jours à quelques semaines : le demander tôt.

## 3. Préparer les builds

- [ ] **Identifiant définitif.** Aujourd'hui `io.github.sisiphus_o0.agoo` sur Android (`app.json`), aucun sur iOS
      (`ios.bundleIdentifier`). À choisir une fois l'éditeur connu : il ne peut plus changer après la première publication.
- [ ] **Build Android de production.** L'APK de la CI est signé avec la clé de debug, et Google Play le refuse. Il demande un Android
      App Bundle (`.aab`) signé avec une clé d'envoi, gardée hors du dépôt (EAS Build, ou un secret de la CI).
- [ ] **Build iOS**, signé avec le compte Apple de l'éditeur. EAS Build le construit sans Mac.
- [ ] **Numéros de version** : `version`, `android.versionCode` et `ios.buildNumber`, à augmenter à chaque envoi.

## 4. Fiches et déclarations

- [ ] **Politique de confidentialité**, en ligne à une adresse publique. Obligatoire sur les deux stores.
- [ ] **Questionnaires sur les données** : « Sécurité des données » (Google Play), « étiquettes de confidentialité » (App Store).
- [ ] **Fiches** : nom, descriptions, captures d'écran. L'icône et l'écran de démarrage sont faits.
- [ ] **Google Play : le service de premier plan.** La notification de transfert est un service de type `dataSync`
      (`modules/transfer-notification`). Google demande de le déclarer dans la console, avec une description et une vidéo.
- [ ] **App Store : la revue.** Apple demande de quoi essayer une app qui exige une connexion : un compte de test, ou un mode démo
      complet. L'app a un mode démo (« Essayer la démo, sans compte ») : vérifier qu'il suffit.

## 5. Sécurité : à trancher avant d'avoir de vrais utilisateurs

Ces trois points ne bloquent pas les stores, mais attendent une décision du propriétaire du dépôt. Détail dans
[État du projet](../README.md#sécurité-prioritaire) et dans l'[audit de sécurité](audit-securite-2026-12-07.md).

- [ ] Ne plus garder le mot de passe sur le téléphone (il faudrait un jeton de rafraîchissement côté serveur).
- [ ] Épinglage de certificat.
- [ ] Bloquer les captures d'écran quand le verrouillage est activé.

## Sources (relevées le 08/12/2026)

- [Google Play : exigence de test pour les comptes personnels](https://support.google.com/googleplay/android-developer/answer/14151465)
- [Apple : s'inscrire au programme développeur](https://developer.apple.com/programs/enroll/)
- [Apple : aide à l'inscription (prix, D-U-N-S)](https://developer.apple.com/support/enrollment/)
