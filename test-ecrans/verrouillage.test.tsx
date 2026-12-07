// Verrouillage par empreinte : au démarrage, après une inactivité, et au
// retour dans l'app.
import { fireEvent, screen } from '@testing-library/react-native';
import type { TestInstance } from 'test-renderer';
import { LOCK_AFTER_BACKGROUND_MS, LOCK_AFTER_IDLE_MS } from '../src/lockPolicy';
import { CONFIG } from './faux-serveur';
import { saveCredentials, sensor } from './faux-trousseau';
import {
  advance,
  open,
  press,
  pressBack,
  setAppState,
  startApp,
  startConnected,
  startDemo,
} from './outils';

const LOCKED = 'agOO est verrouillé';

async function openPhotos() {
  await startConnected({ biometric: true });
  await open('Photos');
  await touch(await screen.findByText('plage.jpg'));
}

// Contact avec l'écran : le délai d'inactivité repart de zéro.
async function touch(element: TestInstance) {
  await fireEvent(element, 'touchStart');
}

async function openFolderPicker() {
  await open('plage.jpg');
  await press('Déplacer vers un autre dossier');
}

describe('en cours de session', () => {
  it('se verrouille après l’inactivité, sans rien laisser lire, puis rouvre le même dossier', async () => {
    await openPhotos();
    await advance(LOCK_AFTER_IDLE_MS - 1);
    expect(screen.queryByText(LOCKED)).toBeNull();
    await advance(1);
    expect(screen.getByText(LOCKED)).toBeOnTheScreen();
    expect(screen.queryByText('plage.jpg')).toBeNull();

    await press('Déverrouiller');
    await advance(0);
    expect(screen.queryByText(LOCKED)).toBeNull();
    expect(screen.getByText('plage.jpg')).toBeOnTheScreen();
  });

  it('un contact avec l’écran relance le délai', async () => {
    await openPhotos();
    await advance(LOCK_AFTER_IDLE_MS - 1);
    await touch(screen.getByText('plage.jpg'));
    await advance(LOCK_AFTER_IDLE_MS - 1);
    expect(screen.queryByText(LOCKED)).toBeNull();
    await advance(1);
    expect(screen.getByText(LOCKED)).toBeOnTheScreen();
  });

  it('empreinte refusée : reste verrouillé', async () => {
    await openPhotos();
    await advance(LOCK_AFTER_IDLE_MS);
    sensor.accepts = false;
    await press('Déverrouiller');
    expect(await screen.findByText('Déverrouillage annulé ou échoué.')).toBeOnTheScreen();
    expect(screen.getByText(LOCKED)).toBeOnTheScreen();
    expect(screen.queryByText('plage.jpg')).toBeNull();
  });

  it('le bouton retour d’Android ne fait rien derrière l’écran verrouillé', async () => {
    await openPhotos();
    await advance(LOCK_AFTER_IDLE_MS);
    await pressBack();
    await press('Déverrouiller');
    expect(await screen.findByText('plage.jpg')).toBeOnTheScreen();
  });

  // Une fenêtre modale s'affiche par-dessus l'écran verrouillé : il ne suffit
  // pas qu'elle soit masquée, elle doit être fermée (includeHiddenElements).
  it.each([
    ['menu d’un fichier', () => open('plage.jpg'), 'Supprimer'],
    ['menu', () => press('Menu'), 'Synchroniser maintenant'],
    ['sélecteur de dossier', openFolderPicker, 'Déplacer dans « Photos »'],
  ])('%s ouvert : fermé au verrouillage', async (_name, openSheet, button) => {
    const find = () => screen.queryByRole('button', { name: button, includeHiddenElements: true });
    await openPhotos();
    await openSheet();
    expect(find()).toBeOnTheScreen();
    await advance(LOCK_AFTER_IDLE_MS);
    expect(screen.getByText(LOCKED)).toBeOnTheScreen();
    expect(find()).toBeNull();
  });
});

describe('au retour dans l’app', () => {
  it('masque le contenu en arrière-plan, verrouille après le délai', async () => {
    await openPhotos();
    await setAppState('background');
    expect(screen.queryByText('plage.jpg')).toBeNull();
    await advance(LOCK_AFTER_BACKGROUND_MS);
    await setAppState('active');
    expect(screen.getByText(LOCKED)).toBeOnTheScreen();
  });

  it('un aller-retour rapide ne verrouille pas', async () => {
    await openPhotos();
    await setAppState('background');
    await advance(LOCK_AFTER_BACKGROUND_MS - 1);
    await setAppState('active');
    expect(screen.queryByText(LOCKED)).toBeNull();
    expect(screen.getByText('plage.jpg')).toBeOnTheScreen();
  });
});

describe('sans verrouillage', () => {
  it.each([
    ['démo', startDemo, 'inventaire.csv'],
    ['compte sans empreinte', startConnected, 'notes.txt'],
  ])('%s : jamais verrouillée', async (_name, start, file) => {
    await start();
    await advance(LOCK_AFTER_IDLE_MS * 2);
    await setAppState('background');
    await advance(LOCK_AFTER_BACKGROUND_MS * 2);
    await setAppState('active');
    expect(screen.queryByText(LOCKED)).toBeNull();
    expect(screen.getByText(file)).toBeOnTheScreen();
  });
});

describe('au démarrage', () => {
  it('empreinte refusée : écran verrouillé ; acceptée ensuite : connecté', async () => {
    saveCredentials(CONFIG, true);
    sensor.accepts = false;
    await startApp();
    expect(await screen.findByText(/Déverrouillage annulé ou impossible/)).toBeOnTheScreen();
    sensor.accepts = true;
    await press('Déverrouiller');
    expect(await screen.findByText('notes.txt')).toBeOnTheScreen();
  });
});
