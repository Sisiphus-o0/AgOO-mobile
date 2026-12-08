// Transferts, en une ligne.
import { formatBytes } from '../agoo';
import { downloadFraction, WAITING_TEXT, type DownloadSnapshot } from '../download';
import type { Question } from '../sheets';
import type { UploadEntry, UploadProgress } from '../uploads';
import { folderTitle } from '../ui/FolderHeader';

// « 50 % · 512 o sur 1,0 Ko »
function describeProgress(done: number, total: number): string {
  return `${Math.floor((done / total) * 100)} % · ${formatBytes(done)} sur ${formatBytes(total)}`;
}

// État d'un envoi (liste des envois).
export function describeUpload(entry: UploadEntry, progress?: UploadProgress): string {
  const destination = `vers ${folderTitle(entry.folder)}`;
  if (entry.state === 'running') {
    if (!progress || progress.total <= 0) return `Envoi en cours, ${destination}`;
    return `${describeProgress(progress.sent, progress.total)}, ${destination}`;
  }
  if (entry.state === 'queued') return `En attente, ${destination}`;
  if (entry.failure === 'conflict')
    return `Un fichier du même nom existe déjà dans ${folderTitle(entry.folder)}.`;
  if (entry.failure === 'network') return "Connexion perdue. L'envoi repartira de lui-même.";
  if (entry.failure === 'unavailable')
    return "Le serveur ne répond pas. Nouvel essai au retour dans l'app.";
  return `Échec : ${entry.error ?? 'erreur inconnue'}`;
}

// Envois de la file, par état.
export function sortUploads(uploads: UploadEntry[]) {
  return {
    running: uploads.find((e) => e.state === 'running'),
    waiting: uploads.filter((e) => e.state === 'queued'),
    failed: uploads.filter((e) => e.state === 'failed'),
  };
}

// « 2 en attente », « 1 en échec »
export function countUploads(uploads: UploadEntry[]): string[] {
  const { waiting, failed } = sortUploads(uploads);
  return [
    ...(waiting.length > 0 ? [`${waiting.length} en attente`] : []),
    ...(failed.length > 0 ? [`${failed.length} en échec`] : []),
  ];
}

export function downloadTitle({ name, step }: DownloadSnapshot): string {
  return `${step ? 'Enregistrement' : 'Téléchargement'} de « ${name} »`;
}

// Avancement d'un téléchargement : « 2 sur 5 · 50 % · 512 o sur 1,0 Ko », ou
// la coupure qu'il attend de reprendre.
export function describeDownload(download: DownloadSnapshot): string | undefined {
  const { received, total, step, waiting } = download;
  const parts = step ? [`${step.rank} sur ${step.count}`] : [];
  if (waiting) {
    parts.push(WAITING_TEXT);
  } else if (received > 0) {
    const unknown = total === null || downloadFraction(download) === null;
    parts.push(unknown ? formatBytes(received) : describeProgress(received, total));
  }
  return parts.join(' · ') || undefined;
}

// Un téléchargement est déjà en cours.
export function busyDownload(name: string | null): Question {
  return {
    title: 'Téléchargement en cours',
    message: `Attends la fin du téléchargement de « ${name} » avant d'en lancer un autre.`,
  };
}
