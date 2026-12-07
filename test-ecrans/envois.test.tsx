// Envois et déconnexion : en mode démo (qui simule un envoi de 3 s), puis avec
// un compte connecté au faux serveur.
import { act, screen } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';
import { RETRY_EVERY_MS, RETRY_MAX_MS } from '../src/uploadRetry';
import { uploadQueue } from '../src/uploads';
import { USAGE_CHECK_MS } from '../src/usage';
import { diskFiles, fileContent, network } from './faux-fichiers';
import { server } from './faux-serveur';
import {
  advance,
  answer,
  DEMO_REPLY_MS,
  DEMO_UPLOAD_MS,
  open,
  pickFiles,
  press,
  question,
  setAppState,
  startConnected,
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

describe('sélecteur de fichiers', () => {
  const SEND = 'Envoyer des fichiers dans ce dossier';
  const picker = jest.mocked(DocumentPicker.getDocumentAsync);

  it('en panne : le dit, sans texte du système, et l’on peut réessayer', async () => {
    await startDemo();
    picker.mockRejectedValueOnce(new Error('No Activity found to handle Intent'));
    await press(SEND);
    await advance(0);
    expect(question()?.title).toBe('Impossible de choisir un fichier');
    expect(question()?.message).not.toMatch(/Activity/);
    await answer('OK');
    await pickFiles({ name: 'photo.jpg' });
    await advance(DEMO_REPLY_MS);
    expect(pending()).toEqual(['photo.jpg']);
  });

  it('touché deux fois : un seul s’ouvre, sans message', async () => {
    await startDemo();
    picker.mockClear();
    // Comme le vrai : il refuse de s'ouvrir une seconde fois.
    let close!: (result: { canceled: true; assets: null }) => void;
    picker.mockReturnValueOnce(new Promise((resolve) => (close = resolve)));
    picker.mockRejectedValueOnce(new Error('Different document picking in progress.'));
    await press(SEND);
    await press(SEND);
    await advance(0);
    expect(picker).toHaveBeenCalledTimes(1);
    expect(question()).toBeNull();
    await act(async () => close({ canceled: true, assets: null }));
    picker.mockReset().mockResolvedValue({ canceled: true, assets: null });
    await press(SEND);
    expect(picker).toHaveBeenCalledTimes(1);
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

const MB = 1024 ** 2;
const CHECKING = "Vérification de l'espace…";

// Transfert natif qui dure jusqu'à son annulation, ou qui aboutit aussitôt.
const stuck: typeof network.upload = (_url, _file, { signal }) =>
  new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(new Error('annulé')));
  });
const sent: typeof network.upload = async () => ({ status: 204 });

// L'espace demandé au serveur n'arrive jamais.
function hideUsage() {
  server.intercept = (_method, path) =>
    path === 'api/usage' ? new Promise<never>(() => {}) : undefined;
}

describe('file enregistrée', () => {
  it('l’envoi en attente est sur le disque, avec sa taille et sans copie oubliée', async () => {
    network.upload = stuck;
    await startConnected();
    await pickFiles({ name: 'photo.jpg', size: 5 * MB });
    await advance(0);
    const saved = JSON.parse(fileContent('file:///documents/agoo-transfers.json') ?? '');
    expect(saved.uploads).toMatchObject([{ name: 'photo.jpg', size: 5 * MB, state: 'running' }]);
    expect(diskFiles().filter((uri) => uri.endsWith('.json'))).toHaveLength(1);
  });

  it('serveur qui ne se réveille pas : le dit, et l’envoi repart au retour dans l’app', async () => {
    network.upload = sent;
    await startConnected();
    server.asleep = true;
    await pickFiles({ name: 'photo.jpg' });
    await advance(1_000);
    await press(/^Un envoi n'a pas abouti/);
    expect(
      screen.getByText("Le serveur ne répond pas. Nouvel essai au retour dans l'app.")
    ).toBeOnTheScreen();

    server.asleep = false;
    await setAppState('background');
    await setAppState('active');
    await advance(1_000);
    expect(pending()).toEqual([]);
  });
});

describe('envoi coupé, app restée ouverte', () => {
  // L'envoi échoue dès sa création (jamais rejouée), puis le serveur répond de
  // nouveau.
  async function startCut(reply: () => Promise<never> | { status: number }) {
    network.upload = sent;
    await startConnected();
    server.intercept = (method, path) =>
      method === 'POST' && path.startsWith('api/tus/') ? reply() : undefined;
    await pickFiles({ name: 'photo.jpg' });
    await advance(0);
    expect(screen.getByText("Un envoi n'a pas abouti")).toBeOnTheScreen();
    server.intercept = () => undefined;
  }
  const noNetwork = () => Promise.reject(new TypeError('Network request failed'));
  const unavailable = () => ({ status: 503 });

  it.each([
    ['réseau', noNetwork],
    ['serveur indisponible', unavailable],
  ])('%s : repart dès qu’un dossier est relu', async (_name, reply) => {
    await startCut(reply);
    await open('Photos');
    await screen.findByText('plage.jpg');
    await advance(0);
    expect(pending()).toEqual([]);
  });

  it('un dossier illisible ne relance rien', async () => {
    await startCut(noNetwork);
    const before = server.calls.length;
    server.intercept = noNetwork;
    await open('Photos');
    await screen.findByText(/Connexion au serveur impossible/);
    expect(pending()).toEqual(['photo.jpg']);
    expect(server.calls.slice(before)).toEqual(['GET api/resources/Photos/']);
  });

  it('réseau : repart seul au bout de 2 min, et le dit', async () => {
    await startCut(noNetwork);
    await press(/^Un envoi n'a pas abouti/);
    expect(screen.getByText("Connexion perdue. L'envoi repartira de lui-même.")).toBeOnTheScreen();
    await advance(RETRY_EVERY_MS - 1_000);
    expect(pending()).toEqual(['photo.jpg']);
    await advance(1_000);
    expect(pending()).toEqual([]);
  });

  it('en arrière-plan : attend le retour dans l’app', async () => {
    await startCut(noNetwork);
    await setAppState('background');
    await advance(RETRY_EVERY_MS * 2);
    expect(pending()).toEqual(['photo.jpg']);
    await setAppState('active');
    await advance(0);
    expect(pending()).toEqual([]);
  });

  it('serveur indisponible : le minuteur n’y touche pas', async () => {
    await startCut(unavailable);
    const before = server.calls.length;
    await advance(RETRY_MAX_MS);
    expect(pending()).toEqual(['photo.jpg']);
    expect(server.calls.slice(before)).toEqual([]);
  });

  it('toujours coupé : s’arrête au bout de 30 min', async () => {
    await startCut(noNetwork);
    server.intercept = noNetwork;
    const before = server.calls.length;
    await advance(RETRY_MAX_MS * 3);
    expect(pending()).toEqual(['photo.jpg']);
    expect(server.calls.slice(before)).toHaveLength(RETRY_MAX_MS / RETRY_EVERY_MS);
  });
});

describe('espace vérifié avant un envoi', () => {
  it('l’attente se voit, et ne dure pas plus de 10 s', async () => {
    network.upload = stuck;
    await startConnected();
    hideUsage();
    await pickFiles({ name: 'photo.jpg' });
    expect(screen.getByText(CHECKING)).toBeOnTheScreen();
    await advance(USAGE_CHECK_MS - 200);
    expect(screen.getByText(CHECKING)).toBeOnTheScreen();
    expect(pending()).toEqual([]);
    await advance(200);
    expect(screen.queryByText(CHECKING)).toBeNull();
    expect(question()).toBeNull();
    expect(pending()).toEqual(['photo.jpg']);
  });

  it('espace inconnu : un envoi trop gros n’est pas bloqué non plus', async () => {
    network.upload = stuck;
    await startConnected();
    hideUsage();
    await pickFiles({ name: 'film.mkv', size: 5_000 * MB });
    await advance(USAGE_CHECK_MS);
    expect(question()).toBeNull();
    expect(pending()).toEqual(['film.mkv']);
  });

  it('les envois déjà en file comptent', async () => {
    // 1 000 Mo en tout, 100 utilisés, 10 % de réserve : reste 800 Mo.
    network.upload = stuck;
    await startConnected();
    await pickFiles({ name: 'a.mkv', size: 500 * MB });
    await advance(0);
    expect(question()).toBeNull();
    await pickFiles({ name: 'b.mkv', size: 300 * MB });
    await advance(0);
    expect(question()).toBeNull(); // 800 Mo tout juste
    await pickFiles({ name: 'c.mkv', size: 1 * MB });
    await advance(0);
    expect(question()).toMatchObject({
      title: 'Pas assez de place dans le cache',
      answers: ['Annuler', 'Envoyer quand même'],
    });
    expect(question()?.message).toContain(
      'Le fichier choisi fait 1,0 Mo, en plus des 800 Mo qui attendent déjà de partir, mais'
    );
    await answer('Annuler');
    expect(pending()).toEqual(['a.mkv', 'b.mkv']);
    expect(diskFiles().some((uri) => uri.includes('c.mkv'))).toBe(false);
  });

  it('sans file, le message n’en parle pas ; « Envoyer quand même » envoie', async () => {
    network.upload = stuck;
    await startConnected();
    await pickFiles({ name: 'film.mkv', size: 900 * MB });
    await advance(0);
    expect(question()?.message).toContain('Le fichier choisi fait 900 Mo, mais le cache');
    await answer('Envoyer quand même');
    expect(pending()).toEqual(['film.mkv']);
  });

  it('session perdue pendant l’attente : le fichier attend la reconnexion', async () => {
    network.upload = sent;
    await startConnected();
    server.sessionLost = true;
    await pickFiles({ name: 'photo.jpg' });
    await screen.findByText(/Session expirée/);
    expect(pending()).toEqual(['photo.jpg']);
    server.sessionLost = false;
    await press('Se connecter');
    await screen.findByText('notes.txt');
    await advance(0);
    expect(pending()).toEqual([]);
    expect(server.calls).toContain('POST api/tus/photo.jpg?override=false');
  });

  it('déconnexion pendant une question : « Remplacer » n’envoie plus rien', async () => {
    await startConnected();
    await pickFiles({ name: 'notes.txt' });
    await advance(0);
    expect(question()?.title).toBe('Ce fichier existe déjà');
    uploadQueue().clear(); // déconnexion depuis l'écran verrouillé
    await answer('Remplacer');
    expect(pending()).toEqual([]);
    expect(diskFiles()).toEqual([]);
  });

  it('déconnexion pendant l’attente : rien ne part, la copie est jetée', async () => {
    await startConnected();
    hideUsage();
    await pickFiles({ name: 'photo.jpg' });
    await press('Menu');
    await press('Se déconnecter');
    await advance(USAGE_CHECK_MS);
    expect(pending()).toEqual([]);
    expect(diskFiles()).toEqual([]);
    expect(question()).toBeNull();
  });
});
