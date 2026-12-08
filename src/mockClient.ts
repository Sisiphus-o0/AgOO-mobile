// Client de démonstration : imite l'API agOO avec des données factices en
// mémoire, pour voir/tester l'écran de navigation sans serveur réel.
import { File } from 'expo-file-system';
import {
  AgooError,
  checkCancelled,
  isInFolder,
  NAME_TAKEN_MESSAGE,
  pathSegments,
  RENAME_REFUSED_MESSAGE,
  SAME_FOLDER_MESSAGE,
  type AgooApi,
  type DownloadOptions,
  type LocalFile,
  type ResourceItem,
  type SyncStatus,
  type UploadOptions,
  type Usage,
} from './agoo';
import { prepareDownload } from './files';
import { checkNewName } from './newName';

type MockNode = {
  name: string;
  isDir: boolean;
  size: number;
  isOffline: boolean;
  unarchiveAsked: boolean;
  children?: MockNode[];
};

const GB = 1024 ** 3;
// Espace fictif du compte de démo : les fichiers de l'arborescence s'y
// ajoutent (en ligne : cache ; archivés : archive), pour qu'un envoi ou
// une suppression se voie dans la jauge.
const DEMO_CACHE_TOTAL = 20 * GB;
const DEMO_CACHE_BASE = 6.5 * GB;
const DEMO_ARCHIVE_TOTAL = 500 * GB;
const DEMO_ARCHIVE_BASE = 180 * GB;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function folder(name: string, children: MockNode[]): MockNode {
  return { name, isDir: true, size: 0, isOffline: false, unarchiveAsked: false, children };
}

function file(
  name: string,
  size: number,
  state: 'online' | 'archived' | 'recalling' = 'online'
): MockNode {
  const isOffline = state !== 'online';
  return { name, isDir: false, size, isOffline, unarchiveAsked: state === 'recalling' };
}

function buildDemoTree(): MockNode[] {
  return [
    folder('Documents', [file('rapport-mensuel.txt', 12_400), file('notes-reunion.txt', 3_100)]),
    // De quoi essayer la recherche, le tri et la sélection.
    folder('Photos', [
      file('Été 1.jpg', 3_200_000),
      file('Été 2.jpg', 2_900_000, 'archived'),
      file('Été 10.jpg', 4_100_000, 'archived'),
      file('Été 11.jpg', 3_700_000),
      file('Noël 2.jpg', 2_400_000, 'archived'),
      file('Noël 1.jpg', 2_600_000, 'recalling'),
      file('Anniversaire.mp4', 380_000_000),
      file('Mariage, film entier.mp4', 12 * GB, 'archived'),
    ]),
    folder('Sauvegardes', [
      file('sauvegarde-2024.txt', 850_000_000, 'archived'),
      file('sauvegarde-2025.txt', 620_000_000),
    ]),
    file('inventaire.csv', 45_000),
    file('config.json', 2_048),
  ];
}

export class MockAgooClient implements AgooApi {
  private root: MockNode[] = buildDemoTree();

  private findChildren(segments: string[]): MockNode[] | null {
    let level = this.root;
    for (const seg of segments) {
      const found = level.find((n) => n.name === seg && n.isDir);
      if (!found || !found.children) return null;
      level = found.children;
    }
    return level;
  }

  private toItem(node: MockNode, parentPath: string): ResourceItem {
    const fullPath = parentPath ? `${parentPath}/${node.name}` : node.name;
    return {
      name: node.name,
      path: `/${fullPath}`,
      size: node.size,
      isDir: node.isDir,
      isOffline: node.isOffline,
      unarchiveAsked: node.unarchiveAsked,
    };
  }

  async listResources(path: string = ''): Promise<ResourceItem[]> {
    await delay(300);
    const segments = pathSegments(path);
    const children = this.findChildren(segments);
    if (!children) throw new AgooError(`Dossier introuvable : /${path}`, { status: 404 });
    return children.map((n) => this.toItem(n, segments.join('/')));
  }

  async deleteFile(path: string): Promise<void> {
    await delay(300);
    const segments = pathSegments(path);
    const name = segments.pop();
    const siblings = this.findChildren(segments);
    if (!siblings || !name) throw new AgooError(`Fichier introuvable : ${path}`, { status: 404 });
    const idx = siblings.findIndex((n) => n.name === name);
    if (idx !== -1) siblings.splice(idx, 1);
  }

  async requestUnarchive(path: string): Promise<void> {
    const segments = pathSegments(path);
    const name = segments[segments.length - 1];
    const siblings = this.findChildren(segments.slice(0, -1));
    const node = siblings?.find((n) => n.name === name);
    if (!node) throw new AgooError(`Fichier introuvable : ${path}`, { status: 404 });
    await delay(500);
    // Comme sur le vrai serveur : le fichier reste archivé, « rappel en
    // cours », jusqu'à la prochaine synchronisation.
    node.unarchiveAsked = true;
  }

