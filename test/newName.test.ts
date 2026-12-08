// Tests du nom d'un nouveau dossier ou d'un fichier renommé (src/newName.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  checkNewName,
  DOTS_MESSAGE,
  EMPTY_NAME_MESSAGE,
  MAX_NAME_BYTES,
  NAME_IN_FOLDER_MESSAGE,
  SAME_NAME_MESSAGE,
  SEPARATOR_MESSAGE,
  TOO_LONG_MESSAGE,
  utf8Length,
} from '../src/newName.ts';

function problem(...args: Parameters<typeof checkNewName>): string | null {
  const check = checkNewName(...args);
  return check.ok ? null : check.problem;
}

describe('nom nouveau', () => {
  it('un nom ordinaire est gardé tel quel', () => {
    assert.deepEqual(checkNewName('Factures 2026'), { ok: true, name: 'Factures 2026' });
    assert.deepEqual(checkNewName('rapport.final.pdf'), { ok: true, name: 'rapport.final.pdf' });
  });

  it('espaces de début et de fin retirés, pas ceux du milieu', () => {
    assert.deepEqual(checkNewName('  Été  2026 \n'), { ok: true, name: 'Été  2026' });
  });

  it('vide, ou rien que des espaces : refusé', () => {
    for (const input of ['', ' ', '   \t ']) assert.equal(problem(input), EMPTY_NAME_MESSAGE);
  });

  it('« / » ou « \\ », où qu’ils soient : refusé', () => {
    for (const input of ['a/b', '/a', 'a/', 'a\\b', '\\', '/']) {
      assert.equal(problem(input), SEPARATOR_MESSAGE, input);
    }
  });

  it('« . » et « .. » refusés, mais pas « ... » ni « .cache »', () => {
    assert.equal(problem('.'), DOTS_MESSAGE);
    assert.equal(problem('..'), DOTS_MESSAGE);
    assert.equal(problem(' .. '), DOTS_MESSAGE);
    assert.equal(problem('...'), null);
    assert.equal(problem('.cache'), null);
  });

  it('255 octets en UTF-8 au plus, comptés une fois le nom nettoyé', () => {
    assert.equal(MAX_NAME_BYTES, 255);
    assert.equal(problem('a'.repeat(255)), null);
    assert.equal(problem(`  ${'a'.repeat(255)}  `), null);
    assert.equal(problem('a'.repeat(256)), TOO_LONG_MESSAGE);
    // « é » : 2 octets ; 127 fois, plus une lettre, font 255.
    assert.equal(problem(`${'é'.repeat(127)}a`), null);
    assert.equal(problem('é'.repeat(128)), TOO_LONG_MESSAGE);
    // Un caractère hors du plan de base : 4 octets.
    assert.equal(problem(`${'a'.repeat(251)}😀`), null);
    assert.equal(problem(`${'a'.repeat(252)}😀`), TOO_LONG_MESSAGE);
  });

  it('utf8Length compte les octets, et non les caractères', () => {
    assert.equal(utf8Length(''), 0);
    assert.equal(utf8Length('abc'), 3);
    assert.equal(utf8Length('é'), 2);
    assert.equal(utf8Length('€'), 3);
    assert.equal(utf8Length('😀'), 4);
  });

  it('nom déjà pris dans le dossier : refusé, à la lettre près', () => {
    const folder = ['Photos', 'notes.txt'];
    assert.equal(problem('Photos', folder), NAME_IN_FOLDER_MESSAGE);
    assert.equal(problem(' notes.txt ', folder), NAME_IN_FOLDER_MESSAGE);
    assert.equal(problem('photos', folder), null);
    assert.equal(problem('Photos 2', folder), null);
  });

  it('renommer : le nom actuel est refusé, même entouré d’espaces', () => {
    const folder = ['a.txt', 'b.txt'];
    assert.equal(problem('a.txt', folder, 'a.txt'), SAME_NAME_MESSAGE);
    assert.equal(problem(' a.txt ', folder, 'a.txt'), SAME_NAME_MESSAGE);
    assert.equal(problem('b.txt', folder, 'a.txt'), NAME_IN_FOLDER_MESSAGE);
    assert.deepEqual(checkNewName('c.txt', folder, 'a.txt'), { ok: true, name: 'c.txt' });
  });

  it('la forme du nom passe avant le reste', () => {
    assert.equal(problem('', [''], ''), EMPTY_NAME_MESSAGE);
    assert.equal(problem('a/b', ['a/b'], 'a/b'), SEPARATOR_MESSAGE);
  });
});
