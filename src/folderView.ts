// Ce qu'un dossier montre : recherche, filtre et tri. Sans dépendance à
// l'exécution (testé sous Node, voir test/folderView.test.ts).
//
// Les comparaisons sont écrites à la main : les options de localeCompare et
// Intl, que Node connaît, manquent parfois à Hermes, le moteur du téléphone.
import type { ResourceItem } from './agoo';

export type FileState = 'folder' | 'online' | 'archived' | 'recalling';

export function fileState(item: ResourceItem): FileState {
  if (item.isDir) return 'folder';
  if (item.unarchiveAsked) return 'recalling';
  if (item.isOffline) return 'archived';
  return 'online';
}

export type SortOrder = 'name' | 'size';
export type StateFilter = 'all' | Exclude<FileState, 'folder'>;

export function isSortOrder(v: unknown): v is SortOrder {
  return v === 'name' || v === 'size';
}

// Lettres que la décomposition Unicode laisse telles quelles.
const LIGATURES: Record<string, string> = { œ: 'oe', æ: 'ae', ß: 'ss', ø: 'o', ł: 'l', đ: 'd' };

// Texte sans majuscules ni accents, quelle que soit la façon dont ils sont
// codés (macOS sépare la lettre de son accent).
function simplify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[œæßøłđ]/g, (letter) => LIGATURES[letter]);
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Suite de chiffres à cet endroit du texte, peut-être vide.
function digitsAt(text: string, start: number): string {
  let end = start;
  while (text[end] >= '0' && text[end] <= '9') end += 1;
  return text.slice(start, end);
}

// Deux suites de chiffres, en nombres. Pas de conversion : une longue suite
// (date et heure, identifiant) dépasserait ce qu'un nombre peut contenir.
function compareDigits(a: string, b: string): number {
  const x = a.replace(/^0+/, '');
  const y = b.replace(/^0+/, '');
  return x.length - y.length || compareText(x, y);
}

// Compare deux textes lettre par lettre, et leurs suites de chiffres en nombres.
function compareNatural(a: string, b: string): number {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const x = digitsAt(a, i);
    const y = digitsAt(b, j);
    const bothNumbers = x !== '' && y !== '';
    const order = bothNumbers ? compareDigits(x, y) : compareText(a[i], b[j]);
    if (order !== 0) return order;
    i += bothNumbers ? x.length : 1;
    j += bothNumbers ? y.length : 1;
  }
  // L'un commence par l'autre : le plus court d'abord.
  return a.length - i - (b.length - j);
}

const sizeOf = (item: ResourceItem) => (Number.isFinite(item.size) ? item.size : 0);

// Dossiers d'abord, puis dans l'ordre choisi : par nom (« photo2 » avant
// « photo10 »), ou du plus gros fichier au plus petit.
export function sortItems(items: ResourceItem[], order: SortOrder): ResourceItem[] {
  return items
    .map((item) => ({ item, key: simplify(item.name) }))
    .sort((a, b) => {
      if (a.item.isDir !== b.item.isDir) return a.item.isDir ? -1 : 1;
      const bySize = order === 'size' && !a.item.isDir ? sizeOf(b.item) - sizeOf(a.item) : 0;
      // Encore égaux (« été » et « Ete ») : un ordre quelconque, mais toujours
      // le même.
      return bySize || compareNatural(a.key, b.key) || compareText(a.item.name, b.item.name);
    })
    .map(({ item }) => item);
}

// Éléments dont le nom contient tous les mots cherchés, dans n'importe quel
// ordre.
export function searchItems(items: ResourceItem[], search: string): ResourceItem[] {
  const words = simplify(search).split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  return items.filter((item) => {
    const name = simplify(item.name);
    return words.every((word) => name.includes(word));
  });
}

// Les dossiers restent : ils n'ont pas d'état.
export function filterItems(items: ResourceItem[], filter: StateFilter): ResourceItem[] {
  if (filter === 'all') return items;
  return items.filter((item) => item.isDir || fileState(item) === filter);
}

export function visibleItems(
  items: ResourceItem[],
  view: { search: string; filter: StateFilter; sort: SortOrder }
): ResourceItem[] {
  return sortItems(searchItems(filterItems(items, view.filter), view.search), view.sort);
}
