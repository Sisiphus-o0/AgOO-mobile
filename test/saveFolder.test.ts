// Tests de l'enregistrement dans un dossier du téléphone (src/saveFolder.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AgooError } from '../src/agoo.ts';
import { SaveFolder } from '../src/saveFolder.ts';

// Faux dossier. `hidden` : des noms pris que le dossier ne dit pas.
function setup({ names = [] as string[], hidden = [] as string[] } = {}) {
  const present = new Set([...names, ...hidden]);
  const renamed: string[] = [];
  let lists = 0;
  let failure: unknown;
  const folder = new SaveFolder({
    names: () => {
      lists += 1;
      return names;
    },
    copy: async (uri) => {
      const name = uri.split('/').pop()!;
      if (failure) throw failure;
      if (present.has(name)) throw new Error('Destination already exists');
      present.add(name);
    },
    rename: (uri, name) => {
      renamed.push(name);
      return uri.replace(/[^/]*$/, name);
    },
  });
  // Comme le fait DownloadManager : un nom, un téléchargement sous ce nom, puis
  // la copie.
  const save = async (name: string) => {
    const saveAs = folder.freeName(name);
    await folder.add(`file:///cache/1/${saveAs}`, name);
    return saveAs;
  };
  return {
    folder,
    save,
    renamed,
    present: () => [...present],
    lists: () => lists,
    failWith: (e: unknown) => (failure = e),
  };
}

describe('nom libre', () => {
  const cases: [string, string[], string][] = [
    ['rapport.pdf', [], 'rapport.pdf'],
    ['rapport.pdf', ['autre.pdf'], 'rapport.pdf'],
    ['rapport.pdf', ['rapport.pdf'], 'rapport (1).pdf'],
    ['rapport.pdf', ['rapport.pdf', 'rapport (1).pdf'], 'rapport (2).pdf'],
    ['rapport.pdf', ['rapport.pdf', 'rapport (2).pdf'], 'rapport (1).pdf'],
    ['rapport (1).pdf', ['rapport (1).pdf'], 'rapport (1) (1).pdf'],
    ['sans-extension', ['sans-extension'], 'sans-extension (1)'],
    ['a.tar.gz', ['a.tar.gz'], 'a.tar (1).gz'],
    ['Rapport.PDF', ['rapport.pdf'], 'Rapport (1).PDF'], // stockage sans casse
    ['été.txt'.normalize('NFC'), ['été.txt'.normalize('NFD')], 'été (1).txt'.normalize('NFC')],
    ['a/b:c?.txt', [], 'a_b_c_.txt'],
    ['a?.txt', ['a_.txt'], 'a_ (1).txt'],
    ['../../x', [], '_.._x'],
    ['.htaccess', [], 'htaccess'],
    ['', [], 'fichier'],
    ['', ['fichier'], 'fichier (1)'],
  ];
  for (const [name, names, expected] of cases) {
    it(`« ${name} » dans [${names.join(', ')}]`, () => {
      assert.equal(setup({ names }).folder.freeName(name), expected);
    });
  }

  it('nom trop long : raccourci sans perdre ni le numéro ni l’extension', () => {
    const long = `${'é'.repeat(300)}.jpeg`;
    const first = setup().folder.freeName(long);
    const second = setup({ names: [first] }).folder.freeName(long);
    assert.notEqual(first, second);
    assert.match(second, /^é+ \(1\)\.jpeg$/);
    assert.ok(Buffer.byteLength(second) <= 200);
  });
});

describe('copie', () => {
  it('le même nom plusieurs fois : jamais d’écrasement', async () => {
    const { save, present, lists } = setup({ names: ['a.txt'] });
    assert.equal(await save('a.txt'), 'a (1).txt');
    assert.equal(await save('a.txt'), 'a (2).txt');
    assert.equal(await save('A.txt'), 'A (3).txt');
    assert.deepEqual(present(), ['a.txt', 'a (1).txt', 'a (2).txt', 'A (3).txt']);
    assert.equal(lists(), 1, 'le dossier n’est lu qu’une fois');
  });

  it('nom pris sans que le dossier le dise : le suivant, jusqu’à en trouver un', async () => {
    const { save, present, renamed } = setup({ hidden: ['a.txt', 'a (1).txt'] });
    await save('a.txt');
    assert.deepEqual(renamed, ['a (1).txt', 'a (2).txt']);
    assert.deepEqual(present(), ['a.txt', 'a (1).txt', 'a (2).txt']);
  });

  it('toujours pris : abandonne au bout de 20 essais', async () => {
    const { save, renamed, failWith } = setup();
    failWith(Object.assign(new Error('x'), { code: 'ERR_DESTINATION_ALREADY_EXISTS' }));
    // Sans dire d'aucun de ces fichiers, qui ne sont pas à nous, qu'il est
    // incomplet.
    await assert.rejects(
      save('a.txt'),
      (e: Error) => e instanceof AgooError && !/incomplet/.test(e.message)
    );
    assert.equal(renamed.length, 19);
  });

  it('échec (disque plein) : le dit, sans texte du système', async () => {
    const { save, renamed, failWith } = setup();
    failWith(new Error('ENOSPC /storage/emulated/0'));
    await assert.rejects(
      save('a.txt'),
      (e: Error) =>
        e instanceof AgooError && e.message.includes('« a.txt »') && !/ENOSPC/.test(e.message)
    );
    assert.deepEqual(renamed, []);
  });

  it('après un échec, le nom ne ressert pas : il peut rester un fichier incomplet', async () => {
    const { save, failWith } = setup();
    failWith(new Error('ENOSPC'));
    await assert.rejects(save('a.txt'));
    failWith(undefined);
    assert.equal(await save('a.txt'), 'a (1).txt');
  });
});
