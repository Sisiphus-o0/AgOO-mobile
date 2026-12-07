// Tests d'écran (npm run test:ecrans) : l'app entière est affichée par Jest,
// avec ses modules natifs remplacés par des faux (test-ecrans/preparation.ts).
// La logique sans écran se teste avec Node (test/).
//
// Préréglage Android : sur iOS, une feuille d'actions ne lance l'action
// choisie qu'à la fin de son animation (onDismiss), que Jest ne joue pas.
const preset = require('jest-expo/android/jest-preset');

// babel-preset-expo est rangé sous node_modules/expo : on le désigne ici
// plutôt que par un babel.config.js, qui changerait aussi la construction de
// l'app (Metro).
const babelPresetExpo = require.resolve('babel-preset-expo', {
  paths: [require.resolve('expo/package.json')],
});
const transform = Object.fromEntries(
  Object.entries(preset.transform).map(([pattern, value]) =>
    Array.isArray(value) && value[0] === 'babel-jest'
      ? [pattern, ['babel-jest', { ...value[1], presets: [babelPresetExpo] }]]
      : [pattern, value]
  )
);

module.exports = {
  ...preset,
  transform,
  testMatch: ['<rootDir>/test-ecrans/**/*.test.tsx'],
  setupFiles: [...preset.setupFiles, '<rootDir>/test-ecrans/preparation.ts'],
  setupFilesAfterEnv: ['<rootDir>/test-ecrans/chaque-test.ts'],
  testTimeout: 10_000,
};
