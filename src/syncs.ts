// Suivi de la synchronisation (syncWatch.ts) branché sur le cycle de vie de
// l'app et de l'écran : en pause en arrière-plan, arrêté quand l'écran
// disparaît (déconnexion, session perdue).
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { AgooApi } from './agoo';
import { SyncWatcher } from './syncWatch';

export function useSyncWatcher(client: AgooApi, onFinished: (status: number) => void): SyncWatcher {
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  const [watcher] = useState(() => new SyncWatcher((status) => onFinishedRef.current(status)));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) =>
      watcher.setActive(state === 'active')
    );
    return () => sub.remove();
  }, [watcher]);
  useEffect(() => () => watcher.stop(), [watcher, client]);
  return watcher;
}
