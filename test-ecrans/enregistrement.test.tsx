// Enregistrer plusieurs fichiers dans un dossier du téléphone.
import { act, screen } from '@testing-library/react-native';
import * as Sharing from 'expo-sharing';
import { LOCK_AFTER_BACKGROUND_MS, LOCK_AFTER_IDLE_MS } from '../src/lockPolicy';
import * as notification from '../src/transferNotification';
import { inCache, phone, phoneFiles, pickerCancelled, putOnPhone } from './faux-fichiers';
import { remoteFile, server } from './faux-serveur';
import {
  advance,
  answer,
  DEMO_UPLOAD_MS,
  hold,
  holdDownload,
  open,
  press,
  question,
  setAppState,
  startConnected,
  startDemo,
  tap,
} from './outils';

const CANCEL = 'Annuler le téléchargement';
const saveButton = () => screen.getByRole('button', { name: /^Enregistrer \d+ fichier/ });
const chosen = () =>
  screen
    .queryAllByRole('checkbox', { checked: true })
    .map((box) => String(box.props.accessibilityLabel).split(', ')[0]);

// Choisit ces fichiers, puis touche « Enregistrer ».
async function save(...names: string[]) {
  const [first, ...others] = names;
  await hold(first);
  for (const name of others) await open(name);
  await tap(saveButton());
  await advance(0);
}

// Le sélecteur de dossier attend ; rend de quoi y choisir le dossier.
function holdPicker() {
  const { pick } = phone;
  let choose!: () => void;
  phone.pick = () => new Promise((resolve) => (choose = () => resolve(pick())));
  return () => act(async () => choose());
}

async function unlock() {
  await press('Déverrouiller');
  await advance(0);
}

beforeEach(() => {
  jest.mocked(Sharing.shareAsync).mockClear();
  server.folders[''] = [
    remoteFile('a.pdf'),
    remoteFile('b.pdf'),
    remoteFile('c.pdf'),
    remoteFile('vieux.pdf', 2_048, 'archived'),
    remoteFile('notes.txt'),
  ];
});

afterEach(() => {
  expect(Sharing.shareAsync).not.toHaveBeenCalled();
  jest.restoreAllMocks();
});

