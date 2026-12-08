// Tests de la file d'envois enregistrée (src/transferQueue.ts).
// Le client, le stockage et les fichiers sont simulés : on vérifie l'ordre
// des envois, la reprise après une fermeture de l'app, les échecs et les
// annulations.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AgooClient,
  AgooError,
  type AgooApi,
  type FetchLike,
  type FileTransfer,
  type UploadOptions,
} from '../src/agoo.ts';
import {
  accountKey,
  DEMO_ACCOUNT,
  pendingBytes,
  shouldDeleteRemoteAfterCancel,
  TransferQueue,
  type QueueStore,
  type UploadEntry,
} from '../src/transferQueue.ts';

const ACCOUNT = 'https://agoo.example.com|alice';

type UploadCall = { remotePath: string; localUri: string; opts: UploadOptions };

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

// Faux client : chaque envoi attend qu'on le termine (finish/fail), ou se
// termine en erreur « annulé » si son signal se déclenche.
function fakeClient() {
  const calls: UploadCall[] = [];
  const pending: ReturnType<typeof deferred>[] = [];
  const client = {
    async uploadFile(remotePath: string, localUri: string, opts: UploadOptions = {}) {
      calls.push({ remotePath, localUri, opts });
      const d = deferred();
      pending.push(d);
      opts.signal?.addEventListener('abort', () =>
        d.reject(new AgooError('Envoi annulé', { cancelled: true }))
      );
      return d.promise;
    },
  } as unknown as AgooApi;
  return {
    client,
    calls,
    finish: async (i = pending.length - 1) => {
      pending[i].resolve();
      await tick();
    },
    fail: async (e: unknown, i = pending.length - 1) => {
      pending[i].reject(e);
      await tick();
    },
  };
}

// Vrai client, faux serveur : le client et la file ensemble.
function realClient(opts: {
  upload: FileTransfer['upload'];
  fetch: FetchLike;
  onSessionExpired?: (message: string) => void;
}) {
  let calls = 0;
  return new AgooClient(
    { baseUrl: 'https://agoo.example.com', user: 'alice', login: 'alice', password: 'secret' },
    {
      transfer: {
        fileSize: async () => 10,
        upload: opts.upload,
        download: async () => ({ status: 500 }),
        canResume: false,
        discardDownload: () => {},
      },
      fetch: async (url, init) => {
        // Une régression qui tournerait sans fin échoue au lieu de bloquer.
        calls += 1;
        if (calls > 100) throw new Error('trop de requêtes');
        return opts.fetch(url, init);
      },
      onSessionExpired: opts.onSessionExpired,
    }
  );
}

function memoryStore(initial: UploadEntry[] = []) {
  const saved: UploadEntry[][] = [];
  const store: QueueStore & { saved: UploadEntry[][]; failLoad?: boolean } = {
    saved,
    load() {
      if (store.failLoad) throw new Error('fichier illisible');
      return initial;
    },
    save(entries) {
      saved.push(entries);
    },
  };
  return store;
}

function fakeFiles() {
  const discarded: string[] = [];
  const orphanCalls: string[][] = [];
  return {
    discarded,
    orphanCalls,
    keep: (picked: string, id: string) => `file:///docs/agoo-uploads/${id}`,
    discard: (uri: string) => {
      discarded.push(uri);
    },
    removeOrphans: (keep: string[]) => {
      orphanCalls.push(keep);
    },
  };
}

function fakeNotifier() {
  const events: string[] = [];
  return {
    events,
    update: (info: { title: string; text: string; progress: number | null }) => {
      events.push(`update:${info.title}|${info.text}`);
    },
    stop: () => {
      events.push('stop');
    },
  };
}

