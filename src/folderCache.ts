// Contenu des derniers dossiers ouverts, en mémoire, pour les réafficher
// tout de suite quand on y revient (le serveur est relu dans la foulée).
// Sans dépendance : testé sous Node (test/folderCache.test.ts).
//
// Les plus anciens sont oubliés au-delà de `capacity` dossiers. Rien
// n'est enregistré sur l'appareil.
export class FolderCache<T> {
  private readonly entries = new Map<string, T[]>();
  private readonly capacity: number;

  // Pas de « parameter property » (private dans le constructeur) : Node ne
  // sait pas la retirer pour lancer les tests.
  constructor(capacity = 30) {
    this.capacity = capacity;
  }

  get(path: string): T[] | undefined {
    const list = this.entries.get(path);
    if (list === undefined) return undefined;
    // Récemment utilisé : passe en dernier (le premier est le plus ancien).
    this.entries.delete(path);
    this.entries.set(path, list);
    return list;
  }

  set(path: string, list: T[]): void {
    this.entries.delete(path);
    this.entries.set(path, list);
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value as string;
      this.entries.delete(oldest);
    }
  }

  // Dossier modifié ailleurs (envoi terminé, déplacement) : il sera relu.
  delete(path: string): void {
    this.entries.delete(path);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
