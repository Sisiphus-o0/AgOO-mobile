// Tests de l'espace de stockage : réponse du serveur et jauges.
import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { formatBytes, parseUsage } from '../src/agoo.ts';
import {
  fitsInCache,
  FULL_FRACTION,
  HIGH_FRACTION,
  meter,
  uploadRoom,
  within,
} from '../src/usage.ts';

const GB = 1024 ** 3;

describe('réponse de api/usage', () => {
  it('garde le cache et l’archive', () => {
    assert.deepEqual(
      parseUsage({ total: 50 * GB, used: 10 * GB, totalArch: 4000 * GB, usedArch: 1200 * GB }),
      {
        total: 50 * GB,
        used: 10 * GB,
        totalArch: 4000 * GB,
        usedArch: 1200 * GB,
      }
    );
  });

  it('archive absente ou incomplète : seulement le cache', () => {
    assert.deepEqual(parseUsage({ total: 100, used: 5 }), { total: 100, used: 5 });
    assert.deepEqual(parseUsage({ total: 100, used: 5, totalArch: 10 }), { total: 100, used: 5 });
    assert.deepEqual(parseUsage({ total: 100, used: 5, totalArch: '10', usedArch: 2 }), {
      total: 100,
      used: 5,
    });
  });

  it('réponse inutilisable : null', () => {
    for (const data of [
      null,
      'texte',
      [],
      {},
      { total: 100 },
      { total: '100', used: 5 },
      { total: 100, used: -1 },
      { total: Infinity, used: 1 },
    ]) {
      assert.equal(parseUsage(data), null, JSON.stringify(data));
    }
  });
});

describe('tailles affichées', () => {
  it('virgule décimale, unités françaises', () => {
    assert.equal(formatBytes(512), '512 o');
    assert.equal(formatBytes(1536), '1,5 Ko');
    assert.equal(formatBytes(7.4 * GB), '7,4 Go');
    assert.equal(formatBytes(20 * GB), '20 Go');
    assert.equal(formatBytes(1.2 * 1024 * GB), '1,2 To');
    assert.equal(formatBytes(0), '0 o');
    assert.equal(formatBytes(NaN), '?');
  });

  it('arrondi : jamais « 1024 Ko » ni « 10,0 Ko »', () => {
    assert.equal(formatBytes(1023), '1023 o');
    assert.equal(formatBytes(1024), '1,0 Ko');
    assert.equal(formatBytes(1_047_000), '1022 Ko');
    assert.equal(formatBytes(1_048_500), '1,0 Mo');
    assert.equal(formatBytes(1024 ** 2), '1,0 Mo');
    assert.equal(formatBytes(1024 ** 3 - 1), '1,0 Go');
    assert.equal(formatBytes(9.94 * 1024), '9,9 Ko');
    assert.equal(formatBytes(9.97 * 1024), '10 Ko');
    assert.equal(formatBytes(5000 * 1024 * GB), '5000 To');
  });
});

describe('jauge', () => {
  it('part utilisée, espace libre et pourcentage', () => {
    const m = meter(10 * GB, 50 * GB);
    assert.ok(m);
    assert.equal(m.fraction, 0.2);
    assert.equal(m.free, 40 * GB);
    assert.equal(m.percent, 20);
    assert.equal(m.level, 'ok');
  });

  it('niveaux : presque plein à 80 %, plein à 90 % (marge du client de référence)', () => {
    assert.equal(HIGH_FRACTION, 0.8);
    assert.equal(FULL_FRACTION, 0.9);
    assert.equal(meter(79, 100)?.level, 'ok');
    assert.equal(meter(80, 100)?.level, 'high');
    assert.equal(meter(89, 100)?.level, 'high');
    assert.equal(meter(90, 100)?.level, 'full');
  });

  it('jamais « 100 % » tant qu’il reste de la place', () => {
    assert.equal(meter(999, 1000)?.percent, 99);
    assert.equal(meter(1000, 1000)?.percent, 100);
  });

  it('plus utilisé que le total : jauge pleine, rien de libre', () => {
    const m = meter(120, 100);
    assert.equal(m?.fraction, 1);
    assert.equal(m?.free, 0);
    assert.equal(m?.level, 'full');
  });

  it('valeurs absentes ou incohérentes : pas de jauge', () => {
    assert.equal(meter(undefined, 100), null);
    assert.equal(meter(10, undefined), null);
    assert.equal(meter(0, 0), null);
    assert.equal(meter(-1, 100), null);
    assert.equal(meter(NaN, 100), null);
  });
});

describe('place pour les envois (marge de 10 % du client de référence)', () => {
  it('90 % du cache moins ce qui est utilisé', () => {
    assert.equal(uploadRoom({ total: 1000, used: 400 }), 500);
    assert.equal(uploadRoom({ total: 1000, used: 900 }), 0);
    assert.equal(uploadRoom({ total: 1000, used: 950 }), 0);
  });

  it('un envoi tient s’il ne dépasse pas cette place', () => {
    const usage = { total: 1000, used: 400 };
    assert.equal(fitsInCache(usage, 500), true);
    assert.equal(fitsInCache(usage, 501), false);
    assert.equal(fitsInCache({ total: 1000, used: 900 }, 1), false);
    assert.equal(fitsInCache({ total: 1000, used: 900 }, 0), true);
  });

  it('espace inconnu : on ne bloque rien', () => {
    assert.equal(uploadRoom(null), null);
    assert.equal(fitsInCache(null, 10 ** 12), null);
    assert.equal(fitsInCache({ total: 0, used: 0 }, 1), null);
  });
});

describe('réponse attendue un temps limité', () => {
  // Résultat de within() une fois l'horloge simulée avancée.
  async function after(ms: number, promise: Promise<string>) {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      let result: unknown = 'attend encore';
      within(promise, 10_000).then(
        (value) => (result = value),
        (e) => (result = e)
      );
      mock.timers.tick(ms);
      await new Promise((resolve) => setImmediate(resolve));
      return result;
    } finally {
      mock.timers.reset();
    }
  }
  const never = new Promise<string>(() => {});

  it('à temps : la réponse, ou l’erreur', async () => {
    const error = new Error('refusé');
    assert.equal(await after(0, Promise.resolve('ok')), 'ok');
    assert.equal(await after(0, Promise.reject(error)), error);
  });

  it('attend jusqu’au délai, pas au-delà', async () => {
    assert.equal(await after(9_999, never), 'attend encore');
    assert.equal(await after(10_000, never), null);
  });

  it('une erreur arrivée après le délai est sans effet', async () => {
    let fail!: (e: Error) => void;
    const late = new Promise<string>((_resolve, reject) => (fail = reject));
    assert.equal(await after(10_000, late), null);
    fail(new Error('trop tard'));
    await new Promise((resolve) => setImmediate(resolve));
  });

  it('la réponse arrivée, aucune minuterie ne reste', async () => {
    const before = process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length;
    await within(Promise.resolve('ok'), 60_000);
    const left = process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length;
    assert.equal(left, before);
  });
});