function setup(opts: { initial?: UploadEntry[]; failLoad?: boolean } = {}) {
  const store = memoryStore(opts.initial);
  store.failLoad = opts.failLoad;
  const files = fakeFiles();
  const notifier = fakeNotifier();
  let n = 0;
  const queue = new TransferQueue({
    store,
    files,
    notifier,
    newId: () => `id${++n}`,
    now: () => 1000,
  });
  return { queue, store, files, notifier };
}

function add(
  queue: TransferQueue,
  name: string,
  folder = 'Documents',
  override = false,
  size?: number
) {
  return queue.enqueue({
    name,
    folder,
    remotePath: folder ? `${folder}/${name}` : name,
    pickedUri: `file:///cache/DocumentPicker/${name}`,
    override,
    size,
  });
}

function states(queue: TransferQueue): string[] {
  return queue.getSnapshot().entries.map((e) => e.state);
}

function lastSaved(store: ReturnType<typeof memoryStore>): UploadEntry[] {
  return store.saved[store.saved.length - 1];
}

function entry(partial: Partial<UploadEntry>): UploadEntry {
  return {
    id: 'old1',
    account: ACCOUNT,
    name: 'video.mp4',
    folder: 'Documents',
    remotePath: 'Documents/video.mp4',
    localUri: 'file:///docs/agoo-uploads/old1',
    override: false,
    created: false,
    state: 'queued',
    addedAt: 1,
    ...partial,
  };
}

