// Tests de l'enregistrement de la file d'envois (src/queueStore.ts) : une app
// tuée à n'importe quel moment d'une écriture ne perd pas la liste.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createQueueStore, type QueueDisk } from '../src/queueStore.ts';
import type { UploadEntry } from '../src/transferQueue.ts';

class Killed extends Error {}

const BLOCK = 20;

// Faux disque, aussi peu sûr qu'un vrai : une écriture se fait petit bout par
// petit bout, un remplacement supprime d'abord l'ancien fichier (comme sur
// iOS). L'app est « tuée » après `steps` opérations.
function fakeDisk(initial: { main?: string; copy?: string } = {}) {
  const files = new Map<'main' | 'copy', string>();
  if (initial.main !== undefined) files.set('main', initial.main);
  if (initial.copy !== undefined) files.set('copy', initial.copy);
  let steps = Infinity;
  const step = () => {
    if (steps === 0) throw new Killed();
    steps -= 1;
  };
  const disk: QueueDisk = {
    read: (file) => files.get(file) ?? null,
    writeCopy(content) {
      step();
      files.set('copy', '');
      for (let end = BLOCK; end < content.length + BLOCK; end += BLOCK) {
        step();
        files.set('copy', content.slice(0, end));
      }
    },
    replaceWithCopy() {
      const copy = files.get('copy');
      assert.ok(copy !== undefined, 'copie absente');
      step();
      files.delete('main');
      step();
      files.set('main', copy);
      files.delete('copy');
    },
    remove(file) {
      step();
      files.delete(file);
    },
  };
  return {
    disk,
    files,
    killAfter: (n: number) => {
      steps = n;
    },
    restart: () => {
      steps = Infinity;
    },
  };
}

function entry(id: string, extra: Partial<UploadEntry> = {}): UploadEntry {
  return {
    id,
    account: 'compte',
    name: `${id}.jpg`,
    folder: '',
    remotePath: `${id}.jpg`,
    localUri: `file:///documents/agoo-uploads/${id}`,
    override: false,
    created: false,
    state: 'queued',
    addedAt: 1,
    ...extra,
  };
}

const json = (...uploads: unknown[]) => JSON.stringify({ version: 1, uploads });
const ids = (entries: UploadEntry[]) => entries.map((e) => e.id).join(',');

// Enregistre `after` en tuant l'app après `n` opérations ; vrai si l'écriture
// a eu le temps d'aboutir. L'app est ensuite relancée.
function saveKilled(fake: ReturnType<typeof fakeDisk>, after: UploadEntry[], n: number): boolean {
  const store = createQueueStore(fake.disk);
  store.load();
  fake.killAfter(n);
  try {
    store.save(after);
    return true;
  } catch (e) {
    if (!(e instanceof Killed)) throw e;
    return false;
  } finally {
    fake.restart();
  }
}

// Tue l'app à chaque étape possible d'une écriture, et relève à chaque fois
// la liste relue ensuite par `then`.
function killAtEachStep<T>(
  before: UploadEntry[],
  after: UploadEntry[],
  then: (fake: ReturnType<typeof fakeDisk>, n: number) => T
): T[] {
  const seen: T[] = [];
  for (let n = 0; n < 1_000; n++) {
    const fake = fakeDisk();
    createQueueStore(fake.disk).save(before);
    const finished = saveKilled(fake, after, n);
    seen.push(then(fake, n));
    if (finished) return seen;
  }
  throw new Error('écriture sans fin');
}

const reload = (fake: ReturnType<typeof fakeDisk>) => ids(createQueueStore(fake.disk).load());

