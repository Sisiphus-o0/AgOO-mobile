import { useEffect, useState, useSyncExternalStore } from 'react';
import { Sheets, type SheetName } from '../sheets';

export type SheetControls = ReturnType<typeof useSheets>;

// Feuilles d'un écran (voir sheets.ts) : elles se ferment quand l'app se
// verrouille, et les questions posées sont refusées quand il disparaît.
export function useSheets(locked: boolean) {
  const [sheets] = useState(() => new Sheets());
  const { visible, question } = useSyncExternalStore(sheets.subscribe, sheets.getSnapshot);
  useEffect(() => sheets.setLocked(locked), [sheets, locked]);
  useEffect(() => {
    sheets.setMounted(true);
    return () => sheets.setMounted(false);
  }, [sheets]);

  // Propriétés d'une feuille (ActionSheet...).
  const sheetProps = (name: SheetName) => ({
    visible: visible === name,
    onClose: () => sheets.close(name),
    onClosed: () => sheets.closed(name),
  });
  return { sheets, question, sheetProps };
}
