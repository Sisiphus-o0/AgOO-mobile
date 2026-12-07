import { Ionicons } from '@react-native-vector-icons/ionicons';
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Question } from '../sheets';
import { makeStyles, space, useTheme } from '../theme';
import Button from '../ui/Button';
import QuestionSheet from '../ui/QuestionSheet';

type Props = {
  busy: boolean;
  error?: string | null;
  onUnlock: () => void;
  // Issue de secours : changer de compte (au démarrage) ou se déconnecter
  // (verrouillage automatique en cours de session). N'importe qui peut
  // toucher cet écran : une question dit d'abord ce qui sera perdu.
  leaveLabel: string;
  leaveMessage: () => string;
  onLeave: () => void;
};

export default function LockScreen({
  busy,
  error,
  onUnlock,
  leaveLabel,
  leaveMessage,
  onLeave,
}: Props) {
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  const styles = useStyles();
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);

  function askToLeave() {
    setQuestion({
      title: `${leaveLabel} ?`,
      message: leaveMessage(),
      accept: { label: leaveLabel, icon: 'log-out-outline', destructive: true },
    });
    setAsking(true);
  }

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
        <Button label={leaveLabel} variant="quiet" onPress={askToLeave} disabled={busy} />
      </View>
      <QuestionSheet
        question={question}
        visible={asking}
        onAccept={onLeave}
        onClose={() => setAsking(false)}
      />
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
