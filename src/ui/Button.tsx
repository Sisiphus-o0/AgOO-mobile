import { Ionicons } from '@react-native-vector-icons/ionicons';
import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { fonts, makeStyles, radius, TOUCH, useTheme } from '../theme';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

type Variant = 'primary' | 'secondary' | 'quiet';

type Props = {
  label: string;
  onPress: () => void;
  variant?: Variant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export default function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  loading = false,
  disabled = false,
  style,
}: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const inactive = disabled || loading;
  const dimmed = disabled && !loading;
  // Couleurs pleines plutôt qu'une opacité pour l'état désactivé : le
  // texte reste net et lisible.
  const fg =
    variant === 'primary'
      ? dimmed
        ? colors.onPetrolDisabled
        : colors.onPetrol
      : dimmed
        ? colors.muted
        : colors.petrol;
  return (
    <Pressable
      accessibilityRole="button"
      // Libellé explicite : sinon le caractère de l'icône serait lu avec lui.
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.base,
        variant === 'primary' && styles.primary,
        variant === 'primary' && pressed && styles.primaryPressed,
        variant === 'secondary' && styles.secondary,
        variant === 'secondary' && pressed && styles.secondaryPressed,
        variant === 'quiet' && styles.quiet,
        variant === 'quiet' && pressed && styles.quietPressed,
        dimmed && variant === 'primary' && styles.primaryDisabled,
        dimmed && variant === 'secondary' && styles.secondaryDisabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.content}>
          {icon && <Ionicons name={icon} size={20} color={fg} />}
          <Text style={[styles.label, { color: fg }]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  base: {
    minHeight: TOUCH + 8,
    borderRadius: radius.field,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  primary: { backgroundColor: colors.petrol },
  primaryPressed: { backgroundColor: colors.petrolPressed },
  secondary: { backgroundColor: colors.petrolTint },
  secondaryPressed: { opacity: 0.8 },
  quiet: { minHeight: TOUCH, backgroundColor: 'transparent' },
  quietPressed: { opacity: 0.6 },
  primaryDisabled: { backgroundColor: colors.petrolDisabled },
  secondaryDisabled: { backgroundColor: colors.mist },
  content: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 },
}));
