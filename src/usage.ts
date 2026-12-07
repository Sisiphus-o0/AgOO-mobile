// Remplissage de l'espace de stockage (cache du serveur, archive), sans
// dépendance à l'exécution : testé sous Node (test/usage.test.ts).
import type { Usage } from './agoo';

// Espace du compte tel que l'écran le connaît.
export type UsageState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; usage: Usage };

// Au-delà de FULL_FRACTION, le cache est considéré plein : le client
// Python de référence garde une marge de 10 % et refuse un envoi qui la
// dépasserait. HIGH_FRACTION prévient un peu avant.
export const HIGH_FRACTION = 0.8;
export const FULL_FRACTION = 0.9;

export type MeterLevel = 'ok' | 'high' | 'full';

export type Meter = {
  used: number;
  total: number;
  free: number;
  // Part utilisée, entre 0 et 1.
  fraction: number;
  // Pourcentage affiché : arrondi vers le bas, pour ne jamais annoncer
  // « 100 % » tant qu'il reste de la place.
  percent: number;
  level: MeterLevel;
};

// Jauge d'un espace, ou null si les valeurs sont absentes ou incohérentes
// (taille totale nulle...) : l'écran dit alors que l'espace est inconnu.
export function meter(used: number | undefined, total: number | undefined): Meter | null {
  if (used === undefined || total === undefined) return null;
  if (!Number.isFinite(used) || !Number.isFinite(total) || used < 0 || total <= 0) return null;
  const fraction = Math.min(1, used / total);
  const level: MeterLevel =
    fraction >= FULL_FRACTION ? 'full' : fraction >= HIGH_FRACTION ? 'high' : 'ok';
  return {
    used,
    total,
    free: Math.max(0, total - used),
    fraction,
    percent: Math.floor(fraction * 100),
    level,
  };
}
