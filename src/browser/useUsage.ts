import { useCallback, useEffect, useRef, useState } from 'react';
import { isSessionExpiredError, userMessage, type AgooApi } from '../agoo';
import type { UsageState } from '../usage';

// Espace sur le serveur : relu à l'arrivée, à chaque ouverture du menu et
// après ce qui le change (envoi, suppression, synchronisation). Les valeurs
// déjà affichées restent pendant la relecture ; seule la dernière réponse
// compte.
export function useUsage(client: AgooApi) {
  const [usage, setUsage] = useState<UsageState>({ status: 'loading' });
  const lastSeq = useRef(0);

  // Lit l'espace et le rend ; rejette s'il est illisible.
  const readUsage = useCallback(
    async (seq = ++lastSeq.current) => {
      const value = await client.getUsage();
      if (seq === lastSeq.current) setUsage({ status: 'ready', usage: value });
      return value;
    },
    [client]
  );

  // Relit l'espace affiché, erreur comprise.
  const refreshUsage = useCallback(async () => {
    const seq = ++lastSeq.current;
    try {
      await readUsage(seq);
    } catch (e) {
      if (seq !== lastSeq.current || isSessionExpiredError(e)) return;
      setUsage({ status: 'error', message: userMessage(e) });
    }
  }, [readUsage]);

  useEffect(() => {
    refreshUsage();
  }, [refreshUsage]);

  return { usage, readUsage, refreshUsage };
}
