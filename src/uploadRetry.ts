// Envois coupés par le réseau, app restée ouverte : nouvel essai toutes les
// RETRY_EVERY_MS, pendant RETRY_MAX_MS au plus. Sans dépendance à l'exécution
// (testé sous Node, voir test/uploadRetry.test.ts).
//
// Ce délai repart de zéro dès qu'un envoi avance, ou que les envois sont
// relancés autrement (retour dans l'app, dossier relu, « Réessayer »), jamais
// parce qu'un essai du minuteur a échoué à son tour.
//
// Un serveur indisponible n'est pas relancé : chaque essai le réveillerait.
import type { QueueSnapshot, TransferQueue, UploadEntry } from './transferQueue';

export const RETRY_EVERY_MS = 2 * 60_000;
export const RETRY_MAX_MS = 30 * 60_000;

type Queue = Pick<TransferQueue, 'subscribe' | 'getSnapshot' | 'retryNetworkFailures'>;

function isCutByNetwork(entry: UploadEntry): boolean {
  return entry.state === 'failed' && entry.failure === 'network';
}

export class UploadRetry {
  private readonly queue: Queue;
  private readonly unsubscribe: () => void;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private active = true;
  // Essai en cours de lancement par le minuteur.
  private retrying = false;
  // Début de la série d'essais, et prochain essai s'il y a un envoi coupé.
  private startedAt: number | null = null;
  private nextAt: number | null = null;
  // Octets envoyés, au plus loin, par envoi.
  private furthest = new Map<string, number>();

  constructor(queue: Queue) {
    this.queue = queue;
    this.unsubscribe = queue.subscribe(() => this.follow());
    this.follow();
  }

  // App au premier plan, ou non.
  setActive(active: boolean): void {
    this.active = active;
    this.schedule();
  }

  stop(): void {
    this.unsubscribe();
    clearTimeout(this.timer);
  }

  // La file a changé.
  private follow(): void {
    const snapshot = this.queue.getSnapshot();
    if (this.noteProgress(snapshot)) this.startedAt = null;
    if (!snapshot.entries.some(isCutByNetwork)) {
      // Relancés autrement, ou retirés de la file.
      if (this.nextAt !== null && !this.retrying) this.startedAt = null;
      this.nextAt = null;
    } else {
      const now = Date.now();
      this.startedAt ??= now;
      this.nextAt ??= now + RETRY_EVERY_MS;
    }
    this.schedule();
  }

  // Note où en est chaque envoi ; vrai si l'un d'eux est allé plus loin que
  // jamais.
  private noteProgress({ entries, progress }: QueueSnapshot): boolean {
    const furthest = new Map<string, number>();
    let advanced = false;
    for (const { id } of entries) {
      const sent = progress[id]?.sent ?? 0;
      const before = this.furthest.get(id) ?? 0;
      furthest.set(id, Math.max(sent, before));
      if (sent > before) advanced = true;
    }
    this.furthest = furthest;
    return advanced;
  }

  private schedule(): void {
    clearTimeout(this.timer);
    const { startedAt, nextAt } = this;
    if (!this.active || startedAt === null || nextAt === null) return;
    if (nextAt - startedAt > RETRY_MAX_MS) return;
    this.timer = setTimeout(() => this.retry(), Math.max(0, nextAt - Date.now()));
  }

  private retry(): void {
    this.retrying = true;
    this.queue.retryNetworkFailures(isCutByNetwork);
    this.retrying = false;
  }
}
