// Téléchargement en cours : un seul à la fois (chaque téléchargement vide le
// dossier des précédents, voir files.ts), avec son avancement, son annulation,
// et le partage du fichier reçu ou son enregistrement sur le téléphone.
//
// Aucune dépendance native : partage, fichiers et notification lui sont fournis
// (src/downloads.ts pour l'app, des faux pour les tests).
import type { AgooApi, LocalFile } from './agoo';
import { runBatch, type BatchResult } from './batch.ts';
import type { SaveFolder } from './saveFolder';
import type { TransferNotifier } from './transferQueue';

export type DownloadTarget = { path: string; name: string; size: number };

// Ce que l'écran montre d'un téléchargement, en octets. total : null si la
// taille est inconnue.
export type DownloadSnapshot = {
  path: string;
  name: string;
  received: number;
  total: number | null;
  // Enregistrement de plusieurs fichiers : celui-ci est le 2e sur 5.
  step?: Step;
  // Connexion perdue : le téléchargement attend pour reprendre.
  waiting?: boolean;
};

export const WAITING_TEXT = 'Connexion perdue. Reprise dans un instant.';

type Step = { rank: number; count: number };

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

// name : le fichier dont on s'occupe (voir receive).
// copying : le fichier reçu est en train d'être copié dans le dossier choisi.
type Job = { name: string; abort: AbortController; copying: boolean };

const MB = 1024 ** 2;

// Part reçue, de 0 à 1, ou null si elle est inconnue (la taille vient parfois
// de la liste du dossier, qui peut ne plus être à jour).
export function downloadFraction({ received, total }: DownloadSnapshot): number | null {
  return total === null || received > total ? null : received / total;
}

// total : la taille annoncée par le serveur (-1 s'il ne la donne pas), sinon
// celle de la liste.
function progressWith(target: DownloadTarget, received: number, total: number): DownloadSnapshot {
  const { path, name, size } = target;
  const known = total > 0 ? total : size;
  return { path, name, received, total: known > 0 ? known : null };
}

// Résultat d'une promesse, ou rejet dès l'annulation : un transfert natif
// annulé ne rend pas toujours la main (sur Android, expo-file-system oublie
// de répondre si des octets arrivent à cet instant).
export function untilAborted<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(Object.assign(new Error('annulé'), { cancelled: true }));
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

  // Nom du fichier en cours de téléchargement, de partage ou de copie.
  get busyWith(): string | null {
    return this.job?.name ?? null;
  }

  // --- Actions ---

  // Télécharge puis partage un fichier. Rejette si le téléchargement échoue ;
  // une annulation n'est pas un échec.
  async start(client: AgooApi, target: DownloadTarget): Promise<DownloadOutcome> {
    if (this.job) return 'busy';
    const job = this.begin();
    const { signal } = job.abort;
    try {
      const file = await this.receive(job, client, target, target.name);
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

  // Télécharge des fichiers, l'un après l'autre, et les enregistre dans un
  // dossier du téléphone. Annulé, ce qui est déjà enregistré le reste.
  async saveAll<T extends DownloadTarget>(
    client: AgooApi,
    targets: T[],
    folder: Pick<SaveFolder, 'freeName' | 'add'>,
    onSaved?: (target: T) => void
  ): Promise<BatchResult<T> | 'busy'> {
    if (this.job) return 'busy';
    const job = this.begin();
    const count = targets.length;
    let rank = 0;
    const save = async (target: T) => {
      const step = { rank, count };
      const file = await this.receive(job, client, target, folder.freeName(target.name), step);
      job.copying = true;
      try {
        await folder.add(file.uri, target.name);
      } finally {
        job.copying = false;
        this.deps.discard(file.uri);
      }
    };
    try {
      return await runBatch(targets, save, {
        signal: job.abort.signal,
        onStart: (started) => (rank = started),
        onDone: onSaved,
      });
    } finally {
      if (this.job === job) this.end();
    }
  }

  // Annule le téléchargement en cours : il n'existe plus dès maintenant, même
  // si le transfert met du temps à s'arrêter. Une copie, elle, va à son terme,
  // et rien d'autre ne commence d'ici là : le cache serait vidé sous elle.
  cancel(): void {
    const { job } = this;
    if (!job) return;
    if (job.copying) this.hide();
    else this.end();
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

  private begin(): Job {
    const job: Job = { name: '', abort: new AbortController(), copying: false };
    this.job = job;
    return job;
  }

  // Télécharge un fichier dans le cache, sous le nom `saveAs`. Rejette dès
  // l'annulation.
  private receive(
    job: Job,
    client: AgooApi,
    target: DownloadTarget,
    saveAs: string,
    step?: Step
  ): Promise<LocalFile> {
    const { signal } = job.abort;
    const progressOf = (received: number, total: number) => ({
      ...progressWith(target, received, total),
      ...(step && { step }),
    });
    job.name = target.name;
    this.show(progressOf(0, -1));
    this.notify(null);

    let lastProgress = 0;
    const downloading = client.downloadFile(target.path, saveAs, {
      signal,
      onProgress: (received, total) => {
        if (this.job !== job) return; // annulé
        const next = progressOf(received, total);
        const fraction = downloadFraction(next);
        // Pas plus d'une mise à jour par point de pourcentage, ou par Mo.
        const progress = fraction === null ? Math.floor(received / MB) : Math.floor(fraction * 100);
        if (progress === lastProgress) return;
        lastProgress = progress;
        this.show(next);
        this.notify(fraction);
      },
      // Coupure : dit tant que dure l'attente, avec l'avancement déjà atteint.
      onWaiting: (waiting) => {
        if (this.job !== job || !this.snapshot) return;
        const next = { ...this.snapshot, waiting };
        this.show(next);
        this.notify(waiting ? null : downloadFraction(next));
      },
    });
    // Annulé, mais arrivé quand même : le fichier ne sert plus.
    downloading.then(
      (file) => signal.aborted && this.deps.discard(file.uri),
      () => {}
    );
    return untilAborted(downloading, signal);
  }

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

  private show(snapshot: DownloadSnapshot | null): void {
    this.snapshot = snapshot;
    this.listeners.forEach((listener) => listener());
  }

  private hide(): void {
    this.deps.notifier?.stop();
    if (this.snapshot) this.show(null);
  }

  private notify(progress: number | null): void {
    const step = this.snapshot?.step;
    this.deps.notifier?.update({
      title: `${step ? 'Enregistrement' : 'Téléchargement'} de ${this.busyWith}`,
      text: [
        ...(step ? [`${step.rank} sur ${step.count}`] : []),
        ...(this.snapshot?.waiting ? [WAITING_TEXT] : []),
        ...(progress === null ? [] : [`${Math.floor(progress * 100)} %`]),
      ].join(' · '),
      progress,
    });
  }
}
