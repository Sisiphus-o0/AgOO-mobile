// Feuilles de l'explorateur (menu d'un fichier, questions...) : laquelle est à
// l'écran. Sans dépendance à l'exécution (testé sous Node, voir
// test/sheets.test.ts).
//
// Une seule à la fois : sur iOS, une fenêtre présentée pendant qu'une autre
// est ouverte, ou se ferme, ne s'affiche pas. Une feuille demandée pendant la
// fermeture d'une autre attend donc la fin de celle-ci, et une question
// attend son tour.
import type { IconName } from './ui/Button';

export type SheetName =
  'file' | 'menu' | 'view' | 'appearance' | 'uploads' | 'upload' | 'move' | 'name' | 'question';

export type Question = {
  title: string;
  message: string;
  // Réponse qui accepte. Absente : simple message, à fermer.
  accept?: { label: string; icon: IconName; destructive?: boolean };
  // Réponse qui refuse : « Annuler », ou « OK » pour un simple message.
  cancelLabel?: string;
};

// question : celle qui est affichée, ou la dernière qui l'a été (son texte
// reste le temps que la feuille se ferme).
export type SheetsSnapshot = { visible: SheetName | null; question: Question | null };

type Asked = { question: Question; accepted: boolean; answer: (accepted: boolean) => void };

export class Sheets {
  // Feuille à l'écran, y compris pendant qu'elle se ferme (visible = faux).
  private active: SheetName | null = null;
  private visible = false;
  // Feuille à ouvrir dès que l'autre sera fermée.
  private next: SheetName | null = null;
  // Questions à poser ; la première est celle à l'écran s'il y en a une.
  private asked: Asked[] = [];
  private locked = false;
  private mounted = true;
  private snapshot: SheetsSnapshot = { visible: null, question: null };
  private listeners = new Set<() => void>();

  // --- Lecture (useSyncExternalStore) ---

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): SheetsSnapshot => this.snapshot;

  // --- Feuilles ---

  open(name: SheetName): void {
    if (this.locked) return;
    if (this.active === null) this.show(name);
    else if (!this.visible) this.next = name;
  }

  // Ferme la feuille, si c'est elle qui est ouverte.
  close(name: SheetName): void {
    if (this.active !== name || !this.visible) return;
    this.visible = false;
    this.emit();
  }

  // La feuille est tout à fait fermée (animation comprise), et l'action qu'on
  // y a choisie a été lancée.
  closed(name: SheetName): void {
    if (this.active !== name || this.visible) return;
    this.active = null;
    if (name === 'question') {
      const asked = this.asked.shift();
      asked?.answer(asked.accepted);
    }
    this.showNext();
  }

  // --- Questions ---

  // Pose une question et rend la réponse : vrai si elle est acceptée. Une
  // question fermée sans réponse, verrouillage compris, est refusée.
  ask(question: Question): Promise<boolean> {
    if (!this.mounted) return Promise.resolve(false);
    return new Promise((answer) => {
      this.asked.push({ question, accepted: false, answer });
      this.showNext();
    });
  }

  // La question à l'écran est acceptée.
  accept(): void {
    if (this.active === 'question') this.asked[0].accepted = true;
  }

  // --- App et écran ---

  // App verrouillée : la feuille ouverte se ferme, et rien ne s'ouvre jusqu'au
  // déverrouillage (les questions qui arrivent entre-temps attendent).
  setLocked(locked: boolean): void {
    this.locked = locked;
    if (!locked) {
      this.showNext();
      return;
    }
    this.next = null;
    if (this.active) this.close(this.active);
  }

  // Écran disparu (déconnexion, session perdue) : toute question est refusée.
  setMounted(mounted: boolean): void {
    this.mounted = mounted;
    if (mounted) return;
    const asked = this.asked;
    this.active = null;
    this.visible = false;
    this.next = null;
    this.asked = [];
    asked.forEach(({ answer }) => answer(false));
  }

  // --- Interne ---

  // La feuille suivante, s'il y en a une et que rien n'est à l'écran.
  private showNext(): void {
    if (this.active !== null || this.locked) return;
    const { next } = this;
    this.next = null;
    if (next) this.show(next);
    else if (this.asked.length > 0) this.show('question');
  }

  private show(name: SheetName): void {
    this.active = name;
    this.visible = true;
    this.emit();
  }

  private emit(): void {
    this.snapshot = {
      visible: this.visible ? this.active : null,
      question: this.active === 'question' ? this.asked[0].question : this.snapshot.question,
    };
    this.listeners.forEach((listener) => listener());
  }
}