describe('enregistrer', () => {
  it('les fichiers choisis arrivent dans le dossier, l’un après l’autre', async () => {
    const transfers = holdDownload();
    await startConnected();
    await save('a.pdf', 'b.pdf');
    expect(screen.getByText('Enregistrement de « a.pdf »')).toBeOnTheScreen();
    expect(screen.getByText('1 sur 2')).toBeOnTheScreen();
    expect(transfers).toHaveLength(1);
    await transfers[0].progress(512, 1_024);
    expect(screen.getByText('1 sur 2 · 50 % · 512 o sur 1,0 Ko')).toBeOnTheScreen();
    await transfers[0].finish();
    expect(phoneFiles()).toEqual({ 'a.pdf': 'complet' });
    expect(screen.getByText('Enregistrement de « b.pdf »')).toBeOnTheScreen();
    expect(screen.getByText('2 sur 2')).toBeOnTheScreen();
    expect(chosen()).toEqual(['b.pdf']);
    await transfers[1].finish();
    expect(phoneFiles()).toEqual({ 'a.pdf': 'complet', 'b.pdf': 'complet' });
    expect(screen.getByText('2 fichiers enregistrés.')).toBeOnTheScreen();
    expect(screen.queryByText(/^Enregistrement de/)).toBeNull();
    expect(screen.getByRole('header')).toHaveTextContent('Mes fichiers');
    expect(inCache()).toEqual([]);
  });

  it('seulement ceux qui sont disponibles', async () => {
    holdDownload();
    await startConnected();
    await hold('a.pdf');
    await open('vieux.pdf');
    expect(saveButton().props.accessibilityLabel).toBe('Enregistrer 1 fichier');
    await open('a.pdf');
    expect(saveButton()).toBeDisabled();
  });

  it('jamais d’écrasement : deux fois de suite, puis à côté d’un fichier déjà là', async () => {
    const transfers = holdDownload();
    putOnPhone('b.pdf', 'à ne pas perdre');
    const tried: string[] = [];
    phone.beforeCopy = async (name) => void tried.push(name);
    await startConnected();
    for (let i = 0; i < 2; i++) {
      await save('a.pdf', 'b.pdf');
      await transfers.at(-1)!.finish();
      await transfers.at(-1)!.finish();
    }
    expect(Object.keys(phoneFiles()).sort()).toEqual([
      'a (1).pdf',
      'a.pdf',
      'b (1).pdf',
      'b (2).pdf',
      'b.pdf',
    ]);
    expect(phoneFiles()['b.pdf']).toBe('à ne pas perdre');
    expect(inCache()).toEqual([]);
    // Le nom libre est choisi d'avance, pas après une copie refusée.
    expect(tried).toEqual(['a.pdf', 'b (1).pdf', 'a (1).pdf', 'b (2).pdf']);
  });

  it('dossier qui ne dit pas ses noms : pas d’écrasement non plus', async () => {
    const transfers = holdDownload();
    putOnPhone('a.pdf', 'à ne pas perdre');
    phone.namesHidden = true;
    await startConnected();
    await save('a.pdf');
    await transfers[0].finish();
    expect(phoneFiles()).toEqual({ 'a.pdf': 'à ne pas perdre', 'a (1).pdf': 'complet' });
    expect(inCache()).toEqual([]);
  });

  it('nom impossible sur un téléphone : assaini', async () => {
    const transfers = holdDownload();
    server.folders[''].push({ ...remoteFile('x'), name: 'a:b?c.pdf', path: '/a:b?c.pdf' });
    await startConnected();
    await save('a:b?c.pdf');
    await transfers[0].finish();
    expect(Object.keys(phoneFiles())).toEqual(['a_b_c.pdf']);
  });

  it('coupure : le bandeau le dit, le fichier reprend, et tous arrivent complets', async () => {
    const transfers = holdDownload();
    await startConnected();
    await save('a.pdf', 'b.pdf');
    await transfers[0].progress(1_024, 2_048);
    await transfers[0].fail('The network connection was lost.');
    expect(
      screen.getByText('1 sur 2 · Connexion perdue. Reprise dans un instant.')
    ).toBeOnTheScreen();
    await advance(2_000);
    expect(transfers[1].from).toBe('partiel'.length);
    await transfers[1].finish();
    await transfers[2].finish();
    expect(phoneFiles()).toEqual({ 'a.pdf': 'complet', 'b.pdf': 'complet' });
    expect(question()?.message).toBeUndefined();
    expect(inCache()).toEqual([]);
  });

  it('notification : elle suit, sans disparaître entre deux fichiers', async () => {
    const notify = jest.spyOn(notification, 'setTransferNotification');
    const transfers = holdDownload();
    await startConnected();
    notify.mockClear();
    await save('a.pdf', 'b.pdf');
    await transfers[0].finish();
    await transfers[1].progress(512, 1_024);
    const calls = () => notify.mock.calls.filter(([owner]) => owner === 'download');
    expect(calls().at(-1)?.[1]).toEqual({
      title: 'Enregistrement de b.pdf',
      text: '2 sur 2 · 50 %',
      progress: 0.5,
      kind: 'download',
    });
    expect(calls().some(([, info]) => info === null)).toBe(false);
    await transfers[1].finish();
    expect(calls().at(-1)).toEqual(['download', null]);
  });

  it('en démo aussi', async () => {
    await startDemo();
    await open('Documents');
    await save('rapport-mensuel.txt', 'notes-reunion.txt');
    await advance(DEMO_UPLOAD_MS);
    expect(Object.keys(phoneFiles())).toEqual(['notes-reunion.txt', 'rapport-mensuel.txt']);
    expect(inCache()).toEqual([]);
    expect(server.calls).toEqual([]);
  });
});

