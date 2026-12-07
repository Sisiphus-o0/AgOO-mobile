import React from 'react';
import type { SortOrder, StateFilter } from '../folderView';
import ActionSheet, { type SheetAction } from '../ui/ActionSheet';
import type { SheetControls } from '../ui/useSheets';
import type { FolderView } from './useFolderView';
import { FILTER_LABELS, SORT_LABELS } from './viewTexts';

type Props = Pick<SheetControls, 'sheetProps'> & { view: FolderView };

const SORTS: { value: SortOrder; icon: SheetAction['icon']; hint?: string }[] = [
  { value: 'name', icon: 'text-outline' },
  { value: 'size', icon: 'resize-outline', hint: 'Du plus gros au plus petit.' },
];

const FILTERS: { value: StateFilter; icon: SheetAction['icon'] }[] = [
  { value: 'all', icon: 'albums-outline' },
  { value: 'online', icon: 'cloud-done-outline' },
  { value: 'archived', icon: 'archive-outline' },
  { value: 'recalling', icon: 'time-outline' },
];

// « Trier et filtrer » le dossier affiché.
export default function ViewSheet({ sheetProps, view }: Props) {
  return (
    <ActionSheet
      {...sheetProps('view')}
      title="Trier et filtrer"
      subtitle="Le filtre s'enlève en changeant de dossier."
      actions={[
        ...SORTS.map(({ value, ...option }) => ({
          ...option,
          label: SORT_LABELS[value],
          selected: view.sort === value,
          onPress: () => view.setSort(value),
        })),
        ...FILTERS.map(({ value, ...option }) => ({
          ...option,
          label: FILTER_LABELS[value],
          selected: view.filter === value,
          onPress: () => view.setFilter(value),
        })),
      ]}
    />
  );
}
