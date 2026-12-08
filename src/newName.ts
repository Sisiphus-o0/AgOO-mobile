// Nom d'un nouveau dossier, ou nouveau nom d'un fichier : le nom nettoyé, ou
// la raison du refus, dite sous le champ. Sans dépendance (testé avec Node,
// voir test/newName.test.ts) : le client s'en sert aussi, et revérifie donc
// le nom avant toute requête.

// Les systèmes de fichiers limitent un nom à 255 octets.
export const MAX_NAME_BYTES = 255;

export type NameCheck = { ok: true; name: string } | { ok: false; problem: string };

export const EMPTY_NAME_MESSAGE = 'Donne un nom.';
export const SEPARATOR_MESSAGE = 'Un nom ne peut contenir ni « / » ni « \\ ».';
export const DOTS_MESSAGE = '« . » et « .. » ne peuvent pas servir de nom.';
export const TOO_LONG_MESSAGE = 'Ce nom est trop long.';
export const SAME_NAME_MESSAGE = "C'est déjà son nom.";
export const NAME_IN_FOLDER_MESSAGE = 'Ce nom est déjà pris dans ce dossier.';

// Longueur en octets, une fois écrit en UTF-8. Écrite à la main :
// TextEncoder manque parfois au moteur du téléphone.
export function utf8Length(s: string): number {
  let n = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

// folderNames : les noms de TOUT le dossier, et non ce qu'une recherche ou un
// filtre laisse voir. currentName : pour renommer, le nom actuel.
export function checkNewName(
  input: string,
  folderNames: readonly string[] = [],
  currentName?: string
): NameCheck {
  const name = input.trim();
  const refuse = (problem: string): NameCheck => ({ ok: false, problem });
  if (!name) return refuse(EMPTY_NAME_MESSAGE);
  if (/[/\\]/.test(name)) return refuse(SEPARATOR_MESSAGE);
  if (name === '.' || name === '..') return refuse(DOTS_MESSAGE);
  if (utf8Length(name) > MAX_NAME_BYTES) return refuse(TOO_LONG_MESSAGE);
  if (name === currentName) return refuse(SAME_NAME_MESSAGE);
  if (folderNames.includes(name)) return refuse(NAME_IN_FOLDER_MESSAGE);
  return { ok: true, name };
}
