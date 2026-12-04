import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AgooApi, AgooClient, AgooConfig } from './src/agoo';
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
  const [autoLoginError, setAutoLoginError] = useState<string | null>(null);

  useEffect(() => {
    attemptAutoConnect();
  }, []);

  // Le jeton a expiré côté serveur : on revient à l'écran de connexion,
  // les identifiants restent enregistrés pour une reconnexion rapide.
  function handleSessionExpired() {
    setClient(null);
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
      const newClient = new AgooClient(cfg, handleSessionExpired);
      await newClient.login();
      setIsDemo(false);
      setClient(newClient);
      setPhase('browser');
    } catch (e: any) {
      setAutoLoginError(e?.message ?? String(e));
      setPhase('settings');
    }
  }

  async function handleConnected(cfg: AgooConfig, newClient: AgooClient, useBiometrics: boolean) {
    await saveConfig(cfg, useBiometrics);
    setConfig(cfg);
    setIsDemo(false);
    setClient(newClient);
    setAutoLoginError(null);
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
    if (isDemo) {
      // Mode démo : rien n'a été enregistré, on ne touche pas au compte réel.
      setIsDemo(false);
      setPhase('settings');
      return;
    }
    await clearConfig();
    setConfig(null);
    setAutoLoginError(null);
    setPhase('settings');
  }

  async function handleUseAnotherAccount() {
    await clearConfig();
    setConfig(null);
    setLockError(null);
    setPhase('settings');
  }

  if (phase === 'checking' || phase === 'connecting') {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <>
      {phase === 'locked' && (
        <LockScreen
          busy={false}
          error={lockError}
          onUnlock={attemptAutoConnect}
          onUseAnotherAccount={handleUseAnotherAccount}
        />
      )}
      {phase === 'browser' && client && (
        <BrowserScreen client={client} onLogout={handleLogout} isDemo={isDemo} />
      )}
      {phase === 'settings' && (
        <SettingsScreen
          initial={config}
          onConnected={handleConnected}
          onSessionExpired={handleSessionExpired}
          onDemo={handleDemo}
          autoLoginError={autoLoginError}
        />
      )}
      <StatusBar style="auto" />
    </>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