  async moveFile(sourcePath: string, destinationFolder: string): Promise<void> {
    if (isInFolder(sourcePath, destinationFolder)) throw new AgooError(SAME_FOLDER_MESSAGE);
    await delay(400);
    const srcSegments = pathSegments(sourcePath);
    const name = srcSegments.pop();
    const srcSiblings = this.findChildren(srcSegments);
    if (!srcSiblings || !name) {
      throw new AgooError(`Fichier introuvable : ${sourcePath}`, { status: 404 });
    }
    const idx = srcSiblings.findIndex((n) => n.name === name);
    if (idx === -1) throw new AgooError(`Fichier introuvable : ${sourcePath}`, { status: 404 });
    const node = srcSiblings[idx];
    if (node.isDir) {
      throw new AgooError("Déplacer un dossier n'est pas pris en charge en mode démo");
    }

    const destSegments = pathSegments(destinationFolder);
    const destSiblings = this.findChildren(destSegments);
    if (!destSiblings) {
      throw new AgooError(`Dossier de destination introuvable : ${destinationFolder}`, {
        status: 404,
      });
    }
    if (destSiblings.some((n) => n.name === name)) {
      throw new AgooError(NAME_TAKEN_MESSAGE);
    }

    srcSiblings.splice(idx, 1);
    destSiblings.push(node);
  }

  // Mêmes refus que le vrai client.
  async createFolder(parent: string, name: string): Promise<void> {
    const check = checkNewName(name);
    if (!check.ok) throw new AgooError(check.problem);
    await delay(300);
    const siblings = this.findChildren(pathSegments(parent));
    if (!siblings) throw new AgooError(`Dossier introuvable : ${parent}`, { status: 404 });
    if (siblings.some((n) => n.name === check.name)) throw new AgooError(NAME_TAKEN_MESSAGE);
    siblings.push(folder(check.name, []));
  }

  async renameFile(path: string, newName: string): Promise<void> {
    const segments = pathSegments(path);
    const oldName = segments.pop();
    const check = checkNewName(newName, [], oldName);
    if (!check.ok) throw new AgooError(check.problem);
    await delay(300);
    const siblings = this.findChildren(segments);
    const node = siblings?.find((n) => n.name === oldName);
    if (!siblings || !node) throw new AgooError(`Fichier introuvable : ${path}`, { status: 404 });
    if (siblings.some((n) => n.name === check.name)) throw new AgooError(NAME_TAKEN_MESSAGE);
    if (node.isDir || node.isOffline || node.unarchiveAsked) {
      throw new AgooError(RENAME_REFUSED_MESSAGE);
    }
    node.name = check.name;
  }

  async synchronize(): Promise<string> {
    await delay(800); // simule une mise en file d'attente côté serveur
    // Les fichiers dont le rappel était demandé redeviennent disponibles.
    const visit = (nodes: MockNode[]) => {
      for (const node of nodes) {
        if (node.unarchiveAsked) {
          node.isOffline = false;
          node.unarchiveAsked = false;
        }
        if (node.children) visit(node.children);
      }
    };
    visit(this.root);
    return 'demo';
  }

  async syncStatus(): Promise<SyncStatus> {
    return 0;
  }

  async getUsage(): Promise<Usage> {
    await delay(300);
    let online = 0;
    let archived = 0;
    const visit = (nodes: MockNode[]) => {
      for (const node of nodes) {
        if (node.children) visit(node.children);
        else if (node.isOffline) archived += node.size;
        else online += node.size;
      }
    };
    visit(this.root);
    return {
      total: DEMO_CACHE_TOTAL,
      used: DEMO_CACHE_BASE + online,
      totalArch: DEMO_ARCHIVE_TOTAL,
      usedArch: DEMO_ARCHIVE_BASE + archived,
    };
  }

  async uploadFile(remotePath: string, localUri: string, opts: UploadOptions = {}): Promise<void> {
    await delay(300);
    // Comme le vrai client : taille réelle du fichier choisi.
    let size = 0;
    try {
      size = new File(localUri).size;
    } catch {
      // fichier illisible : taille inconnue, sans importance en démo
    }
    const override = opts.override === true || opts.resume === true;
    const segments = pathSegments(remotePath);
    const name = segments.pop();
    const siblings = this.findChildren(segments);
    if (!siblings || !name) {
      throw new AgooError(`Dossier de destination introuvable : ${remotePath}`, { status: 404 });
    }
    const existing = siblings.find((n) => n.name === name);
    if (existing && !override) {
      throw new AgooError(
        'Un fichier existe déjà à cet emplacement distant. Réessaie avec "remplacer".',
        { status: 409, conflict: true }
      );
    }
    opts.onCreated?.();
    await this.simulateTransfer(size, opts);
    if (existing) {
      existing.size = size;
    } else {
      siblings.push({ name, isDir: false, size, isOffline: false, unarchiveAsked: false });
    }
  }

  async downloadFile(
    path: string,
    fileName: string,
    opts: DownloadOptions = {}
  ): Promise<LocalFile> {
    await delay(400);
    const segments = pathSegments(path);
    const node = this.findChildren(segments.slice(0, -1))?.find((n) => n.name === segments.at(-1));
    await this.simulateTransfer(node?.size ?? 0, opts);
    // Même dossier et même assainissement du nom que le vrai client.
    const destination = prepareDownload(fileName);
    destination.create({ overwrite: true });
    destination.writeSync(
      `Ceci est un fichier de démonstration.\n\n` +
        `Chemin distant simulé : ${path}\n\n` +
        `(Mode démo — aucun vrai serveur agOO n'est contacté.)\n`
    );
    return destination;
  }

  // Avancement simulé d'un transfert (environ 3 s), annulable.
  private async simulateTransfer(size: number, { onProgress, signal }: DownloadOptions) {
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      checkCancelled(signal);
      onProgress?.(Math.round((size * i) / steps), size);
      if (i < steps) await delay(250);
    }
  }

  logout(): void {
    // rien à faire : pas de session réelle en mode démo
  }
}
