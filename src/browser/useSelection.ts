import { useEffect, useRef, useState } from 'react';
import type { ResourceItem } from '../agoo';

export type Selection = ReturnType<typeof useSelection>;

function pathsOf(items: ResourceItem[]): ReadonlySet<string> {
  return new Set(items.map((item) => item.path));
}

// Fichiers choisis dans le dossier affiché, pour agir sur plusieurs à la fois.
// On n'agit jamais sur ce qu'on ne voit pas : un fichier qui n'est plus à
// l'écran (recherche, filtre, dossier relu) n'est plus choisi.
export function useSelection(path: string, visible: ResourceItem[], locked: boolean) {
  // Chemins des fichiers choisis, ou null : on n'est pas en train de choisir.
  const [paths, setPaths] = useState<ReadonlySet<string> | null>(null);
  const files = visible.filter((item) => !item.isDir);
  const items = paths ? files.filter((item) => paths.has(item.path)) : [];

  // Remis à jour pendant le rendu plutôt qu'après : l'écran ne montre jamais,
  // même un instant, un choix qui n'est plus le bon.
  const [viewedPath, setViewedPath] = useState(path);
  if (viewedPath !== path) {
    setViewedPath(path);
    setPaths(null);
  } else if (paths && paths.size !== items.length) {
    setPaths(pathsOf(items));
  }

  useEffect(() => {
    if (locked) setPaths(null);
  }, [locked]);

  // Choix du moment, lisible par une action déjà lancée.
  const current = useRef(paths);
  current.current = paths;

  const allChosen = files.length > 0 && items.length === files.length;
  return {
    active: paths !== null,
    items,
    allChosen,
    start: () => setPaths(new Set()),
    stop: () => setPaths(null),
    has: (item: ResourceItem) => paths?.has(item.path) ?? false,
    hasNow: (item: ResourceItem) => current.current?.has(item.path) ?? false,
    // Choisit ou non un fichier ; le premier commence le choix.
    toggle(item: ResourceItem) {
      setPaths(pathsOf(paths?.has(item.path) ? items.filter((i) => i !== item) : [...items, item]));
    },
    toggleAll: () => setPaths(pathsOf(allChosen ? [] : files)),
    // Ne garde que ces fichiers.
    keep: (kept: ResourceItem[]) =>
      setPaths((now) => now && pathsOf(kept.filter((item) => now.has(item.path)))),
    // Retire un fichier dont on s'est occupé ; le dernier met fin au choix.
    settle: (item: ResourceItem) =>
      setPaths((now) => {
        if (!now?.has(item.path)) return now;
        const left = new Set(now);
        left.delete(item.path);
        return left.size > 0 ? left : null;
      }),
  };
}
