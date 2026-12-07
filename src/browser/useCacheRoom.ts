import { useState } from 'react';
import { formatBytes, type Usage } from '../agoo';
import { pendingBytes, type TransferQueue } from '../transferQueue';
import { fitsInCache, uploadRoom, USAGE_CHECK_MS, within, type UsageState } from '../usage';

type Options = {
  queue: TransferQueue;
  uploadAccount: string;
  usage: UsageState;
  readUsage: () => Promise<Usage>;
};

export type CacheRoom = {
  // Faux seulement si la place manque à coup sûr : un espace inconnu (réponse
  // trop longue à venir) ne bloque rien.
  fits: (bytes: number) => boolean;
  // Place libre (0 si elle est inconnue), et octets qui attendent déjà de
  // partir vers le serveur.
  room: number;
  waiting: number;
};

export type MeasureRoom = () => Promise<CacheRoom>;

// Le cache « n'a plus que 50 Mo de libre ».
export function describeRoom(room: number): string {
  return room > 0 ? `n'a plus que ${formatBytes(room)} de libre` : "n'a plus de place libre";
}

// Place dans le cache du serveur, vérifiée comme le fait le client Python de
// référence (10 % gardés en réserve), envois déjà en file compris.
export function useCacheRoom({ queue, uploadAccount, usage, readUsage }: Options) {
  const [checkingRoom, setCheckingRoom] = useState(false);

  async function measureRoom(): Promise<CacheRoom> {
    let current: Usage | null = usage.status === 'ready' ? usage.usage : null;
    setCheckingRoom(true);
    try {
      current = await within(readUsage(), USAGE_CHECK_MS);
    } catch {
      // Espace illisible : on garde la dernière valeur connue.
    } finally {
      setCheckingRoom(false);
    }
    // La file a pu avancer pendant l'attente : on lit son état du moment.
    const { entries, progress } = queue.getSnapshot();
    const waiting = pendingBytes(
      entries.filter((e) => e.account === uploadAccount),
      progress
    );
    return {
      fits: (bytes) => fitsInCache(current, waiting + bytes) !== false,
      room: uploadRoom(current) ?? 0,
      waiting,
    };
  }

  return { measureRoom, checkingRoom };
}
