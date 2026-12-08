// Préférences de l'app (non sensibles), dans un petit fichier JSON du
// dossier Documents. Lecture synchrone : l'apparence choisie est connue
// dès le premier affichage, sans clignotement du mauvais thème.
import { File, Paths } from 'expo-file-system';
import { isSortOrder, type SortOrder } from './folderView';

export type ThemePreference = 'light' | 'dark' | 'system';

export type Preferences = {
  theme: ThemePreference;
  // Autorisation des notifications déjà demandée (Android 13+) : on ne
  // la redemande pas à chaque envoi.
  notificationsAsked: boolean;
  // Ordre des fichiers dans un dossier.
  sort: SortOrder;
};

const DEFAULTS: Preferences = { theme: 'system', notificationsAsked: false, sort: 'name' };
const FILE_NAME = 'agoo-preferences.json';

function preferencesFile(): File {
  return new File(Paths.document, FILE_NAME);
}

function isThemePreference(v: unknown): v is ThemePreference {
  return v === 'light' || v === 'dark' || v === 'system';
}

export function loadPreferences(): Preferences {
  try {
    const file = preferencesFile();
    if (!file.exists) return { ...DEFAULTS };
    const data = JSON.parse(file.textSync());
    return {
      theme: isThemePreference(data?.theme) ? data.theme : DEFAULTS.theme,
      notificationsAsked: data?.notificationsAsked === true,
      sort: isSortOrder(data?.sort) ? data.sort : DEFAULTS.sort,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

// Enregistre les préférences modifiées (les autres sont conservées).
export function savePreferences(changes: Partial<Preferences>): void {
  try {
    const file = preferencesFile();
    const prefs = { ...loadPreferences(), ...changes };
    if (!file.exists) file.create({ intermediates: true });
    file.writeSync(JSON.stringify(prefs));
  } catch {
    // Préférence non enregistrée : elle s'applique quand même jusqu'à la
    // fermeture de l'app.
  }
}
