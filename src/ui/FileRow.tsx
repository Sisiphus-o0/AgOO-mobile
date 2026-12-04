import { Ionicons } from '@react-native-vector-icons/ionicons';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatBytes, type ResourceItem } from '../agoo';
import { colors, fonts, radius, space, TOUCH, type } from '../theme';
import type { IconName } from './Button';

export type FileState = 'folder' | 'online' | 'archived' | 'recalling';

export function fileState(item: ResourceItem): FileState {
  if (item.isDir) return 'folder';
  if (item.unarchiveAsked) return 'recalling';
  if (item.isOffline) return 'archived';
  return 'online';
}

const EXTENSION_ICONS: Array<[RegExp, IconName]> = [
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

const TILE_COLORS: Record<FileState, { fg: string; bg: string }> = {
  folder: { fg: colors.petrol, bg: colors.petrolTint },
  online: { fg: colors.inkSoft, bg: colors.mist },
  archived: { fg: colors.tape, bg: colors.tapeTint },
  recalling: { fg: colors.amber, bg: colors.amberTint },
};

export function FileTile({ item, size = 40 }: { item: ResourceItem; size?: number }) {
  const state = fileState(item);
  const { fg, bg } = TILE_COLORS[state];
  return (
    <View style={[styles.tile, { width: size, height: size, backgroundColor: bg }]}>
      <Ionicons name={iconFor(item, state)} size={Math.round(size * 0.55)} color={fg} />
    </View>
  );
}

// Pastille d'état : seuls les fichiers qui ne sont pas directement
// disponibles en portent une.
export function StatePill({ state }: { state: FileState }) {
  if (state !== 'archived' && state !== 'recalling') return null;
  const archived = state === 'archived';
  return (
    <View style={[styles.pill, { backgroundColor: archived ? colors.tapeTint : colors.amberTint }]}>
      <Text style={[styles.pillText, { color: archived ? colors.tape : colors.amber }]}>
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
  busy?: boolean;
  disabled?: boolean;
  // Dans le sélecteur de dossier : pas d'indication d'actions.
  compact?: boolean;
};

export default function FileRow({ item, onPress, busy = false, disabled = false, compact = false }: Props) {
  const state = fileState(item);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${describeFile(item)}`}
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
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
      ) : state === 'folder' ? (
        <Ionicons name="chevron-forward" size={20} color={colors.muted} />
      ) : compact ? null : (
        <Ionicons name="ellipsis-horizontal" size={20} color={colors.muted} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: TOUCH + 20,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    backgroundColor: colors.paper,
  },
  rowPressed: { backgroundColor: colors.mist },
  tile: { borderRadius: radius.tile, alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1, gap: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  pill: { borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 1 },
  pillText: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
});
