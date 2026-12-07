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
