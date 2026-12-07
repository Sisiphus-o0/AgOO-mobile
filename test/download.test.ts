// Tests du téléchargement en cours (src/download.ts) : avancement, annulation,
// partage qui attend le déverrouillage. Client, partage et notification sont
// simulés.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AgooError, type AgooApi, type DownloadOptions, type LocalFile } from '../src/agoo.ts';
import {
  DownloadManager,
  downloadFraction,
  untilAborted,
  type DownloadSnapshot,
} from '../src/download.ts';

const VIDEO = { path: '/Docs/video.mp4', name: 'video.mp4', size: 1_000 };
const PHOTO = { path: '/photo.jpg', name: 'photo.jpg', size: 10 };
const FILE = { uri: 'file:///cache/agoo-downloads/1/video.mp4' };

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

// Faux client : chaque téléchargement attend qu'on le termine. `stubborn` :
// il ne s'arrête pas quand on l'annule (cela arrive, sur Android).
function fakeClient({ stubborn = false } = {}) {
  const calls: {
    path: string;
    opts: DownloadOptions;
    finish: (file?: LocalFile) => Promise<void>;
    fail: (e: unknown) => Promise<void>;
  }[] = [];
  const client = {
    downloadFile(path: string, _name: string, opts: DownloadOptions = {}) {
      return new Promise<LocalFile>((resolve, reject) => {
        calls.push({
          path,
          opts,
          finish: async (file = FILE) => {
            resolve(file);
            await tick();
          },
          fail: async (e) => {
            reject(e);
            await tick();
          },
        });
        if (stubborn) return;
        opts.signal?.addEventListener('abort', () =>
          reject(new AgooError('Transfert annulé', { cancelled: true }))
        );
      });
    },
  } as unknown as AgooApi;
  return { client, calls };
}

function setup({ shareAvailable = true } = {}) {
  const shared: string[] = [];
  const discarded: string[] = [];
  const notifications: string[] = [];
  const manager = new DownloadManager({
    share: async (uri) => {
      shared.push(uri);
      return shareAvailable;
    },
    discard: (uri) => discarded.push(uri),
    notifier: {
      update: ({ title, text, progress }) => notifications.push(`${title}|${text}|${progress}`),
      stop: () => notifications.push('stop'),
    },
  });
  return { manager, shared, discarded, notifications };
}

describe('téléchargement', () => {
  it('reçu, puis partagé ; la notification ne dure que le temps de recevoir', async () => {
    const { manager, shared, discarded, notifications } = setup();
    const { client, calls } = fakeClient();
    const outcome = manager.start(client, VIDEO);
    assert.equal(calls[0].path, VIDEO.path);
    assert.equal(manager.getSnapshot()?.name, 'video.mp4');
    await calls[0].finish();
    assert.equal(await outcome, 'shared');
    assert.deepEqual(shared, [FILE.uri]);
    assert.deepEqual(discarded, []); // gardé : l'app qui le reçoit peut le lire plus tard
    assert.equal(manager.getSnapshot(), null);
    assert.equal(notifications[0], 'Téléchargement de video.mp4||null');
    assert.equal(notifications.at(-1), 'stop');
  });

  it('partage indisponible : le dit à l’appelant', async () => {
    const { manager } = setup({ shareAvailable: false });
    const { client, calls } = fakeClient();
    const outcome = manager.start(client, VIDEO);
    await calls[0].finish();
    assert.equal(await outcome, 'unavailable');
  });

  it('échec : l’erreur remonte, un autre peut partir', async () => {
    const { manager, shared, notifications } = setup();
    const { client, calls } = fakeClient();
    const outcome = manager.start(client, VIDEO);
    const error = new AgooError('introuvable', { status: 404 });
    const rejected = assert.rejects(outcome, (e) => e === error);
    await calls[0].fail(error);
    await rejected;
    assert.equal(manager.getSnapshot(), null);
    assert.equal(notifications.at(-1), 'stop');
    const second = manager.start(client, PHOTO);
    await calls[1].finish();
    assert.equal(await second, 'shared');
    assert.equal(shared.length, 1);
  });

  it('un seul à la fois', async () => {
    const { manager } = setup();
    const { client, calls } = fakeClient();
    const first = manager.start(client, VIDEO);
    assert.equal(manager.busyWith, 'video.mp4');
    assert.equal(await manager.start(client, PHOTO), 'busy');
    assert.equal(calls.length, 1);
    assert.equal(manager.getSnapshot()?.name, 'video.mp4');
    await calls[0].finish();
    assert.equal(await first, 'shared');
    assert.equal(manager.busyWith, null);
  });
});

