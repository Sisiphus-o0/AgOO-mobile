// Outils des tests d'écran : gestes et lectures, tels que les ferait la
// personne qui tient le téléphone. Les tests passent par App et par les
// textes visibles, jamais par l'intérieur des composants.
import { act, fireEvent, render, screen, userEvent, within } from '@testing-library/react-native';
import type { TestInstance } from 'test-renderer';
import * as DocumentPicker from 'expo-document-picker';
import React from 'react';
import { AppState, DeviceEventEmitter, type AppStateStatus } from 'react-native';
import App from '../App';
import { uploadQueue } from '../src/uploads';
import { File, network, putFile } from './faux-fichiers';
import { CONFIG } from './faux-serveur';
import { saveCredentials } from './faux-trousseau';

// --- Démarrage ---

const appStateListeners = new Set<(state: AppStateStatus) => void>();

beforeEach(() => {
  appStateListeners.clear();
  AppState.currentState = 'active';
  jest.mocked(AppState.addEventListener).mockImplementation((_type, listener) => {
    const onChange = listener as (state: AppStateStatus) => void;
    appStateListeners.add(onChange);
    return { remove: () => appStateListeners.delete(onChange) } as never;
  });
});

// La file d'envois est unique dans l'app : elle est vidée entre deux tests, et
// l'envoi en cours a le temps de s'arrêter.
afterEach(async () => {
  uploadQueue().clear();
  await advance(DEMO_REPLY_MS);
});

export async function startApp(): Promise<void> {
  await render(<App />);
  await advance(0);
}

// Démo ouverte sur « Mes fichiers ».
export async function startDemo(): Promise<void> {
  await startApp();
  await press('Essayer la démo, sans compte');
  await screen.findByText('inventaire.csv');
}

// Compte enregistré, connecté, ouvert sur « Mes fichiers ».
export async function startConnected({ biometric = false } = {}): Promise<void> {
  saveCredentials(CONFIG, biometric);
  await startApp();
  await screen.findByText('notes.txt');
}

// --- Gestes ---

// Touche un élément, comme un doigt (userEvent) : contrairement à
// fireEvent.press, n'attend pas la fin de l'action lancée (envoi...), que
// l'horloge simulée ne ferait jamais arriver.
export async function tap(element: TestInstance): Promise<void> {
  await userEvent.press(element);
}

export async function press(name: string | RegExp): Promise<void> {
  await tap(screen.getByRole('button', { name }));
}

export async function type(label: string, text: string): Promise<void> {
  await fireEvent.changeText(screen.getByLabelText(label), text);
}

// Touche un fichier ou un dossier de la liste.
export async function open(name: string): Promise<void> {
  await tap(await screen.findByText(name));
}

// Appui long sur un fichier ou un dossier de la liste.
export async function hold(name: string): Promise<void> {
  await userEvent.longPress(await screen.findByText(name));
}

export async function pressBack(): Promise<void> {
  await act(async () => {
    DeviceEventEmitter.emit('hardwareBackPress');
  });
}

// Choisit des fichiers du téléphone avec le bouton « Envoyer ».
export async function pickFiles(...files: { name: string; size?: number }[]): Promise<void> {
  const assets = files.map(({ name, size = 1_000 }) => ({
    name,
    size,
    uri: putFile(`file:///cache/DocumentPicker/${name}`, 'contenu', size),
    lastModified: 0,
  }));
  jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValueOnce({ canceled: false, assets });
  await press('Envoyer des fichiers dans ce dossier');
}

// --- Téléchargements ---

// Transfert natif conduit par le test. Annulé, il laisse un fichier partiel et
// ne répond jamais, comme il arrive sur Android.
export function holdDownload() {
  const transfers: {
    url: string;
    // Reprise : la taille déjà reçue.
    from?: number;
    progress: (received: number, total: number) => Promise<void>;
    finish: () => Promise<void>;
    fail: (message: string) => Promise<void>;
  }[] = [];
  network.download = (url, destination, options) =>
    new Promise((resolve, reject) => {
      // Une reprise complète le fichier partiel déjà là.
      if (!options.resumeFrom) putFile(destination.uri, 'partiel');
      transfers.push({
        url,
        from: options.resumeFrom,
        progress: (bytesWritten, totalBytes) =>
          act(async () => options.onProgress?.({ bytesWritten, totalBytes })),
        finish: () =>
          act(async () => {
            putFile(destination.uri, 'complet');
            resolve(new File(destination.uri));
          }),
        fail: (message) => act(async () => reject(new Error(message))),
      });
    });
  return transfers;
}

// --- Temps et cycle de vie ---

// Durées de la démo, arrondies au-dessus : une réponse (lecture d'un dossier,
// déplacement...), et un envoi, vérification de l'espace comprise.
export const DEMO_REPLY_MS = 1_000;
export const DEMO_UPLOAD_MS = 10_000;

export async function advance(ms: number): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

export async function setAppState(state: AppStateStatus): Promise<void> {
  await act(async () => {
    AppState.currentState = state;
    [...appStateListeners].forEach((listener) => listener(state));
  });
}

// --- Questions ---

// Même derrière l'écran verrouillé.
export const anywhere = { includeHiddenElements: true };

// Question posée, ou null. Elle est cherchée même derrière l'écran verrouillé
// (une fenêtre modale s'affiche par-dessus), et il ne peut y en avoir qu'une.
export function question(): { title: string; message: string; answers: string[] } | null {
  const sheet = screen.queryByTestId('question', anywhere);
  if (!sheet) return null;
  const textIn = (element: TestInstance) =>
    String(within(element).getAllByText(/./, anywhere)[0].props.children);
  const answers = within(sheet).getAllByRole('button', anywhere).map(textIn);
  return {
    title: textIn(sheet),
    message: String(within(sheet).getByTestId('question-message', anywhere).props.children),
    // La réponse qui refuse, en bas de la feuille, d'abord.
    answers: [...answers.slice(-1), ...answers.slice(0, -1)],
  };
}

export async function answer(text: string): Promise<void> {
  const sheet = screen.getByTestId('question');
  await tap(within(sheet).getByRole('button', { name: text }));
}
