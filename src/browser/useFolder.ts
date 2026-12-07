import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler } from 'react-native';
import { isSessionExpiredError, userMessage, type AgooApi, type ResourceItem } from '../agoo';
import { FolderCache } from '../folderCache';
import { parentPath } from '../ui/FolderHeader';

// Dossiers d'abord, puis tri alphabétique.
function byName(a: ResourceItem, b: ResourceItem): number {
  if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
  return a.name.localeCompare(b.name);
}

// Dossier affiché dans l'explorateur : son contenu, et la navigation.
// onRead : un dossier vient d'être lu, le serveur répond donc.
export function useFolder(client: AgooApi, onRead: () => void) {
  const [path, setPath] = useState('');
  const [items, setItems] = useState<ResourceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Dossier affiché et numéro du dernier chargement lancé : une réponse
  // qui arrive pour un autre dossier (navigation rapide) ou après un
  // chargement plus récent est ignorée. La liste n'affiche donc jamais le
  // contenu d'un autre dossier que le dossier en cours.
  const pathRef = useRef(path);
  const loadSeq = useRef(0);
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;
  // Contenu des derniers dossiers ouverts : affiché aussitôt quand on y
  // revient, puis relu sur le serveur (le rafraîchissement se voit en
  // haut de la liste). Lié au client : un nouveau client (nouvelle
  // connexion, autre compte) repart d'un cache vide.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cache = useMemo(() => new FolderCache<ResourceItem>(), [client]);

  const load = useCallback(async () => {
    const target = path;
    // Rechargement demandé par une action lancée dans un dossier qu'on a
    // quitté depuis : sans objet, et il ne doit pas annuler le
    // chargement du dossier en cours.
    if (target !== pathRef.current) return;
    const seq = ++loadSeq.current;
    const isCurrent = () => seq === loadSeq.current && pathRef.current === target;
    setLoading(true);
    setError(null);
    try {
      const list = await client.listResources(target);
      onReadRef.current();
      if (!isCurrent()) return;
      list.sort(byName);
      cache.set(target, list);
      setItems(list);
    } catch (e) {
      if (!isCurrent() || isSessionExpiredError(e)) return;
      setError(userMessage(e));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [client, path, cache]);

  useEffect(() => {
    load();
  }, [load]);

  // Dernière version de load, pour ce qui arrive après coup (envoi terminé,
  // synchronisation finie).
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  // Changement de dossier : la liste prend tout de suite le contenu déjà
  // connu de ce dossier (cache), ou se vide, plutôt que de laisser
  // l'ancien contenu sous le nouveau titre pendant le chargement. Le
  // chargement est signalé dès maintenant : sinon, une liste vide
  // afficherait « Ce dossier est vide » le temps que load démarre.
  const navigate = useCallback(
    (next: string) => {
      if (next === pathRef.current) return;
      pathRef.current = next;
      setItems(cache.get(next) ?? []);
      setError(null);
      setLoading(true);
      setPath(next);
    },
    [cache]
  );

  // Bouton retour Android : remonte d'un dossier ; à la racine, le
  // comportement par défaut (quitter l'app) s'applique. Les feuilles
  // d'actions et le sélecteur de dossier gèrent eux-mêmes le retour.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (pathRef.current === '') return false;
      navigate(parentPath(pathRef.current));
      return true;
    });
    return () => sub.remove();
  }, [navigate]);

  // Contenu d'un dossier modifié (action, envoi terminé) : relu s'il est
  // affiché, sinon oublié du cache, pour être relu à la prochaine visite
  // au lieu de montrer un contenu périmé.
  const folderChanged = useCallback(
    async (folder: string) => {
      if (folder === pathRef.current) await loadRef.current();
      else cache.delete(folder);
    },
    [cache]
  );

  // Dossier modifié, à relire à sa prochaine visite seulement.
  function forget(folder: string) {
    cache.delete(folder);
  }

  // Tous les dossiers ont pu changer (synchronisation).
  async function allFoldersChanged() {
    cache.clear();
    await loadRef.current();
  }

  return {
    path,
    items,
    loading,
    error,
    load,
    navigate,
    folderChanged,
    allFoldersChanged,
    forget,
    // Dossier affiché au moment de l'appel, même dans une action déjà lancée.
    currentPath: () => pathRef.current,
  };
}
