// Téléchargement : avancement, annulation, et partage qui attend le
// déverrouillage.
import { screen } from '@testing-library/react-native';
import * as Sharing from 'expo-sharing';
import { LOCK_AFTER_BACKGROUND_MS, LOCK_AFTER_IDLE_MS } from '../src/lockPolicy';
import * as notification from '../src/transferNotification';
import { diskFiles, fileContent, inCache } from './faux-fichiers';
import { loginCount, server } from './faux-serveur';
import {
  advance,
  answer,
  DEMO_REPLY_MS,
  DEMO_UPLOAD_MS,
  holdDownload,
  open,
  press,
  question,
  setAppState,
  startConnected,
  startDemo,
} from './outils';

const CANCEL = 'Annuler le téléchargement';
const shared = () => jest.mocked(Sharing.shareAsync).mock.calls.map(([uri]) => uri);

beforeEach(() => {
  jest.mocked(Sharing.shareAsync).mockClear();
});

async function download(name: string) {
  await open(name);
  await press('Télécharger et partager');
}

describe('avancement', () => {
  it('se voit, puis le fichier est partagé', async () => {
    const transfers = holdDownload();
    await startConnected();
    await download('notes.txt');
    expect(screen.getByText('Téléchargement de « notes.txt »')).toBeOnTheScreen();
    await transfers[0].progress(512, 1_024);
    expect(screen.getByText('50 % · 512 o sur 1,0 Ko')).toBeOnTheScreen();
    await transfers[0].finish();
    expect(screen.queryByText('Téléchargement de « notes.txt »')).toBeNull();
    expect(shared()).toHaveLength(1);
    expect(shared()[0]).toMatch(/\/notes\.txt$/);
    expect(diskFiles()).toContain(shared()[0]);
  });

  it('taille non donnée par le serveur : celle de la liste', async () => {
    const transfers = holdDownload();
    await startConnected();
    await download('notes.txt'); // 2 Ko dans la liste
    await transfers[0].progress(512, -1);
    expect(screen.getByText('25 % · 512 o sur 2,0 Ko')).toBeOnTheScreen();
  });

  it('échec : le dit, et le fichier partiel est supprimé', async () => {
    const transfers = holdDownload();
    await startConnected();
    await download('notes.txt');
    await transfers[0].fail('Unable to download a file: HTTP 404');
    expect(question()?.title).toBe('Erreur');
    expect(inCache()).toEqual([]);
    expect(shared()).toEqual([]);
  });

  it('jeton expiré : renouvelé, le téléchargement repart', async () => {
    const transfers = holdDownload();
    await startConnected();
    await download('notes.txt');
    await transfers[0].fail('Unable to download a file: HTTP 401');
    expect(loginCount()).toBe(2);
    expect(screen.getByText('Téléchargement de « notes.txt »')).toBeOnTheScreen();
    await transfers[1].finish();
    expect(shared()).toHaveLength(1);
    expect(question()).toBeNull();
  });

  it('un seul à la fois', async () => {
    holdDownload();
    await startConnected();
    await download('notes.txt');
    await download('budget.ods');
    expect(question()?.message).toContain('Attends la fin du téléchargement de « notes.txt »');
  });
});

describe('annulation', () => {
  it('sans alerte ni fichier laissé, et un autre part aussitôt', async () => {
    const transfers = holdDownload();
    await startConnected();
    await download('notes.txt');
    await transfers[0].progress(512, 1_024);
    expect(inCache()).toHaveLength(1);
    await press(CANCEL);
    expect(screen.queryByText('Téléchargement de « notes.txt »')).toBeNull();
    expect(question()).toBeNull();
    expect(inCache()).toEqual([]);

    await download('notes.txt'); // le même, tout de suite
    expect(question()).toBeNull();
    expect(transfers).toHaveLength(2);
    // Le premier s'arrête enfin : il ne touche pas au fichier du second.
    await transfers[0].fail('cancelled');
    expect(inCache()).toHaveLength(1);
    await transfers[1].finish();
    expect(shared()).toHaveLength(1);
    expect(diskFiles()).toContain(shared()[0]);
  });

  it('en démo aussi', async () => {
    await startDemo();
    await download('inventaire.csv');
    await advance(DEMO_REPLY_MS);
    await press(CANCEL);
    await advance(DEMO_UPLOAD_MS);
    expect(shared()).toEqual([]);
    expect(question()).toBeNull();
    await download('inventaire.csv');
    await advance(DEMO_UPLOAD_MS);
    expect(shared()).toHaveLength(1);
  });

  it('déconnexion : le transfert s’arrête, rien n’est partagé', async () => {
    const transfers = holdDownload();
    await startConnected();
    await download('notes.txt');
    await press('Menu');
    await press('Se déconnecter');
    expect(inCache()).toEqual([]);
    await transfers[0].finish();
    expect(shared()).toEqual([]);
    expect(inCache()).toEqual([]);
  });

  it('session perdue : le transfert s’arrête, rien n’est partagé', async () => {
    const transfers = holdDownload();
    await startConnected();
    await download('notes.txt');
    server.sessionLost = true;
    await open('Photos');
    expect(await screen.findByText(/Session expirée/)).toBeOnTheScreen();
    await transfers[0].finish();
    expect(shared()).toEqual([]);
    expect(question()).toBeNull();
  });
});

