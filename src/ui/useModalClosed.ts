import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

// Signale qu'une Modal est tout à fait fermée. Renvoie la fonction à donner à
// son onDismiss : sur iOS, c'est lui qui annonce la fin de l'animation de
// fermeture. Ailleurs, il n'est pas appelé, et rien n'oblige à attendre.
export function useModalClosed(visible: boolean, onClosed: () => void): () => void {
  const shown = useRef(false);

  function closed() {
    if (!shown.current) return;
    shown.current = false;
    onClosed();
  }

  useEffect(() => {
    if (visible) shown.current = true;
    else if (Platform.OS !== 'ios') closed();
    // Seul le passage de visible à fermé compte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  return closed;
}
