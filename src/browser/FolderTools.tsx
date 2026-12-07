import { Ionicons } from '@react-native-vector-icons/ionicons';
import React from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { fonts, makeStyles, radius, space, TOUCH, useTheme } from '../theme';
import type { FolderView } from './useFolderView';
import { FILTER_LABELS } from './viewTexts';

const PLACEHOLDER = 'Rechercher dans ce dossier';

// Sous le titre du dossier : le champ de recherche s'il est ouvert, et le
// filtre s'il y en a un.
export default function FolderTools({ view }: { view: FolderView }) {
  return (
    <>
      {view.search !== null && (
        <SearchField value={view.search} onChange={view.setSearch} onClose={view.closeSearch} />
      )}
      {view.filter !== 'all' && (
        <FilterTag label={FILTER_LABELS[view.filter]} onClear={() => view.setFilter('all')} />
      )}
    </>
  );
}

function SearchField(props: {
  value: string;
  onChange: (text: string) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const { colors } = theme;
  const styles = useStyles();
  return (
    <View style={styles.field}>
      <Ionicons name="search-outline" size={20} color={colors.muted} />
      <TextInput
        style={styles.input}
        accessibilityLabel={PLACEHOLDER}
        placeholder={PLACEHOLDER}
        placeholderTextColor={colors.muted}
        selectionColor={colors.petrol}
        cursorColor={colors.petrol}
        keyboardAppearance={theme.dark ? 'dark' : 'light'}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        value={props.value}
        onChangeText={props.onChange}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Fermer la recherche"
        onPress={props.onClose}
        hitSlop={12}
      >
        <Ionicons name="close" size={20} color={colors.muted} />
      </Pressable>
    </View>
  );
}

function FilterTag({ label, onClear }: { label: string; onClear: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Enlever le filtre « ${label} »`}
      onPress={onClear}
      hitSlop={6}
      style={({ pressed }) => [styles.filter, pressed && styles.pressed]}
    >
      <Ionicons name="funnel-outline" size={16} color={colors.petrol} />
      <Text style={styles.filterLabel}>{label}</Text>
      <Ionicons name="close" size={16} color={colors.petrol} />
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginTop: space.xs,
    paddingHorizontal: space.md,
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.field,
  },
  input: {
    flex: 1,
    minHeight: TOUCH,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.ink,
  },
  filter: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space.xs,
    marginTop: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.petrolTint,
  },
  filterLabel: { fontFamily: fonts.medium, fontSize: 13, color: colors.petrol },
  pressed: { opacity: 0.55 },
}));
