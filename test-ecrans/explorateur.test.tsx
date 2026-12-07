// Explorateur en mode démo : navigation, menu d'un fichier, suppression,
// déplacement.
import { screen } from '@testing-library/react-native';
import { NAME_TAKEN_MESSAGE, SAME_FOLDER_MESSAGE } from '../src/agoo';
import { MockAgooClient } from '../src/mockClient';
import { server } from './faux-serveur';
import {
  advance,
  answer,
  DEMO_REPLY_MS,
  DEMO_UPLOAD_MS,
  open,
  press,
  pressBack,
  question,
  startDemo,
  tap,
} from './outils';

const title = () => screen.getByRole('header');

describe('navigation', () => {
  it('la démo s’ouvre sans contacter de serveur', async () => {
    await startDemo();
    expect(title()).toHaveTextContent('Mes fichiers');
    expect(screen.getByText(/aucun serveur contacté/)).toBeOnTheScreen();
    expect(server.calls).toEqual([]);
  });

  it('ouvre un dossier, puis revient par l’en-tête', async () => {
    await startDemo();
    await open('Documents');
    expect(await screen.findByText('rapport-mensuel.txt')).toBeOnTheScreen();
    expect(title()).toHaveTextContent('Documents');
    expect(screen.queryByText('inventaire.csv')).toBeNull();
    await press('Retour à Mes fichiers');
    expect(await screen.findByText('inventaire.csv')).toBeOnTheScreen();
    expect(title()).toHaveTextContent('Mes fichiers');
  });

  it('revient par le bouton retour d’Android', async () => {
    await startDemo();
    await open('Sauvegardes');
    await screen.findByText('sauvegarde-2024.txt');
    await pressBack();
    expect(await screen.findByText('inventaire.csv')).toBeOnTheScreen();
  });
});

