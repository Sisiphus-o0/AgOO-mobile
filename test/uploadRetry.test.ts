// Tests de la relance des envois coupés par le réseau (src/uploadRetry.ts),
// sur une horloge simulée et avec la vraie file d'envois.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { AgooError, type AgooApi, type UploadOptions } from '../src/agoo.ts';
import { TransferQueue } from '../src/transferQueue.ts';
import { RETRY_EVERY_MS, RETRY_MAX_MS, UploadRetry } from '../src/uploadRetry.ts';

const MINUTE = 60_000;
const MAX_RETRIES = RETRY_MAX_MS / RETRY_EVERY_MS;

const NETWORK = () => new AgooError('connexion impossible', { network: true });
const UNAVAILABLE = () => new AgooError('en veille', { status: 502 });

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }));

let retry: UploadRetry | undefined;
afterEach(() => {
  retry?.stop();
  retry = undefined;
  mock.timers.reset();
});

async function settle() {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
}

// Avance l'horloge en laissant les envois répondre.
async function advance(ms: number) {
  await settle();
  for (let left = ms; left > 0; left -= 10_000) {
    mock.timers.tick(Math.min(10_000, left));
    await settle();
  }
}

// `upload` décide de chaque envoi ; `calls` note la minute et le fichier.
function setup(upload: (path: string, opts: UploadOptions, n: number) => Promise<void> | void) {
  const calls: { at: number; path: string }[] = [];
  const start = Date.now();
  const client = {
    async uploadFile(path: string, _uri: string, opts: UploadOptions) {
      calls.push({ at: (Date.now() - start) / MINUTE, path });
      // Une régression qui tournerait sans fin échoue au lieu de bloquer.
      if (calls.length > 100) return;
      await upload(path, opts, calls.length);
    },
  } as unknown as AgooApi;
  let n = 0;
  const queue = new TransferQueue({
    store: { load: () => [], save: () => {} },
    files: { keep: (uri) => uri, discard: () => {}, removeOrphans: () => {} },
    newId: () => `id${++n}`,
  });
  queue.setClient(client, 'alice');
  retry = new UploadRetry(queue);
  const add = (name: string) =>
    queue.enqueue({ name, folder: '', remotePath: name, pickedUri: name, override: false });
  const states = () => queue.getSnapshot().entries.map((e) => e.state);
  return { queue, watcher: retry, calls, add, states, times: () => calls.map((c) => c.at) };
}

describe('envoi coupé par le réseau, app ouverte', () => {
  it('repart seul au bout de 2 min', async () => {
    const { add, calls, states } = setup((_path, _opts, n) => {
      if (n === 1) throw NETWORK();
    });
    add('a.pdf');
    await settle();
    assert.deepEqual(states(), ['failed']);
    await advance(RETRY_EVERY_MS - 10_000);
    assert.equal(calls.length, 1);
    await advance(10_000);
    assert.equal(calls.length, 2);
    assert.deepEqual(states(), []);
  });

  it('réessaie toutes les 2 min, 30 min au plus, puis plus rien', async () => {
    const { add, times, states } = setup(() => {
      throw NETWORK();
    });
    add('a.pdf');
    await advance(5 * RETRY_MAX_MS);
    assert.deepEqual(
      times(),
      Array.from({ length: MAX_RETRIES + 1 }, (_, i) => (i * RETRY_EVERY_MS) / MINUTE)
    );
    assert.deepEqual(states(), ['failed']);
  });

  it('un essai qui dure, puis échoue, ne rallonge pas les 30 min', async () => {
    const { add, times } = setup(async () => {
      await new Promise((resolve) => setTimeout(resolve, MINUTE));
      throw NETWORK();
    });
    add('a.pdf');
    await advance(5 * RETRY_MAX_MS);
    assert.ok(times().length > 2);
    assert.ok(times().at(-1)! <= 31, `dernier essai à ${times().at(-1)} min`);
  });

  it('un envoi qui avance, puis se coupe de nouveau, a droit à 30 min entières', async () => {
    let sent = 0;
    const { add, times } = setup((_path, opts, n) => {
      if (n === MAX_RETRIES) sent = 50;
      opts.onProgress?.(sent, 100);
      throw NETWORK();
    });
    add('a.pdf');
    await advance(5 * RETRY_MAX_MS);
    assert.equal(times().length, MAX_RETRIES * 2);
  });

  it('reparti du même point, il n’a pas avancé', async () => {
    const { add, times } = setup((_path, opts) => {
      opts.onProgress?.(0, 100);
      opts.onProgress?.(50, 100);
      throw NETWORK();
    });
    add('a.pdf');
    await advance(5 * RETRY_MAX_MS);
    assert.equal(times().length, MAX_RETRIES + 1);
  });

  it('relancé autrement après les 30 min : une nouvelle série commence', async () => {
    const { add, queue, times } = setup(() => {
      throw NETWORK();
    });
    add('a.pdf');
    await advance(RETRY_MAX_MS * 2);
    assert.equal(times().length, MAX_RETRIES + 1);
    queue.retryNetworkFailures(); // dossier relu
    await advance(RETRY_MAX_MS * 2);
    assert.equal(times().length, 2 * (MAX_RETRIES + 1));
    queue.retry('id1'); // « Réessayer »
    await advance(RETRY_MAX_MS * 2);
    assert.equal(times().length, 3 * (MAX_RETRIES + 1));
  });

  it('plusieurs envois : tous repartent, l’un après l’autre', async () => {
    const { add, calls, states } = setup((_path, _opts, n) => {
      if (n <= 2) throw NETWORK();
    });
    add('a.pdf');
    add('b.pdf');
    await settle();
    assert.deepEqual(states(), ['failed', 'failed']);
    await advance(RETRY_EVERY_MS);
    assert.deepEqual(
      calls.map((c) => c.path),
      ['a.pdf', 'b.pdf', 'a.pdf', 'b.pdf']
    );
    assert.deepEqual(states(), []);
  });

  it('un autre envoi qui avance n’empêche pas celui qui est coupé de repartir', async () => {
    const { add, calls } = setup(async (path, opts, n) => {
      if (path === 'a.pdf' && n === 1) throw NETWORK();
      if (path !== 'b.pdf') return;
      for (let i = 1; i <= 10; i++) {
        await new Promise((resolve) => setTimeout(resolve, MINUTE));
        opts.onProgress?.(i, 10);
      }
    });
    add('a.pdf');
    add('b.pdf');
    await advance(20 * MINUTE);
    assert.deepEqual(
      calls.map((c) => c.path),
      ['a.pdf', 'b.pdf', 'a.pdf']
    );
  });
});

