// Suivi de la synchronisation (syncWatch.ts) branché sur le cycle de vie de
// l'app et de l'écran : en pause en arrière-plan, arrêté quand l'écran
// disparaît (déconnexion, session perdue).
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { AgooApi } from './agoo';
import { SyncWatcher } from './syncWatch';

// Renvoie la fonction qui suit une synchronisation lancée ; elle rend faux, sans
// rien suivre, si l'écran a disparu entre-temps (déconnexion, session perdue).
// onFinished reçoit le code de fin de la synchronisation (0 : réussie).
export function useSyncWatcher(
  client: AgooApi,
  onFinished: (status: number) => void
): (jobId: string) => boolean {
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  const [watcher] = useState(() => new SyncWatcher((status) => onFinishedRef.current(status)));
  const mounted = useRef(true);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) =>
      watcher.setActive(state === 'active')
    );
    return () => sub.remove();
  }, [watcher]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      watcher.stop();
    };
  }, [watcher, client]);
  return (jobId) => {
    if (!mounted.current) return false;
    watcher.start(() => client.syncStatus(jobId));
    return true;
  };
}