describe('choix du dossier', () => {
  it('annulé : aucun message, le choix des fichiers reste', async () => {
    const transfers = holdDownload();
    jest.spyOn(phone, 'pick').mockRejectedValueOnce(pickerCancelled());
    await startConnected();
    await save('a.pdf', 'b.pdf');
    expect(question()).toBeNull();
    expect(transfers).toEqual([]);
    expect(chosen()).toEqual(['a.pdf', 'b.pdf']);
    // Et l'on peut recommencer.
    await tap(saveButton());
    await advance(0);
    expect(transfers).toHaveLength(1);
  });

  it('impossible : le dit, sans texte du système', async () => {
    const transfers = holdDownload();
    phone.pick = async () => Promise.reject(new Error('No Activity found to handle Intent'));
    await startConnected();
    await save('a.pdf');
    expect(question()?.title).toBe('Dossier inutilisable');
    expect(question()?.message).not.toMatch(/Activity/);
    expect(transfers).toEqual([]);
  });

  it('deux touchers : un seul sélecteur', async () => {
    holdDownload();
    const pick = jest.spyOn(phone, 'pick').mockReturnValue(new Promise(() => {}));
    await startConnected();
    await save('a.pdf');
    await tap(saveButton());
    expect(pick).toHaveBeenCalledTimes(1);
  });

  it('verrouillée au retour du sélecteur : l’enregistrement se fait quand même', async () => {
    const transfers = holdDownload();
    const choose = holdPicker();
    await startConnected({ biometric: true });
    await save('a.pdf');
    await setAppState('background');
    await advance(LOCK_AFTER_BACKGROUND_MS);
    await setAppState('active');
    await choose();
    await transfers[0].finish();
    expect(phoneFiles()).toEqual({ 'a.pdf': 'complet' });
  });

  it('session perdue pendant le choix : plus rien ne part', async () => {
    const transfers = holdDownload();
    const choose = holdPicker();
    await startConnected();
    await save('a.pdf');
    server.sessionLost = true;
    await act(async () => screen.getByTestId('fichiers').props.refreshControl.props.onRefresh());
    await screen.findByText(/Session expirée/);
    await choose();
    await advance(1_000);
    expect(transfers).toEqual([]);
    expect(phoneFiles()).toEqual({});
  });
});

describe('quand cela se passe mal', () => {
  it('copie refusée (disque plein) : le dit, les autres continuent', async () => {
    const transfers = holdDownload();
    phone.beforeCopy = async (name) => {
      if (name === 'a.pdf') throw new Error('write failed: ENOSPC (No space left on device)');
    };
    await startConnected();
    await save('a.pdf', 'b.pdf');
    await transfers[0].finish();
    await transfers[1].finish();
    expect(phoneFiles()).toEqual({ 'b.pdf': 'complet' });
    expect(question()?.title).toBe("Tous les fichiers n'ont pas été enregistrés");
    expect(question()?.message).toContain(
      "1 fichier enregistré sur 2. « a.pdf » n'a pas pu être copié dans ce dossier (espace plein ?)."
    );
    expect(question()?.message).not.toMatch(/ENOSPC/);
    expect(inCache()).toEqual([]);
    await answer('OK');
    expect(chosen()).toEqual(['a.pdf']);
  });

  it('fichier disparu du serveur : les autres continuent', async () => {
    const transfers = holdDownload();
    await startConnected();
    await save('a.pdf', 'b.pdf');
    await transfers[0].fail('Unable to download a file: HTTP 404');
    await transfers[1].finish();
    expect(phoneFiles()).toEqual({ 'b.pdf': 'complet' });
    expect(question()?.message).toContain('1 fichier enregistré sur 2.');
    expect(inCache()).toEqual([]);
  });

  it('réseau coupé : tout s’arrête, le reste est encore choisi', async () => {
    const transfers = holdDownload();
    await startConnected();
    await save('a.pdf', 'b.pdf', 'c.pdf');
    await transfers[0].finish();
    // Coupé pour de bon : la coupure, puis chacune des 5 reprises (phase 3).
    await transfers[1].fail('The network connection was lost.');
    for (let i = 0; i < 5; i++) {
      expect(question()).toBeNull();
      await advance(30_000);
      await transfers.at(-1)!.fail('The network connection was lost.');
    }
    expect(transfers).toHaveLength(7);
    expect(transfers.slice(1).every(({ url }) => url.endsWith('/b.pdf'))).toBe(true);
    expect(question()?.message).toContain('1 fichier enregistré sur 3.');
    expect(phoneFiles()).toEqual({ 'a.pdf': 'complet' });
    expect(inCache()).toEqual([]);
    await answer('OK');
    expect(chosen()).toEqual(['b.pdf', 'c.pdf']);
  });

  it('un seul téléchargement à la fois', async () => {
    const transfers = holdDownload();
    const pick = jest.spyOn(phone, 'pick');
    await startConnected();
    await open('notes.txt');
    await press('Télécharger et partager');
    await save('a.pdf');
    expect(question()?.message).toContain('Attends la fin du téléchargement de « notes.txt »');
    expect(pick).not.toHaveBeenCalled();
    await answer('OK');
    // Une fois l'autre annulé, plus rien ne l'empêche.
    await press(CANCEL);
    await tap(saveButton());
    await advance(0);
    expect(transfers).toHaveLength(2);
    expect(screen.getByText('Enregistrement de « a.pdf »')).toBeOnTheScreen();
  });
});

