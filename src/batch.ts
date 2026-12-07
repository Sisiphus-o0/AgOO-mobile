// Une même action sur plusieurs fichiers, l'un après l'autre. Sans dépendance
// à l'exécution (testé sous Node, voir test/batch.test.ts).

export type BatchResult<T> = {
  done: T[];
  // Ceux qui ont échoué, et ceux qui n'ont pas été essayés.
  remaining: T[];
  // Ce qui a tout arrêté, sinon la première erreur. Absente si tout a réussi,
  // ou si l'action a été annulée.
  error?: unknown;
};

type Options<T> = {
  // Annulation : le fichier en cours se termine, ou s'arrête s'il le peut ; les
  // suivants ne partent pas.
  signal?: AbortSignal;
  // Rang (à partir de 1) du fichier qui commence.
  onStart?: (rank: number) => void;
  onDone?: (item: T) => void;
};

const UNAVAILABLE_STATUSES = new Set([502, 503, 504]);

// Erreur qui toucherait aussi les fichiers suivants : réseau coupé, serveur
// indisponible, session perdue.
function stopsEverything(e: any): boolean {
  return e?.network === true || e?.sessionExpired === true || UNAVAILABLE_STATUSES.has(e?.status);
}

// Arrêté à la demande : ce n'est pas une erreur.
function isCancelled(e: any): boolean {
  return e?.cancelled === true;
}

// Une erreur sur un fichier n'arrête pas les autres, sauf celles qui les
// toucheraient aussi.
export async function runBatch<T>(
  items: readonly T[],
  action: (item: T) => Promise<unknown>,
  { signal, onStart, onDone }: Options<T> = {}
): Promise<BatchResult<T>> {
  // Figée au départ : la liste reçue peut changer pendant l'action.
  const all = [...items];
  const done: T[] = [];
  const failed: T[] = [];
  let error: unknown;
  for (const [index, item] of all.entries()) {
    if (signal?.aborted) break;
    onStart?.(index + 1);
    try {
      await action(item);
      done.push(item);
      onDone?.(item);
    } catch (e) {
      failed.push(item);
      if (isCancelled(e)) break;
      if (stopsEverything(e)) {
        error = e;
        break;
      }
      error ??= e;
    }
  }
  const tried = done.length + failed.length;
  return { done, remaining: [...failed, ...all.slice(tried)], error };
}
