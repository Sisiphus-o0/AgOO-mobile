// Captures et enregistrements de l'écran bloqués tant que le verrouillage
// est activé : celui qui protège ses fichiers par empreinte ne veut pas
// qu'une capture les montre. Sur Android (FLAG_SECURE), l'aperçu dans les
// apps récentes est vide aussi ; sur iOS, celui du sélecteur d'apps est
// flouté. Le cache « agOO » qui masque l'app hors du premier plan reste en
// place pour les versions d'iOS où la protection native manque.
//
// On ne fait que bloquer : aucune écoute des captures (ni l'autorisation de
// lire les photos qui va avec, retirée dans app.json).
import * as ScreenCapture from 'expo-screen-capture';
import { Platform } from 'react-native';

// Clé à nous : un autre usage du module ne lève pas ce blocage.
const KEY = 'agoo-lock';
let blocked = false;

export function setScreenCaptureBlocked(value: boolean): void {
  if (blocked === value) return;
  blocked = value;
  ignoreErrors(() =>
    value
      ? ScreenCapture.preventScreenCaptureAsync(KEY)
      : ScreenCapture.allowScreenCaptureAsync(KEY)
  );
  if (Platform.OS === 'ios') {
    ignoreErrors(() =>
      value
        ? ScreenCapture.enableAppSwitcherProtectionAsync()
        : ScreenCapture.disableAppSwitcherProtectionAsync()
    );
  }
}

// Expo Go, appareil qui ne le permet pas : l'app continue sans.
function ignoreErrors(call: () => Promise<void>): void {
  try {
    call().catch(() => {});
  } catch {
    // indisponible
  }
}
