import { Ionicons } from '@react-native-vector-icons/ionicons';
import React from 'react';
import { ActivityIndicator, Pressable, Text, View, type ViewProps } from 'react-native';
import { fonts, makeStyles, radius, space, useTheme } from '../theme';
import Button, { type IconName } from './Button';

// Dossier vide : dit quoi faire, pas seulement que c'est vide.
export function EmptyState({
  icon,
  title,
  text,
}: {
  icon: IconName;
  title: string;
  text?: string;
}) {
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

// Avertissement sous le titre (cache du serveur plein...). Touché, il
// mène au détail.
export function WarningNotice({
  message,
  onPress,
  accessibilityHint,
}: {
  message: string;
  onPress?: () => void;
  accessibilityHint?: string;
}) {
  const { colors, type } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      // Le message seul : sans cela, les caractères des icônes (police
      // d'icônes) seraient lus avec lui.
      accessibilityLabel={message}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [styles.warning, pressed && styles.warningPressed]}
    >
      <Ionicons name="warning-outline" size={22} color={colors.amber} />
      <Text style={[type.body, styles.errorText]}>{message}</Text>
      {onPress && <Ionicons name="chevron-forward" size={18} color={colors.muted} />}
    </Pressable>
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

// Action en cours (synchronisation...) ou qui vient d'aboutir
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

// Téléchargement en cours, affiché en bas de l'écran : son avancement, et un
// bouton pour l'annuler.
export function DownloadBar({
  title,
  detail,
  progress,
  onCancel,
}: {
  title: string;
  detail?: string;
  progress: number | null; // 0 à 1, null si inconnu
  onCancel: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const percent = toPercent(progress);
  return (
    <View style={[styles.transfer, styles.upload]}>
      <View style={styles.uploadRow}>
        <ActivityIndicator color={colors.onInverse} />
        <BarText
          title={title}
          detail={detail}
          accessible
          accessibilityRole="progressbar"
          {...barAccessibility(title, detail, percent)}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Annuler le téléchargement"
          onPress={onCancel}
          hitSlop={12}
          style={({ pressed }) => pressed && styles.uploadPressed}
        >
          <Text style={styles.cancel}>Annuler</Text>
        </Pressable>
      </View>
      <ProgressTrack percent={percent} />
    </View>
  );
}

// Avancement en pourcentage entier, ou null s'il est inconnu.
function toPercent(progress: number | null): number | null {
  return progress === null ? null : Math.round(Math.min(1, Math.max(0, progress)) * 100);
}

// Ce qu'un lecteur d'écran dit d'un bandeau d'avancement.
function barAccessibility(title: string, detail: string | undefined, percent: number | null) {
  return {
    accessibilityLabel: [title, detail].filter(Boolean).join('. '),
    accessibilityValue: percent === null ? undefined : { min: 0, max: 100, now: percent },
  };
}

// Titre et détail d'un bandeau d'avancement.
function BarText({ title, detail, ...rest }: { title: string; detail?: string } & ViewProps) {
  const styles = useStyles();
  return (
    <View style={styles.uploadText} {...rest}>
      <Text style={styles.transferText} numberOfLines={1}>
        {title}
      </Text>
      {detail && (
        <Text style={styles.uploadDetail} numberOfLines={1}>
          {detail}
        </Text>
      )}
    </View>
  );
}

function ProgressTrack({ percent }: { percent: number | null }) {
  const styles = useStyles();
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { width: `${percent ?? 0}%` }]} />
    </View>
  );
}

// Envois en file d'attente, affichés en bas de l'écran : celui en cours
// avec son avancement, ou ceux qui n'ont pas abouti. Touche : liste des
// envois.
export function UploadBar({
  title,
  detail,
  progress,
  state,
  onPress,
}: {
  title: string;
  detail?: string;
  progress: number | null; // 0 à 1, null si inconnu
  state: 'running' | 'waiting' | 'failed';
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const percent = toPercent(progress);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Affiche la liste des envois"
      {...barAccessibility(title, detail, percent)}
      onPress={onPress}
      style={({ pressed }) => [styles.transfer, styles.upload, pressed && styles.uploadPressed]}
    >
      <View style={styles.uploadRow}>
        {state === 'running' ? (
          <ActivityIndicator color={colors.onInverse} />
        ) : (
          <Ionicons
            name={state === 'failed' ? 'alert-circle-outline' : 'time-outline'}
            size={22}
            color={colors.onInverse}
          />
        )}
        <BarText title={title} detail={detail} />
        <Ionicons name="chevron-up" size={20} color={colors.onInverse} />
      </View>
      {state === 'running' && <ProgressTrack percent={percent} />}
    </Pressable>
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
  warning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginHorizontal: space.lg,
    marginTop: space.sm,
    padding: space.md,
    borderRadius: radius.field,
    backgroundColor: colors.amberTint,
  },
  warningPressed: { opacity: 0.85 },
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
  upload: { flexDirection: 'column', alignItems: 'stretch', gap: space.sm },
  uploadPressed: { opacity: 0.85 },
  uploadRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  uploadText: { flex: 1, gap: 1 },
  uploadDetail: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.onInverse,
    opacity: 0.8,
  },
  cancel: { fontFamily: fonts.semibold, fontSize: 15, color: colors.onInverse },
  // Barre d'avancement fine, en bas du bandeau.
  track: {
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.onInverse + '40',
    overflow: 'hidden',
  },
  fill: { height: 3, borderRadius: 2, backgroundColor: colors.onInverse },
}));
