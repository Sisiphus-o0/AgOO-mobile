// Questions et messages de l'app : chacun, ses réponses, et sa fermeture au
// verrouillage. Puis l'écran verrouillé lui-même, qui demande confirmation.
import { act, screen } from '@testing-library/react-native';
import * as Sharing from 'expo-sharing';
import { LOCK_AFTER_IDLE_MS } from '../src/lockPolicy';
import { SYNC_POLL_MS } from '../src/syncWatch';
import { uploadQueue } from '../src/uploads';
import { diskFiles, File, network } from './faux-fichiers';
import { CONFIG, server } from './faux-serveur';
import { hasCredentials, saveCredentials, sensor } from './faux-trousseau';
import {
  advance,
  answer,
  open,
  pickFiles,
  press,
  question,
  startApp,
  startConnected,
} from './outils';

const MB = 1024 ** 2;
const LOCKED = 'agOO est verrouillé';

const pending = () =>
  uploadQueue()
    .getSnapshot()
    .entries.map((e) => e.name);
const deleted = () => server.calls.filter((c) => c.startsWith('DELETE'));
const copies = () => diskFiles().filter((uri) => !uri.endsWith('.json'));
// Feuilles à l'écran : chacune a un fond qui la ferme.
const openSheets = () =>
  screen.queryAllByRole('button', { name: 'Fermer', includeHiddenElements: true }).length;

async function lock() {
  await advance(LOCK_AFTER_IDLE_MS);
  expect(screen.getByText(LOCKED)).toBeOnTheScreen();
}

async function unlock() {
  await press('Déverrouiller');
  await advance(0);
  expect(screen.queryByText(LOCKED)).toBeNull();
}

afterEach(() => jest.restoreAllMocks());

// Transferts natifs qui durent jusqu'à leur annulation.
beforeEach(() => {
  network.upload = (_url, _file, { signal }) =>
    new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new Error('annulé')));
    });
  network.download = () => new Promise(() => {});
});

async function synchronize() {
  await press('Menu');
  await press('Synchroniser maintenant');
  await advance(0);
}

async function remove(file: string) {
  await open(file);
  await press('Supprimer');
}

type Case = {
  title: string;
  // Fait poser la question.
  raise: () => Promise<void>;
  // Réponse qui accepte, et ce qu'elle entraîne ; absente : simple message.
  accept?: string;
  accepted?: () => Promise<void> | void;
  // Réponse qui refuse, et ce qu'elle entraîne.
  refuse: string;
  refused?: () => Promise<void> | void;
};

