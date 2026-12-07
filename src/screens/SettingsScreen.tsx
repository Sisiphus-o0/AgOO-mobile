import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { userMessage, type AgooClient, type AgooConfig } from '../agoo';
import { createAgooClient } from '../files';
import { lockPolicyDescription } from '../lockPolicy';
import { linkFromConfig, linkProblem, parseLink, savedPasswordFor } from '../loginForm';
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
  onSessionExpired: (client: AgooClient, message: string) => void;
  onDemo: () => void;
  // Message à afficher à l'ouverture (connexion automatique échouée,
  // session expirée...).
  message?: string | null;
};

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
  // Champ quitté une première fois : avant, un lien à moitié tapé n'est pas une
  // erreur.
  const [linkLeft, setLinkLeft] = useState(false);
  const [login, setLogin] = useState(initial?.login ?? '');
  // Champ vide au départ : le mot de passe enregistré n'y est jamais mis
  // (voir savedPasswordFor). Laissé vide, c'est lui qui est utilisé.
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(message ?? null);

  const [bioAvailable] = useState(() => biometricsAvailable());
  const [useBio, setUseBio] = useState(bioAvailable);

  useEffect(() => {
    if (bioAvailable && initial) {
      isBiometricLockEnabled().then(setUseBio, () => {});
    }
  }, [bioAvailable, initial]);

  const savedPassword = savedPasswordFor(initial, link, login);
  const canSubmit =
    parseLink(link) !== null && login.trim() !== '' && (password !== '' || savedPassword !== null);

  async function handleSubmit() {
    setError(null);
    const parsed = parseLink(link);
    const effectivePassword = password !== '' ? password : savedPassword;
    if (!parsed || effectivePassword === null) return; // voir canSubmit
    setBusy(true);
    const cfg: AgooConfig = {
      baseUrl: parsed.baseUrl,
      user: parsed.user,
      login: login.trim(),
      password: effectivePassword,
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
            onBlur={() => setLinkLeft(true)}
            error={linkLeft ? linkProblem(link) : null}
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
            placeholder={savedPassword !== null ? 'Mot de passe enregistré' : undefined}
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
          <Button
            label="Se connecter"
            onPress={handleSubmit}
            loading={busy}
            disabled={!canSubmit}
          />
          <Button
            label="Essayer la démo, sans compte"
            variant="quiet"
            onPress={onDemo}
            disabled={busy}
          />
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
