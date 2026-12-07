// Remplissage de l'espace de stockage (cache du serveur, archive), sans
// dépendance à l'exécution : testé sous Node (test/usage.test.ts).
import type { Usage } from './agoo';

// Espace du compte tel que l'écran le connaît.
export type UsageState =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; usage: Usage };

// Marge gardée libre dans le cache par le client Python de référence :
// il refuse un envoi qui ne tient pas dans les 90 % restants. Au-delà de
// FULL_FRACTION, le cache est donc considéré plein ; HIGH_FRACTION
// prévient un peu avant.
export const CACHE_SAFETY_MARGIN = 0.1;
export const HIGH_FRACTION = 0.8;
export const FULL_FRACTION = 1 - CACHE_SAFETY_MARGIN;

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

// Place encore utilisable pour des envois dans le cache, en octets, avec
// la marge du client de référence (même calcul que son temp_put), ou
// null si l'espace est inconnu.
export function uploadRoom(usage: Usage | null): number | null {
  if (!usage || !Number.isFinite(usage.total) || usage.total <= 0) return null;
  const usable = Math.floor(usage.total * (1 - CACHE_SAFETY_MARGIN));
  return Math.max(0, usable - usage.used);
}

// Des fichiers de `bytes` octets tiennent-ils dans le cache ? null si
// l'espace est inconnu (on ne bloque rien alors).
export function fitsInCache(usage: Usage | null, bytes: number): boolean | null {
  const room = uploadRoom(usage);
  return room === null ? null : bytes <= room;
}

// Attente maximale de l'espace avant un envoi (un serveur en veille met bien
// plus longtemps à répondre) : au-delà, l'espace est inconnu.
export const USAGE_CHECK_MS = 10_000;

// Résultat d'une promesse, ou null s'il n'est pas arrivé à temps. Elle
// continue ; ce qu'elle devient ensuite (erreur comprise) est ignoré.
export async function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}