describe('menu d’un fichier', () => {
  it('fichier en ligne : télécharger, déplacer, supprimer', async () => {
    await startDemo();
    await open('inventaire.csv');
    for (const name of ['Télécharger et partager', 'Déplacer vers un autre dossier', 'Supprimer']) {
      expect(screen.getByRole('button', { name })).toBeOnTheScreen();
    }
    expect(screen.queryByRole('button', { name: "Rappeler depuis l'archive" })).toBeNull();
    await press('Annuler');
    expect(screen.queryByRole('button', { name: 'Supprimer' })).toBeNull();
  });

  it('fichier archivé : rappeler, pas télécharger', async () => {
    await startDemo();
    await open('Sauvegardes');
    await open('sauvegarde-2024.txt');
    expect(screen.getByRole('button', { name: "Rappeler depuis l'archive" })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Télécharger et partager' })).toBeNull();
    await press("Rappeler depuis l'archive");
    expect(await screen.findByText(/Rappel demandé/)).toBeOnTheScreen();
    expect(await screen.findByText('Rappel en cours')).toBeOnTheScreen();
  });

  it('suppression confirmée : le fichier disparaît', async () => {
    await startDemo();
    await open('inventaire.csv');
    await press('Supprimer');
    expect(question()).toEqual({
      title: 'Supprimer le fichier ?',
      message: '« inventaire.csv » sera supprimé définitivement du serveur.',
      answers: ['Annuler', 'Supprimer'],
    });
    await answer('Supprimer');
    expect(await screen.findByText('« inventaire.csv » a été supprimé.')).toBeOnTheScreen();
    await advance(DEMO_REPLY_MS);
    expect(screen.queryByText('inventaire.csv')).toBeNull();
    expect(screen.getByText('config.json')).toBeOnTheScreen();
  });

  it('suppression annulée : le fichier reste', async () => {
    await startDemo();
    await open('inventaire.csv');
    await press('Supprimer');
    await answer('Annuler');
    await advance(5_000);
    expect(screen.getByText('inventaire.csv')).toBeOnTheScreen();
  });
});

describe('déplacement', () => {
  async function chooseFolderFor(file: string) {
    await open(file);
    await press('Déplacer vers un autre dossier');
    await screen.findByText(`Choisis le dossier où déplacer « ${file} ».`);
    await advance(DEMO_REPLY_MS);
  }

  // Le sélecteur de dossier recouvre l'explorateur : ses lignes sont les
  // dernières.
  async function enter(folder: string) {
    const rows = screen.getAllByRole('button', { name: `${folder}, Dossier` });
    await tap(rows.at(-1)!);
    await advance(DEMO_REPLY_MS);
  }

  const here = (folder: string) =>
    screen.getByRole('button', { name: `Déplacer dans « ${folder} »` });

  it('bouton désactivé dans le dossier du fichier, avec la raison', async () => {
    await startDemo();
    await chooseFolderFor('inventaire.csv');
    expect(here('Mes fichiers')).toBeDisabled();
    expect(screen.getByText(SAME_FOLDER_MESSAGE)).toBeOnTheScreen();
    await enter('Documents');
    expect(here('Documents')).toBeEnabled();
    expect(screen.queryByText(SAME_FOLDER_MESSAGE)).toBeNull();
    // Retour dans son dossier : de nouveau désactivé.
    await press('Retour à Mes fichiers');
    await advance(DEMO_REPLY_MS);
    expect(here('Mes fichiers')).toBeDisabled();
  });

  it('depuis un sous-dossier sans dossier : raison affichée, sans invitation à déplacer', async () => {
    await startDemo();
    await open('Documents');
    await chooseFolderFor('rapport-mensuel.txt');
    expect(here('Documents')).toBeDisabled();
    expect(screen.getByText('Aucun sous-dossier')).toBeOnTheScreen();
    expect(screen.queryByText('Tu peux déplacer le fichier ici.')).toBeNull();
  });

  it('vers un autre dossier : le fichier y est', async () => {
    await startDemo();
    await chooseFolderFor('inventaire.csv');
    await enter('Documents');
    await press('Déplacer dans « Documents »');
    expect(await screen.findByText('« inventaire.csv » a été déplacé.')).toBeOnTheScreen();
    await advance(DEMO_REPLY_MS);
    expect(screen.queryByText('inventaire.csv')).toBeNull();
    await open('Documents');
    expect(await screen.findByText('inventaire.csv')).toBeOnTheScreen();
  });

  it('annulé ou terminé : les autres menus s’ouvrent toujours', async () => {
    await startDemo();
    await chooseFolderFor('inventaire.csv');
    await press('Annuler');
    await chooseFolderFor('inventaire.csv');
    await enter('Documents');
    await press('Déplacer dans « Documents »');
    await advance(DEMO_REPLY_MS);
    await open('config.json');
    expect(screen.getByRole('button', { name: 'Supprimer' })).toBeOnTheScreen();
  });

  it('la démo refuse comme le vrai client', async () => {
    const client = new MockAgooClient();
    const move = async (source: string, destination: string) => {
      const result = client.moveFile(source, destination).then(
        () => null,
        (e: Error) => e.message
      );
      await jest.advanceTimersByTimeAsync(DEMO_REPLY_MS);
      return result;
    };
    for (const destination of ['Documents', '/Documents', 'Documents/', '//Documents//']) {
      expect(await move('/Documents/rapport-mensuel.txt', destination)).toBe(SAME_FOLDER_MESSAGE);
    }
    expect(await move('/config.json', '/')).toBe(SAME_FOLDER_MESSAGE);
    expect(await move('/config.json', 'Documents')).toBeNull();
    // Envoyé de nouveau à la racine, il ne peut plus aller dans Documents.
    const sent = client.uploadFile('config.json', 'file:///cache/x');
    await jest.advanceTimersByTimeAsync(DEMO_UPLOAD_MS);
    await sent;
    expect(await move('/config.json', 'Documents')).toBe(NAME_TAKEN_MESSAGE);
  });
});
