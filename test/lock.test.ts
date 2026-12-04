// Tests des règles du verrouillage automatique (npm test).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  LOCK_AFTER_BACKGROUND_MS,
  LOCK_AFTER_IDLE_MS,
  lockPolicyDescription,
  shouldLockOnResume,
} from '../src/lockPolicy.ts';

describe('shouldLockOnResume', () => {
  const t0 = 1_000_000;

  it("ne verrouille pas si l'app n'est pas passée en arrière-plan", () => {
    assert.equal(shouldLockOnResume(null, t0), false);
  });

  it('ne verrouille pas après un aller-retour rapide (sélecteur de fichiers, partage)', () => {
    assert.equal(shouldLockOnResume(t0, t0 + 5_000), false);
    assert.equal(shouldLockOnResume(t0, t0 + LOCK_AFTER_BACKGROUND_MS - 1), false);
  });

  it('verrouille à partir du délai en arrière-plan', () => {
    assert.equal(shouldLockOnResume(t0, t0 + LOCK_AFTER_BACKGROUND_MS), true);
    assert.equal(shouldLockOnResume(t0, t0 + 60 * 60_000), true);
  });

  it('accepte un délai personnalisé', () => {
    assert.equal(shouldLockOnResume(t0, t0 + 10, 0), true);
    assert.equal(shouldLockOnResume(t0, t0 + 10, 20), false);
  });
});

describe('lockPolicyDescription', () => {
  it('reprend les délais réels', () => {
    const text = lockPolicyDescription();
    assert.match(text, new RegExp(`${LOCK_AFTER_BACKGROUND_MS / 60_000} min en arrière-plan`));
    assert.match(text, new RegExp(`${LOCK_AFTER_IDLE_MS / 60_000} min sans activité`));
  });
});
