// Actions sur plusieurs fichiers, en mots.
import { formatBytes, userMessage, type ResourceItem } from '../agoo';
import type { BatchResult } from '../batch';
import type { Question } from '../sheets';
import { plural } from '../texts';
import { describeRoom, type CacheRoom } from './useCacheRoom';

// Ce qu'on dit d'une action à la fin.
export type BatchTexts = {
  // « 3 rappels demandés »
  count: (n: number) => string;
  // Ajouté quand tout a réussi.
  next?: string;
  // Titre quand tout n'a pas réussi.
  incomplete: string;
};

// Et pendant. Un enregistrement, lui, se suit comme un téléchargement.
export type ChangeTexts = BatchTexts & {
  // « Rappel de fichiers », suivi de « : 3 sur 10 ».
  doing: string;
};

export const RECALL_TEXTS: ChangeTexts = {
  doing: 'Rappel de fichiers',
  count: (n) => plural(n, 'rappel demandé', 'rappels demandés'),
  next: 'À récupérer avec la prochaine synchronisation.',
  incomplete: "Tous les rappels n'ont pas été demandés",
};

export const DELETE_TEXTS: ChangeTexts = {
  doing: 'Suppression de fichiers',
  count: (n) => plural(n, 'fichier supprimé', 'fichiers supprimés'),
  incomplete: "Tous les fichiers n'ont pas été supprimés",
};

export const SAVE_TEXTS: BatchTexts = {
  count: (n) => plural(n, 'fichier enregistré', 'fichiers enregistrés'),
  incomplete: "Tous les fichiers n'ont pas été enregistrés",
};

export function selectionTitle(n: number): string {
  return n === 0 ? 'Choisis des fichiers' : plural(n, 'fichier choisi', 'fichiers choisis');
}

// Rappeler des fichiers (others : choisis aussi, mais pas archivés).
export function recallQuestion(
  files: ResourceItem[],
  others: number,
  { fits, room, waiting }: CacheRoom
): Question {
  const single = files.length === 1;
  const bytes = totalSize(files);
  const weight = `${single ? 'Il fait' : 'Ils font'} ${formatBytes(bytes)}.`;
  const parts = [`${weight} Un rappel ne s'annule pas.`];
  if (others > 0) {
    const who =
      others === 1
        ? "L'autre fichier choisi n'est pas archivé"
        : `Les ${others} autres fichiers choisis ne sont pas archivés`;
    parts.push(`${who} : rien ne change de ce côté.`);
  }
  if (!fits(bytes)) {
    const queued =
      waiting > 0 ? `, et ${formatBytes(waiting)} attendent déjà d'y être envoyés` : '';
    parts.push(
      `Pas assez de place : le cache du serveur ${describeRoom(room)} (10 % sont gardés en réserve)${queued}. Le rappel risque d'échouer.`
    );
  }
  return {
    title: `Rappeler ${plural(files.length, 'fichier', 'fichiers')} ?`,
    message: parts.join('\n\n'),
    accept: { label: 'Rappeler', icon: 'arrow-undo-outline' },
  };
}

// Noms donnés par une question ; les autres sont seulement comptés.
const NAMED_FILES = 5;

// « a », « b » et « c » ; ou : « a », « b », « c », « d », « e » et 12 autres
function listNames(files: ResourceItem[]): string {
  const parts = files.slice(0, NAMED_FILES).map((file) => `« ${file.name} »`);
  const others = files.length - parts.length;
  if (others > 0) parts.push(plural(others, 'autre', 'autres'));
  const last = parts.pop();
  return parts.length > 0 ? `${parts.join(', ')} et ${last}` : `${last}`;
}

export function deleteQuestion(files: ResourceItem[]): Question {
  const fate = files.length === 1 ? 'sera supprimé' : 'seront supprimés';
  return {
    title: `Supprimer ${plural(files.length, 'fichier', 'fichiers')} ?`,
    message: `${listNames(files)} ${fate} définitivement du serveur.`,
    accept: { label: 'Supprimer', icon: 'trash-outline', destructive: true },
  };
}

function totalSize(files: ResourceItem[]): number {
  return files.reduce((sum, file) => sum + (Number.isFinite(file.size) ? file.size : 0), 0);
}

// Fin d'une action qui n'a pas entièrement réussi (kept : les fichiers qui
// restent à faire sont encore choisis).
export function describeIncomplete(
  texts: BatchTexts,
  { done, remaining, error }: BatchResult<ResourceItem>,
  kept: boolean
): string {
  const total = done.length + remaining.length;
  const result = `${texts.count(done.length)} sur ${total}. ${userMessage(error)}`;
  return kept ? `${result}\n\nCe qui reste à faire est encore choisi.` : result;
}
