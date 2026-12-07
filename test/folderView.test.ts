// Tests de ce qu'un dossier montre (src/folderView.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ResourceItem } from '../src/agoo.ts';
import {
  fileState,
  filterItems,
  isSortOrder,
  searchItems,
  sortItems,
  visibleItems,
  type StateFilter,
} from '../src/folderView.ts';

function file(name: string, partial: Partial<ResourceItem> = {}): ResourceItem {
  return {
    name,
    path: `/${name}`,
    size: 10,
    isDir: false,
    isOffline: false,
    unarchiveAsked: false,
    ...partial,
  };
}
const folder = (name: string) => file(name, { isDir: true, size: 0 });
const archived = (name: string) => file(name, { isOffline: true });
const recalling = (name: string) => file(name, { isOffline: true, unarchiveAsked: true });
const names = (items: ResourceItem[]) => items.map((i) => i.name);
// Noms de fichiers, une fois triés.
function sortNames(list: string[]): string[] {
  const items = list.map((n) => file(n));
  return names(sortItems(items, 'name'));
}

describe('tri par nom', () => {
  // Chaque liste est dans l'ordre attendu : mélangée, elle doit y revenir.
  const orders: [string, string[]][] = [
    ['nombres', ['photo1.jpg', 'photo2.jpg', 'photo10.jpg', 'photo100.jpg']],
    ['nombres au début', ['1 mars', '2 mars', '10 mars', 'avril']],
    ['plusieurs nombres', ['s1e2', 's1e10', 's2e1', 's10e1']],
    ['sans nombre, puis numéroté', ['photo.jpg', 'photo1.jpg', 'photo2.jpg']],
    ['zéros devant', ['a08', 'a9', 'a010', 'a11']],
    [
      'nombres trop longs pour un nombre',
      ['x99999999999999999998', 'x99999999999999999999', 'x100000000000000000000'],
    ],
    ['accents et majuscules', ['Abricot', 'école', 'Ecran', 'Été', 'fête']],
    ['ligatures', ['odeur', 'œuf', 'ogre']],
    ['le plus court d’abord', ['rapport', 'rapport final']],
  ];
  for (const [title, expected] of orders) {
    it(title, () => {
      for (const mixed of [
        expected,
        [...expected].reverse(),
        [...expected.slice(1), expected[0]],
      ]) {
        assert.deepEqual(sortNames(mixed), expected);
      }
    });
  }

  it('accent en un ou deux caractères (macOS) : même place', () => {
    const composed = 'Été 2'.normalize('NFC');
    const decomposed = 'Été 1'.normalize('NFD');
    assert.deepEqual(sortNames(['Êtes', composed, decomposed]), [decomposed, composed, 'Êtes']);
  });

  it('noms presque identiques : toujours dans le même ordre', () => {
    for (const list of [
      ['ete', 'Été', 'été', 'ÉTÉ'],
      ['a01', 'a1'],
    ]) {
      assert.deepEqual(sortNames([...list].reverse()), sortNames(list));
    }
  });

  it('dossiers toujours en tête', () => {
    assert.deepEqual(names(sortItems([file('a'), folder('z'), file('b'), folder('y')], 'name')), [
      'y',
      'z',
      'a',
      'b',
    ]);
  });

  it('un ordre cohérent, quelles que soient les paires comparées', () => {
    const all = [
      '',
      '1',
      '01',
      '10',
      '2',
      'a',
      'a1',
      'a-1',
      'a 1',
      'A1b',
      'é',
      'e',
      '-',
      '_',
      '10a',
    ];
    const sorted = sortNames(all);
    for (let turn = 0; turn < all.length; turn++) {
      all.push(all.shift()!);
      assert.deepEqual(sortNames(all), sorted);
    }
  });

  it('ne modifie pas la liste reçue', () => {
    const items = [file('b'), file('a')];
    sortItems(items, 'name');
    assert.deepEqual(names(items), ['b', 'a']);
  });
});

describe('tri par taille', () => {
  it('du plus gros au plus petit, dossiers en tête et par nom', () => {
    const items = [
      file('petit', { size: 1 }),
      folder('d10'),
      file('gros', { size: 3 }),
      file('moyen', { size: 2 }),
      { ...folder('d2'), size: 99 },
    ];
    assert.deepEqual(names(sortItems(items, 'size')), ['d2', 'd10', 'gros', 'moyen', 'petit']);
  });

  it('tailles égales : par nom', () => {
    const items = ['b', 'a10', 'a2'].map((n) => file(n));
    assert.deepEqual(names(sortItems(items, 'size')), ['a2', 'a10', 'b']);
  });

  it('taille absente : en dernier, sans dérégler le reste', () => {
    const items = [
      file('inconnue', { size: undefined as never }),
      file('petit', { size: 1 }),
      file('gros', { size: 3 }),
      file('illisible', { size: NaN }),
    ];
    assert.deepEqual(names(sortItems(items, 'size')), ['gros', 'petit', 'illisible', 'inconnue']);
  });
});

describe('recherche', () => {
  const items = [folder('Été 2024'), file('Plage d’été.jpg'), file('hiver.jpg'), file('œuvre.pdf')];
  const cases: [string, string[]][] = [
    ['', ['Été 2024', 'Plage d’été.jpg', 'hiver.jpg', 'œuvre.pdf']],
    ['   ', ['Été 2024', 'Plage d’été.jpg', 'hiver.jpg', 'œuvre.pdf']],
    ['ete', ['Été 2024', 'Plage d’été.jpg']],
    ['ÉTÉ', ['Été 2024', 'Plage d’été.jpg']],
    ['été'.normalize('NFD'), ['Été 2024', 'Plage d’été.jpg']],
    ['jpg plage', ['Plage d’été.jpg']],
    ['  plage   jpg  ', ['Plage d’été.jpg']],
    ['oeuvre', ['œuvre.pdf']],
    ['.jpg', ['Plage d’été.jpg', 'hiver.jpg']],
    ['plage hiver', []],
    ['.*', []],
  ];
  for (const [search, expected] of cases) {
    it(`« ${search} »`, () => assert.deepEqual(names(searchItems(items, search)), expected));
  }
});

describe('filtre par état', () => {
  const items = [folder('d'), file('en ligne'), archived('archivé'), recalling('rappelé')];
  const cases: [StateFilter, string[]][] = [
    ['all', ['d', 'en ligne', 'archivé', 'rappelé']],
    ['online', ['d', 'en ligne']],
    ['archived', ['d', 'archivé']],
    ['recalling', ['d', 'rappelé']],
  ];
  for (const [filter, expected] of cases) {
    it(filter, () => assert.deepEqual(names(filterItems(items, filter)), expected));
  }

  it('état d’un élément', () => {
    assert.deepEqual(items.map(fileState), ['folder', 'online', 'archived', 'recalling']);
  });
});

it('recherche, filtre et tri ensemble', () => {
  const items = [
    archived('photo 10'),
    archived('photo 2'),
    file('photo 1'),
    archived('autre'),
    folder('photos'),
    folder('divers'),
  ];
  const view = { search: 'photo', filter: 'archived', sort: 'name' } as const;
  assert.deepEqual(names(visibleItems(items, view)), ['photos', 'photo 2', 'photo 10']);
});

it('ordres de tri connus', () => {
  const values = ['name', 'size', 'date', '', null, undefined, 1];
  assert.deepEqual(values.filter(isSortOrder), ['name', 'size']);
});
