// Verrouillage par empreinte : au démarrage, après une inactivité, et au
// retour dans l'app.
import { fireEvent, screen } from '@testing-library/react-native';
import * as ScreenCapture from 'expo-screen-capture';
import { Platform } from 'react-native';
import type { TestInstance } from 'test-renderer';
import { LOCK_AFTER_BACKGROUND_MS, LOCK_AFTER_IDLE_MS } from '../src/lockPolicy';
import { CONFIG, LINK } from './faux-serveur';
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
  type,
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

describe('captures d’écran (phase 3)', () => {
  const prevent = jest.mocked(ScreenCapture.preventScreenCaptureAsync);
  const allow = jest.mocked(ScreenCapture.allowScreenCaptureAsync);
  const appSwitcher = jest.mocked(ScreenCapture.enableAppSwitcherProtectionAsync);
  // Bloquées : le dernier appel au module est un blocage.
  function blocked(): boolean {
    const last = (fn: jest.Mock) => fn.mock.invocationCallOrder.at(-1) ?? 0;
    return last(prevent) > last(allow);
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  async function signOut() {
    await press('Menu');
    await press('Se déconnecter');
    await screen.findByText('Se connecter');
  }

  it('bloquées dès le démarrage d’un compte avec verrouillage, avec leur propre clé', async () => {
    await startConnected({ biometric: true });
    expect(blocked()).toBe(true);
    expect(prevent).toHaveBeenCalledTimes(1);
    expect(prevent).toHaveBeenCalledWith('agoo-lock');
    // Android : pas de protection du sélecteur d'apps propre à iOS.
    expect(appSwitcher).not.toHaveBeenCalled();
  });

  it('autorisées de nouveau après la déconnexion', async () => {
    await startConnected({ biometric: true });
    await signOut();
    expect(blocked()).toBe(false);
    expect(allow).toHaveBeenLastCalledWith('agoo-lock');
  });

  it('jamais sans verrouillage', async () => {
    await startConnected();
    await open('Photos');
    expect(prevent).not.toHaveBeenCalled();
  });

  it('jamais en démo, même après un compte avec verrouillage', async () => {
    await startConnected({ biometric: true });
    await signOut();
    prevent.mockClear();
    await startDemo();
    expect(prevent).not.toHaveBeenCalled();
    expect(blocked()).toBe(false);
  });

  it('suivent le verrouillage choisi à la connexion', async () => {
    sensor.available = true;
    await startApp();
    await type('Lien personnel', LINK);
    await type('Identifiant', CONFIG.login);
    await type('Mot de passe', CONFIG.password);
    expect(prevent).not.toHaveBeenCalled();
    await fireEvent(
      screen.getByLabelText("Verrouiller avec l'empreinte ou le visage"),
      'valueChange',
      true
    );
    await press('Se connecter');
    await screen.findByText('notes.txt');
    expect(blocked()).toBe(true);
    // Le verrouillage de la session ne change rien : toujours bloquées.
    await advance(LOCK_AFTER_IDLE_MS);
    expect(screen.getByText(LOCKED)).toBeOnTheScreen();
    expect(prevent).toHaveBeenCalledTimes(1);
    expect(blocked()).toBe(true);
  });

  it('le module refuse (Expo Go, appareil qui ne le permet pas) : l’app continue', async () => {
    prevent.mockRejectedValueOnce(new Error('indisponible'));
    await startConnected({ biometric: true });
    await open('Photos');
    expect(await screen.findByText('plage.jpg')).toBeOnTheScreen();
  });

  // Le module seul, neuf (registre à part) : l'app entière ne se règle pas
  // pour iOS dans ces tests.
  function freshModule() {
    let module!: typeof import('../src/screenCapture');
    let native!: jest.Mocked<typeof ScreenCapture>;
    jest.isolateModules(() => {
      module = jest.requireActual('../src/screenCapture');
      native = jest.requireMock('expo-screen-capture');
    });
    return { ...module, native };
  }

  it('iOS : le sélecteur d’apps est protégé aussi, puis libéré', () => {
    const ios = jest.replaceProperty(Platform, 'OS', 'ios');
    try {
      const { setScreenCaptureBlocked, native } = freshModule();
      setScreenCaptureBlocked(true);
      expect(native.preventScreenCaptureAsync).toHaveBeenCalledWith('agoo-lock');
      expect(native.enableAppSwitcherProtectionAsync).toHaveBeenCalledTimes(1);
      setScreenCaptureBlocked(false);
      expect(native.allowScreenCaptureAsync).toHaveBeenCalledWith('agoo-lock');
      expect(native.disableAppSwitcherProtectionAsync).toHaveBeenCalledTimes(1);
    } finally {
      ios.restore(); // les tests suivants restent sous Android
    }
  });

  it('le natif n’est appelé qu’à un changement', () => {
    const { setScreenCaptureBlocked, native } = freshModule();
    setScreenCaptureBlocked(false);
    expect(native.allowScreenCaptureAsync).not.toHaveBeenCalled();
    setScreenCaptureBlocked(true);
    setScreenCaptureBlocked(true);
    expect(native.preventScreenCaptureAsync).toHaveBeenCalledTimes(1);
    setScreenCaptureBlocked(false);
    setScreenCaptureBlocked(false);
    expect(native.allowScreenCaptureAsync).toHaveBeenCalledTimes(1);
  });

  it('une erreur levée tout de suite par le module est ignorée aussi', () => {
    const { setScreenCaptureBlocked, native } = freshModule();
    native.preventScreenCaptureAsync.mockImplementation(() => {
      throw new Error('indisponible');
    });
    expect(() => setScreenCaptureBlocked(true)).not.toThrow();
  });
});
