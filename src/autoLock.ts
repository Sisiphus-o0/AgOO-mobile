import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { LOCK_AFTER_IDLE_MS, shouldLockOnResume } from './lockPolicy';

// Verrouillage automatique (voir lockPolicy.ts pour les délais).
// Renvoie :
//  - appActive : faux quand l'app est en arrière-plan ou inactive (sert à
//    masquer son contenu dans le sélecteur d'apps) ;
//  - onActivity : à appeler à chaque interaction pour relancer le délai
//    d'inactivité.
export function useAutoLock(enabled: boolean, onLock: () => void) {
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const backgroundedAt = useRef<number | null>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enabledRef = useRef(enabled);
  const onLockRef = useRef(onLock);
  enabledRef.current = enabled;
  onLockRef.current = onLock;

  const clearIdle = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = null;
  }, []);

  const onActivity = useCallback(() => {
    clearIdle();
    if (enabledRef.current) {
      idleTimer.current = setTimeout(() => onLockRef.current(), LOCK_AFTER_IDLE_MS);
    }
  }, [clearIdle]);

  useEffect(() => {
    onActivity();
    return clearIdle;
  }, [enabled, onActivity, clearIdle]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      setAppActive(state === 'active');
      if (state === 'background') {
        if (backgroundedAt.current === null) backgroundedAt.current = Date.now();
        clearIdle();
      } else if (state === 'active') {
        const since = backgroundedAt.current;
        backgroundedAt.current = null;
        if (enabledRef.current && shouldLockOnResume(since, Date.now())) {
          onLockRef.current();
        } else {
          onActivity();
        }
      }
    });
    return () => sub.remove();
  }, [clearIdle, onActivity]);

  return { appActive, onActivity };
}
