// Tests du cache des dossiers ouverts (src/folderCache.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FolderCache } from '../src/folderCache.ts';

describe('cache des dossiers', () => {
  it('rend le contenu enregistré pour ce dossier seulement', () => {
    const cache = new FolderCache<string>();
    cache.set('', ['Documents', 'a.txt']);
    cache.set('Documents', ['rapport.pdf']);
    assert.deepEqual(cache.get(''), ['Documents', 'a.txt']);
    assert.deepEqual(cache.get('Documents'), ['rapport.pdf']);
    assert.equal(cache.get('Photos'), undefined);
  });

  it('une nouvelle lecture remplace l’ancienne', () => {
    const cache = new FolderCache<string>();
    cache.set('Documents', ['a']);
    cache.set('Documents', ['a', 'b']);
    assert.deepEqual(cache.get('Documents'), ['a', 'b']);
    assert.equal(cache.size, 1);
  });

  it('oublie le moins récemment utilisé au-delà de la capacité', () => {
    const cache = new FolderCache<string>(2);
    cache.set('a', ['1']);
    cache.set('b', ['2']);
    cache.get('a'); // a redevient récent
    cache.set('c', ['3']);
    assert.deepEqual(cache.get('a'), ['1']);
    assert.equal(cache.get('b'), undefined);
    assert.deepEqual(cache.get('c'), ['3']);
  });

  it('oubli d’un dossier, ou de tout', () => {
    const cache = new FolderCache<string>();
    cache.set('a', ['1']);
    cache.set('b', ['2']);
    cache.delete('a');
    assert.equal(cache.get('a'), undefined);
    cache.clear();
    assert.equal(cache.size, 0);
  });
});
