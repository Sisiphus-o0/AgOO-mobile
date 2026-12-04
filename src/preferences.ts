// Préférences de l'app (non sensibles), dans un petit fichier JSON du
// dossier Documents. Lecture synchrone : l'apparence choisie est connue
// dès le premier affichage, sans clignotement du mauvais thème.
import { File, Paths } from 'expo-file-system';

export type ThemePreference = 'light' | 'dark' | 'system';

export type Preferences = {
  theme: ThemePreference;
};

const DEFAULTS: Preferences = { theme: 'system' };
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
    return { theme: isThemePreference(data?.theme) ? data.theme : DEFAULTS.theme };
  } catch {
    return { ...DEFAULTS };
  }
}

export function savePreferences(prefs: Preferences): void {
  try {
    const file = preferencesFile();
    if (!file.exists) file.create({ intermediates: true });
    file.write(JSON.stringify(prefs));
  } catch {
    // Préférence non enregistrée : elle s'applique quand même jusqu'à la
    // fermeture de l'app.
  }
}
