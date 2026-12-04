import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { AgooClient, AgooConfig } from '../agoo';
import { biometricsAvailable, isBiometricLockEnabled } from '../storage';

type Props = {
  initial: AgooConfig | null;
  onConnected: (cfg: AgooConfig, client: AgooClient, useBiometrics: boolean) => void;
  onSessionExpired: () => void;
  onDemo: () => void;
  autoLoginError?: string | null;
};

// Reconstruit le lien personnel affiché à partir de la config sauvegardée
// (baseUrl + user), pour pré-remplir le champ unique de l'écran.
function linkFromConfig(cfg: AgooConfig | null): string {
  if (!cfg) return '';
  return `${cfg.baseUrl.replace(/\/+$/, '')}/${cfg.user}`;
}

// Le lien reçu ("https://agoo.saitis.net/xxxxx") doit être découpé en
// baseUrl (origine) + user (segment après le domaine) pour l'API. Un seul
// champ évite la confusion qui menait à des URL mal formées (ex: le lien
// complet collé dans "URL du serveur" + l'identifiant recopié dans un
// second champ "Utilisateur").
function parseLink(link: string): { baseUrl: string; user: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(link.trim());
  } catch {
    return null;
  }
  const user = parsed.pathname.replace(/^\/+|\/+$/g, '');
  if (!user || parsed.protocol !== 'https:') return null;
  return { baseUrl: parsed.origin, user };
}

export default function SettingsScreen({
  initial,
  onConnected,
  onSessionExpired,
  onDemo,
  autoLoginError,
}: Props) {
  const [link, setLink] = useState(linkFromConfig(initial));
  const [login, setLogin] = useState(initial?.login ?? '');
  const [password, setPassword] = useState(initial?.password ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(autoLoginError ?? null);

  const [bioAvailable] = useState(() => biometricsAvailable());
  const [useBio, setUseBio] = useState(bioAvailable);

  useEffect(() => {
    if (bioAvailable && initial) {
      isBiometricLockEnabled().then(setUseBio);
    }
  }, [bioAvailable, initial]);

  const canSubmit = parseLink(link) !== null && login.trim() && password;

  async function handleSubmit() {
    setError(null);
    const parsed = parseLink(link);
    if (!parsed) {
      setError(
        "Lien invalide : colle le lien tel qu'il t'a été envoyé, ex. https://agoo.saitis.net/tonidentifiant"
      );
      return;
    }
    setBusy(true);
    try {
      const cfg: AgooConfig = {
        baseUrl: parsed.baseUrl,
        user: parsed.user,
        login: login.trim(),
        password,
      };
      const client = new AgooClient(cfg, onSessionExpired);
      await client.login();
      onConnected(cfg, client, bioAvailable && useBio);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Connexion agOO</Text>
        <Text style={styles.label}>Lien personnel reçu</Text>
        <TextInput
          style={styles.input}
          placeholder="https://agoo.saitis.net/tonidentifiant"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          value={link}
          onChangeText={setLink}
        />
        <Text style={styles.label}>Identifiant de connexion</Text>
        <TextInput
          style={styles.input}
          placeholder="ton identifiant"
          autoCapitalize="none"
          autoCorrect={false}
          value={login}
          onChangeText={setLogin}
        />
        <Text style={styles.label}>Mot de passe</Text>
        <TextInput
          style={styles.input}
          secureTextEntry
          value={password}
          onChangeText={setPassword}
        />
        {bioAvailable && (
          <View style={styles.bioRow}>
            <View style={styles.bioTextCol}>
              <Text style={styles.bioLabel}>Déverrouiller avec l'empreinte / le visage</Text>
              <Text style={styles.bioHint}>Évite de retaper le mot de passe à chaque ouverture</Text>
            </View>
            <Switch value={useBio} onValueChange={setUseBio} />
          </View>
        )}
        {error && <Text style={styles.error}>{error}</Text>}
        <TouchableOpacity
          style={[styles.button, (!canSubmit || busy) && styles.buttonDisabled]}
          disabled={!canSubmit || busy}
          onPress={handleSubmit}
        >
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>Se connecter</Text>
          )}
        </TouchableOpacity>
        <Text style={styles.hint}>
          Les identifiants sont stockés uniquement sur cet appareil (SecureStore).
        </Text>
        <TouchableOpacity onPress={onDemo} disabled={busy} style={styles.demoLinkRow}>
          <Text style={styles.demoLink}>Voir une démo (sans serveur)</Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 24, paddingTop: 64, flexGrow: 1 },
  title: { fontSize: 24, fontWeight: '700', marginBottom: 24 },
  label: { fontSize: 13, color: '#555', marginBottom: 4, marginTop: 12 },
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  button: {
    backgroundColor: '#2563eb',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 24,
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  error: { color: '#dc2626', marginTop: 16 },
  hint: { color: '#888', fontSize: 12, marginTop: 16, textAlign: 'center' },
  bioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 24,
    gap: 12,
  },
  bioTextCol: { flex: 1 },
  bioLabel: { fontSize: 14, fontWeight: '500' },
  bioHint: { fontSize: 12, color: '#888', marginTop: 2 },
  demoLinkRow: { marginTop: 20, alignItems: 'center' },
  demoLink: { color: '#2563eb', fontSize: 14 },
});
