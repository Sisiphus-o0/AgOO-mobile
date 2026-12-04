// Thème de l'app : couleurs, typographie, rayons, espacements.
//
// Principe : l'interface reste sobre (encre sur fond clair, une seule
// couleur d'action) et réserve la couleur forte à ce qui distingue agOO :
// l'état des fichiers. Un fichier en ligne est neutre ; un fichier archivé
// sur bande est « froid » (indigo) ; un fichier dont le rappel est en cours
// se « réchauffe » (ambre).
import { IBMPlexSans_400Regular } from '@expo-google-fonts/ibm-plex-sans/400Regular';
import { IBMPlexSans_500Medium } from '@expo-google-fonts/ibm-plex-sans/500Medium';
import { IBMPlexSans_600SemiBold } from '@expo-google-fonts/ibm-plex-sans/600SemiBold';
import type { TextStyle } from 'react-native';

export const colors = {
  ink: '#1B2A2F', // texte principal
  inkSoft: '#4A5A5E', // texte secondaire
  muted: '#6B7A7C', // métadonnées, aides
  mist: '#EEF2F1', // fond des écrans
  paper: '#FFFFFF', // listes, feuilles, champs
  line: '#DCE3E1', // séparateurs, bordures
  petrol: '#0F5560', // action principale
  petrolPressed: '#0B444D',
  petrolTint: '#E1EDEE',
  petrolDisabled: '#8FA9AD', // bouton principal inactif
  tape: '#4A5A8A', // archivé (sur bande)
  tapeTint: '#E5E9F4',
  amber: '#9A5A08', // rappel en cours
  amberTint: '#FBEEDB',
  doneOnInk: '#8FD3C4', // confirmation sur fond encre
  danger: '#B3261E',
  dangerTint: '#FBE9E7',
  scrim: 'rgba(27, 42, 47, 0.45)',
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
export const type = {
  title: { fontFamily: fonts.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.4, color: colors.ink },
  heading: { fontFamily: fonts.semibold, fontSize: 20, lineHeight: 26, letterSpacing: -0.2, color: colors.ink },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: colors.ink },
  bodyMedium: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22, color: colors.ink },
  label: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.inkSoft },
  meta: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
    fontVariant: ['tabular-nums'],
  },
  small: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16, color: colors.muted },
} satisfies Record<string, TextStyle>;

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
