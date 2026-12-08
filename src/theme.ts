// Thème de l'app : couleurs (clair et sombre), typographie, rayons,
// espacements.
//
// Principe : l'interface reste sobre (texte sur fond uni, une seule
// couleur d'action) et réserve la couleur forte à ce qui distingue agOO :
// l'état des fichiers. Un fichier en ligne est neutre ; un fichier archivé
// sur SSD hors ligne est « froid » (indigo) ; un fichier dont le rappel est en cours
// se « réchauffe » (ambre).
//
// Apparence au choix : claire, sombre, ou celle du téléphone (« Système »,
// par défaut). Les contrastes texte / fond respectent le niveau AA du WCAG
// dans les deux thèmes (4,5:1 pour le texte, 3:1 pour les icônes).
import { IBMPlexSans_400Regular } from '@expo-google-fonts/ibm-plex-sans/400Regular';
import { IBMPlexSans_500Medium } from '@expo-google-fonts/ibm-plex-sans/500Medium';
import { IBMPlexSans_600SemiBold } from '@expo-google-fonts/ibm-plex-sans/600SemiBold';
import { useSyncExternalStore } from 'react';
import {
  Appearance,
  StyleSheet,
  useColorScheme,
  type ImageStyle,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { loadPreferences, savePreferences, type ThemePreference } from './preferences';

export type { ThemePreference } from './preferences';

export type Palette = {
  ink: string; // texte principal
  inkSoft: string; // texte secondaire
  muted: string; // métadonnées, aides
  mist: string; // fond des écrans
  paper: string; // listes, feuilles, champs
  pressed: string; // ligne ou bouton pressé
  line: string; // séparateurs, bordures
  petrol: string; // action principale (boutons, liens, icônes d'action)
  petrolPressed: string;
  petrolTint: string; // fond léger d'accent (vignettes de dossier, badges)
  petrolDisabled: string; // bouton principal inactif
  onPetrol: string; // texte sur fond petrol
  onPetrolDisabled: string;
  archived: string; // archivé (SSD hors ligne)
  archivedTint: string;
  amber: string; // rappel en cours, mode démo
  amberTint: string;
  danger: string;
  dangerTint: string;
  inverse: string; // bandeau du bas (contraste inversé)
  onInverse: string;
  doneOnInverse: string; // confirmation sur le bandeau
  scrim: string; // voile derrière les feuilles d'actions
  shadow: string;
  switchThumb: string;
};

const light: Palette = {
  ink: '#1B2A2F',
  inkSoft: '#4A5A5E',
  muted: '#5E6D6F',
  mist: '#EEF2F1',
  paper: '#FFFFFF',
  pressed: '#EEF2F1',
  line: '#DCE3E1',
  petrol: '#0F5560',
  petrolPressed: '#0B444D',
  petrolTint: '#E1EDEE',
  petrolDisabled: '#8FA9AD',
  onPetrol: '#FFFFFF',
  onPetrolDisabled: '#FFFFFF',
  archived: '#4A5A8A',
  archivedTint: '#E5E9F4',
  amber: '#9A5A08',
  amberTint: '#FBEEDB',
  danger: '#B3261E',
  dangerTint: '#FBE9E7',
  inverse: '#1B2A2F',
  onInverse: '#FFFFFF',
  doneOnInverse: '#8FD3C4',
  scrim: 'rgba(27, 42, 47, 0.45)',
  shadow: '#1B2A2F',
  switchThumb: '#FFFFFF',
};

// Sombre : gris neutres (sans teinte) et bleu classique pour les actions,
// sur le modèle des apps système. Les couleurs d'état restent les mêmes
// familles (violet froid pour l'archive, ambre pour le rappel).
const dark: Palette = {
  ink: '#ECECEC',
  inkSoft: '#C2C2C2',
  muted: '#A0A0A0',
  mist: '#121212',
  paper: '#1E1E1E',
  pressed: '#2A2A2A',
  line: '#333333',
  petrol: '#8AB4F8',
  petrolPressed: '#A8C7FA',
  petrolTint: '#1F2B3D',
  petrolDisabled: '#2E3440',
  onPetrol: '#0B1D36',
  onPetrolDisabled: '#8C929A',
  archived: '#C6B3F5',
  archivedTint: '#2C2540',
  amber: '#E8B15E',
  amberTint: '#3A2C16',
  danger: '#F28B82',
  dangerTint: '#3C1F1D',
  inverse: '#ECECEC',
  onInverse: '#121212',
  doneOnInverse: '#1B7A3E',
  scrim: 'rgba(0, 0, 0, 0.6)',
  shadow: '#000000',
  switchThumb: '#FFFFFF',
};

// Une seule famille, trois graisses. Sur Android, une police chargée
// s'utilise par son nom exact (pas de fontWeight).
export const fonts = {
  regular: 'IBMPlexSans_400Regular',
  medium: 'IBMPlexSans_500Medium',
  semibold: 'IBMPlexSans_600SemiBold',
};

export const fontAssets = {
  [fonts.regular]: IBMPlexSans_400Regular,
  [fonts.medium]: IBMPlexSans_500Medium,
  [fonts.semibold]: IBMPlexSans_600SemiBold,
};

// Échelle typographique (base 16).
function buildType(c: Palette) {
  return {
    title: {
      fontFamily: fonts.semibold,
      fontSize: 30,
      lineHeight: 36,
      letterSpacing: -0.4,
      color: c.ink,
    },
    heading: {
      fontFamily: fonts.semibold,
      fontSize: 20,
      lineHeight: 26,
      letterSpacing: -0.2,
      color: c.ink,
    },
    body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.ink },
    bodyMedium: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22, color: c.ink },
    label: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: c.inkSoft },
    meta: {
      fontFamily: fonts.regular,
      fontSize: 13,
      lineHeight: 18,
      color: c.muted,
      fontVariant: ['tabular-nums'],
    },
    small: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16, color: c.muted },
  } satisfies Record<string, TextStyle>;
}

