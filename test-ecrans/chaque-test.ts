// Avant et après chaque test d'écran : horloge simulée (les attentes de la
// démo ne durent rien), état remis à zéro, et aucune requête réseau imprévue.
import { resetFakeFiles } from './faux-fichiers';
import { resetFakeServer, server } from './faux-serveur';
import { resetKeychain } from './faux-trousseau';

// Le faux du paquet importe @jest/globals : il ne se charge pas plus tôt.
jest.mock('react-native-safe-area-context', () => {
  const mock = jest.requireActual('react-native-safe-area-context/jest/mock');
  return { __esModule: true, ...(mock.default ?? mock) };
});

beforeEach(() => {
  jest.useFakeTimers();
  resetFakeFiles();
  resetKeychain();
  resetFakeServer();
});

afterEach(() => {
  expect(server.unexpected).toEqual([]);
});
