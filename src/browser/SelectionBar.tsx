import { Ionicons } from '@react-native-vector-icons/ionicons';
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { plural } from '../texts';
import { fonts, makeStyles, radius, space, TOUCH, useTheme } from '../theme';
import type { SelectionAction } from './useSelectionActions';

type Props = {
  actions: SelectionAction[];
  // Une action est déjà en cours.
  busy: boolean;
};

// Actions sur les fichiers choisis, à la place du bouton « Envoyer ».
export default function SelectionBar({ actions, busy }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.bar}>
      {actions.map(({ label, icon, files, destructive, run }) => {
        const n = files.length;
        const disabled = busy || n === 0;
        const tint = destructive ? colors.danger : colors.petrol;
        const color = disabled ? colors.muted : tint;
        return (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={`${label} ${plural(n, 'fichier', 'fichiers')}`}
            disabled={disabled}
            onPress={run}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          >
            <Ionicons name={icon} size={22} color={color} />
            <Text style={[styles.label, { color }]}>{n > 0 ? `${label} (${n})` : label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  bar: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    padding: space.xs,
    borderRadius: radius.field,
    backgroundColor: colors.paper,
    shadowColor: colors.shadow,
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  action: {
    flex: 1,
    minHeight: TOUCH + 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: radius.field,
  },
  pressed: { backgroundColor: colors.pressed },
  label: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
}));
