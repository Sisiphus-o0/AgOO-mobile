import { Ionicons } from '@react-native-vector-icons/ionicons';
import React, { type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts, makeStyles, space, TOUCH, useTheme } from '../theme';

export const ROOT_TITLE = 'Mes fichiers';

// Nom affiché d'un dossier à partir de son chemin ('' = racine).
export function folderTitle(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? ROOT_TITLE;
}

export function parentPath(path: string): string {
  return path.split('/').filter(Boolean).slice(0, -1).join('/');
}

type Props = {
  path: string;
  title?: string; // à la place du nom du dossier
  onBack?: () => void;
  left?: ReactNode; // remplace le bouton retour (ex. « Annuler »)
  right?: ReactNode;
  children?: ReactNode; // sous le titre (bandeaux...)
};

// En-tête d'un dossier : retour vers le dossier parent (nommé), puis le
// nom du dossier en grand titre — c'est lui qui dit où l'on se trouve.
export default function FolderHeader({ path, title, onBack, left, right, children }: Props) {
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  const styles = useStyles();
  const parentName = folderTitle(parentPath(path));
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + space.xs }]}>
      <View style={styles.nav}>
        {left ??
          (path !== '' && onBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Retour à ${parentName}`}
              onPress={onBack}
              hitSlop={8}
              style={({ pressed }) => [styles.back, pressed && styles.pressed]}
            >
              <Ionicons name="chevron-back" size={22} color={colors.petrol} />
              <Text style={styles.backLabel} numberOfLines={1}>
                {parentName}
              </Text>
            </Pressable>
          ) : (
            <View />
          ))}
        {right}
      </View>
      <Text style={type.title} numberOfLines={2} accessibilityRole="header">
        {title ?? folderTitle(path)}
      </Text>
      {children}
    </View>
  );
}

export function HeaderTextButton({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.textButton, pressed && styles.pressed]}
    >
      <Text style={styles.backLabel}>{label}</Text>
    </Pressable>
  );
}

// Boutons côte à côte en haut à droite (HeaderIconButton).
export function HeaderButtons({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.buttons}>{children}</View>;
}

export function HeaderIconButton({
  icon,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={24} color={colors.petrol} />
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: {
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
    backgroundColor: colors.mist,
    gap: space.xs,
  },
  nav: {
    minHeight: TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: -6,
    maxWidth: '70%',
    minHeight: TOUCH,
  },
  backLabel: { fontFamily: fonts.medium, fontSize: 16, color: colors.petrol },
  textButton: { minHeight: TOUCH, justifyContent: 'center' },
  // La dernière icône, centrée dans son bouton, s'aligne sur le bord du titre.
  buttons: { flexDirection: 'row', marginRight: -10 },
  iconButton: {
    width: TOUCH,
    height: TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.55 },
}));
