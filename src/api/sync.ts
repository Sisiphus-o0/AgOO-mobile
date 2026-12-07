// Synchronisation : archivage des fichiers déposés, récupération des fichiers
// désarchivés. D'après le manuel officiel, elle n'est actuellement PAS
// automatique côté serveur : il faut la lancer pour que les envois et les
// rappels aboutissent.
import { AgooError } from './errors.ts';
import { encodePath } from './names.ts';
import type { ApiRequest, SyncStatus } from './types.ts';

// Mécanisme : on dépose un petit fichier "sentinelle" ; le serveur détecte son
// apparition et met le job en file d'attente (même principe que
// async_synchronize() dans la lib Python de référence). Rend l'identifiant du
// job.
export async function startSync(request: ApiRequest): Promise<string> {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const jobId =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}` +
    Math.random().toString(16).slice(2, 14).padEnd(12, '0');
  const content = `Automatic sync request queued at ${now.toISOString()}\n%ID:${jobId}%\n`;

  const tusPath = `api/tus/${encodePath('_sgbdb/archUnarchAsked')}`;
  await request('POST', `${tusPath}?override=true`, {
    headers: { 'Upload-Length': String(content.length) },
  });
  await request('PATCH', tusPath, {
    headers: {
      'Content-Type': 'application/offset+octet-stream',
      'Tus-Resumable': '1.0.0',
      'Upload-Offset': '0',
    },
    body: content,
  });
  return jobId;
}

// La synchronisation finie, le serveur écrit son résultat dans un petit
// fichier (« Status: 0 ») ; jusque-là, ce fichier n'existe pas. Illisible,
// il est sans doute en cours d'écriture : pas encore finie.
export async function readSyncStatus(request: ApiRequest, jobId: string): Promise<SyncStatus> {
  let res: Response;
  try {
    res = await request('GET', `api/raw/${encodePath(`_sgbdb/finished.${jobId}`)}`, {
      passive: true,
    });
  } catch (e) {
    if (e instanceof AgooError && e.status === 404) return null;
    throw e;
  }
  const match = /^Status: (\d+)\s*$/m.exec(await res.text());
  return match ? Number(match[1]) : null;
}
