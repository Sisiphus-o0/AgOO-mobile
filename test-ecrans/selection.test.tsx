// Choisir plusieurs fichiers, pour les rappeler ou les supprimer d'un coup.
import { act, screen } from '@testing-library/react-native';
import { LOCK_AFTER_IDLE_MS } from '../src/lockPolicy';
import { USAGE_CHECK_MS } from '../src/usage';
import { remoteFile, remoteFolder, server } from './faux-serveur';
import {
  advance,
  answer,
  anywhere,
  DEMO_REPLY_MS,
  hold,
  open,
  press,
  pressBack,
  question,
  startConnected,
  startDemo,
  tap,
  type,
} from './outils';

const MB = 1024 ** 2;
const SEND = 'Envoyer des fichiers dans ce dossier';
const title = () => screen.getByRole('header').props.children;
const boxes = () => screen.queryAllByRole('checkbox', anywhere);
const nameOf = (label: string) => label.split(', ')[0];
const chosen = () =>
  screen
    .queryAllByRole('checkbox', { checked: true })
    .map((box) => nameOf(box.props.accessibilityLabel));
const recallButton = () => screen.getByRole('button', { name: /^Rappeler \d+ fichier/ });
const recalled = () =>
  server.calls
    .filter((c) => c.startsWith('PATCH api/resources/'))
    .map((c) => decodeURIComponent(c.split('?')[0].slice('PATCH api/resources/'.length)));

async function startFromMenu() {
  await press('Menu');
  await press('Sélectionner des fichiers');
}

// Choisit ces fichiers, le premier d'un appui long.
async function choose(...names: string[]) {
  const [first, ...others] = names;
  await hold(first);
  for (const name of others) await open(name);
}

async function chooseAll() {
  await startFromMenu();
  await press('Tout sélectionner');
}

async function askRecall() {
  await tap(recallButton());
  await advance(0);
}

// Tire la liste vers le bas.
async function refresh() {
  await act(async () => {
    screen.getByTestId('fichiers').props.refreshControl.props.onRefresh();
  });
  await advance(0);
}

async function lock() {
  await advance(LOCK_AFTER_IDLE_MS);
  expect(screen.getByText('agOO est verrouillé')).toBeOnTheScreen();
}

async function unlock() {
  await press('Déverrouiller');
  await advance(0);
}

// L'espace du compte ne vient jamais.
function hangUsage() {
  server.intercept = (_method, path) =>
    path === 'api/usage' ? new Promise<never>(() => {}) : undefined;
}

// Requêtes dont le test donne la réponse, l'une après l'autre : rappels (PATCH)
// ou suppressions (DELETE).
function holdReplies(heldMethod: 'PATCH' | 'DELETE') {
  const replies: ((reply: { status: number }) => void)[] = [];
  server.intercept = (method) =>
    method === heldMethod ? new Promise((resolve) => replies.push(resolve)) : undefined;
  const reply = (status: number) => act(async () => replies.at(-1)!({ status }));
  return { replies, reply };
}

beforeEach(() => {
  server.folders = {
    '': [
      remoteFolder('Photos'),
      remoteFile('a.zip', 10 * MB, 'archived'),
      remoteFile('b.zip', 20 * MB, 'archived'),
      remoteFile('c.zip', 30 * MB, 'archived'),
      remoteFile('en-cours.zip', 5 * MB, 'recalling'),
      remoteFile('notes.txt'),
    ],
    Photos: [remoteFile('Photos/plage.jpg')],
  };
});

