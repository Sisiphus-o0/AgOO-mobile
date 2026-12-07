import { Ionicons } from '@react-native-vector-icons/ionicons';
import React, { useState } from 'react';
import { Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';
import { fonts, makeStyles, radius, space, useTheme } from '../theme';

type Props = TextInputProps & {
  label: string;
  hint?: string;
  // Ce qui ne va pas dans ce qui est saisi.
  error?: string | null;
  // Champ mot de passe : texte masqué, avec un bouton pour l'afficher.
  secret?: boolean;
};

export default function TextField({ label, hint, error, secret = false, style, ...input }: Props) {
  const theme = useTheme();
  const { colors } = theme;
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  return (
    <View style={styles.wrap}>
      <Text style={theme.type.label}>{label}</Text>
      <View style={[styles.field, focused && styles.fieldFocused, error && styles.fieldError]}>
        <TextInput
          {...input}
          accessibilityLabel={input.accessibilityLabel ?? label}
          style={[styles.input, style]}
          placeholderTextColor={colors.muted}
          selectionColor={colors.petrol}
          cursorColor={colors.petrol}
          keyboardAppearance={theme.dark ? 'dark' : 'light'}
          secureTextEntry={secret && !revealed}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur?.(e);
          }}
        />
        {secret && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={revealed ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
            onPress={() => setRevealed((v) => !v)}
            hitSlop={8}
            style={styles.reveal}
          >
            <Ionicons
              name={revealed ? 'eye-off-outline' : 'eye-outline'}
              size={20}
              color={colors.muted}
            />
          </Pressable>
        )}
      </View>
      {error && (
        <Text style={[theme.type.small, styles.error]} accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
      {hint && <Text style={[theme.type.small, styles.hint]}>{hint}</Text>}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: { gap: 6 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.field,
  },
  fieldFocused: { borderColor: colors.petrol },
  fieldError: { borderColor: colors.danger },
  error: { color: colors.danger },
  input: {
    flex: 1,
    minHeight: 50,
    paddingHorizontal: space.md + 2,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.ink,
  },
  reveal: { paddingHorizontal: space.md },
  hint: { marginTop: 2 },
}));