describe("file d'envois", () => {
  it('envoie les fichiers un par un, dans l’ordre, et les retire une fois envoyés', async () => {
    const { queue, store, files } = setup();
    const server = fakeClient();
    const done: string[] = [];
    queue.addDoneListener((e) => done.push(e.name));
    queue.setClient(server.client, ACCOUNT);

    add(queue, 'a.pdf');
    add(queue, 'b.pdf');
    await tick();
    assert.equal(server.calls.length, 1, 'un seul envoi à la fois');
    assert.equal(server.calls[0].remotePath, 'Documents/a.pdf');
    assert.equal(server.calls[0].localUri, 'file:///docs/agoo-uploads/id1');
    assert.equal(server.calls[0].opts.resume, false);
    assert.deepEqual(
      queue.getSnapshot().entries.map((e) => e.state),
      ['running', 'queued']
    );

    await server.finish();
    assert.deepEqual(done, ['a.pdf']);
    assert.deepEqual(files.discarded, ['file:///docs/agoo-uploads/id1']);
    assert.equal(server.calls.length, 2);
    assert.equal(server.calls[1].remotePath, 'Documents/b.pdf');

    await server.finish();
    assert.deepEqual(done, ['a.pdf', 'b.pdf']);
    assert.deepEqual(queue.getSnapshot().entries, []);
    assert.deepEqual(lastSaved(store), []);
  });

  it('enregistre la file à chaque changement d’état, et note quand l’envoi existe côté serveur', async () => {
    const { queue, store } = setup();
    const server = fakeClient();
    queue.setClient(server.client, ACCOUNT);
    add(queue, 'a.pdf');
    await tick();
    assert.equal(lastSaved(store)[0].state, 'running');
    assert.equal(lastSaved(store)[0].created, false);

    server.calls[0].opts.onCreated?.();
    assert.equal(lastSaved(store)[0].created, true);

    // L'avancement n'est pas enregistré (seulement affiché).
    const saves = store.saved.length;
    server.calls[0].opts.onProgress?.(50, 100);
    assert.equal(store.saved.length, saves);
    assert.deepEqual(queue.getSnapshot().progress.id1, { sent: 50, total: 100 });
  });

  it('au lancement, reprend un envoi interrompu là où le serveur s’est arrêté', async () => {
    const { queue, files } = setup({
      initial: [entry({ state: 'running', created: true })],
    });
    // L'envoi interrompu redevient « en attente » ; ses fichiers sont gardés.
    assert.equal(queue.getSnapshot().entries[0].state, 'queued');
    assert.deepEqual(files.orphanCalls, [['file:///docs/agoo-uploads/old1']]);

    const server = fakeClient();
    queue.setClient(server.client, ACCOUNT);
    await tick();
    assert.equal(server.calls.length, 1);
    assert.equal(server.calls[0].opts.resume, true, 'reprise, pas un nouvel envoi');
  });

  it('ne supprime aucun fichier en attente si la file enregistrée est illisible', () => {
    const { files } = setup({ failLoad: true });
    assert.deepEqual(files.orphanCalls, []);
  });

  it('coupure réseau : échec, puis nouvel essai au retour dans l’app', async () => {
    const { queue } = setup();
    const server = fakeClient();
    queue.setClient(server.client, ACCOUNT);
    add(queue, 'a.pdf');
    await tick();
    server.calls[0].opts.onCreated?.();
    await server.fail(new AgooError('connexion impossible', { network: true }));

    const failed = queue.getSnapshot().entries[0];
    assert.equal(failed.state, 'failed');
    assert.equal(failed.failure, 'network');
    assert.equal(server.calls.length, 1, 'pas de nouvel essai immédiat');

    queue.retryNetworkFailures();
    await tick();
    assert.equal(server.calls.length, 2);
    assert.equal(server.calls[1].opts.resume, true);
  });

  it('fichier déjà présent : échec « conflit », puis remplacement sur demande', async () => {
    const { queue } = setup();
    const server = fakeClient();
    queue.setClient(server.client, ACCOUNT);
    add(queue, 'a.pdf');
    await tick();
    await server.fail(new AgooError('existe déjà', { status: 409, conflict: true }));
    assert.equal(queue.getSnapshot().entries[0].failure, 'conflict');

    // Un retour dans l'app ne relance pas un conflit.
    queue.retryNetworkFailures();
    await tick();
    assert.equal(server.calls.length, 1);

    queue.retry('id1', { override: true });
    await tick();
    assert.equal(server.calls.length, 2);
    assert.equal(server.calls[1].opts.override, true);
  });

  for (const status of [502, 503, 504]) {
    it(`serveur qui ne se réveille pas (${status}) : repart au retour dans l’app`, async () => {
      const { queue, store } = setup();
      const server = fakeClient();
      queue.setClient(server.client, ACCOUNT);
      add(queue, 'a.pdf');
      await tick();
      server.calls[0].opts.onCreated?.();
      await server.fail(new AgooError('réveil raté', { status }));
      assert.equal(queue.getSnapshot().entries[0].state, 'failed');
      assert.equal(queue.getSnapshot().entries[0].failure, 'unavailable');
      assert.equal(lastSaved(store)[0].failure, 'unavailable');
      assert.equal(server.calls.length, 1, 'pas de nouvel essai immédiat');

      queue.retryNetworkFailures();
      await tick();
      assert.deepEqual(states(queue), ['running']);
      assert.equal(server.calls[1].opts.resume, true);
      await server.finish();
      assert.deepEqual(states(queue), []);
    });
  }

  it('serveur indisponible, puis app relancée : repart dès la connexion', async () => {
    const { queue } = setup({
      initial: [entry({ state: 'failed', failure: 'unavailable', error: 'réveil raté' })],
    });
    const server = fakeClient();
    queue.setClient(server.client, ACCOUNT);
    await tick();
    assert.equal(server.calls.length, 1);
    assert.equal(queue.getSnapshot().entries[0].error, undefined);
  });

  it('autre erreur du serveur (500, 507) : échec ordinaire, rien ne repart seul', async () => {
    for (const status of [500, 507]) {
      const { queue } = setup();
      const server = fakeClient();
      queue.setClient(server.client, ACCOUNT);
      add(queue, 'a.pdf');
      await tick();
      await server.fail(new AgooError('erreur', { status }));
      assert.equal(queue.getSnapshot().entries[0].failure, 'error');
      queue.retryNetworkFailures();
      await tick();
      assert.equal(server.calls.length, 1);
    }
  });

  it('avec le vrai client, un serveur qui reste en veille n’échoue pas pour de bon', async () => {
    let asleep = false;
    const client = realClient({
      upload: async () => ({ status: asleep ? 502 : 204 }),
      fetch: async (url) => {
        if (url.endsWith('/cgi-bin/start-fb.cgi')) return new Response('', { status: 500 });
        if (url.endsWith('/api/login')) return new Response('T1');
        return new Response('', { status: asleep ? 502 : 201 });
      },
    });
    await client.login();
    asleep = true;
    const { queue } = setup();
    queue.setClient(client, ACCOUNT);
    add(queue, 'a.pdf');
    add(queue, 'b.pdf');
    for (let i = 0; i < 10; i++) await tick();
    assert.deepEqual(
      queue.getSnapshot().entries.map((e) => e.failure),
      ['unavailable', 'unavailable']
    );
    asleep = false;
    queue.retryNetworkFailures();
    for (let i = 0; i < 10; i++) await tick();
    assert.deepEqual(states(queue), []);
  });

  it('409 sans conflit de nom (position décalée) : échec ordinaire, pas « remplacer »', async () => {
    const { queue } = setup();
    const server = fakeClient();
    queue.setClient(server.client, ACCOUNT);
    add(queue, 'a.pdf');
    await tick();
    await server.fail(new AgooError('échec HTTP 409', { status: 409 }));
    assert.equal(queue.getSnapshot().entries[0].failure, 'error');
  });

  it('autre erreur : échec gardé dans la liste, avec son message', async () => {
    const { queue } = setup();
    const server = fakeClient();
    queue.setClient(server.client, ACCOUNT);
    add(queue, 'a.pdf');
    add(queue, 'b.pdf');
    await tick();
    await server.fail(new AgooError('Fichier local illisible (fichier introuvable)'));
    const [a, b] = queue.getSnapshot().entries;
    assert.equal(a.state, 'failed');
    assert.equal(a.failure, 'error');
    assert.equal(a.error, 'Fichier local illisible (fichier introuvable)');
    // La file continue avec le suivant.
    assert.equal(b.state, 'running');
    assert.equal(server.calls.length, 2);
  });

  it('erreur système : son texte (chemins...) n’est ni affiché ni enregistré', async () => {
    const { queue, store } = setup();
    const server = fakeClient();
    queue.setClient(server.client, ACCOUNT);
    add(queue, 'a.pdf');
    await tick();
    await server.fail(new Error('EACCES: /data/user/0/io.github.agoo/files/agoo-uploads/1'));
    const [a] = queue.getSnapshot().entries;
    assert.equal(a.state, 'failed');
    assert.equal(a.error, "L'envoi a échoué.");
    assert.ok(!JSON.stringify(store.saved).includes('/data/'));
  });

  it('session expirée : l’envoi attend la reconnexion, puis reprend', async () => {
    const { queue } = setup();
    const server = fakeClient();
    queue.setClient(server.client, ACCOUNT);
    add(queue, 'a.pdf');
    await tick();
    server.calls[0].opts.onCreated?.();
    // L'app retire le client, ce qui arrête l'envoi en cours.
    queue.setClient(null, null);
    await tick();
    assert.equal(queue.getSnapshot().entries[0].state, 'queued');

    const relogged = fakeClient();
    queue.setClient(relogged.client, ACCOUNT);
    await tick();
    assert.equal(relogged.calls.length, 1);
    assert.equal(relogged.calls[0].opts.resume, true);
  });

  it('erreur « session expirée » pendant l’envoi : remis en attente, sans échec', async () => {
    const { queue } = setup();
    const server = fakeClient();
    queue.setClient(server.client, ACCOUNT);
    add(queue, 'a.pdf');
    await tick();
    queue.setClient(null, null);
    await server.fail(new AgooError('Session expirée', { sessionExpired: true }), 0);
    assert.equal(queue.getSnapshot().entries[0].state, 'queued');
  });

  // Ordre réel dans l'app : l'erreur arrive d'abord, le client n'est retiré
  // qu'au rendu suivant. La file ne doit pas repartir avec lui entre-temps.
  it('session expirée avant le retrait du client : la file attend, puis reprend', async () => {
    const { queue } = setup();
    const server = fakeClient();
    queue.setClient(server.client, ACCOUNT);
    add(queue, 'a.pdf');
    add(queue, 'b.pdf');
    await tick();
    await server.fail(new AgooError('Session expirée', { sessionExpired: true }));
    assert.deepEqual(states(queue), ['queued', 'queued']);
    // Aucun envoi relancé, même pour un fichier ajouté à ce moment-là.
    add(queue, 'c.pdf');
    await tick();
    assert.equal(server.calls.length, 1);

    queue.setClient(null, null);
    const relogged = fakeClient();
    queue.setClient(relogged.client, ACCOUNT);
    for (let i = 0; i < 3; i++) {
      await tick();
      await relogged.finish();
    }
    assert.deepEqual(
      relogged.calls.map((c) => c.remotePath),
      ['Documents/a.pdf', 'Documents/b.pdf', 'Documents/c.pdf']
    );
    assert.deepEqual(states(queue), []);
  });

  it('session expirée pendant un envoi annulé : le suivant attend aussi', async () => {
    const { queue } = setup();
    // Client qui ne réagit pas à l'annulation : son erreur arrive après. Un
    // second envoi, en trop, resterait en cours.
    const d = deferred();
    let uploads = 0;
    const client = {
      uploadFile: () => {
        uploads += 1;
        return uploads === 1 ? d.promise : new Promise<void>(() => {});
      },
    } as unknown as AgooApi;
    queue.setClient(client, ACCOUNT);
    const first = add(queue, 'a.pdf');
    add(queue, 'b.pdf');
    await tick();
    queue.remove(first.id);
    d.reject(new AgooError('Session expirée', { sessionExpired: true }));
    await tick();
    assert.deepEqual(states(queue), ['queued']);
    assert.equal(uploads, 1);
  });

  it('session expirée d’un ancien client : le nouveau n’est pas arrêté', async () => {
    const { queue } = setup();
    const d = deferred();
    const old = { uploadFile: () => d.promise } as unknown as AgooApi;
    queue.setClient(old, ACCOUNT);
    add(queue, 'a.pdf');
    await tick();
    const relogged = fakeClient();
    queue.setClient(relogged.client, ACCOUNT);
    d.reject(new AgooError('Session expirée', { sessionExpired: true }));
    await tick();
    assert.deepEqual(states(queue), ['running']);
    assert.equal(relogged.calls.length, 1);
  });

  it('session expirée avec le vrai client : aucun envoi de la file n’échoue', async () => {
    const { queue } = setup();
    const expired: string[] = [];
    const client = realClient({
      // Chaque morceau reçoit 401 : la session expire au premier envoi.
      upload: async () => ({ status: 401 }),
      fetch: async (url) =>
        url.endsWith('/api/login')
          ? new Response('jeton', { status: 200 })
          : new Response('', { status: 201 }), // création TUS
      onSessionExpired: (message) => expired.push(message),
    });
    await client.login();
    queue.setClient(client, ACCOUNT);
    ['a.pdf', 'b.pdf', 'c.pdf'].forEach((name) => add(queue, name));
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(expired.length, 1);
    assert.deepEqual(states(queue), ['queued', 'queued', 'queued']);
  });

  it('annuler un envoi en cours l’arrête, le retire et supprime la copie locale', async () => {
    const { queue, files, store } = setup();
    const server = fakeClient();
    queue.setClient(server.client, ACCOUNT);
    add(queue, 'a.pdf');
    add(queue, 'b.pdf');
    await tick();
    server.calls[0].opts.onCreated?.();

    const removed = queue.remove('id1');
    assert.equal(removed?.created, true, "l'appelant sait qu'un fichier incomplet existe");
    assert.equal(server.calls[0].opts.signal?.aborted, true);
    await tick();
    assert.deepEqual(files.discarded, ['file:///docs/agoo-uploads/id1']);
    assert.deepEqual(
      lastSaved(store).map((e) => e.name),
      ['b.pdf']
    );
    // Le suivant part.
    assert.equal(server.calls.length, 2);
    assert.equal(server.calls[1].remotePath, 'Documents/b.pdf');
  });

  it('déconnexion : tout est abandonné ; un autre compte : ses envois sont oubliés', async () => {
    const { queue, files } = setup({
      initial: [
        entry({ id: 'bob1', account: 'https://agoo.example.com|bob', localUri: 'file:///x/bob1' }),
      ],
    });
    const server = fakeClient();
    queue.setClient(server.client, ACCOUNT);
    await tick();
    assert.equal(server.calls.length, 0, "les envois d'un autre compte ne partent jamais");

    queue.forgetOtherAccounts(ACCOUNT);
    assert.deepEqual(files.discarded, ['file:///x/bob1']);

    add(queue, 'a.pdf');
    await tick();
    queue.clear();
    assert.equal(server.calls[0].opts.signal?.aborted, true);
    assert.deepEqual(queue.getSnapshot().entries, []);
  });

  it('mode démo : les envois ne sont pas enregistrés, ceux du compte réel restent', async () => {
    const { queue, store } = setup({ initial: [entry({})] });
    const demo = fakeClient();
    queue.setClient(demo.client, DEMO_ACCOUNT);
    add(queue, 'demo.txt', '');
    await tick();
    assert.equal(demo.calls.length, 1);
    assert.equal(demo.calls[0].remotePath, 'demo.txt');
    assert.deepEqual(
      lastSaved(store).map((e) => e.id),
      ['old1'],
      "l'envoi de démo n'est pas écrit sur l'appareil"
    );

    queue.clear(DEMO_ACCOUNT);
    assert.deepEqual(
      queue.getSnapshot().entries.map((e) => e.id),
      ['old1']
    );
  });

  it('notification : affichée pendant les envois, retirée quand la file est vide', async () => {
    const { queue, notifier } = setup();
    const server = fakeClient();
    queue.setClient(server.client, ACCOUNT);
    notifier.events.length = 0;
    add(queue, 'a.pdf');
    add(queue, 'b.pdf');
    await tick();
    server.calls[0].opts.onProgress?.(25, 100);
    assert.deepEqual(notifier.events, [
      'update:Envoi de a.pdf|',
      'update:Envoi de a.pdf|25 % · 1 autre en attente',
    ]);
    await server.finish();
    assert.equal(
      notifier.events.at(-1),
      'update:Envoi de b.pdf|',
      "pas d'arrêt entre deux fichiers"
    );
    await server.finish();
    assert.equal(notifier.events.at(-1), 'stop');
  });
});

