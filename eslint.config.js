import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';
import { boundariesRule } from './tools/lint/boundaries.ts';

const NO_CLOCK = 'The rules count ticks and never read a clock.';

/** Every extension that can hold code, so that no file escapes the rules by its name. */
const EXTENSIONS = '{ts,tsx,mts,cts,js,jsx,mjs,cjs}';

export default defineConfig(
  globalIgnores(['dist', 'shots', 'test-results', 'playwright-report']),
  {
    files: [`**/*.${EXTENSIONS}`],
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
      // `import { type A }` still loads the file while running; `import type { A }` does not.
      '@typescript-eslint/no-import-type-side-effects': 'error',
      // These comments would bring the DOM or a package into a folder that may not have it.
      '@typescript-eslint/triple-slash-reference': [
        'error',
        { lib: 'never', path: 'never', types: 'never' },
      ],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    // The type checker already hides the DOM and timers here (tsconfig.game.json). These two are
    // part of the language itself, so lint has to refuse them.
    files: [`{game,levels}/**/*.${EXTENSIONS}`],
    // No exceptions by comment either.
    linterOptions: { noInlineConfig: true },
    rules: {
      'no-restricted-globals': [
        'error',
        {
          globals: [
            { name: 'Date', message: NO_CLOCK },
            // Its date formats read the clock.
            { name: 'Intl', message: NO_CLOCK },
          ],
          checkGlobalObject: true,
        },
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
