// Tests des feuilles de l'explorateur (src/sheets.ts) : jamais deux à la fois,
// et une question fermée sans réponse est refusée.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Sheets } from '../src/sheets.ts';

// Réponses reçues, dans l'ordre (« titre: oui »).
function setup() {
  const sheets = new Sheets();
  const answers: string[] = [];
  return {
    sheets,
    answers,
    visible: () => sheets.getSnapshot().visible,
    question: () => sheets.getSnapshot().question?.title,
    ask: (title: string) =>
      sheets
        .ask({ title, message: '' })
        .then((yes) => answers.push(`${title}: ${yes ? 'oui' : 'non'}`)),
    // Ferme la feuille visible, animation comprise.
    dismiss() {
      const name = sheets.getSnapshot().visible!;
      sheets.close(name);
      sheets.closed(name);
    },
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('une feuille à la fois', () => {
  it('s’ouvre, se ferme', () => {
    const { sheets, visible } = setup();
    assert.equal(visible(), null);
    sheets.open('menu');
    assert.equal(visible(), 'menu');
    sheets.close('menu');
    assert.equal(visible(), null);
    sheets.closed('menu');
    sheets.open('file');
    assert.equal(visible(), 'file');
  });

  it('une autre demandée pendant qu’elle est ouverte : ignorée', () => {
    const { sheets, visible, dismiss } = setup();
    sheets.open('menu');
    sheets.open('file');
    assert.equal(visible(), 'menu');
    dismiss();
    assert.equal(visible(), null);
  });

  it('une autre demandée pendant sa fermeture : ouverte juste après', () => {
    const { sheets, visible } = setup();
    sheets.open('uploads');
    sheets.close('uploads');
    sheets.open('upload');
    assert.equal(visible(), null);
    sheets.closed('uploads');
    assert.equal(visible(), 'upload');
  });

  it('fermer une feuille qui n’est pas ouverte ne touche pas aux autres', () => {
    const { sheets, visible } = setup();
    sheets.open('menu');
    sheets.close('uploads');
    sheets.closed('uploads');
    sheets.closed('menu'); // pas fermée : signal sans objet
    assert.equal(visible(), 'menu');
  });
});

describe('questions', () => {
  it('acceptée, refusée', async () => {
    const { sheets, visible, question, ask, dismiss, answers } = setup();
    ask('a');
    assert.equal(visible(), 'question');
    assert.equal(question(), 'a');
    sheets.accept();
    dismiss();
    ask('b');
    dismiss();
    await flush();
    assert.deepEqual(answers, ['a: oui', 'b: non']); // l'accord donné à « a » ne vaut pas pour « b »
  });

  it('la réponse n’arrive qu’une fois la feuille fermée', async () => {
    const { sheets, ask, answers } = setup();
    ask('a');
    sheets.accept();
    sheets.close('question');
    await flush();
    assert.deepEqual(answers, []);
    sheets.closed('question');
    await flush();
    assert.deepEqual(answers, ['a: oui']);
  });

  it('attend que la feuille ouverte soit fermée', () => {
    const { sheets, visible, ask, dismiss } = setup();
    sheets.open('menu');
    ask('a');
    assert.equal(visible(), 'menu');
    sheets.close('menu');
    assert.equal(visible(), null);
    sheets.closed('menu');
    assert.equal(visible(), 'question');
    dismiss();
    assert.equal(visible(), null);
  });

  it('laisse passer la feuille que l’utilisateur vient de demander', () => {
    const { sheets, visible, ask, dismiss } = setup();
    sheets.open('uploads');
    ask('a');
    sheets.close('uploads');
    sheets.open('upload');
    sheets.closed('uploads');
    assert.equal(visible(), 'upload');
    dismiss();
    assert.equal(visible(), 'question');
  });

  it('plusieurs : l’une après l’autre, dans l’ordre', async () => {
    const { sheets, question, ask, dismiss, answers } = setup();
    ask('a');
    ask('b');
    ask('c');
    assert.equal(question(), 'a');
    dismiss();
    assert.equal(question(), 'b');
    sheets.accept();
    dismiss();
    assert.equal(question(), 'c');
    dismiss();
    await flush();
    assert.deepEqual(answers, ['a: non', 'b: oui', 'c: non']);
  });

  it('une feuille ne s’ouvre pas par-dessus', () => {
    const { sheets, visible, ask } = setup();
    ask('a');
    sheets.open('file');
    assert.equal(visible(), 'question');
  });

  it('son texte reste le temps qu’elle se ferme', () => {
    const { sheets, question, ask, dismiss } = setup();
    ask('a');
    sheets.close('question');
    assert.equal(question(), 'a');
    sheets.closed('question');
    assert.equal(question(), 'a');
    ask('b');
    assert.equal(question(), 'b');
    dismiss();
  });
});

describe('verrouillage', () => {
  it('ferme la feuille ouverte, et rien ne s’ouvre ensuite', () => {
    const { sheets, visible } = setup();
    sheets.open('menu');
    sheets.setLocked(true);
    assert.equal(visible(), null);
    sheets.closed('menu');
    sheets.open('file');
    assert.equal(visible(), null);
    sheets.setLocked(false);
    assert.equal(visible(), null);
    sheets.open('file');
    assert.equal(visible(), 'file');
  });

  it('une question ouverte vaut « Annuler »', async () => {
    const { sheets, visible, ask, answers } = setup();
    ask('a');
    sheets.setLocked(true);
    sheets.closed('question');
    await flush();
    assert.deepEqual(answers, ['a: non']);
    sheets.setLocked(false);
    assert.equal(visible(), null);
  });

  it('une question qui attendait, ou arrive entre-temps, est posée au déverrouillage', async () => {
    const { sheets, visible, question, ask, dismiss, answers } = setup();
    ask('ouverte');
    ask('en attente');
    sheets.setLocked(true);
    sheets.closed('question');
    ask('arrivée verrouillée');
    await flush();
    assert.equal(visible(), null);
    assert.deepEqual(answers, ['ouverte: non']);
    sheets.setLocked(false);
    assert.equal(question(), 'en attente');
    assert.equal(visible(), 'question');
    dismiss();
    assert.equal(question(), 'arrivée verrouillée');
  });

  it('déverrouillée avant la fin de la fermeture : la suite attend quand même', () => {
    const { sheets, visible, ask } = setup();
    sheets.open('menu');
    sheets.setLocked(true);
    ask('a');
    sheets.setLocked(false);
    assert.equal(visible(), null); // le menu se ferme encore
    sheets.closed('menu');
    assert.equal(visible(), 'question');
  });

  it('une feuille en attente d’ouverture est oubliée', () => {
    const { sheets, visible } = setup();
    sheets.open('uploads');
    sheets.close('uploads');
    sheets.open('upload');
    sheets.setLocked(true);
    sheets.closed('uploads');
    sheets.setLocked(false);
    assert.equal(visible(), null);
  });
});

describe('écran disparu', () => {
  it('toutes les questions sont refusées, celles qui arrivent aussi', async () => {
    const { sheets, ask, answers } = setup();
    ask('a');
    ask('b');
    sheets.accept();
    sheets.setMounted(false);
    ask('c');
    await flush();
    assert.deepEqual(answers.sort(), ['a: non', 'b: non', 'c: non']);
  });
});
