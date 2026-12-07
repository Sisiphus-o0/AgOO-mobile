// Synchronisation : lancée depuis le menu, suivie jusqu'à sa fin.
import { screen } from '@testing-library/react-native';
import { SYNC_MAX_MS, SYNC_POLL_MS } from '../src/syncWatch';
import { remoteFile, server, SYNC_STATUS } from './faux-serveur';
import { advance, press, question, setAppState, startConnected, startDemo } from './outils';

const DONE = 'Synchronisation terminée.';
const polls = () => server.calls.filter((c) => c.startsWith(`GET ${SYNC_STATUS}`));

async function synchronize() {
  await press('Menu');
  await press('Synchroniser maintenant');
  await screen.findByText(/^Synchronisation lancée/);
}

it('lancement : ne promet pas que le serveur préviendra', async () => {
  await startConnected();
  await synchronize();
  expect(screen.queryByText(/te préviendra/)).toBeNull();
});

it('finie : une confirmation, puis le dossier et l’espace relus', async () => {
  await startConnected();
  await synchronize();
  await advance(SYNC_POLL_MS);
  expect(polls()).toHaveLength(1);
  expect(screen.queryByText(DONE)).toBeNull();

  server.syncResult = 'Status: 0\n';
  server.folders[''].push(remoteFile('rappelé.txt'));
  const before = server.calls.length;
  await advance(SYNC_POLL_MS);
  expect(screen.getByText(DONE)).toBeOnTheScreen();
  expect(screen.getByText('rappelé.txt')).toBeOnTheScreen();
  expect(server.calls.slice(before)).toEqual(
    expect.arrayContaining(['GET api/resources/', 'GET api/usage'])
  );
  // Toujours le même identifiant, et plus rien ensuite.
  expect(new Set(polls()).size).toBe(1);
  await advance(SYNC_MAX_MS);
  expect(polls()).toHaveLength(2);
});

it('échec : le dit, avec le code', async () => {
  await startConnected();
  await synchronize();
  server.syncResult = 'Status: 3\n';
  await advance(SYNC_POLL_MS);
  expect(question()?.title).toBe('La synchronisation a échoué');
  expect(question()?.message).toContain('code 3');
  expect(screen.queryByText(DONE)).toBeNull();
});

it('abandonnée après 30 minutes : rien à l’écran', async () => {
  await startConnected();
  await synchronize();
  await advance(SYNC_MAX_MS + SYNC_POLL_MS);
  expect(polls()).toHaveLength(SYNC_MAX_MS / SYNC_POLL_MS);
  expect(screen.queryByText(/Synchronisation/)).toBeNull();
  expect(question()).toBeNull();
});

it('en arrière-plan : aucune demande, puis reprise au retour', async () => {
  await startConnected();
  await synchronize();
  await setAppState('background');
  await advance(5 * SYNC_POLL_MS);
  expect(polls()).toHaveLength(0);
  server.syncResult = 'Status: 0\n';
  await setAppState('active');
  await advance(0);
  expect(screen.getByText(DONE)).toBeOnTheScreen();
});

it('serveur en veille : ni réveil, ni message, ni nouvelle demande', async () => {
  await startConnected();
  await synchronize();
  server.asleep = true;
  await advance(5 * SYNC_POLL_MS);
  expect(polls()).toHaveLength(1);
  expect(server.calls).not.toContain('GET réveil');
  expect(question()).toBeNull();
});

it('déconnexion : le suivi s’arrête', async () => {
  await startConnected();
  await synchronize();
  await press('Menu');
  await press('Se déconnecter');
  server.syncResult = 'Status: 3\n';
  await advance(5 * SYNC_POLL_MS);
  expect(polls()).toHaveLength(0);
  expect(question()).toBeNull();
});

it('déconnexion pendant la demande : pas de suivi', async () => {
  let reply!: (r: { status: number }) => void;
  await startConnected();
  server.intercept = (method) =>
    method === 'POST' ? new Promise((resolve) => (reply = resolve)) : undefined;
  await press('Menu');
  await press('Synchroniser maintenant');
  await press('Menu');
  await press('Se déconnecter');
  server.intercept = () => undefined;
  reply({ status: 201 });
  await advance(5 * SYNC_POLL_MS);
  expect(polls()).toHaveLength(0);
  expect(question()).toBeNull();
});

it('une nouvelle synchronisation remplace le suivi précédent', async () => {
  await startConnected();
  await synchronize();
  await advance(SYNC_POLL_MS);
  await synchronize();
  await advance(2 * SYNC_POLL_MS);
  const ids = polls();
  expect(ids).toHaveLength(3);
  expect(ids[1]).not.toBe(ids[0]);
  expect(ids[2]).toBe(ids[1]);
});

it('en démo aussi, la fin est annoncée', async () => {
  await startDemo();
  await synchronize();
  await advance(SYNC_POLL_MS + 1_000);
  expect(screen.getByText(DONE)).toBeOnTheScreen();
});