describe('avancement', () => {
  function following() {
    const s = setup();
    const { client, calls } = fakeClient();
    const seen: (DownloadSnapshot | null)[] = [];
    s.manager.subscribe(() => seen.push(s.manager.getSnapshot()));
    void s.manager.start(client, VIDEO);
    seen.length = 0;
    return { ...s, seen, progress: calls[0].opts.onProgress! };
  }

  it('suit les octets reçus, à l’écran et dans la notification', () => {
    const { seen, notifications, progress } = following();
    progress(250, 2_000);
    assert.deepEqual(seen.at(-1), {
      path: VIDEO.path,
      name: VIDEO.name,
      received: 250,
      total: 2_000,
    });
    assert.equal(notifications.at(-1), 'Téléchargement de video.mp4|12 %|0.125');
  });

  it('taille inconnue du serveur (-1) : celle de la liste', () => {
    const { seen, progress } = following();
    progress(500, -1);
    assert.equal(seen.at(-1)?.total, 1_000);
    progress(600, 0);
    assert.equal(seen.at(-1)?.total, 1_000);
  });

  it('pas plus d’une mise à jour par point de pourcentage', () => {
    const { seen, progress } = following();
    for (let i = 0; i <= 10_000; i++) progress(i, 10_000);
    assert.ok(seen.length <= 101, `${seen.length} mises à jour`);
    assert.equal(seen.at(-1)?.received, 10_000);
  });

  it('taille vraiment inconnue : pas plus d’une mise à jour par Mo', async () => {
    const s = setup();
    const { client, calls } = fakeClient();
    void s.manager.start(client, { ...VIDEO, size: 0 });
    let updates = 0;
    s.manager.subscribe(() => (updates += 1));
    for (let i = 0; i < 5 * 1024; i++) calls[0].opts.onProgress!(i * 1024, -1);
    assert.ok(updates <= 5, `${updates} mises à jour`);
    assert.equal(s.manager.getSnapshot()?.total, null);
    assert.equal(s.notifications.at(-1), 'Téléchargement de video.mp4||null');
  });

  it('reparti de zéro (reconnexion) : l’avancement le montre', () => {
    const { seen, progress } = following();
    progress(800, 1_000);
    progress(0, 1_000);
    assert.equal(seen.at(-1)?.received, 0);
  });

  it('fraction : entre 0 et 1, ou inconnue', () => {
    const fraction = (received: number, total: number | null) =>
      downloadFraction({ path: '', name: '', received, total });
    assert.equal(fraction(0, 10), 0);
    assert.equal(fraction(5, 10), 0.5);
    assert.equal(fraction(10, 10), 1);
    assert.equal(fraction(5, null), null);
    // La liste n'est plus à jour : le fichier est plus gros qu'annoncé.
    assert.equal(fraction(11, 10), null);
  });
});

