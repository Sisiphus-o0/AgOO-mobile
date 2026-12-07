// Recherche, tri et filtre dans un dossier.
import { screen } from '@testing-library/react-native';
import { Keyboard } from 'react-native';
import { LOCK_AFTER_IDLE_MS } from '../src/lockPolicy';
import { uploadQueue } from '../src/uploads';
import { fileContent, network, putFile } from './faux-fichiers';
import { remoteFile, remoteFolder, server } from './faux-serveur';
import {
  advance,
  open,
  pickFiles,
  press,
  pressBack,
  question,
  startConnected,
  startDemo,
  tap,
  type,
} from './outils';

const FIELD = 'Rechercher dans ce dossier';
const PREFERENCES = 'file:///documents/agoo-preferences.json';
const field = () => screen.queryByLabelText(FIELD);
const title = () => screen.getByRole('header');

// Fichiers et dossiers à l'écran, dans l'ordre.
function listed(): string[] {
  const known = new Set(Object.values(server.folders).flatMap((items) => items.map((i) => i.name)));
  return screen
    .getAllByText(/./)
    .filter((text) => text.props.accessibilityRole !== 'header')
    .map((text) => String(text.props.children))
    .filter((text) => known.has(text));
}

async function search(text: string) {
  await press('Rechercher');
  await type(FIELD, text);
}

async function choose(option: string) {
  await press('Menu');
  await press('Trier et filtrer');
  await tap(screen.getByRole('radio', { name: option }));
}

beforeEach(() => {
  server.folders = {
    '': [
      remoteFile('photo10.jpg', 300),
      remoteFile('photo2.jpg', 100, 'archived'),
      remoteFile('Été.txt', 200, 'recalling'),
      remoteFile('notes.txt', 400),
      remoteFolder('Photos'),
    ],
    Photos: [remoteFile('Photos/plage.jpg'), remoteFile('Photos/dune.jpg', 50, 'archived')],
  };
});

describe('recherche', () => {
  it('ne montre que ce qui correspond, dossiers compris, sans majuscules ni accents', async () => {
    await startConnected();
    expect(field()).toBeNull();
    await search('PHOTO');
    expect(listed()).toEqual(['Photos', 'photo2.jpg', 'photo10.jpg']);
    await type(FIELD, 'ete');
    expect(listed()).toEqual(['Été.txt']);
    await type(FIELD, '');
    expect(listed()).toHaveLength(5);
  });

  it('rien ne correspond : le dit, sans prétendre que le dossier est vide', async () => {
    await startConnected();
    await search('zzz');
    expect(screen.getByText('Aucun résultat')).toBeOnTheScreen();
    expect(screen.getByText('Rien ne correspond à « zzz » dans ce dossier.')).toBeOnTheScreen();
    expect(screen.queryByText('Ce dossier est vide')).toBeNull();
  });

  it('dossier vraiment vide : le dit, même pendant une recherche', async () => {
    server.folders.Photos = [];
    await startConnected();
    await open('Photos');
    await advance(0);
    await search('zzz');
    expect(screen.getByText('Ce dossier est vide')).toBeOnTheScreen();
    expect(screen.queryByText('Aucun résultat')).toBeNull();
  });

  it('se ferme avec sa croix, et tout revient', async () => {
    await startConnected();
    await search('photo10');
    expect(listed()).toEqual(['photo10.jpg']);
    await press('Fermer la recherche');
    expect(field()).toBeNull();
    expect(listed()).toHaveLength(5);
    // Rouverte, elle est vide.
    await press('Rechercher');
    expect(field()).toHaveDisplayValue('');
  });

  it('retour d’Android : ferme la recherche, puis remonte d’un dossier', async () => {
    await startConnected();
    await open('Photos');
    await screen.findByText('plage.jpg');
    await search('plage');
    await pressBack();
    expect(field()).toBeNull();
    expect(title()).toHaveTextContent('Photos');
    expect(listed()).toEqual(['dune.jpg', 'plage.jpg']);
    await pressBack();
    expect(title()).toHaveTextContent('Mes fichiers');
  });

  it('effacée en changeant de dossier, dans les deux sens', async () => {
    await startConnected();
    await search('photos');
    await open('Photos');
    expect(field()).toBeNull();
    expect(await screen.findByText('plage.jpg')).toBeOnTheScreen();
    await search('dune');
    await press('Retour à Mes fichiers');
    expect(field()).toBeNull();
    expect(listed()).toHaveLength(5);
  });

  it('un résultat s’ouvre, et un dossier relu reste filtré', async () => {
    await startConnected();
    await search('notes');
    await open('notes.txt');
    await press('Supprimer');
    await screen.findByText('Supprimer le fichier ?');
    await tap(screen.getAllByRole('button', { name: 'Supprimer' }).at(-1)!);
    await advance(0);
    expect(field()).toHaveDisplayValue('notes');
    expect(screen.getByText('Aucun résultat')).toBeOnTheScreen();
  });

  it('app verrouillée : le clavier se ferme', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    await startConnected({ biometric: true });
    await search('photo');
    expect(dismiss).not.toHaveBeenCalled();
    await advance(LOCK_AFTER_IDLE_MS);
    expect(dismiss).toHaveBeenCalled();
    await pressBack();
    await press('Déverrouiller');
    await advance(0);
    expect(field()).toHaveDisplayValue('photo');
    dismiss.mockRestore();
  });
});

