// Suivi d'une synchronisation : le serveur travaille plusieurs minutes, et
// c'est à l'app de lui demander s'il a fini. Sans dépendance à l'exécution
// (testé sous Node, voir test/syncWatch.test.ts).
//
// Une question toutes les SYNC_POLL_MS, app au premier plan, pendant
// SYNC_MAX_MS au plus ; passé ce délai, le suivi s'arrête sans rien dire.
import type { SyncStatus } from './agoo';

export const SYNC_POLL_MS = 30_000;
export const SYNC_MAX_MS = 30 * 60_000;

type Watch = {
  read: () => Promise<SyncStatus>;
  startedAt: number;
  nextAt: number;
  reading: boolean;
};

export class SyncWatcher {
  private watch: Watch | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private active = true;
  private readonly onFinished: (status: number) => void;

  constructor(onFinished: (status: number) => void) {
    this.onFinished = onFinished;
  }

  // Suit une synchronisation qui vient d'être lancée. Un suivi précédent est
  // abandonné.
  start(read: () => Promise<SyncStatus>): void {
    const now = Date.now();
    this.watch = { read, startedAt: now, nextAt: now + SYNC_POLL_MS, reading: false };
    this.schedule();
  }

  stop(): void {
    this.watch = null;
    this.schedule();
  }

  // App au premier plan, ou non.
  setActive(active: boolean): void {
    this.active = active;
    this.schedule();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    const { watch } = this;
    // Une seule lecture à la fois : celle en cours programme la suivante.
    if (!watch || !this.active || watch.reading) return;
    this.timer = setTimeout(() => this.poll(watch), Math.max(0, watch.nextAt - Date.now()));
  }

  private async poll(watch: Watch): Promise<void> {
    const now = Date.now();
    if (now - watch.startedAt > SYNC_MAX_MS) {
      this.stop();
      return;
    }
    watch.nextAt = now + SYNC_POLL_MS;
    watch.reading = true;
    let status: SyncStatus = null;
    let over: boolean;
    try {
      status = await watch.read();
      over = status !== null;
    } catch (e: any) {
      // Serveur en veille : on ne le réveille pas pour si peu. Session
      // perdue : l'app n'est plus connectée. Le reste (réseau coupé...) est
      // passager.
      over = e?.status === 502 || e?.sessionExpired === true;
    }
    watch.reading = false;
    // Remplacé ou arrêté pendant la lecture.
    if (this.watch !== watch) return;
    if (over) this.stop();
    else this.schedule();
    if (status !== null) this.onFinished(status);
  }
}
