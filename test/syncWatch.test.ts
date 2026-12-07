// Tests du suivi d'une synchronisation (src/syncWatch.ts), sur une horloge
// simulée.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { AgooError, type SyncStatus } from '../src/agoo.ts';
import { SYNC_MAX_MS, SYNC_POLL_MS, SyncWatcher } from '../src/syncWatch.ts';

const MINUTE = 60_000;

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }));
afterEach(() => mock.timers.reset());

// Avance l'horloge, seconde par seconde, en laissant les lectures répondre.
async function advance(ms: number) {
  for (let left = ms; left > 0; left -= 1_000) {
    mock.timers.tick(Math.min(1_000, left));
    await new Promise((resolve) => setImmediate(resolve));
  }
}

// Lecture qui répond ce qu'on lui dit, dans l'ordre, puis « pas fini ».
function reader(...answers: (SyncStatus | Error)[]) {
  const times: number[] = [];
  const start = Date.now();
  const read = async () => {
    times.push((Date.now() - start) / 1_000);
    const answer = answers.shift() ?? null;
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { read, times };
}

// Lecture qui ne répond que quand on le lui dit.
function slowReader() {
  const slow = {
    reads: 0,
    answer: (_status: SyncStatus): void => assert.fail('aucune lecture en cours'),
    read: () => {
      slow.reads += 1;
      return new Promise<SyncStatus>((resolve) => (slow.answer = resolve));
    },
  };
  return slow;
}

function setup() {
  const finished: number[] = [];
  return { watcher: new SyncWatcher((status) => finished.push(status)), finished };
}

describe('suivi d’une synchronisation', () => {
  it('demande toutes les 30 s, jusqu’à la réponse', async () => {
    const { watcher, finished } = setup();
    const { read, times } = reader(null, null, 0);
    watcher.start(read);
    await advance(29_000);
    assert.deepEqual(times, []);
    await advance(10 * MINUTE);
    assert.deepEqual(times, [30, 60, 90]);
    assert.deepEqual(finished, [0]);
  });

  it('échec : le code est rendu', async () => {
    const { watcher, finished } = setup();
    watcher.start(reader(null, 3).read);
    await advance(MINUTE);
    assert.deepEqual(finished, [3]);
  });

  it('30 minutes au plus, puis plus rien', async () => {
    const { watcher, finished } = setup();
    const { read, times } = reader();
    watcher.start(read);
    await advance(SYNC_MAX_MS + 60 * MINUTE);
    assert.equal(times.length, SYNC_MAX_MS / SYNC_POLL_MS);
    assert.equal(times.at(-1), 30 * 60);
    assert.deepEqual(finished, []);
  });

  it('une lecture lente n’en lance pas une seconde', async () => {
    const { watcher, finished } = setup();
    const slow = slowReader();
    watcher.start(slow.read);
    await advance(5 * MINUTE);
    assert.equal(slow.reads, 1);
    slow.answer(0);
    await advance(MINUTE);
    assert.deepEqual(finished, [0]);
    assert.equal(slow.reads, 1);
  });
});

describe('arrière-plan', () => {
  it('ne demande rien, puis reprend aussitôt au retour', async () => {
    const { watcher, finished } = setup();
    const { read, times } = reader(null, 0);
    watcher.start(read);
    await advance(45_000);
    watcher.setActive(false);
    await advance(10 * MINUTE);
    assert.deepEqual(times, [30]);
    watcher.setActive(true);
    await advance(1_000);
    assert.equal(times.length, 2);
    assert.deepEqual(finished, [0]);
  });

  it('un aller-retour rapide ne multiplie pas les demandes', async () => {
    const { watcher } = setup();
    const { read, times } = reader();
    watcher.start(read);
    for (let i = 0; i < 20; i++) {
      await advance(1_000);
      watcher.setActive(false);
      watcher.setActive(true);
    }
    assert.deepEqual(times, []);
    await advance(10_000);
    assert.deepEqual(times, [30]);
  });

  it('revenu après plus de 30 minutes : abandonné, sans demande', async () => {
    const { watcher, finished } = setup();
    const { read, times } = reader(0);
    watcher.start(read);
    watcher.setActive(false);
    await advance(31 * MINUTE);
    watcher.setActive(true);
    await advance(5 * MINUTE);
    assert.deepEqual(times, []);
    assert.deepEqual(finished, []);
  });

  it('réponse reçue en arrière-plan : pas de nouvelle demande avant le retour', async () => {
    const { watcher } = setup();
    const slow = slowReader();
    watcher.start(slow.read);
    await advance(30_000);
    watcher.setActive(false);
    slow.answer(null);
    await advance(5 * MINUTE);
    assert.equal(slow.reads, 1);
    watcher.setActive(true);
    await advance(1_000);
    assert.equal(slow.reads, 2);
  });

  it('une lecture qui dure, puis un aller-retour : jamais deux lectures à la fois', async () => {
    const { watcher, finished } = setup();
    const slow = slowReader();
    watcher.start(slow.read);
    await advance(MINUTE + 10_000); // lecture commencée à 30 s, toujours en cours
    watcher.setActive(false);
    await advance(5_000);
    watcher.setActive(true);
    await advance(MINUTE);
    assert.equal(slow.reads, 1);
    // La réponse arrivée, le suivi continue.
    slow.answer(null);
    await advance(SYNC_POLL_MS);
    assert.equal(slow.reads, 2);
    slow.answer(0);
    await advance(1_000);
    assert.deepEqual(finished, [0]);
  });

  it('une lecture qui échoue après un aller-retour : le suivi continue', async () => {
    const { watcher, finished } = setup();
    let reads = 0;
    let fail!: (e: Error) => void;
    watcher.start(async () => {
      reads += 1;
      if (reads > 1) return 0;
      return new Promise<never>((_resolve, reject) => (fail = reject));
    });
    await advance(MINUTE);
    watcher.setActive(false);
    watcher.setActive(true);
    await advance(MINUTE);
    assert.equal(reads, 1);
    fail(new AgooError('coupé', { network: true }));
    await advance(SYNC_POLL_MS);
    assert.deepEqual(finished, [0]);
  });
});

describe('arrêt et remplacement', () => {
  it('une nouvelle synchronisation remplace la précédente', async () => {
    const { watcher, finished } = setup();
    const first = reader(null, 5);
    watcher.start(first.read);
    await advance(45_000);
    watcher.start(reader(null, 0).read);
    await advance(5 * MINUTE);
    assert.deepEqual(first.times, [30]);
    assert.deepEqual(finished, [0]);
  });

  it('remplacée ou arrêtée pendant une lecture : sa réponse ne compte plus', async () => {
    for (const end of [
      (w: SyncWatcher) => w.stop(),
      (w: SyncWatcher) => w.start(async () => null),
    ]) {
      const { watcher, finished } = setup();
      const slow = slowReader();
      watcher.start(slow.read);
      await advance(30_000);
      end(watcher);
      slow.answer(0);
      await advance(10_000);
      assert.deepEqual(finished, []);
      watcher.stop();
    }
  });

  it('arrêtée : plus aucune demande, même au retour dans l’app', async () => {
    const { watcher } = setup();
    const { read, times } = reader();
    watcher.start(read);
    watcher.stop();
    watcher.setActive(false);
    watcher.setActive(true);
    await advance(5 * MINUTE);
    assert.deepEqual(times, []);
  });

  it('serveur en veille (502) ou session perdue : le suivi s’arrête', async () => {
    for (const error of [
      new AgooError('indisponible', { status: 502 }),
      new AgooError('session', { status: 401, sessionExpired: true }),
    ]) {
      const { watcher, finished } = setup();
      const { read, times } = reader(error, 0);
      watcher.start(read);
      await advance(5 * MINUTE);
      assert.equal(times.length, 1);
      assert.deepEqual(finished, []);
    }
  });

  it('erreur passagère (réseau, 401, 500, autre) : nouvel essai 30 s plus tard', async () => {
    const { watcher, finished } = setup();
    const { read, times } = reader(
      new AgooError('réseau', { network: true }),
      new AgooError('jeton expiré', { status: 401 }),
      new AgooError('erreur', { status: 500 }),
      new TypeError('corps illisible'),
      0
    );
    watcher.start(read);
    await advance(5 * MINUTE);
    assert.deepEqual(times, [30, 60, 90, 120, 150]);
    assert.deepEqual(finished, [0]);
  });
});
