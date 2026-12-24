import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';
import { boundariesRule } from './tools/lint/boundaries.ts';

const NO_CLOCK = 'The rules count ticks and never read a clock.';

export default defineConfig(
  globalIgnores(['dist', 'shots', 'test-results', 'playwright-report']),
  {
    files: ['**/*.{ts,tsx,js}'],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        project: ['tsconfig.game.json', 'tsconfig.web.json', 'tsconfig.node.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    plugins: { local: { rules: { boundaries: boundariesRule } } },
    rules: {
      'local/boundaries': 'error',
      eqeqeq: 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    // The type checker already hides the DOM and timers here (tsconfig.game.json). These two are
    // part of the language itself, so lint has to refuse them.
    files: ['game/**/*.ts', 'levels/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { globals: [{ name: 'Date', message: NO_CLOCK }], checkGlobalObject: true },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'Randomness in the rules comes from a seeded generator.',
        },
      ],
    },
  },
);
