// Tests de l'action sur plusieurs fichiers (src/batch.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AgooError } from '../src/agoo.ts';
import { runBatch } from '../src/batch.ts';

const FILES = ['a', 'b', 'c', 'd'];

// Une action qui échoue sur certains fichiers, et note ce qu'elle a fait.
function setup(failures: Record<string, unknown> = {}) {
  const log: string[] = [];
  const action = async (file: string) => {
    log.push(`début ${file}`);
    await new Promise((resolve) => setImmediate(resolve));
    log.push(`fin ${file}`);
    if (file in failures) throw failures[file];
  };
  const tried = () => log.filter((l) => l.startsWith('début')).map((l) => l.slice(6));
  return { action, log, tried };
}

const refused = () => new AgooError('Accès refusé', { status: 403 });

describe('plusieurs fichiers', () => {
  it('l’un après l’autre, dans l’ordre, en suivant l’avancement', async () => {
    const { action, log } = setup();
    const ranks: number[] = [];
    const settled: string[] = [];
    const result = await runBatch(FILES.slice(0, 2), action, {
      onStart: (rank) => ranks.push(rank),
      onDone: (file) => settled.push(file),
    });
    assert.deepEqual(log, ['début a', 'fin a', 'début b', 'fin b']);
    assert.deepEqual(result, { done: ['a', 'b'], remaining: [], error: undefined });
    assert.deepEqual(ranks, [1, 2]);
    assert.deepEqual(settled, ['a', 'b']);
  });

  it('aucun fichier : rien', async () => {
    const { action, tried } = setup();
    assert.deepEqual(await runBatch([], action), { done: [], remaining: [], error: undefined });
    assert.deepEqual(tried(), []);
  });

  it('la liste est celle du départ, même si elle change ensuite', async () => {
    const { action, tried } = setup();
    const files = ['a', 'b'];
    const result = await runBatch(files, async (file) => {
      files.push('intrus');
      await action(file);
    });
    assert.deepEqual(tried(), ['a', 'b']);
    assert.deepEqual(result.remaining, []);
  });
});

describe('erreur sur un fichier', () => {
  it('n’arrête pas les autres', async () => {
    const error = refused();
    const { action, tried } = setup({ b: error });
    const settled: string[] = [];
    const result = await runBatch(FILES, action, { onDone: (file) => settled.push(file) });
    assert.deepEqual(tried(), FILES);
    assert.deepEqual(result, { done: ['a', 'c', 'd'], remaining: ['b'], error });
    assert.deepEqual(settled, ['a', 'c', 'd']);
  });

  it('plusieurs : la première est rapportée', async () => {
    const first = refused();
    const { action } = setup({ b: first, d: refused() });
    const result = await runBatch(FILES, action);
    assert.equal(result.error, first);
    assert.deepEqual(result.remaining, ['b', 'd']);
  });

  it('erreur quelconque (module natif) : pareil', async () => {
    const { action, tried } = setup({ a: new Error('boum'), b: 'boum', c: undefined });
    const result = await runBatch(FILES, action);
    assert.deepEqual(tried(), FILES);
    assert.deepEqual(result.remaining, ['a', 'b', 'c']);
  });

  it('action qui lève aussitôt : pareil', async () => {
    const result = await runBatch(['a', 'b'], (file) => {
      if (file === 'a') throw refused();
      return Promise.resolve();
    });
    assert.deepEqual(result.done, ['b']);
  });
});

describe('erreur qui toucherait aussi les suivants : tout s’arrête', () => {
  const errors: [string, AgooError][] = [
    ['réseau coupé', new AgooError('coupé', { network: true })],
    ['serveur en veille', new AgooError('veille', { status: 502 })],
    ['serveur indisponible', new AgooError('indisponible', { status: 503 })],
    ['serveur injoignable', new AgooError('injoignable', { status: 504 })],
    ['session perdue', new AgooError('expirée', { status: 401, sessionExpired: true })],
  ];
  for (const [name, error] of errors) {
    it(name, async () => {
      const { action, tried } = setup({ b: error });
      const result = await runBatch(FILES, action);
      assert.deepEqual(tried(), ['a', 'b']);
      assert.deepEqual(result, { done: ['a'], remaining: ['b', 'c', 'd'], error });
    });
  }

  it('rapportée plutôt qu’une erreur ordinaire survenue avant', async () => {
    const cut = new AgooError('coupé', { network: true });
    const { action } = setup({ a: refused(), c: cut });
    const result = await runBatch(FILES, action);
    assert.deepEqual(result, { done: ['b'], remaining: ['a', 'c', 'd'], error: cut });
  });

  it('une erreur du serveur propre au fichier (500) n’en est pas une', async () => {
    const { action, tried } = setup({ b: new AgooError('erreur', { status: 500 }) });
    await runBatch(FILES, action);
    assert.deepEqual(tried(), FILES);
  });
});

describe('annulation', () => {
  it('le fichier en cours se termine, les suivants ne partent pas', async () => {
    const { action, tried } = setup();
    const controller = new AbortController();
    const result = await runBatch(FILES, action, {
      signal: controller.signal,
      onStart: (rank) => rank === 2 && controller.abort(),
    });
    assert.deepEqual(tried(), ['a', 'b']);
    assert.deepEqual(result, { done: ['a', 'b'], remaining: ['c', 'd'], error: undefined });
  });

  it('avant le départ : rien', async () => {
    const { action, tried } = setup();
    const result = await runBatch(FILES, action, { signal: AbortSignal.abort() });
    assert.deepEqual(tried(), []);
    assert.deepEqual(result.remaining, FILES);
  });

  it('une erreur due à l’annulation n’en est pas une', async () => {
    const { action } = setup({ b: new AgooError('annulé', { cancelled: true }) });
    const controller = new AbortController();
    const result = await runBatch(FILES, action, {
      signal: controller.signal,
      onStart: (rank) => rank === 2 && controller.abort(),
    });
    assert.deepEqual(result, { done: ['a'], remaining: ['b', 'c', 'd'], error: undefined });
  });

  it('une vraie erreur, elle, est rapportée même après l’annulation', async () => {
    const error = refused();
    const { action } = setup({ b: error });
    const controller = new AbortController();
    const result = await runBatch(FILES, action, {
      signal: controller.signal,
      onStart: (rank) => rank === 2 && controller.abort(),
    });
    assert.deepEqual(result, { done: ['a'], remaining: ['b', 'c', 'd'], error });
  });
});
