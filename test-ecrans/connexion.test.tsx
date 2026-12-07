// Écran de connexion : lien, mot de passe, session expirée.
import { act, fireEvent, screen } from '@testing-library/react-native';
import type { AgooClient } from '../src/agoo';
import * as files from '../src/files';
import { LOCK_AFTER_IDLE_MS } from '../src/lockPolicy';
import { CONFIG, LINK, loginCount, server } from './faux-serveur';
import { broken, hasCredentials, saveCredentials, sensor } from './faux-trousseau';
import { advance, answer, open, press, startApp, startConnected, tap, type } from './outils';

// Tout ce qui est affiché, propriétés comprises.
function everything(): string {
  return JSON.stringify(screen.toJSON());
}

function connectButton() {
  return screen.getByRole('button', { name: 'Se connecter' });
}

async function fill(link: string, login: string, password: string) {
  await type('Lien personnel', link);
  await type('Identifiant', login);
  await type('Mot de passe', password);
}

// Menu ouvert : se déconnecte, puis se reconnecte au même compte.
async function signOutAndIn() {
  await press('Se déconnecter');
  await fill(LINK, CONFIG.login, CONFIG.password);
  await press('Se connecter');
  await screen.findByText('notes.txt');
}

describe('formulaire', () => {
  it.each(['agoo', 'http://agoo.example.com/alice', 'https://agoo.example.com', ' '])(
    'lien invalide (« %s ») : connexion impossible, rien ne part',
    async (link) => {
      await startApp();
      await fill(link, CONFIG.login, CONFIG.password);
      expect(connectButton()).toBeDisabled();
      await tap(connectButton());
      expect(server.calls).toEqual([]);
    }
  );

  it('lien valable mais champ manquant : connexion impossible', async () => {
    await startApp();
    await fill(LINK, '  ', CONFIG.password);
    expect(connectButton()).toBeDisabled();
    await fill(LINK, CONFIG.login, '');
    expect(connectButton()).toBeDisabled();
  });

  it('mauvais mot de passe : le dit, sans lien ni code, et rien n’est enregistré', async () => {
    await startApp();
    await fill(LINK, CONFIG.login, 'faux');
    await press('Se connecter');
    expect(await screen.findByText('Identifiant ou mot de passe incorrect.')).toBeOnTheScreen();
    expect(hasCredentials()).toBe(false);
    expect(screen.queryByText(/HTTP|agoo\.example/)).toBeNull();
    // Le bon, ensuite, est accepté.
    await type('Mot de passe', CONFIG.password);
    await press('Se connecter');
    expect(await screen.findByText('notes.txt')).toBeOnTheScreen();
    expect(hasCredentials()).toBe(true);
  });
});

describe('lien invalide', () => {
  const leave = () => fireEvent(screen.getByLabelText('Lien personnel'), 'blur');
  const START = /^Le lien doit commencer par https:\/\//;
  const INCOMPLETE = /^Ce lien est incomplet/;

  it.each([
    ['agoo.example.com/alice', START],
    ['http://agoo.example.com/alice', START],
    ['bonjour', START],
    ['https://agoo.example.com', INCOMPLETE],
    ['https://agoo.example.com/', INCOMPLETE],
  ])('« %s » : dit pourquoi, une fois le champ quitté', async (link, reason) => {
    await startApp();
    await fill(link, CONFIG.login, CONFIG.password);
    expect(screen.queryByText(reason)).toBeNull();
    await leave();
    expect(screen.getByText(reason)).toBeOnTheScreen();
    expect(connectButton()).toBeDisabled();
    // Corrigé : le message s'en va aussitôt.
    await type('Lien personnel', LINK);
    expect(screen.queryByText(reason)).toBeNull();
    expect(connectButton()).toBeEnabled();
  });

  it.each(['', '  ', LINK, ` ${LINK}/ `])('« %s » : rien à redire', async (link) => {
    await startApp();
    await type('Lien personnel', link);
    await leave();
    expect(screen.queryByText(START)).toBeNull();
    expect(screen.queryByText(INCOMPLETE)).toBeNull();
  });
});

