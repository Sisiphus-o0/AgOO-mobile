// Faux expo-file-system : un disque en mémoire (URI -> fichier).
const disk = new Map<string, { content: string; size: number }>();
const directories = new Set<string>();

type TransferOptions = {
  headers?: Record<string, string>;
  onProgress?: (p: { bytesWritten?: number; bytesSent?: number; totalBytes: number }) => void;
  signal?: AbortSignal;
  // Reprise d'un téléchargement : la taille déjà reçue (Range).
  resumeFrom?: number;
};

// Transferts natifs, à définir par le test qui s'en sert.
export const network: {
  upload: (
    url: string,
    file: File,
    options: TransferOptions
  ) => Promise<{ status: number; headers?: Record<string, string> }>;
  download: (url: string, destination: File, options: TransferOptions) => Promise<File | null>;
} = { upload: unexpectedTransfer, download: unexpectedTransfer };

async function unexpectedTransfer(): Promise<never> {
  throw new Error('transfert non prévu par le test');
}

// Dossier du téléphone choisi dans le sélecteur du système. Comme sur Android,
// son adresse ne permet pas de construire celle d'un fichier : on n'y copie
// qu'en désignant le dossier lui-même.
const PHONE = 'content://documents/tree/primary%3ADownload';
const CHILD = `${PHONE}/document/primary%3ADownload%2F`;
const isContent = (uri: string) => uri.startsWith('content:');

type Phone = {
  pick: () => Promise<Directory>;
  // Attente ou échec d'une copie, avant qu'elle n'aboutisse.
  beforeCopy: (name: string) => Promise<void>;
  // Certains dossiers d'Android ne disent pas comment s'appellent leurs fichiers.
  namesHidden: boolean;
};

export const phone: Phone = initialPhone();

function initialPhone(): Phone {
  return {
    pick: async () => new Directory(PHONE),
    beforeCopy: async () => {},
    namesHidden: false,
  };
}

export function putOnPhone(name: string, content: string): void {
  putFile(CHILD + encodeURIComponent(name), content);
}

// Fichiers du dossier : nom -> contenu.
export function phoneFiles(): Record<string, string> {
  return Object.fromEntries(
    diskFiles()
      .filter((uri) => uri.startsWith(CHILD))
      .map((uri) => [decodeURIComponent(uri.slice(CHILD.length)), disk.get(uri)!.content])
  );
}

function codedError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

// Ce que rejette le sélecteur quand la personne y renonce.
export function pickerCancelled(): Error {
  return codedError('ERR_PICKER_CANCELLED', 'The file picker was cancelled by the user');
}

export function resetFakeFiles(): void {
  disk.clear();
  directories.clear();
  Object.assign(phone, initialPhone());
  network.upload = unexpectedTransfer;
  network.download = unexpectedTransfer;
}

// Taille : celle du contenu, ou une autre quand le contenu ne compte pas.
export function putFile(uri: string, content = '', size = content.length): string {
  disk.set(uri, { content, size });
  return uri;
}

export function fileContent(uri: string): string | undefined {
  return disk.get(uri)?.content;
}

export function inCache(): string[] {
  return diskFiles().filter((uri) => uri.startsWith('file:///cache/'));
}

export function diskFiles(): string[] {
  return [...disk.keys()];
}

type Part = string | { uri: string };

class Entry {
  uri: string;

  constructor(...parts: Part[]) {
    this.uri = parts
      .map((p) => (typeof p === 'string' ? p : p.uri))
      .map((p, i) => (i === 0 ? p.replace(/\/+$/, '') : p.replace(/^\/+|\/+$/g, '')))
      .join('/');
  }

  get name(): string {
    const path = isContent(this.uri) ? decodeURIComponent(this.uri) : this.uri;
    return path.split('/').pop() ?? '';
  }

  // Écrire à une adresse construite, dans un dossier choisi : refusé.
  protected checkPath(): void {
    if (isContent(this.uri)) throw new Error(`chemin construit : ${this.uri}`);
  }

