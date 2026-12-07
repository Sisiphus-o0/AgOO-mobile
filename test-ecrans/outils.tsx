// Outils des tests d'écran : gestes et lectures, tels que les ferait la
// personne qui tient le téléphone. Les tests passent par App et par les
// textes visibles, jamais par l'intérieur des composants.
import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import type { TestInstance } from 'test-renderer';
import * as DocumentPicker from 'expo-document-picker';
import React from 'react';
import { Alert, AppState, DeviceEventEmitter, type AppStateStatus } from 'react-native';
import App from '../App';
import { uploadQueue } from '../src/uploads';
import { putFile } from './faux-fichiers';
import { CONFIG } from './faux-serveur';
import { saveCredentials } from './faux-trousseau';

// --- Démarrage ---

const appStateListeners = new Set<(state: AppStateStatus) => void>();
const alert = jest.spyOn(Alert, 'alert');

beforeEach(() => {
  alert.mockReset();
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

// --- Questions (alertes) ---

// Dernière question posée, ou null.
export function question(): { title: string; message: string; answers: string[] } | null {
  const call = alert.mock.calls.at(-1);
  if (!call) return null;
  const [title, message = '', buttons = []] = call;
  return { title, message, answers: buttons.map((b) => b.text ?? '') };
}

export async function answer(text: string): Promise<void> {
  const button = alert.mock.calls.at(-1)?.[2]?.find((b) => b.text === text);
  if (!button) throw new Error(`aucune réponse « ${text} » à la question posée`);
  alert.mockClear();
  await act(async () => {
    button.onPress?.();
  });
}
