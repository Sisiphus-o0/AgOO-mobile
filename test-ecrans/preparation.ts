// Modules natifs remplacés par des faux, avant chaque fichier de tests.
jest.mock('expo-font', () => ({ useFonts: () => [true, null] }));
jest.mock('expo-system-ui', () => ({ setBackgroundColorAsync: async () => {} }));
jest.mock('expo-secure-store', () => jest.requireActual('./faux-trousseau'));
jest.mock('expo-file-system', () => jest.requireActual('./faux-fichiers'));
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true })),
}));
jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => {}),
}));
jest.mock('expo-screen-capture', () => ({
  preventScreenCaptureAsync: jest.fn(async () => {}),
  allowScreenCaptureAsync: jest.fn(async () => {}),
  enableAppSwitcherProtectionAsync: jest.fn(async () => {}),
  disableAppSwitcherProtectionAsync: jest.fn(async () => {}),
}));
jest.mock('@react-native-vector-icons/ionicons', () => ({ Ionicons: () => null }));
jest.mock('@expo-google-fonts/ibm-plex-sans', () => new Proxy({}, { get: () => 1 }));