describe('enregistrement de la file', () => {
  it('ce qui est enregistré se relit', () => {
    const { disk, files } = fakeDisk();
    const store = createQueueStore(disk);
    assert.deepEqual(store.load(), []);
    const entries = [entry('a', { size: 12 }), entry('b', { state: 'failed', failure: 'network' })];
    store.save(entries);
    assert.deepEqual(store.load(), entries);
    assert.deepEqual([...files.keys()], ['main']); // pas de copie laissée derrière
  });

  it('file vide : aucun fichier', () => {
    const { disk, files } = fakeDisk();
    const store = createQueueStore(disk);
    store.save([]);
    store.save([entry('a')]);
    store.save([]);
    assert.equal(files.size, 0);
    assert.deepEqual(store.load(), []);
  });

  it('app tuée à chaque étape d’une écriture : l’ancienne liste ou la nouvelle, jamais rien d’autre', () => {
    const seen = killAtEachStep([entry('a')], [entry('a'), entry('b')], reload);
    assert.ok(seen.length > 10, `${seen.length} étapes`);
    assert.deepEqual(new Set(seen), new Set(['a', 'a,b']));
    // Une fois la nouvelle liste lisible, elle le reste.
    assert.deepEqual(seen, [...seen].sort());
    assert.equal(seen.at(-1), 'a,b');
  });

  it('app tuée en vidant la file : l’ancienne liste ou plus rien', () => {
    const seen = killAtEachStep([entry('a')], [], reload);
    assert.deepEqual(seen, ['a', 'a', '']);
  });

  it('app tuée deux fois de suite : on ne perd jamais ce qui avait été relu', () => {
    let cases = 0;
    killAtEachStep([entry('a')], [entry('a'), entry('b')], (_fake, n) => {
      for (let m = 0; m < 1_000; m++) {
        const fake = fakeDisk();
        createQueueStore(fake.disk).save([entry('a')]);
        saveKilled(fake, [entry('a'), entry('b')], n);
        const first = reload(fake);
        const finished = saveKilled(fake, [entry('c')], m);
        const second = reload(fake);
        assert.ok([first, 'c'].includes(second), `${n}, ${m} : « ${first} » puis « ${second} »`);
        cases += 1;
        if (finished) return;
      }
      throw new Error('écriture sans fin');
    });
    assert.ok(cases > 100, `${cases} cas`);
  });

  it('remplacement refusé (pas tué) : l’écriture suivante ne perd rien', () => {
    const fake = fakeDisk({ main: json(entry('a')) });
    let refuse = true;
    const { replaceWithCopy } = fake.disk;
    fake.disk.replaceWithCopy = () => {
      if (!refuse) return replaceWithCopy();
      fake.files.delete('main'); // le pire moment
      throw new Error('déplacement refusé');
    };
    const store = createQueueStore(fake.disk);
    assert.throws(() => store.save([entry('b')]));
    assert.equal(reload(fake), 'b');
    // Tant que le déplacement échoue, la copie complète n'est pas écrasée.
    assert.throws(() => store.save([entry('c')]));
    assert.equal(reload(fake), 'b');
    refuse = false;
    store.save([entry('c')]);
    assert.equal(reload(fake), 'c');
  });

  it('vidée après une écriture interrompue : la copie ne ressuscite pas les envois', () => {
    const { disk, killAfter, restart } = fakeDisk({ main: json(entry('a')) });
    const store = createQueueStore(disk);
    // Copie écrite en entier, remplacement jamais fait.
    disk.writeCopy(json(entry('a'), entry('b')));
    for (const n of [0, 1]) {
      killAfter(n);
      assert.throws(() => store.save([]), Killed);
    }
    restart();
    store.save([]);
    assert.deepEqual(store.load(), []);
  });

  it('écriture refusée (disque plein) : l’ancienne liste reste', () => {
    const { disk, killAfter, restart } = fakeDisk({ main: json(entry('a')) });
    const store = createQueueStore(disk);
    killAfter(10);
    assert.throws(() => store.save([entry('b')]));
    restart();
    assert.equal(ids(store.load()), 'a');
  });
});

describe('copie de secours', () => {
  it('liste absente ou illisible : la copie sert', () => {
    for (const main of [undefined, '', '{"version":1,"upl', 'null', '[]', '{"version":1}']) {
      const store = createQueueStore(fakeDisk({ main, copy: json(entry('b')) }).disk);
      assert.equal(ids(store.load()), 'b', String(main));
    }
  });

  it('copie illisible : la liste sert', () => {
    for (const copy of ['', '{"version":1,"upl', 'null', '{}']) {
      const store = createQueueStore(fakeDisk({ main: json(entry('a')), copy }).disk);
      assert.equal(ids(store.load()), 'a', copy);
    }
  });

  it('rien de lisible : erreur, pour que la file ne supprime aucun fichier en attente', () => {
    assert.throws(() => createQueueStore(fakeDisk({ main: '{' }).disk).load());
    assert.throws(() => createQueueStore(fakeDisk({ copy: '{' }).disk).load());
    assert.throws(() => createQueueStore(fakeDisk({ main: '', copy: '{"a"' }).disk).load());
  });
});

describe('listes des versions précédentes', () => {
  it('une liste sans taille se relit telle quelle', () => {
    const old = entry('a');
    assert.ok(!('size' in old));
    assert.deepEqual(createQueueStore(fakeDisk({ main: json(old) }).disk).load(), [old]);
  });

  it('un envoi incomplet est écarté, les autres restent', () => {
    const { localUri: _removed, ...broken } = entry('x');
    const main = json(entry('a'), broken, null, 'texte', entry('b', { state: 'bizarre' as never }));
    assert.equal(ids(createQueueStore(fakeDisk({ main }).disk).load()), 'a');
  });
});