  get parentDirectory(): Directory {
    return new Directory(this.uri.replace(/\/[^/]*$/, ''));
  }
}

// --- L'interface d'expo-file-system ---

export class File extends Entry {
  static createDownloadTask(url: string, destination: File, options: TransferOptions = {}) {
    return { downloadAsync: () => network.download(url, destination, options) };
  }

  get exists(): boolean {
    return disk.has(this.uri);
  }

  get size(): number {
    return disk.get(this.uri)?.size ?? 0;
  }

  create(options: { overwrite?: boolean; intermediates?: boolean } = {}): void {
    this.checkPath();
    if (this.exists && !options.overwrite) throw new Error('le fichier existe déjà');
    putFile(this.uri);
  }

  writeSync(content: string): void {
    this.checkPath();
    putFile(this.uri, content);
  }

  textSync(): string {
    const file = disk.get(this.uri);
    if (!file) throw new Error('fichier introuvable');
    return file.content;
  }

  delete(): void {
    if (!disk.delete(this.uri)) throw new Error('fichier introuvable');
  }

  async copy(destination: File | Directory): Promise<void> {
    if (!(destination instanceof Directory) || destination.uri !== PHONE) {
      throw new Error('copie non prévue : le faux ne connaît que le dossier choisi');
    }
    const uri = CHILD + encodeURIComponent(this.name);
    await phone.beforeCopy(this.name);
    if (disk.has(uri)) {
      throw codedError('ERR_DESTINATION_ALREADY_EXISTS', 'Destination already exists');
    }
    putFile(uri, this.textSync(), this.size);
  }

  copySync(destination: File, options: { overwrite?: boolean } = {}): void {
    destination.checkPath();
    if (destination.exists && !options.overwrite) throw new Error('la destination existe déjà');
    putFile(destination.uri, this.textSync(), this.size);
  }

  moveSync(destination: File, options: { overwrite?: boolean } = {}): void {
    this.copySync(destination, options);
    this.delete();
    this.uri = destination.uri;
  }

  upload(url: string, options: TransferOptions) {
    return network.upload(url, this, options);
  }
}

// Reprise d'un téléchargement en pause, comme sur Android : la donnée de reprise
// est la taille déjà écrite.
export class DownloadTask {
  static fromSavable(
    state: { url: string; fileUri: string; headers?: Record<string, string>; resumeData?: string },
    options: TransferOptions = {}
  ) {
    const destination = new File(state.fileUri);
    const resumeFrom = Number(state.resumeData);
    if (!Number.isInteger(resumeFrom) || resumeFrom <= 0) throw new Error('donnée de reprise');
    return {
      resumeAsync: () =>
        network.download(state.url, destination, {
          ...options,
          headers: { ...state.headers, ...options.headers },
          resumeFrom,
        }),
    };
  }
}

export class Directory extends Entry {
  static pickDirectoryAsync(): Promise<Directory> {
    return phone.pick();
  }

  private get inside(): string[] {
    return diskFiles().filter((uri) => uri.startsWith(`${this.uri}/`));
  }

  get exists(): boolean {
    return directories.has(this.uri) || this.inside.length > 0;
  }

  create(): void {
    directories.add(this.uri);
  }

  delete(): void {
    directories.delete(this.uri);
    this.inside.forEach((uri) => new File(uri).delete());
  }

  list(): File[] {
    const uris = this.inside.map((uri, i) =>
      isContent(uri) && phone.namesHidden ? `${PHONE}/document/msf%3A${i}` : uri
    );
    return uris.map((uri) => new File(uri));
  }
}

export const Paths = {
  cache: new Directory('file:///cache'),
  document: new Directory('file:///documents'),
};
export const FileMode = { ReadOnly: 'r', WriteOnly: 'w' };
export const UploadType = { BINARY_CONTENT: 0 };
