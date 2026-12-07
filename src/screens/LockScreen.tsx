import { Ionicons } from '@react-native-vector-icons/ionicons';
import React from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { makeStyles, space, useTheme } from '../theme';
import Button from '../ui/Button';

type Props = {
  busy: boolean;
  error?: string | null;
  onUnlock: () => void;
  // Issue de secours : changer de compte (au démarrage) ou se déconnecter
  // (verrouillage automatique en cours de session).
  secondaryLabel?: string;
  onSecondary: () => void;
};

export default function LockScreen({
  busy,
  error,
  onUnlock,
  secondaryLabel = 'Utiliser un autre compte',
  onSecondary,
}: Props) {
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  const styles = useStyles();
  return (
    <View
      style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom + space.xl }]}
    >
      <View style={styles.center}>
        <View style={styles.badge}>
          <Ionicons name="lock-closed" size={32} color={colors.petrol} />
        </View>
        <Text style={[type.heading, styles.text]} accessibilityRole="header">
          agOO est verrouillé
        </Text>
        <Text style={[type.body, styles.text, styles.muted]}>
          Déverrouille avec ton empreinte ou ton visage pour retrouver tes fichiers.
        </Text>
        {error && <Text style={[type.body, styles.text, styles.error]}>{error}</Text>}
      </View>
      <View style={styles.actions}>
        <Button label="Déverrouiller" icon="finger-print" onPress={onUnlock} loading={busy} />
        <Button label={secondaryLabel} variant="quiet" onPress={onSecondary} disabled={busy} />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.mist, paddingHorizontal: space.xl },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm },
  badge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.petrolTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.md,
  },
  text: { textAlign: 'center', maxWidth: 320 },
  muted: { color: colors.muted },
  error: { color: colors.danger, marginTop: space.sm },
  actions: { gap: space.xs },
}));
