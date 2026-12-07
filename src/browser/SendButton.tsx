import { Ionicons } from '@react-native-vector-icons/ionicons';
import React from 'react';
import { Pressable, Text } from 'react-native';
import { fonts, makeStyles, radius, space, TOUCH, useTheme } from '../theme';

export const SEND_BUTTON_HEIGHT = TOUCH + 12;

export default function SendButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Envoyer des fichiers dans ce dossier"
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Ionicons name="cloud-upload-outline" size={22} color={colors.onPetrol} />
      <Text style={styles.label}>Envoyer</Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    height: SEND_BUTTON_HEIGHT,
    paddingHorizontal: space.xl,
    borderRadius: radius.pill,
    backgroundColor: colors.petrol,
    shadowColor: colors.shadow,
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  pressed: { backgroundColor: colors.petrolPressed },
  label: { fontFamily: fonts.semibold, fontSize: 16, color: colors.onPetrol },
}));