describe('trousseau en panne', () => {
  const UNREADABLE = /identifiants enregistrés n'ont pas pu être lus/;
  const NOT_ERASED = /identifiants n'ont pas pu être effacés de cet appareil/;

  it('au démarrage : l’écran de connexion, pas une roue sans fin', async () => {
    saveCredentials(CONFIG);
    broken.read = () => true;
    await startApp();
    expect(await screen.findByText(UNREADABLE)).toBeOnTheScreen();
    expect(screen.queryByText(/SecureStore/)).toBeNull();
    // Remis d'aplomb, on se connecte.
    broken.read = () => false;
    await fill(LINK, CONFIG.login, CONFIG.password);
    await press('Se connecter');
    expect(await screen.findByText('notes.txt')).toBeOnTheScreen();
  });

  it.each([1, 2, 3, 4])(
    'à la lecture n° %i du démarrage : jamais de roue sans fin',
    async (nth) => {
      let reads = 0;
      saveCredentials(CONFIG, true);
      broken.read = () => ++reads === nth;
      await startApp();
      await advance(1_000);
      expect(screen.getAllByRole('button').length).toBeGreaterThan(0);
      expect(screen.queryByText('notes.txt')).toBeNull();
    }
  );

  it('à la déconnexion : l’écran de connexion, qui dit que rien n’a été effacé', async () => {
    await startConnected();
    broken.erase = () => true;
    await press('Menu');
    await press('Se déconnecter');
    expect(await screen.findByText(NOT_ERASED)).toBeOnTheScreen();
    expect(screen.queryByText(/SecureStore/)).toBeNull();
    expect(hasCredentials()).toBe(true);
    // Le remède proposé marche.
    broken.erase = () => false;
    await fill(LINK, CONFIG.login, CONFIG.password);
    await press('Se connecter');
    await screen.findByText('notes.txt');
    await press('Menu');
    await press('Se déconnecter');
    expect(await screen.findByText('Se connecter')).toBeOnTheScreen();
    expect(screen.queryByText(NOT_ERASED)).toBeNull();
    expect(hasCredentials()).toBe(false);
  });

  it('en changeant de compte depuis l’écran verrouillé : pareil', async () => {
    saveCredentials(CONFIG, true);
    sensor.accepts = false;
    await startApp();
    broken.erase = () => true;
    await press('Utiliser un autre compte');
    await answer('Utiliser un autre compte');
    expect(await screen.findByText(NOT_ERASED)).toBeOnTheScreen();
  });

  it.each([
    ['en panne', true],
    ['réussie', false],
  ])('session perdue, puis verrou, puis déconnexion %s : rien de périmé', async (_n, fails) => {
    await startConnected({ biometric: true });
    server.sessionLost = true;
    await open('Photos');
    await screen.findByText(/Session expirée/);
    await advance(LOCK_AFTER_IDLE_MS);
    broken.erase = () => fails;
    await press('Se déconnecter');
    await answer('Se déconnecter');
    await advance(0);
    expect(screen.queryAllByText(NOT_ERASED)).toHaveLength(fails ? 1 : 0);
    expect(screen.queryByText(/Session expirée/)).toBeNull();
    expect(screen.getByLabelText('Lien personnel')).toHaveDisplayValue('');
  });

  it('à la déconnexion depuis l’écran verrouillé : pareil', async () => {
    await startConnected({ biometric: true });
    await advance(LOCK_AFTER_IDLE_MS);
    broken.erase = () => true;
    await press('Se déconnecter');
    await answer('Se déconnecter');
    expect(await screen.findByText(NOT_ERASED)).toBeOnTheScreen();
    expect(screen.queryByText('agOO est verrouillé')).toBeNull();
  });
});