const cases: Case[] = [
  {
    title: 'Supprimer le fichier ?',
    raise: () => remove('notes.txt'),
    accept: 'Supprimer',
    accepted: () => expect(deleted()).toEqual(['DELETE api/resources/notes.txt']),
    refuse: 'Annuler',
    refused: () => expect(deleted()).toEqual([]),
  },
  {
    title: 'Ce fichier existe déjà',
    raise: async () => {
      await pickFiles({ name: 'notes.txt' });
      await advance(0);
    },
    accept: 'Remplacer',
    accepted: () => expect(pending()).toEqual(['notes.txt']),
    refuse: 'Annuler',
    refused: () => {
      expect(pending()).toEqual([]);
      expect(copies()).toEqual([]);
    },
  },
  {
    title: '2 fichiers existent déjà',
    raise: async () => {
      await pickFiles({ name: 'notes.txt' }, { name: 'budget.ods' }, { name: 'neuf.txt' });
      await advance(0);
    },
    accept: 'Remplacer',
    accepted: () => expect(pending()).toEqual(['neuf.txt', 'notes.txt', 'budget.ods']),
    refuse: 'Ne pas les envoyer',
    refused: () => {
      expect(pending()).toEqual(['neuf.txt']);
      expect(copies()).toHaveLength(1);
    },
  },
  {
    title: 'Pas assez de place dans le cache',
    raise: async () => {
      await pickFiles({ name: 'film.mkv', size: 900 * MB });
      await advance(0);
    },
    accept: 'Envoyer quand même',
    accepted: () => expect(pending()).toEqual(['film.mkv']),
    refuse: 'Annuler',
    refused: () => {
      expect(pending()).toEqual([]);
      expect(copies()).toEqual([]);
    },
  },
  {
    title: 'Des envois ne sont pas terminés',
    raise: async () => {
      await pickFiles({ name: 'photo.jpg' });
      await advance(0);
      await press('Menu');
      await press('Se déconnecter');
    },
    accept: 'Se déconnecter',
    accepted: async () => {
      expect(await screen.findByText('Se connecter')).toBeOnTheScreen();
      expect(pending()).toEqual([]);
      expect(copies()).toEqual([]);
    },
    refuse: 'Annuler',
    refused: () => {
      expect(pending()).toEqual(['photo.jpg']);
      expect(hasCredentials()).toBe(true);
    },
  },
  {
    title: 'Erreur',
    raise: async () => {
      server.intercept = (method) => (method === 'DELETE' ? { status: 500 } : undefined);
      await remove('notes.txt');
      await answer('Supprimer');
    },
    refuse: 'OK',
  },
  {
    title: 'Téléchargement en cours',
    raise: async () => {
      for (const file of ['notes.txt', 'budget.ods']) {
        await open(file);
        await press('Télécharger et partager');
      }
    },
    refuse: 'OK',
  },
  {
    title: 'Téléchargé',
    raise: async () => {
      jest.mocked(Sharing.isAvailableAsync).mockResolvedValueOnce(false);
      network.download = async (_url, destination) => destination;
      await open('notes.txt');
      await press('Télécharger et partager');
      await advance(0);
    },
    refuse: 'OK',
  },
  {
    title: "Impossible d'ajouter à la file d'envoi",
    raise: async () => {
      jest.spyOn(File.prototype, 'copySync').mockImplementation(() => {
        throw new Error('ENOSPC: /data/user/0/fichier');
      });
      await pickFiles({ name: 'photo.jpg' });
      await advance(0);
      expect(question()?.message).toBe(
        'photo.jpg : copie impossible sur le téléphone (espace plein ?)'
      );
    },
    refuse: 'OK',
    refused: () => {
      expect(pending()).toEqual([]);
      expect(copies()).toEqual([]);
    },
  },
  {
    title: 'La synchronisation a échoué',
    raise: async () => {
      await synchronize();
      server.syncResult = 'Status: 3\n';
      await advance(SYNC_POLL_MS);
    },
    refuse: 'OK',
  },
];

describe.each(cases)('« $title »', ({ title, raise, accept, accepted, refuse, refused }) => {
  beforeEach(async () => {
    await startConnected({ biometric: true });
    await raise();
    expect(question()?.title).toBe(title);
    expect(openSheets()).toBe(1);
  });

  it('propose les bonnes réponses', () => {
    expect(question()?.answers).toEqual(accept ? [refuse, accept] : [refuse]);
  });

  it(`« ${refuse} »`, async () => {
    await answer(refuse);
    expect(question()).toBeNull();
    await refused?.();
  });

  if (accept) {
    it(`« ${accept} »`, async () => {
      await answer(accept);
      expect(question()).toBeNull();
      await accepted?.();
    });
  }

  it(`au verrouillage : se ferme, et vaut « ${refuse} »`, async () => {
    await lock();
    expect(question()).toBeNull();
    expect(openSheets()).toBe(0);
    await refused?.();
    await unlock();
    expect(question()).toBeNull();
    await refused?.();
  });
});

describe('jamais deux feuilles à la fois', () => {
  // Suppression dont la réponse du serveur se fait attendre.
  async function slowRemoval() {
    let reply!: (r: { status: number }) => void;
    server.intercept = (method) =>
      method === 'DELETE' ? new Promise((resolve) => (reply = resolve)) : undefined;
    await startConnected({ biometric: true });
    await remove('notes.txt');
    await answer('Supprimer');
    return () => act(async () => reply({ status: 500 }));
  }

  it('une erreur qui arrive pendant que le menu est ouvert attend sa fermeture', async () => {
    const fail = await slowRemoval();
    await press('Menu');
    await fail();
    expect(question()).toBeNull();
    expect(openSheets()).toBe(1);
    await press('Annuler');
    expect(question()?.title).toBe('Erreur');
    expect(openSheets()).toBe(1);
  });

  it('une erreur qui arrive pendant le verrouillage attend le déverrouillage', async () => {
    const fail = await slowRemoval();
    await lock();
    await fail();
    expect(question()).toBeNull();
    await unlock();
    expect(question()?.title).toBe('Erreur');
  });

  it('deux erreurs : l’une après l’autre', async () => {
    const fail = await slowRemoval();
    await synchronize();
    server.syncResult = 'Status: 3\n';
    await advance(SYNC_POLL_MS);
    expect(question()?.title).toBe('La synchronisation a échoué');
    await fail();
    expect(openSheets()).toBe(1);
    await answer('OK');
    expect(question()?.title).toBe('Erreur');
    expect(openSheets()).toBe(1);
    await answer('OK');
    expect(openSheets()).toBe(0);
  });
});

