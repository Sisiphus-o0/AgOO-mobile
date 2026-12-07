// File d'attente des envois, enregistrée sur l'appareil.
//
// Chaque fichier choisi est rangé dans un dossier de l'app (il survit à
// la fermeture de l'app, contrairement au cache du sélecteur), puis
// envoyé à son tour, un à la fois. La file est enregistrée à chaque
// changement d'état : si l'app est fermée ou tuée pendant un envoi, il
// reprend au lancement suivant, là où le serveur s'est arrêté
// (uploadFile avec resume, voir agoo.ts).
//
// Comme agoo.ts, ce module n'a aucune dépendance à l'exécution :
// stockage, fichiers et notification lui sont fournis (src/uploads.ts
// pour l'app, des faux pour les tests).
import type { AgooApi } from './agoo';

export type UploadState = 'queued' | 'running' | 'failed';
// Cause d'un échec : réseau coupé ou serveur indisponible (nouvel essai
// automatique), fichier déjà présent (proposer de le remplacer), autre.
export type UploadFailure = 'network' | 'unavailable' | 'conflict' | 'error';

export type UploadEntry = {
  id: string;
  account: string; // compte auquel l'envoi appartient
  name: string;
  folder: string; // dossier de destination ('' = racine)
  remotePath: string;
  localUri: string; // copie rangée dans le dossier de l'app
  size?: number; // en octets ; inconnue dans les listes d'avant
  override: boolean;
  created: boolean; // l'envoi existe côté serveur : reprise possible
  state: UploadState;
  failure?: UploadFailure;
  error?: string;
  addedAt: number;
};

export type UploadProgress = { sent: number; total: number };

export type QueueSnapshot = {
  entries: UploadEntry[];
  progress: Record<string, UploadProgress>;
};

export interface QueueStore {
  load(): UploadEntry[];
  save(entries: UploadEntry[]): void;
}

export interface QueueFiles {
  // Range le fichier choisi dans le dossier de l'app (sous le nom id) et
  // renvoie son URI.
  keep(pickedUri: string, id: string): string;
  discard(localUri: string): void;
  // Supprime les fichiers rangés qui ne sont plus dans la file.
  removeOrphans(keep: string[]): void;
}

// Notification système pendant les envois (Android), facultative.
export interface TransferNotifier {
  update(info: { title: string; text: string; progress: number | null }): void;
  stop(): void;
}

// Compte du mode démo : ses envois ne sont jamais enregistrés.
export const DEMO_ACCOUNT = 'demo';

// Compte auquel appartiennent les envois : serveur, espace (segment du
// lien personnel, là où partent les envois) et identifiant. Deux espaces
// du même serveur sont deux comptes, même avec le même identifiant : les
// envois de l'un ne doivent jamais partir vers l'autre.
export function accountKey(cfg: { baseUrl: string; user: string; login: string }): string {
  return JSON.stringify([cfg.baseUrl, cfg.user, cfg.login]);
}

// Après l'annulation d'un envoi, faut-il supprimer le fichier distant ?
// Seulement si l'envoi l'a créé (created) sans remplacer un fichier
// existant. Pour un remplacement, supprimer effacerait aussi le fichier
// d'origine, que le serveur n'a peut-être pas encore touché : on le laisse.
export function shouldDeleteRemoteAfterCancel(entry: UploadEntry): boolean {
  return entry.created && !entry.override;
}

// Le serveur ne répond pas : instance qui ne se réveille pas (502), ou
// intermédiaire qui ne la joint pas (503, 504).
const UNAVAILABLE_STATUSES = new Set([502, 503, 504]);

function failureOf(e: any): UploadFailure {
  if (e?.conflict) return 'conflict';
  if (e?.network) return 'network';
  return UNAVAILABLE_STATUSES.has(e?.status) ? 'unavailable' : 'error';
}

// Échec passager : l'envoi repart de lui-même, sans rien demander.
function restartsAlone(entry: UploadEntry): boolean {
  return (
    entry.state === 'failed' && (entry.failure === 'network' || entry.failure === 'unavailable')
  );
}

// Octets qui doivent encore partir vers le serveur : les envois en attente
// (ou qui repartiront d'eux-mêmes) et le reste de celui en cours. Un envoi
// de taille inconnue ne compte pas.
export function pendingBytes(
  entries: UploadEntry[],
  progress: Record<string, UploadProgress>
): number {
  return entries
    .filter((e) => e.state !== 'failed' || restartsAlone(e))
    .map((e) => (Number.isFinite(e.size) ? Number(e.size) : 0) - (progress[e.id]?.sent ?? 0))
    .reduce((sum, left) => sum + Math.max(0, left), 0);
}

type Deps = {
  store: QueueStore;
  files: QueueFiles;
  notifier?: TransferNotifier;
  newId?: () => string;
  now?: () => number;
};

// Message d'échec enregistré et affiché : celui d'une AgooError (rédigé
// pour l'utilisateur, sans URL ni détail interne), sinon un message
// générique. Reconnue par son nom : ce module n'importe rien d'agoo.ts à
// l'exécution.
function errorMessage(e: any): string {
  return e instanceof Error && e.name === 'AgooError' ? e.message : "L'envoi a échoué.";
}

