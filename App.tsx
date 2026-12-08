import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { userMessage, type AgooApi, type AgooClient, type AgooConfig } from './src/agoo';
import { useAutoLock } from './src/autoLock';
import { clearDownloads, clearTemporaryFiles, createAgooClient } from './src/files';
import { MockAgooClient } from './src/mockClient';
import BrowserScreen from './src/screens/BrowserScreen';
import LockScreen from './src/screens/LockScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import {
  clearConfig,
  hasSavedConfig,
  isBiometricLockEnabled,
  loadConfig,
  saveConfig,
  UnlockError,
  verifyBiometricUnlock,
} from './src/storage';
import { cancelledUploads } from './src/texts';
import { fontAssets, fonts, makeStyles, useTheme } from './src/theme';
import { setScreenCaptureBlocked } from './src/screenCapture';
import { setTransferNotificationDiscreet } from './src/transferNotification';
import { accountKey, DEMO_ACCOUNT, useUploadQueue } from './src/uploads';

// Trousseau de l'appareil en panne.
const KEYCHAIN_UNREADABLE =
  "Tes identifiants enregistrés n'ont pas pu être lus. Rouvre l'app pour réessayer, ou connecte-toi.";
const KEYCHAIN_NOT_ERASED =
  "Tes identifiants n'ont pas pu être effacés de cet appareil. Pour réessayer, connecte-toi puis déconnecte-toi.";

