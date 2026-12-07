// ESLint (règles d'Expo) et Prettier (mise en forme, vérifiée par ESLint),
// selon le guide d'Expo : https://docs.expo.dev/guides/using-eslint/
// npm run lint vérifie (sans aucun avertissement toléré), npm run lint:fix
// corrige ce qui peut l'être. Lancé par l'intégration continue.
const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const eslintPluginPrettierRecommended = require('eslint-plugin-prettier/recommended');

module.exports = defineConfig([
  globalIgnores(['dist/*', 'android/*', 'ios/*', '.expo/*']),
  expoConfig,
  eslintPluginPrettierRecommended,
  {
    rules: {
      // Textes de l'interface en français : l'apostrophe y est partout et
      // sans danger en React Native. Les autres caractères restent
      // signalés.
      'react/no-unescaped-entities': ['error', { forbid: ['>', '}', '"'] }],
      // Règles écrites pour le code compilé par React Compiler, qui n'est
      // pas activé ici. Les cas signalés sont voulus (état remis à zéro
      // quand une prop change, ref lue par un gestionnaire d'événement et
      // non pendant le rendu). À réactiver avec le compilateur (voir le
      // README, « Optimisation du code »).
      'react-hooks/refs': 'off',
      'react-hooks/set-state-in-effect': 'off',
    },
  },
]);
