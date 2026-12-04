// Thème de l'app : couleurs (clair et sombre), typographie, rayons,
// espacements.
//
// Principe : l'interface reste sobre (texte sur fond uni, une seule
// couleur d'action) et réserve la couleur forte à ce qui distingue agOO :
// l'état des fichiers. Un fichier en ligne est neutre ; un fichier archivé
// sur bande est « froid » (indigo) ; un fichier dont le rappel est en cours
// se « réchauffe » (ambre).
//
// Le thème suit le réglage clair / sombre du téléphone (useTheme). Les
// contrastes texte / fond respectent le niveau AA du WCAG dans les deux
// thèmes (4,5:1 pour le texte, 3:1 pour les icônes).
import { IBMPlexSans_400Regular } from '@expo-google-fonts/ibm-plex-sans/400Regular';
import { IBMPlexSans_500Medium } from '@expo-google-fonts/ibm-plex-sans/500Medium';
import { IBMPlexSans_600SemiBold } from '@expo-google-fonts/ibm-plex-sans/600SemiBold';
import { StyleSheet, useColorScheme, type TextStyle } from 'react-native';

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
  tape: string; // archivé (sur bande)
  tapeTint: string;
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
  tape: '#4A5A8A',
  tapeTint: '#E5E9F4',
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

// Sombre : fonds bleu-vert très foncés (dérivés de l'encre du thème clair,
// pas un noir neutre), accent pétrole éclairci pour rester lisible.
const dark: Palette = {
  ink: '#E3EBEA',
  inkSoft: '#B4C2C1',
  muted: '#93A3A2',
  mist: '#10181B',
  paper: '#182326',
  pressed: '#22302F',
  line: '#2A383C',
  petrol: '#6BBCC6',
  petrolPressed: '#58A8B2',
  petrolTint: '#1C3539',
  petrolDisabled: '#2B4246',
  onPetrol: '#0A2125',
  onPetrolDisabled: '#7D9295',
  tape: '#A9B5E0',
  tapeTint: '#252C45',
  amber: '#E6AD5C',
  amberTint: '#3A2B15',
  danger: '#F28B82',
  dangerTint: '#3C1F1D',
  inverse: '#E3EBEA',
  onInverse: '#10181B',
  doneOnInverse: '#0E6E5C',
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
    title: { fontFamily: fonts.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.4, color: c.ink },
    heading: { fontFamily: fonts.semibold, fontSize: 20, lineHeight: 26, letterSpacing: -0.2, color: c.ink },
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

// Thème courant : suit le réglage clair / sombre du téléphone et se met à
// jour quand il change.
export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? darkTheme : lightTheme;
}

// Feuille de styles qui dépend du thème, créée une seule fois par thème :
//   const useStyles = makeStyles((t) => ({ box: { backgroundColor: t.colors.paper } }));
//   const styles = useStyles(); // dans le composant
export function makeStyles<T extends StyleSheet.NamedStyles<T>>(factory: (theme: Theme) => T): () => T {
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