type Phase = 'checking' | 'locked' | 'connecting' | 'settings' | 'browser';

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export default function App() {
  // Sans la police (échec de chargement), l'app reste utilisable avec la
  // police système.
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  // Thème clair / sombre : suit le réglage du téléphone.
  const theme = useTheme();
  const styles = useStyles();
  const [phase, setPhase] = useState<Phase>('checking');
  const [config, setConfig] = useState<AgooConfig | null>(null);
  const [client, setClient] = useState<AgooApi | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);
  // Message affiché sur l'écran de connexion (échec de la connexion
  // automatique, session expirée...).
  const [loginMessage, setLoginMessage] = useState<string | null>(null);
  // Change pour que l'écran de connexion reparte de zéro (compte oublié).
  const [loginKey, setLoginKey] = useState(0);

  // Verrouillage en cours de session (uniquement si l'utilisateur a choisi
  // de protéger ses identifiants par empreinte ou visage).
  const [lockEnabled, setLockEnabled] = useState(false);
  const [sessionLocked, setSessionLocked] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  // File d'envois : elle part avec le client connecté, s'arrête quand il
  // n'y en a plus (session expirée) et reprend à la reconnexion.
  const uploadAccount = isDemo ? DEMO_ACCOUNT : config ? accountKey(config) : null;
  const uploads = useUploadQueue(client, uploadAccount);

  const { appActive, onActivity } = useAutoLock(
    lockEnabled && !sessionLocked && (phase === 'browser' || phase === 'settings'),
    () => {
      setUnlockError(null);
      setSessionLocked(true);
    }
  );

  // Verrouillage activé : la notification de transfert (Android) ne
  // montre plus le nom des fichiers, et les captures d'écran sont bloquées.
  useEffect(() => {
    setTransferNotificationDiscreet(lockEnabled);
    setScreenCaptureBlocked(lockEnabled);
  }, [lockEnabled]);

  // Fond de la fenêtre native (visible pendant les transitions et derrière
  // les fenêtres modales) accordé au thème.
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(theme.colors.mist).catch(() => {});
  }, [theme]);

  useEffect(() => {
    // Fichiers temporaires laissés par une session précédente
    // (téléchargements déjà partagés, envois interrompus).
    clearTemporaryFiles();
    attemptAutoConnect();
    // Une seule fois, au démarrage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Bouton retour Android sur l'écran verrouillé : sans effet (il ne doit
  // pas naviguer dans les dossiers masqués derrière). Enregistré après celui
  // de l'explorateur, il est appelé en premier.
  useEffect(() => {
    if (!sessionLocked) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [sessionLocked]);

  // Client en cours, lisible hors du rendu (session perdue, plus bas).
  const currentClient = useRef<AgooApi | null>(null);
  function changeClient(next: AgooApi | null) {
    currentClient.current = next;
    setClient(next);
  }

  // Session perdue (le client n'a pas pu la renouveler seul) : retour à
  // l'écran de connexion. Les identifiants restent enregistrés et
  // pré-remplis pour une reconnexion rapide ; le verrouillage reste actif
  // sur cet écran. Celle d'un ancien client (autre compte, reconnexion
  // depuis) ne compte pas.
  function handleSessionExpired(from: AgooClient, message: string) {
    if (from !== currentClient.current) return;
    changeClient(null);
    setLoginMessage(message);
    setPhase('settings');
  }

  async function attemptAutoConnect() {
    setPhase('checking');
    setLockError(null);

    let hasSaved = false;
    try {
      hasSaved = await hasSavedConfig();
    } catch {
      setLoginMessage(KEYCHAIN_UNREADABLE);
    }
    if (!hasSaved) {
      setPhase('settings');
      return;
    }

    let cfg: AgooConfig | null;
    let biometricLock: boolean;
    try {
      // Peut déclencher un prompt biométrique (empreinte/visage).
      cfg = await loadConfig();
      biometricLock = await isBiometricLockEnabled();
    } catch {
      // Prompt annulé/échoué : on propose de réessayer plutôt que de
      // perdre les identifiants enregistrés. Le texte de l'erreur native
      // (technique, en anglais) n'est pas montré.
      setLockError(
        'Déverrouillage annulé ou impossible. Réessaie, ou reconnecte-toi avec « Utiliser un autre compte ».'
      );
      setPhase('locked');
      return;
    }

    if (!cfg) {
      setPhase('settings');
      return;
    }

    setConfig(cfg);
    setLockEnabled(biometricLock);
    setPhase('connecting');
    try {
      const newClient = createAgooClient(cfg, handleSessionExpired);
      await newClient.login();
      uploads.forgetOtherAccounts(accountKey(cfg));
      setIsDemo(false);
      changeClient(newClient);
      setPhase('browser');
    } catch (e: any) {
      setLoginMessage(userMessage(e, 'Connexion impossible.'));
      setPhase('settings');
    }
  }

  // Rejette si l'enregistrement des identifiants échoue (empreinte
  // annulée...) : SettingsScreen affiche alors l'erreur et reste ouvert.
  async function handleConnected(cfg: AgooConfig, newClient: AgooClient, useBiometrics: boolean) {
    await saveConfig(cfg, useBiometrics);
    // Envois d'un autre compte (identifiants remplacés) : abandonnés.
    uploads.forgetOtherAccounts(accountKey(cfg));
    setConfig(cfg);
    setLockEnabled(useBiometrics);
    setIsDemo(false);
    changeClient(newClient);
    setLoginMessage(null);
    setPhase('browser');
  }

  function handleDemo() {
    setIsDemo(true);
    setLockEnabled(false);
    changeClient(new MockAgooClient());
    setPhase('browser');
  }

  async function handleLogout() {
    client?.logout();
    changeClient(null);
    clearDownloads();
    // Envois en attente annulés (ceux du mode démo seulement en quittant
    // la démo : ceux du compte enregistré attendent sa reconnexion).
    uploads.clear(isDemo ? DEMO_ACCOUNT : undefined);
    setSessionLocked(false);
    if (isDemo) {
      // Mode démo : rien n'a été enregistré, on ne touche pas au compte réel.
      setIsDemo(false);
      setPhase('settings');
      return;
    }
    await forgetCredentials();
  }

  // Efface les identifiants, puis revient à l'écran de connexion, qui dit si
  // cela n'a pas marché.
  async function forgetCredentials() {
    let message: string | null = null;
    try {
      await clearConfig();
    } catch {
      message = KEYCHAIN_NOT_ERASED;
    }
    setLockEnabled(false);
    setLockError(null);
    setConfig(null);
    setLoginMessage(message);
    setLoginKey((key) => key + 1);
    setPhase('settings');
  }

  // Ce qui sera perdu en quittant l'écran verrouillé, sans nom de fichier.
  function leaveMessage(condition = ''): string {
    const erased = 'Tes identifiants seront effacés de cet appareil.';
    const n = uploads.getSnapshot().entries.filter((e) => e.account !== DEMO_ACCOUNT).length;
    return n > 0 ? `${erased} ${condition}${cancelledUploads(n)}` : erased;
  }

  // Les envois ne sont abandonnés qu'à la connexion d'un autre compte.
  function otherAccountMessage(): string {
    return leaveMessage('Si tu te connectes à un autre compte, ');
  }

  async function handleUnlock() {
    setUnlocking(true);
    setUnlockError(null);
    try {
      await verifyBiometricUnlock();
      setSessionLocked(false);
      onActivity();
    } catch (e) {
      setUnlockError(e instanceof UnlockError ? e.message : 'Déverrouillage annulé ou échoué.');
    } finally {
      setUnlocking(false);
    }
  }

  if (!fontsLoaded && !fontError) {
    return <View style={styles.center} />;
  }

  // Contenu verrouillé, ou masqué parce que l'app n'est plus au premier plan.
  const hidden = sessionLocked || (lockEnabled && !appActive);

  let screen: React.ReactNode = null;
  if (phase === 'checking' || phase === 'connecting') {
    screen = (
      <View style={styles.center}>
        <ActivityIndicator color={theme.colors.petrol} />
        {phase === 'connecting' && <Text style={styles.connecting}>Connexion…</Text>}
      </View>
    );
  } else if (phase === 'locked') {
    screen = (
      <LockScreen
        busy={false}
        error={lockError}
        onUnlock={attemptAutoConnect}
        leaveLabel="Utiliser un autre compte"
        leaveMessage={otherAccountMessage}
        onLeave={forgetCredentials}
      />
    );
  } else if (phase === 'browser' && client && uploadAccount) {
    const account = isDemo
      ? { name: 'Mode démo', detail: 'Aucun compte connecté' }
      : config
        ? { name: config.login, detail: hostOf(config.baseUrl) }
        : undefined;
    screen = (
      <BrowserScreen
        client={client}
        onLogout={handleLogout}
        isDemo={isDemo}
        account={account}
        locked={sessionLocked}
        hidden={hidden}
        uploads={uploads}
        uploadAccount={uploadAccount}
      />
    );
  } else if (phase === 'settings') {
    screen = (
      <SettingsScreen
        key={loginKey}
        initial={config}
        onConnected={handleConnected}
        onSessionExpired={handleSessionExpired}
        onDemo={handleDemo}
        message={loginMessage}
      />
    );
  }

  return (
    <SafeAreaProvider>
      {/* Chaque contact avec l'écran relance le délai d'inactivité. */}
      <View style={styles.root} onTouchStart={onActivity}>
        <View
          style={styles.root}
          importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
          accessibilityElementsHidden={hidden}
        >
          {screen}
        </View>

        {/* L'écran verrouillé recouvre l'app sans la démonter : dossier
            ouvert et envois en cours sont conservés. Les feuilles d'actions
            et le sélecteur de dossier se ferment d'eux-mêmes (prop locked
            de BrowserScreen). */}
        {sessionLocked && (
          <View style={StyleSheet.absoluteFill}>
            <LockScreen
              busy={unlocking}
              error={unlockError}
              onUnlock={handleUnlock}
              leaveLabel="Se déconnecter"
              leaveMessage={leaveMessage}
              onLeave={handleLogout}
            />
          </View>
        )}

        {/* Masque le contenu dans le sélecteur d'apps quand l'app n'est
            plus au premier plan (au mieux : voir README). */}
        {lockEnabled && !appActive && !sessionLocked && (
          <View style={[StyleSheet.absoluteFill, styles.cover]}>
            <Text style={styles.coverMark}>agOO</Text>
          </View>
        )}
      </View>
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
    </SafeAreaProvider>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  root: { flex: 1, backgroundColor: colors.mist },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: colors.mist,
  },
  connecting: { fontFamily: fonts.medium, fontSize: 15, color: colors.muted },
  cover: { backgroundColor: colors.mist, alignItems: 'center', justifyContent: 'center' },
  coverMark: { fontFamily: fonts.semibold, fontSize: 44, letterSpacing: -1, color: colors.petrol },
}));
