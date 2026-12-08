// Nouveau dossier (menu ⋯) et fichier renommé (menu du fichier), en démo et
// avec le faux serveur.
import { screen, within } from '@testing-library/react-native';
import { LOCK_AFTER_IDLE_MS } from '../src/lockPolicy';
import { NAME_IN_FOLDER_MESSAGE, SAME_NAME_MESSAGE } from '../src/newName';
import { network } from './faux-fichiers';
import { remoteFile, remoteFolder, server } from './faux-serveur';
import {
  advance,
  DEMO_REPLY_MS,
  holdDownload,
  open,
  pickFiles,
  press,
  startConnected,
  startDemo,
  tap,
  type,
} from './outils';

const FOLDER_FIELD = 'Nom du dossier';
const FILE_FIELD = 'Nouveau nom';

async function newFolder() {
  await press('Menu');
  await press('Nouveau dossier');
}

// Bouton de la feuille du nom (« Créer le dossier », « Renommer »).
function confirmButton(name: string) {
  return within(screen.getByTestId('name-sheet')).getByRole('button', { name });
}

const changes = () => server.calls.filter((c) => /^(POST|PATCH) api\/resources\//.test(c));

describe('nouveau dossier', () => {
  it('en démo : le dossier apparaît, et s’ouvre vide', async () => {
    await startDemo();
    await newFolder();
    expect(screen.getByText('Dans « Mes fichiers »')).toBeOnTheScreen();
    await type(FOLDER_FIELD, '  Projets 2026 ');
    await tap(confirmButton('Créer le dossier'));
    await advance(DEMO_REPLY_MS);
    expect(screen.getByText('Le dossier « Projets 2026 » a été créé.')).toBeOnTheScreen();
    await open('Projets 2026');
    expect(await screen.findByText('Ce dossier est vide')).toBeOnTheScreen();
  });

  it('avec un compte : une seule requête de création, puis le dossier relu', async () => {
    await startConnected();
    await open('Photos');
    await screen.findByText('plage.jpg');
    await newFolder();
    expect(screen.getByText('Dans « Photos »')).toBeOnTheScreen();
    await type(FOLDER_FIELD, 'Été');
    await tap(confirmButton('Créer le dossier'));
    await advance(0);
    expect(changes()).toEqual(['POST api/resources/Photos/%C3%89t%C3%A9/']);
    expect(await screen.findByText('Été')).toBeOnTheScreen();
    const created = server.calls.indexOf('POST api/resources/Photos/%C3%89t%C3%A9/');
    expect(server.calls.slice(created)).toContain('GET api/resources/Photos/');
  });

  it('nom vide : rien n’est dit avant d’écrire, et rien ne part', async () => {
    await startConnected();
    await newFolder();
    expect(screen.queryByText('Donne un nom.')).toBeNull();
    expect(confirmButton('Créer le dossier')).toBeDisabled();
    await type(FOLDER_FIELD, 'a');
    await type(FOLDER_FIELD, '   ');
    expect(screen.getByText('Donne un nom.')).toBeOnTheScreen();
    await tap(confirmButton('Créer le dossier'));
    await advance(0);
    expect(screen.getByTestId('name-sheet')).toBeOnTheScreen();
    expect(changes()).toEqual([]);
  });

  it('« .. » ou « / » : refusé sous le champ', async () => {
    await startConnected();
    await newFolder();
    await type(FOLDER_FIELD, '..');
    expect(screen.getByText('« . » et « .. » ne peuvent pas servir de nom.')).toBeOnTheScreen();
    await type(FOLDER_FIELD, 'a/b');
    expect(screen.getByText('Un nom ne peut contenir ni « / » ni « \\ ».')).toBeOnTheScreen();
    expect(confirmButton('Créer le dossier')).toBeDisabled();
  });

  it('nom pris dans le dossier : dit sous le champ, rien ne part', async () => {
    await startConnected();
    await newFolder();
    await type(FOLDER_FIELD, 'notes.txt');
    expect(screen.getByText(NAME_IN_FOLDER_MESSAGE)).toBeOnTheScreen();
    expect(confirmButton('Créer le dossier')).toBeDisabled();
    await tap(confirmButton('Créer le dossier'));
    await advance(0);
    expect(changes()).toEqual([]);
  });

  it('nom pris par un fichier caché par la recherche : refusé quand même', async () => {
    await startConnected();
    await press('Rechercher');
    await type('Rechercher dans ce dossier', 'budget');
    expect(screen.queryByText('notes.txt')).toBeNull();
    await newFolder();
    await type(FOLDER_FIELD, 'notes.txt');
    expect(screen.getByText(NAME_IN_FOLDER_MESSAGE)).toBeOnTheScreen();
  });

  it('nom pris entre-temps sur le serveur : le message le dit, rien n’est créé', async () => {
    await startConnected();
    server.folders[''].push(remoteFolder('Nouveau'));
    await newFolder();
    await type(FOLDER_FIELD, 'Nouveau');
    await tap(confirmButton('Créer le dossier'));
    await advance(0);
    expect(screen.getByText(/existe déjà/)).toBeOnTheScreen();
    expect(changes()).toEqual([]);
  });
});

describe('renommer un fichier', () => {
  it('en démo : le champ part du nom actuel, et le fichier change de nom', async () => {
    await startDemo();
    await open('inventaire.csv');
    await press('Renommer');
    expect(screen.getByLabelText(FILE_FIELD)).toHaveDisplayValue('inventaire.csv');
    expect(confirmButton('Renommer')).toBeDisabled();
    await type(FILE_FIELD, 'stock.csv');
    await tap(confirmButton('Renommer'));
    await advance(DEMO_REPLY_MS);
    expect(
      screen.getByText("« inventaire.csv » s'appelle maintenant « stock.csv ».")
    ).toBeOnTheScreen();
    expect(screen.getByText('stock.csv')).toBeOnTheScreen();
    expect(screen.queryByText('inventaire.csv')).toBeNull();
  });

  it('avec un compte : vérifie la cible et la source, puis une seule requête', async () => {
    await startConnected();
    await open('notes.txt');
    await press('Renommer');
    await type(FILE_FIELD, 'notes 2026.txt');
    await tap(confirmButton('Renommer'));
    await advance(0);
    expect(server.calls.slice(-5, -2)).toEqual([
      'GET api/resources/notes%202026.txt',
      'GET api/resources/notes.txt',
      'PATCH api/resources/notes.txt?action=rename&destination=/notes%202026.txt&override=false&rename=false',
    ]);
    expect(await screen.findByText('notes 2026.txt')).toBeOnTheScreen();
  });

  it('le même nom, ou un nom pris : refusé sous le champ', async () => {
    await startConnected();
    await open('notes.txt');
    await press('Renommer');
    await type(FILE_FIELD, 'notes.txt ');
    expect(screen.getByText(SAME_NAME_MESSAGE)).toBeOnTheScreen();
    await type(FILE_FIELD, 'budget.ods');
    expect(screen.getByText(NAME_IN_FOLDER_MESSAGE)).toBeOnTheScreen();
    await type(FILE_FIELD, 'Photos');
    expect(screen.getByText(NAME_IN_FOLDER_MESSAGE)).toBeOnTheScreen();
    expect(confirmButton('Renommer')).toBeDisabled();
  });

  it('nom pris par un fichier caché par un filtre : refusé quand même', async () => {
    server.folders[''].push(remoteFile('vieux.txt', 10, 'archived'));
    await startConnected();
    await press('Menu');
    await press('Trier et filtrer');
    await tap(screen.getByRole('radio', { name: 'Fichiers disponibles' }));
    expect(screen.queryByText('vieux.txt')).toBeNull();
    await open('notes.txt');
    await press('Renommer');
    await type(FILE_FIELD, 'vieux.txt');
    expect(screen.getByText(NAME_IN_FOLDER_MESSAGE)).toBeOnTheScreen();
  });

  it('jamais pour un fichier archivé, en cours de rappel, ou un dossier', async () => {
    server.folders[''].push(
      remoteFile('archive.zip', 10, 'archived'),
      remoteFile('rappel.zip', 10, 'recalling')
    );
    await startConnected();
    for (const name of ['archive.zip', 'rappel.zip']) {
      await open(name);
      expect(screen.getByRole('button', { name: 'Supprimer' })).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Renommer' })).toBeNull();
      await press('Annuler');
    }
    // Un dossier s'ouvre au lieu de montrer un menu.
    await open('Photos');
    await screen.findByText('plage.jpg');
    expect(screen.queryByRole('button', { name: 'Renommer' })).toBeNull();
  });

  it('jamais pour un fichier en cours d’envoi', async () => {
    network.upload = () => new Promise(() => {});
    await startConnected();
    await pickFiles({ name: 'rapport.pdf' });
    await advance(0);
    // Le fichier incomplet apparaît dans le dossier relu.
    server.folders[''].push(remoteFile('rapport.pdf'));
    await open('Photos');
    await press('Retour à Mes fichiers');
    await open('rapport.pdf');
    expect(screen.getByRole('button', { name: 'Supprimer' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Renommer' })).toBeNull();
  });

  it('jamais pour un fichier en cours de téléchargement, mais pour les autres', async () => {
    holdDownload();
    await startConnected();
    await open('notes.txt');
    await press('Télécharger et partager');
    await advance(0);
    // Sa ligne est occupée : son menu ne s'ouvre même pas.
    await open('notes.txt');
    expect(screen.queryByRole('button', { name: 'Renommer' })).toBeNull();
    await open('budget.ods');
    expect(screen.getByRole('button', { name: 'Renommer' })).toBeOnTheScreen();
  });

  it('fichier archivé entre-temps sur le serveur : refusé, rien n’est renommé', async () => {
    await startConnected();
    await open('notes.txt');
    await press('Renommer');
    server.folders[''][1].isOffline = true;
    await type(FILE_FIELD, 'autre.txt');
    await tap(confirmButton('Renommer'));
    await advance(0);
    expect(screen.getByText(/Seul un fichier disponible peut être renommé/)).toBeOnTheScreen();
    expect(changes()).toEqual([]);
  });
});

describe('verrouillage pendant la saisie', () => {
  for (const [what, start, field] of [
    ['un nouveau dossier', newFolder, FOLDER_FIELD],
    [
      'un nouveau nom',
      async () => {
        await open('notes.txt');
        await press('Renommer');
      },
      FILE_FIELD,
    ],
  ] as const) {
    it(`${what} : la feuille se ferme, rien n’est envoyé`, async () => {
      await startConnected({ biometric: true });
      await start();
      await type(field, 'Secret');
      await advance(LOCK_AFTER_IDLE_MS);
      expect(screen.getByText('agOO est verrouillé')).toBeOnTheScreen();
      expect(screen.queryByTestId('name-sheet')).toBeNull();
      await press('Déverrouiller');
      await advance(0);
      expect(screen.queryByTestId('name-sheet')).toBeNull();
      expect(changes()).toEqual([]);
    });
  }
});
