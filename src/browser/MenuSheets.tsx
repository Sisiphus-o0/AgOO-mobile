import { Ionicons } from '@react-native-vector-icons/ionicons';
import React from 'react';
import { View } from 'react-native';
import {
  makeStyles,
  setThemePreference,
  useTheme,
  useThemePreference,
  type ThemePreference,
} from '../theme';
import ActionSheet, { type SheetAction } from '../ui/ActionSheet';
import StorageSummary from '../ui/StorageSummary';
import type { SheetControls } from '../ui/useSheets';
import type { UsageState } from '../usage';

export type Account = { name: string; detail?: string };

type Props = Pick<SheetControls, 'sheets' | 'sheetProps'> & {
  account?: Account;
  usage: UsageState;
  isDemo?: boolean;
  // Tri et filtre en cours, en quelques mots.
  viewHint: string;
  onSync: () => void;
  onNewFolder: () => void;
  onSelect: () => void;
  onLogout: () => void;
};

const APPEARANCE_LABELS: Record<ThemePreference, string> = {
  light: 'Clair',
  dark: 'Sombre',
  system: 'Système',
};

const APPEARANCE_OPTIONS: { value: ThemePreference; icon: SheetAction['icon']; hint?: string }[] = [
  { value: 'light', icon: 'sunny-outline' },
  { value: 'dark', icon: 'moon-outline' },
  { value: 'system', icon: 'phone-portrait-outline', hint: 'Suit le réglage du téléphone.' },
];

export function logoutLabel(isDemo?: boolean): string {
  return isDemo ? 'Quitter la démo' : 'Se déconnecter';
}

// Menu de l'explorateur (compte, espace, actions) et choix de l'apparence.
export default function MenuSheets(props: Props) {
  const { sheets, sheetProps, account, usage, isDemo, viewHint } = props;
  const { onSync, onNewFolder, onSelect, onLogout } = props;
  const themePreference = useThemePreference();
  return (
    <>
      <ActionSheet
        {...sheetProps('menu')}
        title={account?.name}
        subtitle={account?.detail}
        leading={account ? <AccountBadge /> : undefined}
        actions={[
          {
            label: 'Synchroniser maintenant',
            icon: 'sync-outline',
            hint: 'Archive les fichiers envoyés et récupère ceux dont le rappel est demandé.',
            onPress: onSync,
          },
          {
            label: 'Nouveau dossier',
            icon: 'folder-outline',
            hint: 'Dans le dossier affiché. Expérimental.',
            onPress: onNewFolder,
          },
          {
            label: 'Sélectionner des fichiers',
            icon: 'checkmark-circle-outline',
            hint: 'Ou touche longuement un fichier.',
            onPress: onSelect,
          },
          {
            label: 'Trier et filtrer',
            icon: 'funnel-outline',
            hint: viewHint,
            onPress: () => sheets.open('view'),
          },
          {
            label: 'Apparence',
            icon: 'contrast-outline',
            hint: APPEARANCE_LABELS[themePreference],
            onPress: () => sheets.open('appearance'),
          },
          {
            label: logoutLabel(isDemo),
            icon: 'log-out-outline',
            hint: isDemo ? undefined : 'Tes identifiants seront effacés de cet appareil.',
            onPress: onLogout,
          },
        ]}
      >
        <StorageSummary state={usage} />
      </ActionSheet>

      <ActionSheet
        {...sheetProps('appearance')}
        title="Apparence"
        actions={APPEARANCE_OPTIONS.map((option) => ({
          label: APPEARANCE_LABELS[option.value],
          icon: option.icon,
          hint: option.hint,
          selected: themePreference === option.value,
          onPress: () => setThemePreference(option.value),
        }))}
      />
    </>
  );
}

function AccountBadge() {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.accountBadge}>
      <Ionicons name="person-outline" size={22} color={colors.petrol} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  accountBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.petrolTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
