// Dossier du téléphone où l'on enregistre des fichiers : sous quel nom, sans
// jamais rien écraser. Le dossier lui-même est fourni (src/files.ts pour l'app,
// un faux pour les tests, voir test/saveFolder.test.ts).
import { AgooError, safeLocalFileName } from './agoo.ts';

export interface PhoneFolder {
  // Noms déjà pris.
  names(): string[];
  // Copie un fichier du cache, sous son nom. Rejette si ce nom est pris.
  copy(uri: string): Promise<void>;
  // Renomme un fichier du cache et rend sa nouvelle adresse.
  rename(uri: string, name: string): string;
}

// Le stockage d'un téléphone ignore souvent les majuscules, et les accents y
// sont codés de deux façons : deux noms qui se ressemblent à ce point n'en font
// qu'un.
function keyOf(name: string): string {
  return name.normalize('NFC').toLowerCase();
}

// Copie refusée parce que le nom est pris : pas toujours prévisible, certains
// dossiers d'Android ne disent pas comment s'appellent leurs fichiers.
function isNameTaken(e: any): boolean {
  return /already.exists/i.test(`${e?.code} ${e?.message}`);
}

// Copies tentées pour un fichier, chacune sous un autre nom.
const MAX_TRIES = 20;

export class SaveFolder {
  private readonly folder: PhoneFolder;
  private readonly taken: Set<string>;

  // Les noms ne sont lus qu'une fois : c'est lent dans un grand dossier.
  constructor(folder: PhoneFolder) {
    this.folder = folder;
    this.taken = new Set(folder.names().map(keyOf));
  }

  // Nom libre le plus proche : « rapport.pdf », sinon « rapport (1).pdf »...
  freeName(name: string): string {
    for (let n = 0; ; n++) {
      const candidate = safeLocalFileName(name, n === 0 ? '' : ` (${n})`);
      if (!this.taken.has(keyOf(candidate))) return candidate;
    }
  }

  // Copie un fichier arrivé dans le cache sous le nom que freeName lui a donné.
  async add(uri: string, name: string): Promise<void> {
    for (let tries = 1; ; tries++) {
      const saveAs = this.freeName(name);
      // Pris dans tous les cas : par ce fichier, par un autre, ou par ce qui
      // resterait d'une copie interrompue.
      this.taken.add(keyOf(saveAs));
      try {
        if (tries > 1) uri = this.folder.rename(uri, saveAs);
        return await this.folder.copy(uri);
      } catch (e) {
        if (isNameTaken(e)) {
          if (tries < MAX_TRIES) continue;
          throw new AgooError(`Ce dossier contient déjà trop de fichiers nommés « ${name} ».`);
        }
        throw new AgooError(
          `« ${saveAs} » n'a pas pu être copié dans ce dossier (espace plein ?). S'il s'y trouve, il est incomplet.`,
          { cause: e }
        );
      }
    }
  }
}
