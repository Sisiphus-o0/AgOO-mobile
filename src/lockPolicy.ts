// Règles du verrouillage automatique (sans dépendance : testées sous Node).
//
// Quand le verrouillage par empreinte / visage est activé, l'app se
// verrouille :
//  - si elle revient au premier plan après plus de LOCK_AFTER_BACKGROUND_MS
//    en arrière-plan (un aller-retour rapide, ex. le sélecteur de fichiers
//    ou la feuille de partage, ne verrouille pas) ;
//  - après LOCK_AFTER_IDLE_MS sans toucher l'écran au premier plan.

export const LOCK_AFTER_BACKGROUND_MS = 60_000;
export const LOCK_AFTER_IDLE_MS = 5 * 60_000;

export function shouldLockOnResume(
  backgroundedAt: number | null,
  now: number,
  delayMs: number = LOCK_AFTER_BACKGROUND_MS
): boolean {
  return backgroundedAt !== null && now - backgroundedAt >= delayMs;
}

// Texte d'aide affiché à côté de l'option.
export function lockPolicyDescription(): string {
  const bg = Math.round(LOCK_AFTER_BACKGROUND_MS / 60_000);
  const idle = Math.round(LOCK_AFTER_IDLE_MS / 60_000);
  return `Demandé à l'ouverture, après ${bg} min en arrière-plan et après ${idle} min sans activité.`;
}