describe('mot de passe enregistré', () => {
  // La connexion automatique échoue : l'app s'arrête sur le formulaire.
  async function startOnForm() {
    saveCredentials(CONFIG);
    server.intercept = (_method, path) => (path === 'api/login' ? { status: 500 } : undefined);
    await startApp();
    const field = await screen.findByLabelText('Mot de passe');
    server.intercept = () => undefined;
    return field;
  }

  it('n’est jamais affiché, même avec le bouton « œil »', async () => {
    const field = await startOnForm();
    expect(field).toHaveDisplayValue('');
    expect(field.props.placeholder).toBe('Mot de passe enregistré');
    expect(everything()).not.toContain(CONFIG.password);
    await press('Afficher le mot de passe');
    expect(everything()).not.toContain(CONFIG.password);
  });

  it('sert pour le compte enregistré, champ laissé vide', async () => {
    await startOnForm();
    await press('Se connecter');
    expect(await screen.findByText('notes.txt')).toBeOnTheScreen();
  });

  it('ne sert pas pour un autre lien ni un autre identifiant', async () => {
    await startOnForm();
    await type('Lien personnel', 'https://agoo.example.com/mallory');
    expect(connectButton()).toBeDisabled();
    await type('Lien personnel', LINK);
    expect(connectButton()).toBeEnabled();
    await type('Identifiant', 'mallory');
    expect(connectButton()).toBeDisabled();
  });
});

describe('compte enregistré', () => {
  it('l’app se connecte seule, une fois', async () => {
    await startConnected();
    expect(loginCount()).toBe(1);
  });

  it('jeton expiré : renouvelé sans que rien ne se voie', async () => {
    await startConnected();
    server.token = 'expiré';
    await open('Photos');
    expect(await screen.findByText('plage.jpg')).toBeOnTheScreen();
    expect(loginCount()).toBe(2);
  });

  it('réseau coupé pendant la reconnexion : une erreur, pas un retour à la connexion', async () => {
    await startConnected();
    server.token = 'expiré';
    server.intercept = (_method, path) =>
      path === 'api/login' ? Promise.reject(new TypeError('Network request failed')) : undefined;
    await open('Photos');
    expect(await screen.findByText(/Connexion au serveur impossible/)).toBeOnTheScreen();
    server.intercept = () => undefined;
    await press('Réessayer');
    expect(await screen.findByText('plage.jpg')).toBeOnTheScreen();
  });

  it('une réponse en retard, après déconnexion et reconnexion, ne déconnecte pas', async () => {
    let late!: (reply: { status: number }) => void;
    await startConnected();
    server.intercept = (_method, path) =>
      path === 'api/usage' ? new Promise((resolve) => (late = resolve)) : undefined;
    await press('Menu'); // relit l'espace : la réponse se fait attendre
    server.intercept = () => undefined;
    await signOutAndIn();
    const logins = loginCount();
    await act(async () => late({ status: 401 }));
    await advance(1_000);
    expect(screen.getByText('notes.txt')).toBeOnTheScreen();
    expect(loginCount()).toBe(logins);
  });

  it('la session perdue d’un ancien client ne déconnecte pas le nouveau', async () => {
    const create = jest.spyOn(files, 'createAgooClient');
    await startConnected();
    const [, onSessionExpired] = create.mock.calls[0];
    const oldClient: AgooClient = create.mock.results[0].value;
    await press('Menu');
    await signOutAndIn();
    await act(async () => onSessionExpired(oldClient, 'Session expirée'));
    expect(screen.getByText('notes.txt')).toBeOnTheScreen();
    expect(screen.queryByText('Session expirée')).toBeNull();
  });

  it('session expirée : retour à la connexion, identifiants gardés', async () => {
    await startConnected();
    await open('Photos');
    await screen.findByText('plage.jpg');
    server.sessionLost = true;
    await press('Retour à Mes fichiers');
    expect(await screen.findByText(/Session expirée/)).toBeOnTheScreen();
    expect(screen.queryByText('plage.jpg')).toBeNull();
    expect(hasCredentials()).toBe(true);
    // La session revient : on se reconnecte sans retaper le mot de passe.
    server.sessionLost = false;
    await press('Se connecter');
    expect(await screen.findByText('notes.txt')).toBeOnTheScreen();
  });
});