describe('app verrouillée pendant le téléchargement', () => {
  it('le partage attend le déverrouillage', async () => {
    const transfers = holdDownload();
    await startConnected({ biometric: true });
    await download('notes.txt');
    await advance(LOCK_AFTER_IDLE_MS);
    expect(screen.getByText('agOO est verrouillé')).toBeOnTheScreen();
    await transfers[0].finish();
    expect(shared()).toEqual([]);
    await press('Déverrouiller');
    await advance(0);
    expect(shared()).toHaveLength(1);
  });

  it('terminé en arrière-plan : rien ne s’ouvre avant le déverrouillage', async () => {
    const transfers = holdDownload();
    await startConnected({ biometric: true });
    await download('notes.txt');
    await setAppState('background');
    await transfers[0].finish();
    expect(shared()).toEqual([]);
    await advance(LOCK_AFTER_BACKGROUND_MS);
    await setAppState('active');
    expect(shared()).toEqual([]);
    await press('Déverrouiller');
    await advance(0);
    expect(shared()).toHaveLength(1);
  });

  it('déconnexion depuis l’écran verrouillé : rien n’est partagé ni gardé', async () => {
    const transfers = holdDownload();
    await startConnected({ biometric: true });
    await download('notes.txt');
    await advance(LOCK_AFTER_IDLE_MS);
    await transfers[0].finish();
    await press('Se déconnecter');
    await answer('Se déconnecter');
    await advance(0);
    expect(shared()).toEqual([]);
    expect(inCache()).toEqual([]);
  });

  it('sans verrouillage, un téléchargement terminé en arrière-plan se partage aussitôt', async () => {
    const transfers = holdDownload();
    await startConnected();
    await download('notes.txt');
    await setAppState('background');
    await transfers[0].finish();
    expect(shared()).toHaveLength(1);
  });
});

describe('coupure (phase 3)', () => {
  const CUT = 'The network connection was lost.';
  const WAITING = 'Connexion perdue. Reprise dans un instant.';

  it('le bandeau et la notification le disent, puis le téléchargement reprend où il en était', async () => {
    const notify = jest.spyOn(notification, 'setTransferNotification');
    const transfers = holdDownload();
    await startConnected();
    await download('notes.txt');
    await transfers[0].progress(1_024, 2_048);
    await transfers[0].fail(CUT);
    expect(screen.getByText(WAITING)).toBeOnTheScreen();
    expect(notify).toHaveBeenLastCalledWith('download', {
      title: 'Téléchargement de notes.txt',
      text: WAITING,
      progress: null,
      kind: 'download',
    });
    expect(question()).toBeNull();
    expect(inCache()).toHaveLength(1); // le fichier partiel, gardé

    await advance(2_000);
    expect(transfers).toHaveLength(2);
    expect(transfers[1].from).toBe('partiel'.length);
    expect(server.calls.at(-1)).toBe('GET api/resources/notes.txt');
    expect(screen.queryByText(WAITING)).toBeNull();
    await transfers[1].finish();
    expect(shared()).toHaveLength(1);
    expect(fileContent(shared()[0])).toBe('complet');
    expect(question()).toBeNull();
  });

  it('annulé pendant l’attente : rien ne reste, plus rien ne part', async () => {
    const transfers = holdDownload();
    await startConnected();
    await download('notes.txt');
    await transfers[0].fail(CUT);
    const calls = server.calls.length;
    await press(CANCEL);
    await advance(60_000);
    expect(transfers).toHaveLength(1);
    expect(server.calls).toHaveLength(calls);
    expect(inCache()).toEqual([]);
    expect(question()).toBeNull();
  });
});

describe('notification Android', () => {
  it('suit l’avancement, et disparaît à l’annulation', async () => {
    const notify = jest.spyOn(notification, 'setTransferNotification');
    const transfers = holdDownload();
    await startConnected();
    await download('notes.txt');
    await transfers[0].progress(512, 1_024);
    expect(notify).toHaveBeenLastCalledWith('download', {
      title: 'Téléchargement de notes.txt',
      text: '50 %',
      progress: 0.5,
      kind: 'download',
    });
    await press(CANCEL);
    expect(notify).toHaveBeenLastCalledWith('download', null);
  });
});