describe('annuler', () => {
  it.each([
    ['le bandeau', () => press(CANCEL)],
    ['l’en-tête', () => press('Annuler')],
  ])('par %s : tout s’arrête, ce qui est enregistré le reste', async (_name, cancel) => {
    const transfers = holdDownload();
    await startConnected();
    await save('a.pdf', 'b.pdf', 'c.pdf');
    await transfers[0].finish();
    await transfers[1].progress(512, 1_024);
    expect(inCache()).toHaveLength(1);
    await cancel();
    expect(screen.queryByText(/^Enregistrement de/)).toBeNull();
    expect(screen.getByText('Arrêté : 1 fichier enregistré sur 3.')).toBeOnTheScreen();
    expect(question()).toBeNull();
    expect(inCache()).toEqual([]);
    await transfers[1].finish(); // le transfert s'arrête enfin
    expect(transfers).toHaveLength(2);
    expect(phoneFiles()).toEqual({ 'a.pdf': 'complet' });
    expect(inCache()).toEqual([]);
  });

  it('l’en-tête n’annule pas un téléchargement à partager', async () => {
    const transfers = holdDownload();
    await startConnected();
    await open('notes.txt');
    await press('Télécharger et partager');
    await hold('a.pdf');
    await press('Annuler');
    expect(screen.getByText('Téléchargement de « notes.txt »')).toBeOnTheScreen();
    expect(transfers).toHaveLength(1);
    await press(CANCEL);
  });

  it('pendant une copie : elle se termine, rien ne reste dans le cache', async () => {
    const transfers = holdDownload();
    let finishCopy!: () => void;
    phone.beforeCopy = () => new Promise((resolve) => (finishCopy = resolve));
    await startConnected();
    await save('a.pdf', 'b.pdf');
    await transfers[0].finish();
    await press(CANCEL);
    expect(screen.queryByText(/^Enregistrement de/)).toBeNull();
    await act(async () => finishCopy());
    expect(phoneFiles()).toEqual({ 'a.pdf': 'complet' });
    expect(inCache()).toEqual([]);
    expect(transfers).toHaveLength(1);
    expect(screen.getByText('Arrêté : 1 fichier enregistré sur 2.')).toBeOnTheScreen();
  });

  it('déconnexion : rien ne continue, rien ne reste dans le cache', async () => {
    const transfers = holdDownload();
    await startConnected({ biometric: true });
    await save('a.pdf', 'b.pdf');
    await transfers[0].finish();
    await advance(LOCK_AFTER_IDLE_MS);
    await press('Se déconnecter');
    await answer('Se déconnecter');
    await advance(0);
    await transfers[1].finish();
    expect(transfers).toHaveLength(2);
    expect(phoneFiles()).toEqual({ 'a.pdf': 'complet' });
    expect(inCache()).toEqual([]);
    expect(question()).toBeNull();
  });
});

it('verrouillage au milieu : continue, et rien ne s’ouvre', async () => {
  const transfers = holdDownload();
  await startConnected({ biometric: true });
  await save('a.pdf', 'b.pdf');
  await transfers[0].finish();
  await advance(LOCK_AFTER_IDLE_MS);
  expect(screen.getByText('agOO est verrouillé')).toBeOnTheScreen();
  await transfers[1].fail('Unable to download a file: HTTP 403');
  expect(question()).toBeNull();
  expect(phoneFiles()).toEqual({ 'a.pdf': 'complet' });
  await unlock();
  expect(question()?.message).toContain('1 fichier enregistré sur 2.');
});

it('« Télécharger et partager » un seul fichier n’a pas changé', async () => {
  const transfers = holdDownload();
  await startConnected();
  await open('a.pdf');
  await press('Télécharger et partager');
  await transfers[0].finish();
  expect(Sharing.shareAsync).toHaveBeenCalledTimes(1);
  expect(phoneFiles()).toEqual({});
  jest.mocked(Sharing.shareAsync).mockClear();
});
