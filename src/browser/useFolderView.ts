import { useEffect, useMemo, useState } from 'react';
import { BackHandler, Keyboard } from 'react-native';
import type { ResourceItem } from '../agoo';
import { visibleItems, type SortOrder, type StateFilter } from '../folderView';
import { loadPreferences, savePreferences } from '../preferences';

export type FolderView = ReturnType<typeof useFolderView>;

// Recherche, filtre et tri du dossier affiché (voir folderView.ts). La
// recherche et le filtre s'effacent en changeant de dossier : un fichier caché
// par un filtre oublié passerait pour perdu.
export function useFolderView(path: string, items: ResourceItem[], locked: boolean) {
  // Texte cherché, ou null : champ de recherche fermé.
  const [search, setSearch] = useState<string | null>(null);
  const [filter, setFilter] = useState<StateFilter>('all');
  const [sort, setSort] = useState<SortOrder>(() => loadPreferences().sort);

  // Remis à zéro pendant le rendu plutôt qu'après : le nouveau dossier
  // n'apparaît jamais, même un instant, avec le filtre de l'ancien.
  const [viewedPath, setViewedPath] = useState(path);
  if (viewedPath !== path) {
    setViewedPath(path);
    setSearch(null);
    setFilter('all');
  }

  // Bouton retour Android : ferme la recherche, avant de remonter d'un
  // dossier (le dernier enregistré est appelé en premier).
  const searching = search !== null;
  useEffect(() => {
    if (!searching) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSearch(null);
      return true;
    });
    return () => sub.remove();
  }, [searching]);

  // App verrouillée : le clavier resterait par-dessus, et ce qu'on y tape
  // partirait dans le champ masqué.
  useEffect(() => {
    if (locked) Keyboard.dismiss();
  }, [locked]);

  const visible = useMemo(
    () => visibleItems(items, { search: search ?? '', filter, sort }),
    [items, search, filter, sort]
  );

  return {
    visible,
    search,
    filter,
    sort,
    openSearch: () => setSearch(search ?? ''),
    closeSearch: () => setSearch(null),
    setSearch,
    setFilter,
    setSort(order: SortOrder) {
      setSort(order);
      savePreferences({ sort: order });
    },
  };
}
