// Envois et déconnexion, en mode démo (la démo simule un envoi de 3 s).
import { screen } from '@testing-library/react-native';
import { uploadQueue } from '../src/uploads';
import { diskFiles } from './faux-fichiers';
import {
  advance,
  answer,
  DEMO_REPLY_MS,
  DEMO_UPLOAD_MS,
  pickFiles,
  press,
  question,
  startDemo,
} from './outils';

const pending = () =>
  uploadQueue()
    .getSnapshot()
    .entries.map((e) => e.name);

describe('envoi', () => {
  it('le fichier choisi part, puis apparaît dans le dossier', async () => {
    await startDemo();
    await pickFiles({ name: 'photo.jpg' });
    expect(await screen.findByText('Envoi de « photo.jpg »')).toBeOnTheScreen();
    await advance(DEMO_UPLOAD_MS);
    expect(await screen.findByText('photo.jpg')).toBeOnTheScreen();
    expect(pending()).toEqual([]);
    expect(diskFiles().filter((uri) => uri.includes('photo.jpg'))).toEqual([]);
  });

  it('nom déjà présent : refuser jette la copie', async () => {
    await startDemo();
    await pickFiles({ name: 'inventaire.csv' });
    await advance(DEMO_REPLY_MS);
    expect(question()?.title).toBe('Ce fichier existe déjà');
    await answer('Annuler');
    expect(pending()).toEqual([]);
    expect(diskFiles()).toEqual([]);
  });

  it('nom déjà présent : remplacer l’envoie', async () => {
    await startDemo();
    await pickFiles({ name: 'inventaire.csv' });
    await advance(DEMO_REPLY_MS);
    await answer('Remplacer');
    expect(pending()).toEqual(['inventaire.csv']);
    await advance(DEMO_UPLOAD_MS);
    expect(pending()).toEqual([]);
    expect(screen.getByRole('button', { name: 'inventaire.csv, 1000 o' })).toBeOnTheScreen();
  });
});

describe('déconnexion', () => {
  async function leave() {
    await press('Menu');
    await press('Quitter la démo');
  }

  it('sans envoi en attente : immédiate', async () => {
    await startDemo();
    await leave();
    expect(question()).toBeNull();
    expect(screen.getByText('Se connecter')).toBeOnTheScreen();
  });

  it('avec des envois en attente : demande d’abord, et « Annuler » n’y touche pas', async () => {
    await startDemo();
    await pickFiles({ name: 'a.jpg' }, { name: 'b.jpg' });
    await advance(DEMO_REPLY_MS);
    expect(pending()).toEqual(['a.jpg', 'b.jpg']);
    await leave();
    expect(question()).toEqual({
      title: 'Des envois ne sont pas terminés',
      message: '2 envois seront annulés et les fichiers en attente retirés de ce téléphone.',
      answers: ['Annuler', 'Quitter la démo'],
    });
    await answer('Annuler');
    expect(pending()).toEqual(['a.jpg', 'b.jpg']);
    expect(screen.getByText('inventaire.csv')).toBeOnTheScreen();
  });

  it('confirmée : envois abandonnés, copies effacées', async () => {
    await startDemo();
    await pickFiles({ name: 'a.jpg' });
    await advance(DEMO_REPLY_MS);
    expect(diskFiles()).toHaveLength(1);
    await leave();
    expect(question()?.message).toContain('1 envoi sera annulé');
    await answer('Quitter la démo');
    expect(screen.getByText('Se connecter')).toBeOnTheScreen();
    expect(pending()).toEqual([]);
    expect(diskFiles()).toEqual([]);
  });
});
