// Création d'un dossier et renommage d'un fichier — fonctions EXPÉRIMENTALES :
// le client de référence n'a ni l'une ni l'autre. Les requêtes sont celles de
// File Browser, dont dérive le serveur agOO :
//  - créer : POST api/resources/<chemin>/ (barre finale), sans corps ;
//  - renommer : PATCH ?action=rename, avec override=false et rename=false
//    (jamais de remplacement ni de copie renommée).
// Ce n'est PAS action=copy, que le serveur agOO détourne pour l'archive (voir
// moveFile, src/agoo.ts). On ne sait pas comment il garde le lien avec
// l'archive quand un chemin change : seuls les fichiers disponibles se
// renomment, ni un dossier, ni un fichier archivé ou en cours de rappel.
// À valider sur un vrai serveur (voir README, « Limites connues »).
//
// Comme moveFile et deleteFile, chaque fonction vérifie elle-même : nom,
// chemins encodés avant la première requête, nom libre (stat). Dans le doute
// (réponse illisible, erreur), rien n'est fait. Un 409 du serveur veut dire
// que le nom est pris.
import { checkNewName } from '../newName.ts';
import {
  AgooError,
  httpErrorMessage,
  NAME_TAKEN_MESSAGE,
  RENAME_REFUSED_MESSAGE,
} from './errors.ts';
import { encodePath, joinPath, pathSegments } from './names.ts';
import type { ApiRequest, ResourceItem } from './types.ts';

export type NamingDeps = {
  request: ApiRequest;
  // Métadonnées d'un élément, ou null s'il n'existe pas.
  stat: (path: string) => Promise<ResourceItem | null>;
};

export async function createFolder(
  { request, stat }: NamingDeps,
  parent: string,
  name: string
): Promise<void> {
  const check = checkNewName(name);
  if (!check.ok) throw new AgooError(check.problem);
  const path = joinPath(pathSegments(parent).join('/'), check.name);
  const target = encodePath(path);
  if (await stat(path)) throw new AgooError(NAME_TAKEN_MESSAGE);
  await nameTakenOn409(request('POST', `api/resources/${target}/`));
}

export async function renameFile(
  { request, stat }: NamingDeps,
  path: string,
  newName: string
): Promise<void> {
  const segments = pathSegments(path);
  const oldName = segments.pop();
  // Un chemin vide désignerait la racine.
  if (!oldName) throw new AgooError(`Chemin invalide : ${path}`);
  const check = checkNewName(newName, [], oldName);
  if (!check.ok) throw new AgooError(check.problem);
  const targetPath = joinPath(segments.join('/'), check.name);
  const source = encodePath(path);
  const qs = `action=rename&destination=/${encodePath(targetPath)}&override=false&rename=false`;
  if (await stat(targetPath)) throw new AgooError(NAME_TAKEN_MESSAGE);
  // Juste avant la requête : la source est-elle toujours un fichier
  // disponible ? Elle a pu être archivée depuis la lecture du dossier.
  const current = await stat(path);
  if (!current) throw new AgooError(httpErrorMessage(404), { status: 404 });
  if (current.isDir !== false || current.isOffline || current.unarchiveAsked) {
    throw new AgooError(RENAME_REFUSED_MESSAGE);
  }
  await nameTakenOn409(request('PATCH', `api/resources/${source}?${qs}`));
}

async function nameTakenOn409(sent: Promise<unknown>): Promise<void> {
  try {
    await sent;
  } catch (e) {
    if (e instanceof AgooError && e.status === 409) {
      throw new AgooError(NAME_TAKEN_MESSAGE, { status: 409 });
    }
    throw e;
  }
}
