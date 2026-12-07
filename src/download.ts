// Téléchargement en cours : un seul à la fois (chaque téléchargement vide le
// dossier des précédents, voir files.ts), avec son avancement, son annulation
// et le partage du fichier reçu.
//
// Comme transferQueue.ts, ce module n'a aucune dépendance à l'exécution :
// partage, fichiers et notification lui sont fournis (src/downloads.ts pour
// l'app, des faux pour les tests).
import type { AgooApi } from './agoo';
import type { TransferNotifier } from './transferQueue';

export type DownloadTarget = { path: string; name: string; size: number };

// Ce que l'écran montre d'un téléchargement, en octets. total : null si la
// taille est inconnue.
export type DownloadSnapshot = {
  path: string;
  name: string;
  received: number;
  total: number | null;
};

// unavailable : reçu, mais le partage n'existe pas sur cet appareil.
// busy : refusé, un autre est en cours (busyWith).
export type DownloadOutcome = 'shared' | 'unavailable' | 'cancelled' | 'busy';

type Deps = {
  // Ouvre la feuille de partage ; faux si elle n'est pas disponible.
  share(uri: string): Promise<boolean>;
  // Supprime un fichier reçu dont on ne veut plus.
  discard(uri: string): void;
  notifier?: TransferNotifier;
};

type Job = { target: DownloadTarget; abort: AbortController };

const MB = 1024 ** 2;

// Part reçue, de 0 à 1, ou null si elle est inconnue (la taille vient parfois
// de la liste du dossier, qui peut ne plus être à jour).
export function downloadFraction({ received, total }: DownloadSnapshot): number | null {
  return total === null || received > total ? null : received / total;
}

// Résultat d'une promesse, ou rejet dès l'annulation : un transfert natif
// annulé ne rend pas toujours la main (sur Android, expo-file-system oublie
// de répondre si des octets arrivent à cet instant).
export function untilAborted<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new Error('annulé'));
    if (signal.aborted) onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

export class DownloadManager {
  private job: Job | null = null;
  private snapshot: DownloadSnapshot | null = null;
  private listeners = new Set<() => void>();
  private hidden = false;
  private onVisible: (() => void) | null = null;
  private readonly deps: Deps;

  constructor(deps: Deps) {
    this.deps = deps;
  }

  // --- Lecture (useSyncExternalStore) ---

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): DownloadSnapshot | null => this.snapshot;

  // Nom du fichier en cours de téléchargement (ou de partage).
  get busyWith(): string | null {
    return this.job?.target.name ?? null;
  }

  // --- Actions ---

  // Télécharge puis partage un fichier. Rejette si le téléchargement échoue ;
  // une annulation n'est pas un échec.
  async start(client: AgooApi, target: DownloadTarget): Promise<DownloadOutcome> {
    if (this.job) return 'busy';
    const job: Job = { target, abort: new AbortController() };
    const { signal } = job.abort;
    this.job = job;
    this.show(this.progressOf(target, 0, -1));
    this.notify(null);

    let lastStep = 0;
    const downloading = client.downloadFile(target.path, target.name, {
      signal,
      onProgress: (received, total) => {
        if (this.job !== job) return; // annulé
        const next = this.progressOf(target, received, total);
        const fraction = downloadFraction(next);
        // Pas plus d'une mise à jour par point de pourcentage, ou par Mo.
        const step = fraction === null ? Math.floor(received / MB) : Math.floor(fraction * 100);
        if (step === lastStep) return;
        lastStep = step;
        this.show(next);
        this.notify(fraction);
      },
    });
    // Annulé, mais arrivé quand même : le fichier ne sert plus.
    downloading.then(
      (file) => signal.aborted && this.deps.discard(file.uri),
      () => {}
    );

    try {
      const file = await untilAborted(downloading, signal);
      this.hide();
      await this.untilVisible(signal);
      if (signal.aborted) {
        this.deps.discard(file.uri);
        return 'cancelled';
      }
      return (await this.deps.share(file.uri)) ? 'shared' : 'unavailable';
    } catch (e) {
      if (signal.aborted) return 'cancelled';
      throw e;
    } finally {
      if (this.job === job) this.end();
    }
  }

  // Annule le téléchargement en cours : il n'existe plus dès maintenant, même
  // si le transfert met du temps à s'arrêter.
  cancel(): void {
    const { job } = this;
    if (!job) return;
    this.end();
    job.abort.abort();
  }

  // App verrouillée (ou masquée, prête à l'être) : la feuille de partage ne
  // s'ouvre pas par-dessus, elle attend.
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (hidden) return;
    this.onVisible?.();
    this.onVisible = null;
  }

  // --- Interne ---

  private end(): void {
    this.job = null;
    this.hide();
  }

  private untilVisible(signal: AbortSignal): Promise<void> {
    if (!this.hidden || signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      this.onVisible = resolve;
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
  }

  // total : la taille annoncée par le serveur (-1 s'il ne la donne pas),
  // sinon celle de la liste.
  private progressOf(target: DownloadTarget, received: number, total: number): DownloadSnapshot {
    const { path, name, size } = target;
    const known = total > 0 ? total : size;
    return { path, name, received, total: known > 0 ? known : null };
  }

  private show(snapshot: DownloadSnapshot | null): void {
    this.snapshot = snapshot;
    this.listeners.forEach((listener) => listener());
  }

  private hide(): void {
    this.deps.notifier?.stop();
    if (this.snapshot) this.show(null);
  }

  private notify(progress: number | null): void {
    this.deps.notifier?.update({
      title: `Téléchargement de ${this.busyWith}`,
      text: progress === null ? '' : `${Math.floor(progress * 100)} %`,
      progress,
    });
  }
}
