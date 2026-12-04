import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { AgooApi, AgooClient, AgooConfig } from './src/agoo';
import { clearDownloads, clearTemporaryFiles, createAgooClient } from './src/files';
import { MockAgooClient } from './src/mockClient';
import BrowserScreen from './src/screens/BrowserScreen';
import LockScreen from './src/screens/LockScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import { clearConfig, hasSavedConfig, loadConfig, saveConfig } from './src/storage';

type Phase = 'checking' | 'locked' | 'connecting' | 'settings' | 'browser';

export default function App() {
  const [phase, setPhase] = useState<Phase>('checking');
  const [config, setConfig] = useState<AgooConfig | null>(null);
  const [client, setClient] = useState<AgooApi | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);
  // Message affiché sur l'écran de connexion (échec de la connexion
  // automatique, session expirée...).
  const [loginMessage, setLoginMessage] = useState<string | null>(null);

  useEffect(() => {
    // Fichiers temporaires laissés par une session précédente
    // (téléchargements déjà partagés, envois interrompus).
    clearTemporaryFiles();
    attemptAutoConnect();
  }, []);

  // Session perdue (jeton expiré, ou reconnexion impossible après le
  // réveil du serveur) : retour à l'écran de connexion. Les identifiants
  // restent enregistrés et pré-remplis pour une reconnexion rapide.
  function handleSessionExpired(message: string) {
    setClient(null);
    setLoginMessage(message);
    setPhase('settings');
  }

  async function attemptAutoConnect() {
    setPhase('checking');
    setLockError(null);

    const hasSaved = await hasSavedConfig();
    if (!hasSaved) {
      setPhase('settings');
      return;
    }

    let cfg: AgooConfig | null;
    try {
      // Peut déclencher un prompt biométrique (empreinte/visage).
      cfg = await loadConfig();
    } catch (e: any) {
      // Prompt annulé/échoué : on propose de réessayer plutôt que de
      // perdre les identifiants enregistrés.
      setLockError(e?.message ?? "Authentification annulée ou échouée");
      setPhase('locked');
      return;
    }

    if (!cfg) {
      setPhase('settings');
      return;
    }

    setConfig(cfg);
    setPhase('connecting');
    try {
      const newClient = createAgooClient(cfg, handleSessionExpired);
      await newClient.login();
      setIsDemo(false);
      setClient(newClient);
      setPhase('browser');
    } catch (e: any) {
      setLoginMessage(e?.message ?? String(e));
      setPhase('settings');
    }
  }

  // Rejette si l'enregistrement des identifiants échoue (empreinte
  // annulée...) : SettingsScreen affiche alors l'erreur et reste ouvert.
  async function handleConnected(cfg: AgooConfig, newClient: AgooClient, useBiometrics: boolean) {
    await saveConfig(cfg, useBiometrics);
    setConfig(cfg);
    setIsDemo(false);
    setClient(newClient);
    setLoginMessage(null);
    setPhase('browser');
  }

  function handleDemo() {
    setIsDemo(true);
    setClient(new MockAgooClient());
    setPhase('browser');
  }

  async function handleLogout() {
    client?.logout();
    setClient(null);
    clearDownloads();
    if (isDemo) {
      // Mode démo : rien n'a été enregistré, on ne touche pas au compte réel.
      setIsDemo(false);
      setPhase('settings');
      return;
    }
    await clearConfig();
    setConfig(null);
    setLoginMessage(null);
    setPhase('settings');
  }

  async function handleUseAnotherAccount() {
    await clearConfig();
    setConfig(null);
    setLockError(null);
    setPhase('settings');
  }

  let screen: React.ReactNode = null;
  if (phase === 'checking' || phase === 'connecting') {
    screen = (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  } else if (phase === 'locked') {
    screen = (
      <LockScreen
        busy={false}
        error={lockError}
        onUnlock={attemptAutoConnect}
        onUseAnotherAccount={handleUseAnotherAccount}
      />
    );
  } else if (phase === 'browser' && client) {
    screen = <BrowserScreen client={client} onLogout={handleLogout} isDemo={isDemo} />;
  } else if (phase === 'settings') {
    screen = (
      <SettingsScreen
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
      {screen}
      <StatusBar style="auto" />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
