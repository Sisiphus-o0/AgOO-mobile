import { Ionicons } from '@react-native-vector-icons/ionicons';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatBytes, type ResourceItem } from '../agoo';
import { fileState, type FileState } from '../folderView';
import { fonts, makeStyles, radius, space, TOUCH, useTheme, type Palette } from '../theme';
import type { IconName } from './Button';

const TILE = 40;

const EXTENSION_ICONS: [RegExp, IconName][] = [
  [/\.(jpe?g|png|gif|heic|heif|webp|bmp|tiff?|svg)$/i, 'image-outline'],
  [/\.(mp4|mov|m4v|avi|mkv|webm)$/i, 'film-outline'],
  [/\.(mp3|m4a|aac|wav|flac|ogg|opus)$/i, 'musical-notes-outline'],
  [/\.(zip|rar|7z|tar|gz|tgz|bz2|xz)$/i, 'file-tray-stacked-outline'],
  [/\.(pdf|txt|md|rtf|docx?|odt|xlsx?|ods|csv|pptx?|odp|json|xml)$/i, 'document-text-outline'],
];

function iconFor(item: ResourceItem, state: FileState): IconName {
  if (state === 'folder') return 'folder';
  if (state === 'archived') return 'archive-outline';
  if (state === 'recalling') return 'time-outline';
  return EXTENSION_ICONS.find(([re]) => re.test(item.name))?.[1] ?? 'document-outline';
}

function tileColors(state: FileState, c: Palette): { fg: string; bg: string } {
  switch (state) {
    case 'folder':
      return { fg: c.petrol, bg: c.petrolTint };
    case 'archived':
      return { fg: c.archived, bg: c.archivedTint };
    case 'recalling':
      return { fg: c.amber, bg: c.amberTint };
    default:
      return { fg: c.inkSoft, bg: c.mist };
  }
}

export function FileTile({ item, size = TILE }: { item: ResourceItem; size?: number }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const state = fileState(item);
  const { fg, bg } = tileColors(state, colors);
  return (
    <View style={[styles.tile, { width: size, height: size, backgroundColor: bg }]}>
      <Ionicons name={iconFor(item, state)} size={Math.round(size * 0.55)} color={fg} />
    </View>
  );
}

// Pastille d'état : seuls les fichiers qui ne sont pas directement
// disponibles en portent une.
export function StatePill({ state }: { state: FileState }) {
  const { colors } = useTheme();
  const styles = useStyles();
  if (state !== 'archived' && state !== 'recalling') return null;
  const archived = state === 'archived';
  return (
    <View
      style={[styles.pill, { backgroundColor: archived ? colors.archivedTint : colors.amberTint }]}
    >
      <Text style={[styles.pillText, { color: archived ? colors.archived : colors.amber }]}>
        {archived ? 'Archivé' : 'Rappel en cours'}
      </Text>
    </View>
  );
}

// Description d'un fichier pour la feuille d'actions et l'accessibilité.
export function describeFile(item: ResourceItem): string {
  const state = fileState(item);
  if (state === 'folder') return 'Dossier';
  const size = formatBytes(item.size);
  if (state === 'archived') return `${size}, archivé : à rappeler avant de le télécharger`;
  if (state === 'recalling') return `${size}, rappel depuis l'archive en cours`;
  return size;
}

type Props = {
  item: ResourceItem;
  onPress: () => void;
  onLongPress?: () => void;
  busy?: boolean;
  disabled?: boolean;
  // Pendant un choix de fichiers : la ligne est une case, cochée ou non.
  checked?: boolean;
  // Dans le sélecteur de dossier : pas d'indication d'actions.
  compact?: boolean;
};

export default function FileRow({
  item,
  onPress,
  onLongPress,
  busy = false,
  disabled = false,
  checked,
  compact = false,
}: Props) {
  const { colors, type } = useTheme();
  const styles = useStyles();
  const state = fileState(item);
  return (
    <Pressable
      accessibilityRole={checked === undefined ? 'button' : 'checkbox'}
      accessibilityState={{ checked }}
      accessibilityLabel={`${item.name}, ${describeFile(item)}`}
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.row,
        pressed && styles.rowPressed,
        disabled && styles.rowDisabled,
      ]}
    >
      <FileTile item={item} />
      <View style={styles.info}>
        <Text style={type.bodyMedium} numberOfLines={1}>
          {item.name}
        </Text>
        {state !== 'folder' && (
          <View style={styles.metaRow}>
            <Text style={type.meta}>{formatBytes(item.size)}</Text>
            <StatePill state={state} />
          </View>
        )}
      </View>
      {busy ? (
        <ActivityIndicator color={colors.petrol} />
      ) : checked !== undefined ? (
        <Ionicons
          name={checked ? 'checkmark-circle' : 'ellipse-outline'}
          size={24}
          color={checked ? colors.petrol : colors.muted}
        />
      ) : state === 'folder' ? (
        <Ionicons name="chevron-forward" size={20} color={colors.muted} />
      ) : compact ? null : (
        <Ionicons name="ellipsis-horizontal" size={20} color={colors.muted} />
      )}
    </Pressable>
  );
}

// Entre deux lignes d'une liste.
export function RowSeparator() {
  const styles = useStyles();
  return <View style={styles.separator} />;
}

const useStyles = makeStyles(({ colors }) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: TOUCH + 20,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    backgroundColor: colors.paper,
  },
  rowPressed: { backgroundColor: colors.pressed },
  rowDisabled: { opacity: 0.5 },
  tile: { borderRadius: radius.tile, alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1, gap: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  pill: { borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 1 },
  pillText: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
  // Commence après la vignette, comme dans les listes natives.
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.line,
    marginLeft: space.lg + TILE + space.md,
  },
}));