describe('ce que le minuteur ne relance pas', () => {
  it('un serveur indisponible (il serait réveillé en boucle)', async () => {
    const { add, calls, states } = setup(() => {
      throw UNAVAILABLE();
    });
    add('a.pdf');
    await advance(RETRY_MAX_MS);
    assert.equal(calls.length, 1);
    assert.deepEqual(states(), ['failed']);
  });

  it('ni avec un envoi coupé par le réseau à côté', async () => {
    const { add, calls } = setup((path) => {
      throw path === 'a.pdf' ? UNAVAILABLE() : NETWORK();
    });
    add('a.pdf');
    add('b.pdf');
    await advance(RETRY_EVERY_MS);
    assert.deepEqual(
      calls.map((c) => c.path),
      ['a.pdf', 'b.pdf', 'b.pdf']
    );
  });

  it('un conflit de nom, un refus', async () => {
    const { add, calls } = setup((path) => {
      throw path === 'a.pdf'
        ? new AgooError('existe déjà', { status: 409, conflict: true })
        : new AgooError('refusé', { status: 403 });
    });
    add('a.pdf');
    add('b.pdf');
    await advance(RETRY_MAX_MS);
    assert.equal(calls.length, 2);
  });

  it('rien à relancer : aucun minuteur', async () => {
    const { add } = setup(() => {});
    const set = mock.method(globalThis, 'setTimeout');
    add('a.pdf');
    await settle();
    assert.equal(set.mock.callCount(), 0);
    set.mock.restore();
  });

  it('un envoi annulé entre-temps', async () => {
    const { add, calls, queue } = setup(() => {
      throw NETWORK();
    });
    add('a.pdf');
    await settle();
    queue.remove('id1');
    await advance(RETRY_MAX_MS);
    assert.equal(calls.length, 1);
  });
});

describe('app en arrière-plan', () => {
  it('rien ne part ; au retour, tout repart', async () => {
    const { add, calls, queue, watcher } = setup(() => {
      throw NETWORK();
    });
    add('a.pdf');
    await settle();
    watcher.setActive(false);
    await advance(RETRY_MAX_MS);
    assert.equal(calls.length, 1);
    // Comme le fait useUploadQueue.
    watcher.setActive(true);
    queue.retryNetworkFailures();
    await settle();
    assert.equal(calls.length, 2);
    await advance(RETRY_EVERY_MS);
    assert.equal(calls.length, 3);
  });

  it('coupure pendant l’arrière-plan : pas d’essai avant le retour', async () => {
    const { add, calls, watcher } = setup(() => {
      throw NETWORK();
    });
    watcher.setActive(false);
    add('a.pdf');
    await advance(RETRY_MAX_MS);
    assert.equal(calls.length, 1);
  });
});

it('arrêté : plus aucun essai', async () => {
  const { add, calls, watcher } = setup(() => {
    throw NETWORK();
  });
  add('a.pdf');
  await settle();
  watcher.stop();
  add('b.pdf');
  await advance(RETRY_MAX_MS);
  assert.deepEqual(
    calls.map((c) => c.path),
    ['a.pdf', 'b.pdf']
  );
});
