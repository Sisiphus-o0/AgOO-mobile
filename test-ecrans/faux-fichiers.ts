// Faux expo-file-system : un disque en mémoire (URI -> fichier).
const disk = new Map<string, { content: string; size: number }>();
const directories = new Set<string>();

type TransferOptions = {
  headers?: Record<string, string>;
  onProgress?: (p: { bytesWritten?: number; bytesSent?: number; totalBytes: number }) => void;
  signal?: AbortSignal;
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

export function resetFakeFiles(): void {
  disk.clear();
  directories.clear();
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
    return this.uri.split('/').pop() ?? '';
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
    if (this.exists && !options.overwrite) throw new Error('le fichier existe déjà');
    putFile(this.uri);
  }

  write(content: string): void {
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

  copySync(destination: File, options: { overwrite?: boolean } = {}): void {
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

export class Directory extends Entry {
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
    return this.inside.map((uri) => new File(uri));
  }
}

export const Paths = {
  cache: new Directory('file:///cache'),
  document: new Directory('file:///documents'),
};
export const FileMode = { ReadOnly: 'r', WriteOnly: 'w' };
export const UploadType = { BINARY_CONTENT: 0 };