describe('session perdue par une autre requête', () => {
  it('l’envoi en cours aboutit, les suivants attendent la reconnexion', async () => {
    let listRefused = false;
    const client = realClient({
      upload: async () => {
        // Pendant cet envoi, la lecture d'un dossier perd la session.
        if (!listRefused) {
          listRefused = true;
          await assert.rejects(client.listResources(''));
        }
        return { status: 204 };
      },
      fetch: async (url) => {
        if (url.endsWith('/api/login')) return new Response('T1');
        return new Response('', { status: url.includes('/api/resources/') ? 401 : 201 });
      },
    });
    await client.login();
    const { queue } = setup();
    queue.setClient(client, ACCOUNT);
    for (const name of ['a', 'b', 'c']) add(queue, name);
    for (let i = 0; i < 20; i++) await tick();
    // 'a' est parti ; l'app n'a pas encore retiré le client.
    assert.deepEqual(
      queue.getSnapshot().entries.map((e) => [e.name, e.state]),
      [
        ['b', 'queued'],
        ['c', 'queued'],
      ]
    );
  });
});

describe('session renouvelée pendant la file', () => {
  it('le jeton expire à chaque envoi : la file va au bout, sans échec', async () => {
    let logins = 0;
    let valid = '';
    const accepts = (headers: unknown) => (headers as Record<string, string>)['X-Auth'] === valid;
    const expired: string[] = [];
    const client = realClient({
      upload: async (_url, _file, o) => {
        const status = accepts(o.headers) ? 204 : 401;
        // Le jeton qui vient de servir n'est plus valable ensuite.
        if (status === 204) valid = 'aucun';
        return { status };
      },
      fetch: async (url, init) => {
        if (url.endsWith('/api/login')) {
          valid = `T${++logins}`;
          return new Response(valid);
        }
        return new Response('', { status: accepts(init.headers) ? 201 : 401 });
      },
      onSessionExpired: (message) => expired.push(message),
    });
    await client.login();
    const { queue, files } = setup();
    const failures: string[] = [];
    queue.subscribe(() => {
      for (const e of queue.getSnapshot().entries) if (e.state === 'failed') failures.push(e.name);
    });
    queue.setClient(client, ACCOUNT);
    for (const name of ['a', 'b', 'c']) add(queue, name);
    for (let i = 0; i < 20 && states(queue).length > 0; i++) await tick();
    assert.deepEqual(states(queue), []);
    assert.deepEqual(failures, []);
    assert.deepEqual(expired, []);
    assert.equal(files.discarded.length, 3);
    assert.equal(logins, 3); // la première, puis une par jeton expiré
  });
});

