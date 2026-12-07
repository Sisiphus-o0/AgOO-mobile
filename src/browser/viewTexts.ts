// Tri et filtre d'un dossier, en mots.
import type { SortOrder, StateFilter } from '../folderView';
import type { FolderView } from './useFolderView';

export const SORT_LABELS: Record<SortOrder, string> = {
  name: 'Trier par nom',
  size: 'Trier par taille',
};

export const FILTER_LABELS: Record<StateFilter, string> = {
  all: 'Tous les fichiers',
  online: 'Fichiers disponibles',
  archived: 'Fichiers archivés',
  recalling: 'Rappels en cours',
};

// « Par taille · Fichiers archivés »
export function describeView({ sort, filter }: Pick<FolderView, 'sort' | 'filter'>): string {
  const order = sort === 'name' ? 'Par nom' : 'Par taille';
  return filter === 'all' ? order : `${order} · ${FILTER_LABELS[filter]}`;
}

const NONE: Record<StateFilter, string> = {
  all: 'Rien à montrer dans ce dossier.',
  online: 'Aucun fichier disponible dans ce dossier.',
  archived: 'Aucun fichier archivé dans ce dossier.',
  recalling: 'Aucun rappel en cours dans ce dossier.',
};

// Pourquoi la liste est vide alors que le dossier ne l'est pas.
export function describeNoMatch({ search, filter }: Pick<FolderView, 'search' | 'filter'>): string {
  const sought = search?.trim();
  if (!sought) return NONE[filter];
  const among = filter === 'all' ? '' : ` parmi les « ${FILTER_LABELS[filter].toLowerCase()} »`;
  return `Rien ne correspond à « ${sought} » dans ce dossier${among}.`;
}
