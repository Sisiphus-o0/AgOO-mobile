import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { userMessage, type AgooClient, type AgooConfig } from '../agoo';
import { createAgooClient } from '../files';
import { lockPolicyDescription } from '../lockPolicy';
import { biometricsAvailable, isBiometricLockEnabled } from '../storage';
import { fonts, makeStyles, radius, space, useTheme } from '../theme';
import Button from '../ui/Button';
import { ErrorNotice } from '../ui/States';
import TextField from '../ui/TextField';

type Props = {
  initial: AgooConfig | null;
  // Enregistre les identifiants puis ouvre l'explorateur ; rejette si
  // l'enregistrement échoue (empreinte annulée...).
  onConnected: (cfg: AgooConfig, client: AgooClient, useBiometrics: boolean) => Promise<void>;
  onSessionExpired: (message: string) => void;
  onDemo: () => void;
  // Message à afficher à l'ouverture (connexion automatique échouée,
  // session expirée...).
  message?: string | null;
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
  message,
}: Props) {
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  const styles = useStyles();
  const [link, setLink] = useState(linkFromConfig(initial));
  const [login, setLogin] = useState(initial?.login ?? '');
  const [password, setPassword] = useState(initial?.password ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(message ?? null);

  const [bioAvailable] = useState(() => biometricsAvailable());
  const [useBio, setUseBio] = useState(bioAvailable);

  useEffect(() => {
    if (bioAvailable && initial) {
      isBiometricLockEnabled().then(setUseBio);
    }
  }, [bioAvailable, initial]);

  const canSubmit = parseLink(link) !== null && login.trim() !== '' && password !== '';

  async function handleSubmit() {
    setError(null);
    const parsed = parseLink(link);
    if (!parsed) {
      setError(
        "Lien invalide : colle le lien tel qu'il t'a été envoyé, par exemple https://agoo.saitis.net/ton-identifiant"
      );
      return;
    }
    setBusy(true);
    const cfg: AgooConfig = {
      baseUrl: parsed.baseUrl,
      user: parsed.user,
      login: login.trim(),
      password,
    };
    const withBiometrics = bioAvailable && useBio;
    let client: AgooClient;
    try {
      client = createAgooClient(cfg, onSessionExpired);
      await client.login();
    } catch (e: any) {
      setError(userMessage(e, 'Connexion impossible.'));
      setBusy(false);
      return;
    }
    try {
      // En cas de succès cet écran est démonté : pas de setBusy(false).
      await onConnected(cfg, client, withBiometrics);
    } catch {
      // Le texte de l'erreur native (SecureStore) n'est pas montré : il est
      // technique et en anglais.
      setError(
        withBiometrics
          ? "Connexion réussie, mais l'enregistrement des identifiants a échoué (empreinte ou visage annulé ?).\n\nRéessaie, ou désactive le verrouillage par empreinte."
          : "Connexion réussie, mais l'enregistrement des identifiants a échoué. Réessaie."
      );
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.container,
          { paddingTop: insets.top + 48, paddingBottom: insets.bottom + space.xl },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.brand}>
          <Text style={styles.wordmark} accessibilityRole="header">
            agOO
          </Text>
          <Text style={[type.body, styles.tagline]}>
            Connecte-toi avec le lien personnel qui t'a été envoyé.
          </Text>
        </View>

        <View style={styles.form}>
          <TextField
            label="Lien personnel"
            placeholder="https://agoo.saitis.net/ton-identifiant"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            textContentType="URL"
            value={link}
            onChangeText={setLink}
          />
          <TextField
            label="Identifiant"
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="username"
            autoComplete="username"
            value={login}
            onChangeText={setLogin}
          />
          <TextField
            label="Mot de passe"
            secret
            textContentType="password"
            autoComplete="current-password"
            value={password}
            onChangeText={setPassword}
            onSubmitEditing={() => canSubmit && !busy && handleSubmit()}
          />
        </View>

        {bioAvailable && (
          <View style={styles.option}>
            <View style={styles.optionText}>
              <Text style={type.bodyMedium}>Verrouiller avec l'empreinte ou le visage</Text>
              <Text style={type.meta}>{lockPolicyDescription()}</Text>
            </View>
            <Switch
              value={useBio}
              onValueChange={setUseBio}
              trackColor={{ true: colors.petrol, false: colors.line }}
              thumbColor={colors.switchThumb}
              ios_backgroundColor={colors.line}
              accessibilityLabel="Verrouiller avec l'empreinte ou le visage"
            />
          </View>
        )}

        {error && <ErrorNotice message={error} />}

        <View style={styles.actions}>
          <Button label="Se connecter" onPress={handleSubmit} loading={busy} disabled={!canSubmit} />
          <Button label="Essayer la démo, sans compte" variant="quiet" onPress={onDemo} disabled={busy} />
        </View>

        <Text style={[type.small, styles.footer]}>
          Tes identifiants restent sur cet appareil, dans son coffre sécurisé.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  flex: { flex: 1, backgroundColor: colors.mist },
  container: { paddingHorizontal: space.xl, flexGrow: 1, gap: space.xl },
  brand: { gap: space.sm },
  wordmark: {
    fontFamily: fonts.semibold,
    fontSize: 44,
    lineHeight: 50,
    letterSpacing: -1,
    color: colors.petrol,
  },
  tagline: { color: colors.inkSoft, maxWidth: 320 },
  form: { gap: space.lg },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.paper,
    borderRadius: radius.field,
    padding: space.lg,
  },
  optionText: { flex: 1, gap: 2 },
  actions: { gap: space.xs },
  footer: { textAlign: 'center', marginTop: 'auto' },
}));