describe('taille des envois en file', () => {
  it('la taille donnée est enregistrée, et reste facultative', () => {
    const { queue, store } = setup();
    queue.setClient(fakeClient().client, ACCOUNT);
    add(queue, 'a.pdf', '', false, 1_500);
    add(queue, 'b.pdf');
    assert.deepEqual(
      lastSaved(store).map((e) => e.size),
      [1_500, undefined]
    );
  });

  it('compte ce qui va partir : en attente, et le reste de celui en cours', () => {
    const entries = [
      entry({ id: 'a', state: 'running', size: 100 }),
      entry({ id: 'b', state: 'queued', size: 30 }),
      entry({ id: 'c', state: 'queued' }), // ancienne liste : taille inconnue
    ];
    assert.equal(pendingBytes(entries, {}), 130);
    assert.equal(pendingBytes(entries, { a: { sent: 60, total: 100 } }), 70);
    // Avancement incohérent : jamais de place « rendue ».
    assert.equal(pendingBytes(entries, { a: { sent: 500, total: 500 } }), 30);
    assert.equal(pendingBytes([], {}), 0);
  });

  it('un échec compte s’il repart de lui-même, pas s’il attend une décision', () => {
    const failed = (failure: UploadEntry['failure']) =>
      pendingBytes([entry({ state: 'failed', failure, size: 10 })], {});
    assert.equal(failed('network'), 10);
    assert.equal(failed('unavailable'), 10);
    assert.equal(failed('conflict'), 0);
    assert.equal(failed('error'), 0);
  });

  it('taille illisible dans une liste enregistrée : ignorée', () => {
    for (const size of ['12', null, NaN, -5]) {
      assert.equal(pendingBytes([entry({ size: size as never })], {}), 0);
    }
  });
});