describe('annulation', () => {
  for (const stubborn of [false, true]) {
    const name = stubborn ? 'transfert natif qui ne rend pas la main' : 'transfert qui s’arrête';

    it(`pendant (${name}) : aussitôt, sans erreur, et un autre peut partir`, async () => {
      const { manager, shared, discarded, notifications } = setup();
      const { client, calls } = fakeClient({ stubborn });
      const outcome = manager.start(client, VIDEO);
      calls[0].opts.onProgress!(100, 1_000);
      manager.cancel();
      assert.equal(calls[0].opts.signal?.aborted, true);
      assert.equal(manager.getSnapshot(), null);
      assert.equal(manager.busyWith, null);
      assert.equal(notifications.at(-1), 'stop');
      assert.equal(await outcome, 'cancelled');

      const second = manager.start(client, PHOTO);
      assert.equal(manager.getSnapshot()?.name, 'photo.jpg');
      // Le premier donne encore signe de vie : sans effet.
      calls[0].opts.onProgress!(900, 1_000);
      assert.equal(manager.getSnapshot()?.name, 'photo.jpg');
      assert.equal(manager.getSnapshot()?.received, 0);
      await calls[0].finish();
      assert.equal(manager.busyWith, 'photo.jpg');
      assert.deepEqual(shared, []);
      if (stubborn) assert.deepEqual(discarded, [FILE.uri]); // arrivé quand même : jeté

      await calls[1].finish({ uri: 'file:///cache/agoo-downloads/2/photo.jpg' });
      assert.equal(await second, 'shared');
    });
  }

  it('erreur arrivée après l’annulation : ignorée', async () => {
    const { manager } = setup();
    const { client, calls } = fakeClient({ stubborn: true });
    const outcome = manager.start(client, VIDEO);
    manager.cancel();
    await calls[0].fail(new Error('trop tard'));
    assert.equal(await outcome, 'cancelled');
  });

  it('avant et après un téléchargement : sans effet', async () => {
    const { manager, shared, discarded } = setup();
    const { client, calls } = fakeClient();
    manager.cancel();
    const outcome = manager.start(client, VIDEO);
    await calls[0].finish();
    assert.equal(await outcome, 'shared');
    manager.cancel();
    assert.deepEqual(shared, [FILE.uri]);
    assert.deepEqual(discarded, []);
  });

  it('au moment même où il se termine : pas de partage, fichier jeté', async () => {
    const { manager, shared, discarded } = setup();
    const { client, calls } = fakeClient({ stubborn: true });
    const outcome = manager.start(client, VIDEO);
    const finished = calls[0].finish();
    manager.cancel();
    await finished;
    assert.equal(await outcome, 'cancelled');
    assert.deepEqual(shared, []);
    assert.deepEqual(discarded, [FILE.uri]);
  });
});

it('untilAborted : rend la main dès l’annulation, même si la promesse ne finit jamais', async () => {
  const never = new Promise<string>(() => {});
  const controller = new AbortController();
  const waiting = untilAborted(never, controller.signal);
  controller.abort();
  await assert.rejects(waiting);
  await assert.rejects(untilAborted(never, controller.signal)); // déjà annulé
  // Sans annulation : le résultat, ou l'erreur, de la promesse.
  const { signal } = new AbortController();
  assert.equal(await untilAborted(Promise.resolve('ok'), signal), 'ok');
  assert.equal(await untilAborted(Promise.resolve('ok')), 'ok');
  await assert.rejects(untilAborted(Promise.reject(new Error('refus')), signal), /refus/);
});

describe('app verrouillée', () => {
  it('le partage attend le déverrouillage', async () => {
    const { manager, shared, notifications } = setup();
    const { client, calls } = fakeClient();
    const outcome = manager.start(client, VIDEO);
    manager.setHidden(true);
    await calls[0].finish();
    assert.deepEqual(shared, []);
    assert.equal(manager.getSnapshot(), null); // il est arrivé : plus d'avancement
    assert.equal(notifications.at(-1), 'stop');
    manager.setHidden(true);
    await tick();
    assert.deepEqual(shared, []);
    manager.setHidden(false);
    assert.equal(await outcome, 'shared');
    assert.deepEqual(shared, [FILE.uri]);
  });

  it('verrouillée puis déverrouillée avant la fin : partage normal', async () => {
    const { manager, shared } = setup();
    const { client, calls } = fakeClient();
    const outcome = manager.start(client, VIDEO);
    manager.setHidden(true);
    manager.setHidden(false);
    await calls[0].finish();
    assert.equal(await outcome, 'shared');
    assert.equal(shared.length, 1);
  });

  it('déconnexion sur l’écran verrouillé : jamais de partage, fichier jeté', async () => {
    const { manager, shared, discarded } = setup();
    const { client, calls } = fakeClient();
    const outcome = manager.start(client, VIDEO);
    manager.setHidden(true);
    await calls[0].finish();
    manager.cancel();
    assert.equal(await outcome, 'cancelled');
    manager.setHidden(false);
    await tick();
    assert.deepEqual(shared, []);
    assert.deepEqual(discarded, [FILE.uri]);
  });
});

