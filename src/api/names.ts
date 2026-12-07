// Chemins sur le serveur, noms de fichiers, tailles.
import { AgooError } from './errors.ts';

// Segments d'un chemin distant : les barres initiales, finales ou doubles
// ne comptent pas (« /Docs//a.txt » et « Docs/a.txt » sont le même fichier).
export function pathSegments(path: string): string[] {
  return path.split('/').filter(Boolean);
}

export function isSamePath(a: string, b: string): boolean {
  return pathSegments(a).join('/') === pathSegments(b).join('/');
}

// Le fichier est-il directement dans ce dossier ('' ou '/' = racine) ?
export function isInFolder(filePath: string, folder: string): boolean {
  const file = pathSegments(filePath);
  return file.length > 0 && isSamePath(file.slice(0, -1).join('/'), folder);
}

// Chemin distant encodé segment par segment. « . » et « .. » sont
// refusés : encodeURIComponent les laisse tels quels, et un analyseur
// d'URL les interprète (même écrits %2E%2E), ce qui ferait sortir la
// requête de l'espace de l'utilisateur. Aucun fichier ne peut porter ces
// noms : seul un chemin forgé est concerné.
export function encodePath(path: string): string {
  const segments = pathSegments(path);
  if (segments.some((s) => s === '.' || s === '..')) {
    throw new AgooError(`Chemin invalide : ${path}`);
  }
  return segments.map(encodeURIComponent).join('/');
}

// Longueur maximale (en octets UTF-8) d'un nom de fichier local : les
// systèmes de fichiers mobiles limitent un nom à 255 octets.
const MAX_FILE_NAME_BYTES = 200;

function utf8Length(s: string): number {
  let n = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

function truncateUtf8(s: string, maxBytes: number): string {
  let out = '';
  let n = 0;
  for (const ch of s) {
    const len = utf8Length(ch);
    if (n + len > maxBytes) break;
    out += ch;
    n += len;
  }
  return out;
}

// Nom de fichier local sûr, dérivé d'un nom venu du serveur (donc non
// fiable) : un seul segment, sans séparateur de chemin, sans '.'/'..' ni
// point initial, sans caractère qui changerait le sens d'une URI file://
// (%, ?, #) ni caractère de contrôle. Le fichier écrit reste donc dans le
// dossier de destination prévu, quel que soit le nom reçu.
// suffix : ajouté avant l'extension (« rapport (1).pdf »).
export function safeLocalFileName(name: string, suffix = ''): string {
  const cleaned =
    String(name ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .replace(/[/\\%?#:*"<>|]/g, '_')
      .trim()
      .replace(/^\.+/, '')
      .trim() || 'fichier';
  const ext = /\.[^.]{1,10}$/.exec(cleaned)?.[0] ?? '';
  const end = suffix + ext;
  const base = cleaned.slice(0, cleaned.length - ext.length);
  return truncateUtf8(base, MAX_FILE_NAME_BYTES - utf8Length(end)) + end;
}

export function joinPath(base: string, name: string): string {
  return base ? `${base}/${name}` : name;
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n)) return '?';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let v = n;
  let i = 0;
  // Valeur arrondie avant de choisir l'unité : 1 048 500 octets font
  // « 1,0 Mo », et non « 1024 Ko ».
  while (Math.round(v) >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  const decimals = i === 0 || Number(v.toFixed(1)) >= 10 ? 0 : 1;
  // Virgule décimale, à la française : « 7,4 Go ».
  return `${v.toFixed(decimals).replace('.', ',')} ${units[i]}`;
}