describe('fichiers choisis avant la fin de la session', () => {
  it('session perdue : le fichier entre dans la file et attend la reconnexion', () => {
    const { queue } = setup();
    queue.setClient(fakeClient().client, ACCOUNT);
    queue.setClient(null, ACCOUNT);
    add(queue, 'a.pdf');
    assert.deepEqual(states(queue), ['queued']);
  });

  it('déconnexion : plus rien n’entre dans la file', () => {
    const { queue } = setup();
    queue.setClient(fakeClient().client, ACCOUNT);
    queue.clear();
    // L'app ne change de compte qu'un peu après.
    queue.setClient(null, ACCOUNT);
    assert.throws(() => add(queue, 'a.pdf'));
    queue.setClient(fakeClient().client, ACCOUNT);
    add(queue, 'a.pdf');
    assert.deepEqual(states(queue), ['running']);
  });

  it('démo quittée : plus rien n’y entre ; quitter la démo ne ferme pas le vrai compte', () => {
    const { queue } = setup();
    queue.setClient(fakeClient().client, DEMO_ACCOUNT);
    queue.clear(DEMO_ACCOUNT);
    assert.throws(() => add(queue, 'a.pdf'));
    queue.setClient(fakeClient().client, ACCOUNT);
    queue.clear(DEMO_ACCOUNT);
    add(queue, 'a.pdf');
    assert.deepEqual(states(queue), ['running']);
  });
});

