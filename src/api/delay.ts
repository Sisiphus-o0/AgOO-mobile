export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    // Une annulation écourte l'attente (l'appelant vérifie ensuite), même
    // arrivée juste avant.
    if (signal?.aborted) return done();
    signal?.addEventListener('abort', done, { once: true });
  });
}