describe('enregistrer plusieurs fichiers', () => {
  const FILES = [VIDEO, PHOTO, { path: '/notes.txt', name: 'notes.txt', size: 0 }];

  // Faux dossier du téléphone. `hold` : les copies attendent qu'on les termine.
  function fakeFolder({ hold = false, refuse = [] as string[] } = {}) {
    const saved: string[] = [];
    const finishCopy: (() => Promise<void>)[] = [];
    return {
      saved,
      finishCopy,
      freeName: (name: string) => `libre-${name}`,
      add: async (_uri: string, name: string) => {
        if (hold) {
          await new Promise<void>((resolve) =>
            finishCopy.push(async () => {
              resolve();
              await tick();
            })
          );
        }
        if (refuse.includes(name)) throw new AgooError('copie impossible');
        saved.push(name);
      },
    };
  }

  function save(options: Parameters<typeof fakeFolder>[0] = {}, clientOptions = {}) {
    const env = setup();
    const folder = fakeFolder(options);
    const { client, calls } = fakeClient(clientOptions);
    const onSaved: string[] = [];
    const result = env.manager.saveAll(client, FILES, folder, (f) => onSaved.push(f.name));
    return { ...env, folder, client, calls, onSaved, result };
  }
  const uri = (n: number) => ({ uri: `file:///cache/agoo-downloads/${n}/x` });
  // Réponse immédiate. Un téléchargement parti à tort, qui ne finirait jamais,
  // fait échouer le test au lieu de le bloquer.
  const now = <T>(promise: Promise<T>) => Promise.race([promise, tick().then(() => 'parti')]);

  it('l’un après l’autre, chacun effacé du cache une fois copié, rien de partagé', async () => {
    const { calls, folder, result, shared, discarded, manager, onSaved } = save();
    assert.equal(calls.length, 1);
    assert.deepEqual(manager.getSnapshot()?.step, { rank: 1, count: 3 });
    await calls[0].finish(uri(1));
    assert.deepEqual(folder.saved, ['video.mp4']);
    assert.deepEqual(discarded, [uri(1).uri]);
    assert.equal(calls.length, 2);
    assert.equal(manager.getSnapshot()?.name, 'photo.jpg');
    assert.deepEqual(manager.getSnapshot()?.step, { rank: 2, count: 3 });
    await calls[1].finish(uri(2));
    await calls[2].finish(uri(3));
    assert.deepEqual(await result, { done: FILES, remaining: [], error: undefined });
    assert.deepEqual(onSaved, ['video.mp4', 'photo.jpg', 'notes.txt']);
    assert.equal(discarded.length, 3);
    assert.deepEqual(shared, []);
    assert.equal(manager.getSnapshot(), null);
    assert.equal(manager.busyWith, null);
  });

  it('téléchargé sous le nom libre du dossier', async () => {
    const { manager } = setup();
    const names: string[] = [];
    const client = {
      downloadFile: async (_path: string, name: string) => {
        names.push(name);
        return FILE;
      },
    } as unknown as AgooApi;
    await manager.saveAll(client, [PHOTO], fakeFolder());
    assert.deepEqual(names, ['libre-photo.jpg']);
  });

  it('aucun fichier : rien', async () => {
    const { manager } = setup();
    const { client, calls } = fakeClient();
    const result = await manager.saveAll(client, [], fakeFolder());
    assert.deepEqual(result, { done: [], remaining: [], error: undefined });
    assert.equal(calls.length, 0);
    assert.equal(manager.busyWith, null);
  });

  it('la notification suit, et ne disparaît qu’à la fin', async () => {
    // Android refuse de la faire réapparaître quand l'app est en arrière-plan.
    const { calls, result, notifications } = save();
    calls[0].opts.onProgress?.(500, 1_000);
    for (const i of [0, 1]) await calls[i].finish();
    assert.deepEqual(notifications, [
      'Enregistrement de video.mp4|1 sur 3|null',
      'Enregistrement de video.mp4|1 sur 3 · 50 %|0.5',
      'Enregistrement de photo.jpg|2 sur 3|null',
      'Enregistrement de notes.txt|3 sur 3|null',
    ]);
    await calls[2].finish();
    await result;
    assert.equal(notifications.at(-1), 'stop');
  });

  it('un seul téléchargement à la fois, dans les deux sens', async () => {
    const { manager, client, calls } = save();
    assert.equal(await now(manager.start(client, PHOTO)), 'busy');
    assert.equal(await now(manager.saveAll(client, [PHOTO], fakeFolder())), 'busy');
    assert.equal(calls.length, 1);

    const other = setup().manager;
    void other.start(client, VIDEO);
    assert.equal(await now(other.saveAll(client, [PHOTO], fakeFolder())), 'busy');
    assert.equal(other.busyWith, 'video.mp4');
  });

  it('copie refusée : les autres continuent, rien ne reste dans le cache', async () => {
    const { calls, result, folder, discarded, onSaved } = save({ refuse: ['photo.jpg'] });
    for (const i of [0, 1, 2]) await calls[i].finish(uri(i));
    const { done, remaining, error } = (await result) as Exclude<Awaited<typeof result>, 'busy'>;
    assert.deepEqual(done, [FILES[0], FILES[2]]);
    assert.deepEqual(remaining, [FILES[1]]);
    assert.equal((error as Error).message, 'copie impossible');
    assert.deepEqual(folder.saved, ['video.mp4', 'notes.txt']);
    assert.deepEqual(onSaved, ['video.mp4', 'notes.txt']);
    assert.equal(discarded.length, 3);
  });

  it('téléchargement raté : les autres continuent ; réseau coupé : tout s’arrête', async () => {
    const { calls, result, folder } = save();
    await calls[0].fail(new AgooError('introuvable', { status: 404 }));
    const cut = new AgooError('coupé', { network: true });
    await calls[1].fail(cut);
    assert.deepEqual(await result, { done: [], remaining: FILES, error: cut });
    assert.deepEqual(folder.saved, []);
    assert.equal(calls.length, 2);
  });

  for (const stubborn of [false, true]) {
    it(`annulé au milieu${stubborn ? ' (transfert qui tarde à s’arrêter)' : ''} : ce qui est enregistré le reste`, async () => {
      const { calls, result, folder, manager, discarded, notifications } = save({}, { stubborn });
      await calls[0].finish(uri(1));
      manager.cancel();
      assert.equal(manager.getSnapshot(), null);
      assert.equal(manager.busyWith, null);
      assert.deepEqual(await result, {
        done: [FILES[0]],
        remaining: FILES.slice(1),
        error: undefined,
      });
      assert.deepEqual(folder.saved, ['video.mp4']);
      assert.equal(calls.length, 2);
      assert.equal(notifications.at(-1), 'stop');
      // Arrivé quand même : jeté.
      await calls[1].finish(uri(2));
      assert.deepEqual(discarded, stubborn ? [uri(1).uri, uri(2).uri] : [uri(1).uri]);
      assert.deepEqual(folder.saved, ['video.mp4']);
    });
  }

  it('annulé pendant une copie : elle se termine, et rien d’autre ne commence avant', async () => {
    const { calls, client, result, folder, manager, discarded } = save({ hold: true });
    await calls[0].finish(uri(1));
    manager.cancel();
    assert.equal(manager.getSnapshot(), null);
    assert.equal(await now(manager.start(client, PHOTO)), 'busy');
    manager.cancel(); // une seconde fois : sans effet
    assert.deepEqual(discarded, []);
    await folder.finishCopy[0]();
    assert.deepEqual(await result, {
      done: [FILES[0]],
      remaining: FILES.slice(1),
      error: undefined,
    });
    assert.deepEqual(discarded, [uri(1).uri]);
    assert.equal(calls.length, 1);
    void manager.start(client, PHOTO);
    assert.equal(calls.length, 2);
  });

  it('annulé pendant une copie qui échoue : l’échec est rapporté', async () => {
    const { calls, result, folder, manager } = save({ hold: true, refuse: ['video.mp4'] });
    await calls[0].finish(uri(1));
    manager.cancel();
    await folder.finishCopy[0]();
    const { done, error } = (await result) as Exclude<Awaited<typeof result>, 'busy'>;
    assert.deepEqual(done, []);
    assert.equal((error as Error).message, 'copie impossible');
    assert.equal(calls.length, 1);
  });

  it('app verrouillée : continue, et n’ouvre rien', async () => {
    const { calls, result, folder, manager, shared } = save();
    manager.setHidden(true);
    for (const i of [0, 1, 2]) await calls[i].finish(uri(i));
    await result;
    assert.equal(folder.saved.length, 3);
    manager.setHidden(false);
    assert.deepEqual(shared, []);
  });
});