describe('entrer', () => {
  it('appui long sur un fichier : il est choisi, et le reste (le doigt relevé)', async () => {
    await startConnected();
    expect(boxes()).toEqual([]);
    await hold('b.zip');
    expect(chosen()).toEqual(['b.zip']);
    expect(title()).toBe('1 fichier choisi');
    expect(screen.queryByRole('button', { name: SEND })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Supprimer' })).toBeNull();
  });

  it('par le menu : aucun fichier choisi, rien à faire', async () => {
    await startConnected();
    await startFromMenu();
    expect(title()).toBe('Choisis des fichiers');
    expect(boxes()).toHaveLength(5);
    expect(chosen()).toEqual([]);
    expect(recallButton()).toBeDisabled();
    await tap(recallButton());
    expect(question()).toBeNull();
  });

  it('appui long sur un dossier : rien', async () => {
    await startConnected();
    await hold('Photos');
    expect(boxes()).toEqual([]);
  });

  it('dossier sans fichier : rien à choisir, et on en sort', async () => {
    server.folders.Photos = [];
    await startConnected();
    await open('Photos');
    await advance(0);
    await chooseAll();
    expect(title()).toBe('Choisis des fichiers');
    await press('Annuler');
    expect(title()).toBe('Photos');
  });
});

describe('choisir', () => {
  it('un toucher coche ou décoche, sans ouvrir de menu', async () => {
    await startConnected();
    await choose('a.zip', 'notes.txt');
    expect(chosen()).toEqual(['a.zip', 'notes.txt']);
    expect(title()).toBe('2 fichiers choisis');
    await open('a.zip');
    expect(chosen()).toEqual(['notes.txt']);
    await hold('c.zip');
    expect(chosen()).toEqual(['c.zip', 'notes.txt']);
    await open('notes.txt');
    await open('c.zip');
    expect(chosen()).toEqual([]);
    expect(title()).toBe('Choisis des fichiers');
  });

  it('les dossiers ne se choisissent ni ne s’ouvrent', async () => {
    await startConnected();
    await choose('a.zip');
    expect(screen.getByRole('button', { name: 'Photos, Dossier' })).toBeDisabled();
    await open('Photos');
    await hold('Photos');
    expect(title()).toBe('1 fichier choisi');
    await press('Tout sélectionner');
    expect(title()).toBe('5 fichiers choisis');
  });

  it('tout sélectionner, puis tout désélectionner', async () => {
    await startConnected();
    await chooseAll();
    expect(chosen()).toHaveLength(5);
    await press('Tout désélectionner');
    expect(chosen()).toEqual([]);
    await choose('a.zip');
    expect(screen.getByRole('button', { name: 'Tout sélectionner' })).toBeOnTheScreen();
  });
});

describe('sortir', () => {
  const isOut = () => {
    expect(boxes()).toEqual([]);
    expect(title()).toBe('Mes fichiers');
    expect(screen.getByRole('button', { name: SEND })).toBeOnTheScreen();
  };

  it('« Annuler »', async () => {
    await startConnected();
    await choose('a.zip', 'b.zip');
    await press('Annuler');
    isOut();
    await startFromMenu(); // rien n'est resté choisi
    expect(chosen()).toEqual([]);
  });

  it('le bouton retour d’Android, sans changer de dossier', async () => {
    await startConnected();
    await open('Photos');
    await choose('plage.jpg');
    await pressBack();
    expect(boxes()).toEqual([]);
    expect(title()).toBe('Photos');
    await pressBack();
    isOut();
  });

  it('le bouton retour d’Android, avant de fermer la recherche', async () => {
    await startConnected();
    await press('Rechercher');
    await type('Rechercher dans ce dossier', 'zip');
    await choose('a.zip');
    await pressBack();
    expect(boxes()).toEqual([]);
    expect(screen.getByLabelText('Rechercher dans ce dossier')).toHaveDisplayValue('zip');
    await pressBack();
    expect(screen.queryByLabelText('Rechercher dans ce dossier')).toBeNull();
  });

  it('le verrouillage', async () => {
    await startConnected({ biometric: true });
    await choose('a.zip', 'b.zip');
    await lock();
    expect(boxes()).toEqual([]);
    await unlock();
    isOut();
  });
});

describe('on n’agit que sur ce qu’on voit', () => {
  it('« Tout sélectionner » ne prend que ce que le filtre montre', async () => {
    await startConnected();
    await press('Menu');
    await press('Trier et filtrer');
    await tap(screen.getByRole('radio', { name: 'Fichiers archivés' }));
    await chooseAll();
    expect(chosen()).toEqual(['a.zip', 'b.zip', 'c.zip']);
    // Le filtre enlevé, les autres fichiers ne sont pas choisis pour autant.
    await press('Enlever le filtre « Fichiers archivés »');
    expect(chosen()).toEqual(['a.zip', 'b.zip', 'c.zip']);
    expect(boxes()).toHaveLength(5);
  });

  it('un fichier caché par la recherche n’est plus choisi, même s’il revient', async () => {
    await startConnected();
    await press('Rechercher');
    await choose('a.zip', 'b.zip', 'notes.txt');
    await type('Rechercher dans ce dossier', 'zip');
    expect(chosen()).toEqual(['a.zip', 'b.zip']);
    await type('Rechercher dans ce dossier', 'b.z');
    expect(title()).toBe('1 fichier choisi');
    await type('Rechercher dans ce dossier', '');
    expect(chosen()).toEqual(['b.zip']);
    await askRecall();
    expect(question()?.title).toBe('Rappeler 1 fichier ?');
    await answer('Rappeler');
    expect(recalled()).toEqual(['b.zip']);
  });

  it('un fichier disparu du serveur n’est plus choisi', async () => {
    await startConnected();
    await choose('a.zip', 'b.zip');
    server.folders[''] = server.folders[''].filter((i) => i.name !== 'a.zip');
    await refresh();
    expect(chosen()).toEqual(['b.zip']);
    expect(title()).toBe('1 fichier choisi');
  });

  it('choix changé pendant la vérification de l’espace : la question suit', async () => {
    await startConnected();
    hangUsage();
    await choose('a.zip', 'b.zip', 'notes.txt');
    await askRecall();
    expect(screen.getByText("Vérification de l'espace…")).toBeOnTheScreen();
    await open('a.zip');
    await open('notes.txt');
    await advance(USAGE_CHECK_MS);
    expect(question()?.title).toBe('Rappeler 1 fichier ?');
    expect(question()?.message).toBe("Il fait 20 Mo. Un rappel ne s'annule pas.");
    await answer('Rappeler');
    expect(recalled()).toEqual(['b.zip']);
  });

  it('« Annuler » pendant la vérification de l’espace : pas de question', async () => {
    await startConnected();
    hangUsage();
    await choose('a.zip');
    await askRecall();
    await press('Annuler');
    await advance(USAGE_CHECK_MS);
    expect(question()).toBeNull();
    expect(recalled()).toEqual([]);
  });
});

describe('rappeler', () => {
  it('demande d’abord : nombre, taille, et que cela ne s’annule pas', async () => {
    await startConnected();
    await choose('a.zip', 'b.zip');
    await askRecall();
    expect(question()).toEqual({
      title: 'Rappeler 2 fichiers ?',
      message: "Ils font 30 Mo. Un rappel ne s'annule pas.",
      answers: ['Annuler', 'Rappeler'],
    });
    expect(recalled()).toEqual([]);
    await answer('Annuler');
    expect(recalled()).toEqual([]);
    expect(chosen()).toEqual(['a.zip', 'b.zip']);
  });

  it('ne prend que les fichiers archivés, et le dit', async () => {
    await startConnected();
    await chooseAll();
    expect(recallButton().props.accessibilityLabel).toBe('Rappeler 3 fichiers');
    await askRecall();
    expect(question()?.title).toBe('Rappeler 3 fichiers ?');
    expect(question()?.message).toContain('Les 2 autres fichiers choisis ne sont pas archivés');
    await answer('Rappeler');
    await advance(0);
    expect(recalled()).toEqual(['a.zip', 'b.zip', 'c.zip']);
  });

  it('un seul fichier pas archivé : au singulier', async () => {
    await startConnected();
    await choose('a.zip', 'notes.txt');
    await askRecall();
    expect(question()?.title).toBe('Rappeler 1 fichier ?');
    expect(question()?.message).toContain('Il fait 10 Mo.');
    expect(question()?.message).toContain("L'autre fichier choisi n'est pas archivé");
  });

  it('que des fichiers pas archivés : bouton éteint', async () => {
    await startConnected();
    await choose('notes.txt', 'en-cours.zip');
    expect(recallButton()).toBeDisabled();
  });

  it('prévient s’ils ne tiennent pas dans le cache', async () => {
    // 1 000 Mo en tout, 10 % de réserve.
    server.usage.used = 850 * MB;
    await startConnected();
    await choose('b.zip', 'c.zip');
    await askRecall();
    expect(question()?.message).not.toContain('Pas assez de place'); // 50 Mo tout juste
    await answer('Annuler');
    await open('a.zip');
    await askRecall();
    expect(question()?.message).toContain(
      "Pas assez de place : le cache du serveur n'a plus que 50 Mo de libre (10 % sont gardés en réserve). Le rappel risque d'échouer."
    );
    await answer('Rappeler'); // prévenu, pas empêché
    expect(recalled()).toHaveLength(3);
  });

  it('cache plein', async () => {
    server.usage.used = 950 * MB;
    await startConnected();
    await choose('a.zip');
    await askRecall();
    expect(question()?.message).toContain("n'a plus de place libre");
  });

  it('réussite : une confirmation, le dossier relu, et l’on ne choisit plus', async () => {
    await startConnected();
    await choose('a.zip', 'notes.txt', 'c.zip');
    await askRecall();
    const before = server.calls.length;
    await answer('Rappeler');
    await advance(0);
    expect(server.calls.slice(before).at(-1)).toBe('GET api/resources/');
    expect(screen.getByText(/^2 rappels demandés\./)).toBeOnTheScreen();
    expect(boxes()).toEqual([]);
    expect(title()).toBe('Mes fichiers');
    expect(screen.getAllByText('Rappel en cours')).toHaveLength(3);
  });

  it('l’avancement se voit, et une seule action à la fois', async () => {
    await startConnected();
    const { replies, reply } = holdReplies('PATCH');
    await choose('a.zip', 'b.zip');
    await askRecall();
    await answer('Rappeler');
    expect(screen.getByText('Rappel de fichiers : 1 sur 2')).toBeOnTheScreen();
    expect(recallButton()).toBeDisabled();
    await tap(recallButton());
    expect(question()).toBeNull();
    expect(replies).toHaveLength(1); // l'un après l'autre
    await reply(200);
    expect(screen.getByText('Rappel de fichiers : 2 sur 2')).toBeOnTheScreen();
    expect(chosen()).toEqual(['b.zip']);
    await reply(200);
    expect(screen.queryByText(/sur 2/)).toBeNull();
    expect(replies).toHaveLength(2);
  });

  it('deux touchers rapides : une seule question', async () => {
    await startConnected();
    await choose('a.zip');
    await tap(recallButton());
    await tap(recallButton());
    await advance(0);
    await answer('Annuler');
    expect(question()).toBeNull();
  });
});

describe('quand cela se passe mal', () => {
  it('un fichier échoue : les autres passent, lui seul reste choisi', async () => {
    await startConnected();
    server.intercept = (method, path) =>
      method === 'PATCH' && path.includes('b.zip') ? { status: 403 } : undefined;
    await choose('a.zip', 'b.zip', 'c.zip');
    await askRecall();
    await answer('Rappeler');
    await advance(0);
    expect(recalled()).toEqual(['a.zip', 'b.zip', 'c.zip']);
    expect(question()).toEqual({
      title: "Tous les rappels n'ont pas été demandés",
      message:
        '2 rappels demandés sur 3. Accès refusé par le serveur (HTTP 403).\n\nCe qui reste à faire est encore choisi.',
      answers: ['OK'],
    });
    await answer('OK');
    expect(chosen()).toEqual(['b.zip']);
    // Et l'on peut réessayer.
    server.intercept = () => undefined;
    await askRecall();
    await answer('Rappeler');
    await advance(0);
    expect(boxes()).toEqual([]);
  });

  it.each([
    ['réseau coupé', () => Promise.reject(new TypeError('Network request failed'))],
    ['serveur indisponible', () => ({ status: 503 })],
  ])('%s : tout s’arrête, le reste est encore choisi', async (_name, fail) => {
    await startConnected();
    server.intercept = (method, path) =>
      method === 'PATCH' && path.includes('b.zip') ? fail() : undefined;
    await choose('a.zip', 'b.zip', 'c.zip');
    await askRecall();
    await answer('Rappeler');
    await advance(0);
    expect(recalled()).toEqual(['a.zip', 'b.zip']);
    expect(question()?.message).toMatch(/^1 rappel/);
    expect(question()?.message).not.toMatch(/http|Network/);
    await answer('OK');
    expect(chosen()).toEqual(['b.zip', 'c.zip']);
  });

  it('session perdue : retour à la connexion, plus aucune demande', async () => {
    await startConnected();
    const { reply } = holdReplies('PATCH');
    await choose('a.zip', 'b.zip', 'c.zip');
    await askRecall();
    await answer('Rappeler');
    server.sessionLost = true;
    server.intercept = () => undefined;
    await reply(401);
    await advance(0);
    expect(await screen.findByText(/Session expirée/)).toBeOnTheScreen();
    expect(question()).toBeNull();
    expect(new Set(recalled())).toEqual(new Set(['a.zip']));
  });

  it('déconnexion au milieu : plus aucune demande, aucun message', async () => {
    await startConnected({ biometric: true });
    const { reply } = holdReplies('PATCH');
    await choose('a.zip', 'b.zip', 'c.zip');
    await askRecall();
    await answer('Rappeler');
    await lock();
    await press('Se déconnecter');
    await answer('Se déconnecter');
    await advance(0);
    const before = server.calls.length;
    await reply(200);
    await advance(1_000);
    expect(server.calls.slice(before)).toEqual([]);
    expect(question()).toBeNull();
    expect(screen.getByText('Se connecter')).toBeOnTheScreen();
  });

  it('« Annuler » au milieu : le fichier en cours se termine, les autres non', async () => {
    await startConnected();
    const { reply } = holdReplies('PATCH');
    await choose('a.zip', 'b.zip', 'c.zip');
    await askRecall();
    await answer('Rappeler');
    await reply(200);
    await press('Annuler');
    expect(boxes()).toEqual([]);
    await reply(200);
    expect(recalled()).toEqual(['a.zip', 'b.zip']);
    expect(screen.getByText('Arrêté : 2 rappels demandés sur 3.')).toBeOnTheScreen();
  });

  it('verrouillage pendant la question : elle vaut « Annuler »', async () => {
    await startConnected({ biometric: true });
    await choose('a.zip', 'b.zip');
    await askRecall();
    await lock();
    expect(question()).toBeNull();
    await unlock();
    expect(question()).toBeNull();
    expect(recalled()).toEqual([]);
    expect(boxes()).toEqual([]);
  });

  it('verrouillage au milieu : le rappel continue, et le dit au déverrouillage', async () => {
    await startConnected({ biometric: true });
    const { reply } = holdReplies('PATCH');
    await choose('a.zip', 'b.zip');
    await askRecall();
    await answer('Rappeler');
    await lock();
    await reply(200);
    await reply(403);
    expect(recalled()).toEqual(['a.zip', 'b.zip']);
    expect(question()).toBeNull();
    await unlock();
    expect(question()?.message).toBe(
      '1 rappel demandé sur 2. Accès refusé par le serveur (HTTP 403).'
    );
  });
});

it('en démo aussi', async () => {
  await startDemo();
  await open('Photos');
  await choose('Été 2.jpg', 'Été 10.jpg', 'Noël 2.jpg');
  await tap(recallButton());
  await advance(DEMO_REPLY_MS);
  expect(question()?.title).toBe('Rappeler 3 fichiers ?');
  await answer('Rappeler');
  await advance(DEMO_REPLY_MS * 3);
  expect(screen.getAllByText('Rappel en cours')).toHaveLength(4);
  expect(boxes()).toEqual([]);
});

it('en démo, un film trop gros pour le cache : prévenu', async () => {
  await startDemo();
  await open('Photos');
  await choose('Mariage, film entier.mp4');
  await tap(recallButton());
  await advance(DEMO_REPLY_MS);
  expect(question()?.message).toContain('Pas assez de place');
});

describe('supprimer', () => {
  const deleteButton = () => screen.getByRole('button', { name: /^Supprimer \d+ fichier/ });
  const deleted = () =>
    server.calls
      .filter((c) => c.startsWith('DELETE'))
      .map((c) => decodeURIComponent(c.slice('DELETE api/resources/'.length)));

  async function askDelete() {
    await tap(deleteButton());
    await advance(0);
  }

  // Ce fichier est devenu un dossier sur le serveur, et la liste est relue.
  async function turnIntoFolder(name: string) {
    server.folders[''] = server.folders[''].map((i) => (i.name === name ? remoteFolder(name) : i));
    await refresh();
  }

  it('une question destructive, qui nomme les fichiers', async () => {
    await startConnected();
    await choose('a.zip', 'notes.txt');
    await askDelete();
    expect(question()).toEqual({
      title: 'Supprimer 2 fichiers ?',
      message: '« a.zip » et « notes.txt » seront supprimés définitivement du serveur.',
      answers: ['Annuler', 'Supprimer'],
    });
  });

  it('un seul fichier : au singulier', async () => {
    await startConnected();
    await choose('a.zip');
    await askDelete();
    expect(question()).toMatchObject({
      title: 'Supprimer 1 fichier ?',
      message: '« a.zip » sera supprimé définitivement du serveur.',
    });
  });

  it.each([
    [5, '« z1 », « z2 », « z3 », « z4 » et « z5 » seront'],
    [6, '« z1 », « z2 », « z3 », « z4 », « z5 » et 1 autre seront'],
    [17, '« z1 », « z2 », « z3 », « z4 », « z5 » et 12 autres seront'],
  ])('%i fichiers : les cinq premiers noms, et le nombre des autres', async (n, message) => {
    const names = Array.from({ length: n }, (_, i) => `z${i + 1}`);
    server.folders[''] = [...names.map((name) => remoteFile(name)), remoteFile('notes.txt')];
    await startConnected();
    await chooseAll();
    await open('notes.txt'); // sauf lui
    await askDelete();
    expect(question()?.title).toBe(`Supprimer ${n} fichiers ?`);
    expect(question()?.message).toContain(message);
    await answer('Supprimer');
    await advance(0);
    // Les requêtes, une à une : ce que la question annonçait, rien d'autre.
    expect(deleted()).toEqual(names);
  });

  it('réussite : confirmée, le dossier et l’espace relus', async () => {
    await startConnected();
    await choose('a.zip', 'notes.txt');
    await askDelete();
    const before = server.calls.length;
    await answer('Supprimer');
    await advance(0);
    expect(server.calls.slice(before)).toEqual([
      'DELETE api/resources/a.zip',
      'DELETE api/resources/notes.txt',
      'GET api/usage',
      'GET api/resources/',
    ]);
    expect(screen.getByText('2 fichiers supprimés.')).toBeOnTheScreen();
    expect(screen.queryByText('a.zip')).toBeNull();
    expect(screen.getByText('b.zip')).toBeOnTheScreen();
    expect(boxes()).toEqual([]);
  });

  it('refusée : aucune requête, le choix reste', async () => {
    await startConnected();
    await choose('a.zip', 'b.zip');
    await askDelete();
    await answer('Annuler');
    expect(deleted()).toEqual([]);
    expect(chosen()).toEqual(['a.zip', 'b.zip']);
  });

  it('verrouillage pendant la question : aucune requête', async () => {
    await startConnected({ biometric: true });
    await choose('a.zip', 'b.zip');
    await askDelete();
    await lock();
    expect(question()).toBeNull();
    await unlock();
    expect(question()).toBeNull();
    expect(deleted()).toEqual([]);
  });

  it('rien de choisi : bouton éteint', async () => {
    await startConnected();
    await startFromMenu();
    expect(deleteButton()).toBeDisabled();
  });

  it('liste changée pendant la question : ni plus, ni moins que l’annoncé', async () => {
    await startConnected();
    await chooseAll();
    await askDelete();
    expect(question()?.title).toBe('Supprimer 5 fichiers ?');
    // Un fichier de plus, et un qui n'est plus là.
    server.folders[''] = [
      ...server.folders[''].filter((i) => i.name !== 'b.zip'),
      remoteFile('nouveau.txt'),
    ];
    await refresh();
    expect(question()?.title).toBe('Supprimer 5 fichiers ?');
    await answer('Supprimer');
    await advance(0);
    expect(deleted()).toEqual(['a.zip', 'b.zip', 'c.zip', 'en-cours.zip', 'notes.txt']);
    expect(screen.getByText('nouveau.txt')).toBeOnTheScreen();
  });

  it('un fichier devenu dossier pendant la question : aucune requête pour lui', async () => {
    await startConnected();
    await choose('a.zip', 'b.zip');
    await askDelete();
    await turnIntoFolder('a.zip');
    await answer('Supprimer');
    await advance(0);
    expect(deleted()).toEqual(['b.zip']);
    expect(question()?.message).toBe(
      "1 fichier supprimé sur 2. « a.zip » n'est pas un fichier de ce dossier."
    );
  });

  it('devenu dossier au milieu de la suppression : pareil', async () => {
    await startConnected();
    const { reply } = holdReplies('DELETE');
    await choose('a.zip', 'b.zip');
    await askDelete();
    await answer('Supprimer');
    await turnIntoFolder('b.zip');
    await reply(200);
    await advance(0);
    expect(deleted()).toEqual(['a.zip']);
  });

  // Réponses qu'un serveur ne devrait jamais donner : la suppression d'un de
  // ces chemins effacerait tout un dossier.
  it.each(['/', '', '//', 'Photos', '//Photos/', '/Photos/plage.jpg', '/Photos/../a.zip'])(
    'fichier annoncé au chemin « %s » : aucune requête',
    async (path) => {
      server.folders[''].push({ ...remoteFile('bizarre'), path });
      await startConnected();
      await choose('bizarre');
      await askDelete();
      await answer('Supprimer');
      await advance(0);
      expect(deleted()).toEqual([]);
      expect(question()?.title).toBe("Tous les fichiers n'ont pas été supprimés");
    }
  );

  it('déjà absent du serveur (404) : compte comme supprimé', async () => {
    await startConnected();
    server.intercept = (method, path) =>
      method === 'DELETE' && path.includes('a.zip') ? { status: 404 } : undefined;
    await choose('a.zip', 'b.zip');
    await askDelete();
    await answer('Supprimer');
    await advance(0);
    expect(question()).toBeNull();
    expect(screen.getByText('2 fichiers supprimés.')).toBeOnTheScreen();
  });

  it('un fichier refusé : les autres sont supprimés, lui reste choisi', async () => {
    await startConnected();
    server.intercept = (method, path) =>
      method === 'DELETE' && path.includes('b.zip') ? { status: 403 } : undefined;
    await choose('a.zip', 'b.zip', 'c.zip');
    await askDelete();
    await answer('Supprimer');
    await advance(0);
    expect(deleted()).toEqual(['a.zip', 'b.zip', 'c.zip']);
    expect(question()?.title).toBe("Tous les fichiers n'ont pas été supprimés");
    expect(question()?.message).toContain('2 fichiers supprimés sur 3.');
    await answer('OK');
    expect(chosen()).toEqual(['b.zip']);
    expect(screen.queryByText('a.zip')).toBeNull();
  });

  it('coupure au milieu : tout s’arrête, le reste est encore choisi', async () => {
    await startConnected();
    const { reply } = holdReplies('DELETE');
    await choose('a.zip', 'b.zip', 'c.zip');
    await askDelete();
    await answer('Supprimer');
    expect(screen.getByText('Suppression de fichiers : 1 sur 3')).toBeOnTheScreen();
    await reply(200);
    expect(screen.getByText('Suppression de fichiers : 2 sur 3')).toBeOnTheScreen();
    server.intercept = () => Promise.reject(new TypeError('Network request failed'));
    await reply(503);
    await advance(0);
    expect(deleted()).toEqual(['a.zip', 'b.zip']);
    expect(question()?.message).toContain('1 fichier supprimé sur 3.');
    await answer('OK');
    expect(chosen()).toEqual(['b.zip', 'c.zip']);
  });

  it('« Annuler » au milieu : les suivants ne sont pas supprimés', async () => {
    await startConnected();
    const { reply } = holdReplies('DELETE');
    await choose('a.zip', 'b.zip', 'c.zip');
    await askDelete();
    await answer('Supprimer');
    await press('Annuler');
    await reply(200);
    await advance(0);
    expect(deleted()).toEqual(['a.zip']);
    expect(screen.getByText('Arrêté : 1 fichier supprimé sur 3.')).toBeOnTheScreen();
  });

  it('déconnexion au milieu : plus aucune suppression', async () => {
    await startConnected({ biometric: true });
    const { reply } = holdReplies('DELETE');
    await choose('a.zip', 'b.zip');
    await askDelete();
    await answer('Supprimer');
    await lock();
    await press('Se déconnecter');
    await answer('Se déconnecter');
    await advance(0);
    const before = server.calls.length;
    await reply(200);
    await advance(1_000);
    expect(server.calls.slice(before)).toEqual([]);
    expect(deleted()).toEqual(['a.zip']);
  });

  it('en démo aussi', async () => {
    await startDemo();
    await open('Photos');
    await choose('Été 1.jpg', 'Noël 2.jpg');
    await askDelete();
    await answer('Supprimer');
    await advance(DEMO_REPLY_MS * 2);
    expect(screen.queryByText('Été 1.jpg')).toBeNull();
    expect(screen.queryByText('Noël 2.jpg')).toBeNull();
    expect(screen.getByText('Été 2.jpg')).toBeOnTheScreen();
    expect(server.calls).toEqual([]);
  });
});