export type Theme = {
  dark: boolean;
  colors: Palette;
  type: ReturnType<typeof buildType>;
};

export const lightTheme: Theme = { dark: false, colors: light, type: buildType(light) };
export const darkTheme: Theme = { dark: true, colors: dark, type: buildType(dark) };

// Apparence choisie (Clair / Sombre / Système), partagée par toute l'app.
let themePreference: ThemePreference = loadPreferences().theme;
const preferenceListeners = new Set<() => void>();

// Applique aussi le choix aux éléments natifs (alertes, clavier, barre
// d'état) : Appearance.setColorScheme force le thème de l'app, ou rend la
// main au réglage du téléphone avec 'unspecified'.
function applyToNativeUi(pref: ThemePreference): void {
  try {
    Appearance.setColorScheme?.(pref === 'system' ? 'unspecified' : pref);
  } catch {
    // Indisponible (web, anciennes versions d'Android) : seul le thème
    // de l'app change.
  }
}
applyToNativeUi(themePreference);

export function setThemePreference(pref: ThemePreference): void {
  if (pref === themePreference) return;
  themePreference = pref;
  savePreferences({ theme: pref });
  applyToNativeUi(pref);
  preferenceListeners.forEach((listener) => listener());
}

function subscribePreference(listener: () => void): () => void {
  preferenceListeners.add(listener);
  return () => preferenceListeners.delete(listener);
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribePreference, () => themePreference);
}

// Thème courant : l'apparence choisie, ou celle du téléphone en mode
// « Système » (mise à jour dès que le réglage du téléphone change).
export function useTheme(): Theme {
  const pref = useThemePreference();
  const system = useColorScheme();
  const scheme = pref === 'system' ? system : pref;
  return scheme === 'dark' ? darkTheme : lightTheme;
}

// NamedStyles n'est plus exporté par l'API TypeScript stricte de React
// Native : ce type le remplace, pour que « row » reste « row » et non une
// chaîne quelconque.
type NamedStyles<T> = { [P in keyof T]: ViewStyle | TextStyle | ImageStyle };

// Feuille de styles qui dépend du thème, créée une seule fois par thème :
//   const useStyles = makeStyles((t) => ({ box: { backgroundColor: t.colors.paper } }));
//   const styles = useStyles(); // dans le composant
export function makeStyles<T extends NamedStyles<T>>(factory: (theme: Theme) => T): () => T {
  const cache = new Map<Theme, T>();
  return function useStyles() {
    const theme = useTheme();
    let styles = cache.get(theme);
    if (!styles) {
      styles = StyleSheet.create(factory(theme));
      cache.set(theme, styles);
    }
    return styles;
  };
}

export const radius = {
  tile: 10, // vignettes d'icône
  field: 12, // champs, boutons
  pill: 999,
  sheet: 22, // feuilles du bas
};

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
};

// Hauteur minimale d'une zone tactile.
export const TOUCH = 44;