describe('tri', () => {
  it('par nom d’abord, nombres dans l’ordre', async () => {
    await startConnected();
    expect(listed()).toEqual(['Photos', 'Été.txt', 'notes.txt', 'photo2.jpg', 'photo10.jpg']);
  });

  it('par taille, et retenu au prochain démarrage', async () => {
    await startConnected();
    await choose('Trier par taille');
    const bySize = ['Photos', 'notes.txt', 'photo10.jpg', 'Été.txt', 'photo2.jpg'];
    expect(listed()).toEqual(bySize);
    await press('Menu');
    expect(screen.getByText('Par taille')).toBeOnTheScreen();
    await press('Annuler');
    await screen.unmount();
    await startConnected();
    expect(listed()).toEqual(bySize);
    await choose('Trier par nom');
    expect(listed()).toEqual(['Photos', 'Été.txt', 'notes.txt', 'photo2.jpg', 'photo10.jpg']);
  });

  it('le choix en cours est coché', async () => {
    await startConnected();
    await press('Menu');
    await press('Trier et filtrer');
    const checked = screen.getAllByRole('radio', { selected: true });
    expect(checked.map((r) => r.props.accessibilityLabel)).toEqual([
      'Trier par nom',
      'Tous les fichiers',
    ]);
  });

  it.each([
    ['d’une version d’avant', '{"theme":"light","notificationsAsked":true}'],
    ['inconnu', '{"theme":"light","sort":"date"}'],
    ['illisible', '{"theme":'],
    ['vide', ''],
  ])('fichier de préférences %s : tri par nom', async (_name, content) => {
    putFile(PREFERENCES, content);
    await startConnected();
    expect(listed()[1]).toBe('Été.txt');
  });

  it('enregistrer le tri garde les autres préférences', async () => {
    putFile(PREFERENCES, '{"theme":"light","notificationsAsked":true}');
    await startConnected();
    await choose('Trier par taille');
    expect(JSON.parse(fileContent(PREFERENCES)!)).toEqual({
      theme: 'light',
      notificationsAsked: true,
      sort: 'size',
    });
  });
});

describe('filtre', () => {
  it.each([
    ['Fichiers disponibles', ['Photos', 'notes.txt', 'photo10.jpg']],
    ['Fichiers archivés', ['Photos', 'photo2.jpg']],
    ['Rappels en cours', ['Photos', 'Été.txt']],
  ])('« %s » : se voit, et s’enlève', async (label, expected) => {
    await startConnected();
    await choose(label);
    expect(listed()).toEqual(expected);
    await press(`Enlever le filtre « ${label} »`);
    expect(listed()).toHaveLength(5);
    expect(screen.queryByText(label)).toBeNull();
  });

  it('rien ne correspond : le dit', async () => {
    server.folders.Photos = [remoteFile('Photos/plage.jpg')];
    await startConnected();
    await open('Photos');
    await screen.findByText('plage.jpg');
    await choose('Fichiers archivés');
    expect(screen.getByText('Aucun fichier archivé dans ce dossier.')).toBeOnTheScreen();
    expect(screen.queryByText('Ce dossier est vide')).toBeNull();
    await search('plage');
    expect(
      screen.getByText(
        'Rien ne correspond à « plage » dans ce dossier parmi les « fichiers archivés ».'
      )
    ).toBeOnTheScreen();
  });

  it('effacé en changeant de dossier, même en y revenant', async () => {
    await startConnected();
    await choose('Fichiers archivés');
    await open('Photos');
    await screen.findByText('plage.jpg');
    expect(listed()).toEqual(['dune.jpg', 'plage.jpg']);
    await press('Retour à Mes fichiers');
    await advance(0);
    expect(listed()).toHaveLength(5);
    expect(screen.queryByText('Fichiers archivés')).toBeNull();
  });

  it('jamais enregistré', async () => {
    await startConnected();
    await choose('Fichiers archivés');
    await screen.unmount();
    await startConnected();
    expect(listed()).toHaveLength(5);
  });

  it('avec la recherche : les deux comptent', async () => {
    await startConnected();
    await choose('Fichiers archivés');
    await search('jpg');
    expect(listed()).toEqual(['photo2.jpg']);
  });
});

// Le dossier entier compte pour savoir si un fichier existe déjà.
describe('envoyer un fichier caché par la recherche ou le filtre', () => {
  it.each([
    ['filtre', () => choose('Fichiers archivés')],
    ['recherche', () => search('photo')],
  ])('%s : demande avant de le remplacer', async (_name, hide) => {
    network.upload = async () => ({ status: 204 });
    await startConnected();
    await hide();
    expect(screen.queryByText('notes.txt')).toBeNull();
    await pickFiles({ name: 'notes.txt' });
    await advance(0);
    expect(question()?.title).toBe('Ce fichier existe déjà');
    expect(uploadQueue().getSnapshot().entries).toEqual([]);
  });
});

it('la démo a de quoi chercher, trier et filtrer', async () => {
  await startDemo();
  await open('Photos');
  await screen.findByText('Été 1.jpg');
  await search('ete 1');
  expect(screen.getAllByText(/^Été/).map((t) => t.props.children)).toEqual([
    'Été 1.jpg',
    'Été 10.jpg',
    'Été 11.jpg',
  ]);
  await press('Fermer la recherche');
  await choose('Rappels en cours');
  expect(screen.getByText('Noël 1.jpg')).toBeOnTheScreen();
  expect(screen.queryByText('Noël 2.jpg')).toBeNull();
});