it('session perdue pendant une question : elle est refusée, la copie jetée', async () => {
  let reply!: (r: { status: number }) => void;
  network.upload = () => new Promise((resolve) => (reply = resolve));
  await startConnected();
  await pickFiles({ name: 'neuf.txt' }, { name: 'notes.txt' });
  await advance(0);
  expect(question()?.title).toBe('Ce fichier existe déjà');
  expect(copies()).toHaveLength(2);
  server.sessionLost = true;
  network.upload = async () => ({ status: 401 });
  await act(async () => reply({ status: 401 }));
  expect(await screen.findByText(/Session expirée/)).toBeOnTheScreen();
  expect(question()).toBeNull();
  expect(pending()).toEqual(['neuf.txt']); // déjà en file : il attend la reconnexion
  expect(copies()).toHaveLength(1);
});

describe('« Se déconnecter » depuis l’écran verrouillé', () => {
  it('demande toujours confirmation', async () => {
    await startConnected({ biometric: true });
    await lock();
    await press('Se déconnecter');
    expect(question()).toEqual({
      title: 'Se déconnecter ?',
      message: 'Tes identifiants seront effacés de cet appareil.',
      answers: ['Annuler', 'Se déconnecter'],
    });
    await answer('Annuler');
    expect(screen.getByText(LOCKED)).toBeOnTheScreen();
    expect(hasCredentials()).toBe(true);
    await unlock();
    expect(screen.getByText('notes.txt')).toBeOnTheScreen();
  });

  it('dit combien d’envois seront perdus, sans nom de fichier', async () => {
    await startConnected({ biometric: true });
    await pickFiles({ name: 'secret-a.jpg' }, { name: 'secret-b.jpg' });
    await advance(0);
    await lock();
    await press('Se déconnecter');
    expect(question()?.message).toBe(
      'Tes identifiants seront effacés de cet appareil. 2 envois seront annulés et les fichiers en attente retirés de ce téléphone.'
    );
    await answer('Annuler');
    expect(pending()).toEqual(['secret-a.jpg', 'secret-b.jpg']);

    await press('Se déconnecter');
    await answer('Se déconnecter');
    await advance(0);
    expect(screen.getByText('Se connecter')).toBeOnTheScreen();
    expect(screen.queryByText(LOCKED)).toBeNull();
    expect(hasCredentials()).toBe(false);
    expect(pending()).toEqual([]);
    expect(copies()).toEqual([]);
  });
});

describe('« Utiliser un autre compte » au démarrage', () => {
  async function startLocked() {
    saveCredentials(CONFIG, true);
    sensor.accepts = false;
    await startApp();
    await screen.findByText(LOCKED);
  }

  it('demande toujours confirmation', async () => {
    await startLocked();
    await press('Utiliser un autre compte');
    expect(question()).toEqual({
      title: 'Utiliser un autre compte ?',
      message: 'Tes identifiants seront effacés de cet appareil.',
      answers: ['Annuler', 'Utiliser un autre compte'],
    });
    await answer('Annuler');
    expect(hasCredentials()).toBe(true);
    expect(screen.getByText(LOCKED)).toBeOnTheScreen();

    await press('Utiliser un autre compte');
    await answer('Utiliser un autre compte');
    await advance(0);
    expect(hasCredentials()).toBe(false);
    expect(screen.getByText('Se connecter')).toBeOnTheScreen();
  });

  it('dit combien d’envois seront perdus', async () => {
    await startConnected({ biometric: true });
    await pickFiles({ name: 'photo.jpg' });
    await advance(0);
    await screen.unmount(); // app fermée, puis relancée
    await startLocked();
    await press('Utiliser un autre compte');
    expect(question()?.message).toBe(
      'Tes identifiants seront effacés de cet appareil. Si tu te connectes à un autre compte, 1 envoi sera annulé et les fichiers en attente retirés de ce téléphone.'
    );
  });
});