describe('app tuée à la fin d’un envoi', () => {
  it('la file est enregistrée avant la suppression de la copie : jamais d’envoi sans fichier', async () => {
    const order: string[] = [];
    const server = fakeClient();
    const queue = new TransferQueue({
      store: { load: () => [], save: (entries) => order.push(`enregistre ${entries.length}`) },
      files: { ...fakeFiles(), discard: (uri) => order.push(`supprime ${uri}`) },
      newId: () => 'id1',
    });
    queue.setClient(server.client, ACCOUNT);
    add(queue, 'a.pdf');
    await tick();
    order.length = 0;
    await server.finish();
    assert.deepEqual(order, ['enregistre 0', 'supprime file:///docs/agoo-uploads/id1']);

    add(queue, 'b.pdf');
    order.length = 0;
    queue.clear();
    assert.deepEqual(order.slice(0, 2), ['enregistre 0', 'supprime file:///docs/agoo-uploads/id1']);
  });
});

describe('annulation et fichier distant', () => {
  it('supprime le fichier incomplet créé par un envoi annulé', () => {
    assert.equal(shouldDeleteRemoteAfterCancel(entry({ created: true })), true);
  });

  it('ne supprime rien si l’envoi n’a pas encore été créé côté serveur', () => {
    assert.equal(shouldDeleteRemoteAfterCancel(entry({ created: false })), false);
  });

  it('remplacement annulé : ne supprime pas, le fichier d’origine serait effacé avec', () => {
    assert.equal(shouldDeleteRemoteAfterCancel(entry({ created: true, override: true })), false);
  });
});

describe('compte des envois', () => {
  const alice = { baseUrl: 'https://agoo.example.com', user: 'alice', login: 'moi@example.com' };

  it('même serveur, même espace, même identifiant : même compte', () => {
    assert.equal(accountKey(alice), accountKey({ ...alice }));
  });

  it('deux espaces du même serveur avec le même identifiant : deux comptes', () => {
    assert.notEqual(accountKey(alice), accountKey({ ...alice, user: 'bureau' }));
  });

  it('pas de confusion quand un champ contient le séparateur', () => {
    assert.notEqual(
      accountKey({ baseUrl: 'https://s', user: 'a|b', login: 'c' }),
      accountKey({ baseUrl: 'https://s', user: 'a', login: 'b|c' })
    );
  });

  it('se connecter à l’autre espace abandonne les envois du premier', async () => {
    const bureau = accountKey({ ...alice, user: 'bureau' });
    const { queue, files } = setup({
      initial: [entry({ id: 'p1', account: accountKey(alice), localUri: 'file:///x/p1' })],
    });
    queue.forgetOtherAccounts(bureau);
    assert.deepEqual(queue.getSnapshot().entries, []);
    assert.deepEqual(files.discarded, ['file:///x/p1']);
  });
});