export class TransferQueue {
  private entries: UploadEntry[] = [];
  private progress: Record<string, UploadProgress> = {};
  private snapshot: QueueSnapshot;
  private listeners = new Set<() => void>();
  private doneListeners = new Set<(entry: UploadEntry) => void>();
  private client: AgooApi | null = null;
  private account: string | null = null;
  private running: { id: string; client: AgooApi; abort: AbortController } | null = null;
  private readonly deps: Deps;

  constructor(deps: Deps) {
    this.deps = deps;
    let loaded: UploadEntry[] | null = null;
    try {
      loaded = deps.store.load();
    } catch {
      // File illisible : elle repart vide, mais on ne supprime aucun
      // fichier en attente (il serait perdu si la lecture échouait par
      // accident).
    }
    if (loaded) {
      // Un envoi « en cours » à l'ouverture a été interrompu (app fermée) :
      // il repartira dès qu'un client sera disponible.
      this.entries = loaded.map((e) => (e.state === 'running' ? { ...e, state: 'queued' } : e));
      try {
        deps.files.removeOrphans(this.entries.map((e) => e.localUri));
      } catch {
        // nettoyage au mieux
      }
    }
    this.snapshot = { entries: this.entries, progress: this.progress };
  }

  // --- Lecture (useSyncExternalStore) ---

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): QueueSnapshot => this.snapshot;

  // Envoi terminé (confirmation, rechargement du dossier).
  addDoneListener(listener: (entry: UploadEntry) => void): () => void {
    this.doneListeners.add(listener);
    return () => {
      this.doneListeners.delete(listener);
    };
  }

  // --- Compte et client ---

  // Client connecté, ou null (déconnecté, session expirée). Seuls les
  // envois du compte donné sont traités ; sans client, le dernier compte
  // reste celui des fichiers ajoutés (session expirée). Un envoi en cours avec un autre
  // client (session expirée, autre compte) est arrêté et remis en file :
  // il reprendra avec le bon client.
  setClient(client: AgooApi | null, account: string | null): void {
    this.client = client;
    if (client && account) this.account = account;
    if (this.running && this.running.client !== client) this.running.abort.abort();
    if (client) this.retryNetworkFailures();
    this.pump();
  }

  // Un autre compte s'est connecté sur l'appareil : les envois de
  // l'ancien compte sont abandonnés (ils ne doivent jamais partir vers un
  // autre compte).
  forgetOtherAccounts(account: string): void {
    this.drop((e) => e.account !== account);
  }

  // Déconnexion : abandonne les envois du compte (ou tous), copies
  // locales comprises. Plus rien n'entre dans la file jusqu'à la prochaine
  // connexion : un fichier choisi juste avant ne part pas après coup.
  clear(account?: string): void {
    if (account === undefined || account === this.account) this.account = null;
    this.drop((e) => account === undefined || e.account === account);
  }

  // --- Actions ---

  enqueue(input: {
    name: string;
    folder: string;
    remotePath: string;
    pickedUri: string;
    override: boolean;
    size?: number;
  }): UploadEntry {
    if (!this.account) throw new Error('Aucun compte connecté');
    const id =
      this.deps.newId?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const entry: UploadEntry = {
      id,
      account: this.account,
      name: input.name,
      folder: input.folder,
      remotePath: input.remotePath,
      localUri: this.deps.files.keep(input.pickedUri, id),
      size: input.size,
      override: input.override,
      created: false,
      state: 'queued',
      addedAt: this.deps.now?.() ?? Date.now(),
    };
    this.entries = [...this.entries, entry];
    this.commit();
    this.pump();
    return entry;
  }

  // Nouvel essai d'un envoi qui a échoué (override : remplacer le fichier
  // distant existant).
  retry(id: string, opts: { override?: boolean } = {}): void {
    const entry = this.find(id);
    if (!entry || entry.state !== 'failed') return;
    this.patch(id, {
      state: 'queued',
      failure: undefined,
      error: undefined,
      override: opts.override ?? entry.override,
    });
    this.pump();
  }

  // Remet en file les envois coupés par le réseau ou par un serveur
  // indisponible (retour dans l'app, nouvelle connexion, dossier relu), ou
  // seulement ceux que `which` désigne (voir uploadRetry.ts).
  retryNetworkFailures(which: (entry: UploadEntry) => boolean = restartsAlone): void {
    if (!this.entries.some(which)) return;
    this.entries = this.entries.map((e) =>
      which(e) ? { ...e, state: 'queued', failure: undefined, error: undefined } : e
    );
    this.commit();
    this.pump();
  }

  // Retire un envoi de la file (et l'arrête s'il est en cours). Renvoie
  // l'envoi retiré : shouldDeleteRemoteAfterCancel dit si l'appelant peut
  // supprimer le fichier distant incomplet.
  remove(id: string): UploadEntry | null {
    const entry = this.find(id);
    if (!entry) return null;
    this.drop((e) => e.id === id);
    return entry;
  }

  // --- Traitement ---

  private pump(): void {
    if (this.running) return;
    const client = this.client;
    const next = client
      ? this.entries.find((e) => e.state === 'queued' && e.account === this.account)
      : undefined;
    if (!client || !next) {
      this.deps.notifier?.stop();
      return;
    }
    void this.run(next, client);
  }

  private async run(entry: UploadEntry, client: AgooApi): Promise<void> {
    const abort = new AbortController();
    this.running = { id: entry.id, client, abort };
    this.patch(entry.id, { state: 'running', failure: undefined, error: undefined });
    this.notify(entry, null);

    let lastPercent = -1;
    try {
      await client.uploadFile(entry.remotePath, entry.localUri, {
        override: entry.override,
        resume: entry.created,
        signal: abort.signal,
        onCreated: () => {
          if (this.find(entry.id)?.created === false) this.patch(entry.id, { created: true });
        },
        onProgress: (sent, total) => {
          // Pas plus d'une mise à jour par point de pourcentage.
          const percent = total > 0 ? Math.floor((sent / total) * 100) : 100;
          if (percent === lastPercent || !this.find(entry.id)) return;
          lastPercent = percent;
          this.progress = { ...this.progress, [entry.id]: { sent, total } };
          this.emit();
          this.notify(entry, total > 0 ? sent / total : null);
        },
      });
      if (this.find(entry.id)) {
        this.discardEntries([entry]);
        this.doneListeners.forEach((listener) => listener(entry));
      }
    } catch (e: any) {
      // Session perdue : ce client ne sert plus. L'app ne le retire
      // (setClient) qu'au rendu suivant ; d'ici là, les autres envois de la
      // file échoueraient tous avec lui.
      if (e?.sessionExpired && this.client === client) this.client = null;
      // Envoi retiré entre-temps (annulé, déconnexion) : plus rien à faire.
      if (this.find(entry.id)) {
        if (e?.cancelled || e?.sessionExpired) {
          // Arrêté pour changer de client, ou session perdue : il
          // reprendra avec le prochain client.
          this.patch(entry.id, { state: 'queued' });
        } else {
          this.patch(entry.id, { state: 'failed', failure: failureOf(e), error: errorMessage(e) });
        }
      }
    } finally {
      this.running = null;
      this.pump();
    }
  }

  // Retire de la file les envois choisis (et arrête celui en cours s'il
  // en fait partie).
  private drop(predicate: (e: UploadEntry) => boolean): void {
    const dropped = this.entries.filter(predicate);
    if (dropped.length === 0) return;
    if (this.running && dropped.some((e) => e.id === this.running?.id)) this.running.abort.abort();
    this.discardEntries(dropped);
    if (!this.running) this.pump();
  }

  // Sort des envois de la file, copies locales comprises. La file est
  // enregistrée avant la suppression des copies : une app tuée entre les
  // deux laisse un fichier en trop (nettoyé au lancement suivant), jamais un
  // envoi sans fichier.
  private discardEntries(removed: UploadEntry[]): void {
    const ids = new Set(removed.map((e) => e.id));
    this.entries = this.entries.filter((e) => !ids.has(e.id));
    ids.forEach((id) => this.forgetProgress(id));
    this.commit();
    removed.forEach((e) => this.discardFile(e.localUri));
  }

  private notify(entry: UploadEntry, progress: number | null): void {
    const waiting = this.entries.filter(
      (e) => e.state === 'queued' && e.account === entry.account && e.id !== entry.id
    ).length;
    const parts: string[] = [];
    if (progress !== null) parts.push(`${Math.floor(progress * 100)} %`);
    if (waiting > 0) parts.push(`${waiting} autre${waiting > 1 ? 's' : ''} en attente`);
    this.deps.notifier?.update({
      title: `Envoi de ${entry.name}`,
      text: parts.join(' · '),
      progress,
    });
  }

  private find(id: string): UploadEntry | undefined {
    return this.entries.find((e) => e.id === id);
  }

  private forgetProgress(id: string): void {
    if (!(id in this.progress)) return;
    const { [id]: _removed, ...rest } = this.progress;
    this.progress = rest;
  }

  private discardFile(uri: string): void {
    try {
      this.deps.files.discard(uri);
    } catch {
      // nettoyage au mieux
    }
  }

  private patch(id: string, changes: Partial<UploadEntry>): void {
    this.entries = this.entries.map((e) => (e.id === id ? { ...e, ...changes } : e));
    this.commit();
  }

  // Enregistre (sauf le mode démo) puis prévient l'interface.
  private commit(): void {
    try {
      this.deps.store.save(this.entries.filter((e) => e.account !== DEMO_ACCOUNT));
    } catch {
      // Enregistrement impossible : la file reste valable en mémoire.
    }
    this.emit();
  }

  private emit(): void {
    this.snapshot = { entries: this.entries, progress: this.progress };
    this.listeners.forEach((listener) => listener());
  }
}
