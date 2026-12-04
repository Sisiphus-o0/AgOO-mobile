import { Ionicons } from '@react-native-vector-icons/ionicons';
import React from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { fonts, makeStyles, radius, space, useTheme } from '../theme';
import Button, { type IconName } from './Button';

// Dossier vide : dit quoi faire, pas seulement que c'est vide.
export function EmptyState({ icon, title, text }: { icon: IconName; title: string; text?: string }) {
  const { colors, type } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={28} color={colors.petrol} />
      </View>
      <Text style={[type.heading, styles.center]}>{title}</Text>
      {text && <Text style={[type.body, styles.emptyText]}>{text}</Text>}
    </View>
  );
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { colors, type } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.error}>
      <View style={styles.errorRow}>
        <Ionicons name="alert-circle-outline" size={22} color={colors.danger} />
        <Text style={[type.body, styles.errorText]}>{message}</Text>
      </View>
      {onRetry && <Button label="Réessayer" icon="refresh" variant="secondary" onPress={onRetry} />}
    </View>
  );
}

// Petit bandeau d'information sous le titre (mode démo...).
export function Tag({ text }: { text: string }) {
  const styles = useStyles();
  return (
    <View style={styles.tag}>
      <Text style={styles.tagText}>{text}</Text>
    </View>
  );
}

// Action en cours (envoi, téléchargement...) ou qui vient d'aboutir
// (done), affichée en bas de l'écran.
export function TransferBar({ text, done = false }: { text: string; done?: boolean }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.transfer} accessibilityLiveRegion="polite" accessibilityRole="alert">
      {done ? (
        <Ionicons name="checkmark-circle" size={22} color={colors.doneOnInverse} />
      ) : (
        <ActivityIndicator color={colors.onInverse} />
      )}
      <Text style={styles.transferText} numberOfLines={2}>
        {text}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  empty: { alignItems: 'center', paddingHorizontal: space.xxl, paddingTop: 64, gap: space.sm },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.petrolTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.sm,
  },
  center: { textAlign: 'center' },
  emptyText: { textAlign: 'center', color: colors.muted },
  error: {
    margin: space.lg,
    padding: space.lg,
    gap: space.md,
    borderRadius: radius.field,
    backgroundColor: colors.dangerTint,
  },
  errorRow: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  errorText: { flex: 1, color: colors.ink },
  tag: {
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    backgroundColor: colors.amberTint,
    paddingHorizontal: space.md,
    paddingVertical: 3,
    marginTop: space.xs,
  },
  tagText: { fontFamily: fonts.medium, fontSize: 13, color: colors.amber },
  transfer: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.inverse,
    borderRadius: radius.field,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    minHeight: 52,
  },
  transferText: { flex: 1, fontFamily: fonts.medium, fontSize: 15, color: colors.onInverse },
}));
