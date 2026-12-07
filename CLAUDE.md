@AGENTS.md

## Phases lancées en goal

Une phase est un fichier `docs/phases/phase-N-*.md`, découpé en lots et lancé par `/goal lis et applique docs/phases/phase-N-*.md`. La personne qui la lance n'est **pas là** pendant le goal. Hors d'un goal, cette section ne s'applique pas.

- **Le main chat fait les lots lui-même, dans l'ordre, un par un.** Le lot suivant ne commence que quand celui-ci est vert ou ⚠️.
- **Un seul sous-agent par lot**, celui du `/simplify` : le périmètre exact du lot, pas de commit, dire ce qu'il a changé. Relire ses changements.
- **Cycle de fin de lot** : beaucoup de tests (nominal, limites, non-régression) → factoriser → sous-agent `/simplify` → `npm run typecheck`, `npm run lint` et `npm test` verts → relecture de ce qui sera versionné (dépôt **public** : aucune info personnelle, aucun vrai lien agOO) → lot coché et journal rempli → un commit en français, terminé par `(phase N, lot M)` → `git pull --rebase` → push sur `master`.
- **Jamais de question.** Une ambiguïté : le choix le plus simple, noté au journal de la phase.
- **Jamais de boucle.** 3 approches au plus par problème, puis le lot passe en ⚠️ avec la raison et on continue. Un lot ⚠️ compte comme fini et n'est pas repris pendant le goal. Toute commande longue a un `timeout`.
- **Interdits** : `git push --force` ; toucher aux branches, aux PR ou à l'identité git ; modifier quoi que ce soit hors du dépôt ou du dossier temporaire de la session ; installer un paquet système ; contacter un vrai serveur agOO ; créer un compte, un secret ou une clé ; prendre une décision réservée au propriétaire du dépôt (README, « État du projet »).
- **Un conflit avec un push de quelqu'un d'autre** : garder les deux travaux, revérifier, puis pousser. Impossible à démêler : ne plus pousser, commiter en local et le dire au bilan.
- **Fin du goal** : remplir le bilan, puis reprendre un à un les critères « Fini quand » avec la sortie des commandes qui les prouvent. Puis s'arrêter.
