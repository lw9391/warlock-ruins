import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

// The project's real configuration. Only the rules that need type information are off, because the
// snippets are not files on disk.
const eslint = new ESLint({
  overrideConfig: {
    languageOptions: { parserOptions: { project: null } },
    rules: { ...tseslint.configs.disableTypeChecked.rules },
  },
});

async function problems(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  if (!result) throw new Error(`${filePath} was not linted`);
  const fatal = result.messages.find((message) => message.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages
    .map((message) => message.ruleId ?? 'none')
    .filter(
      (id) =>
        id === 'local/boundaries' || id.startsWith('no-restricted') || id.includes('triple-slash'),
    );
}

describe('folder boundaries', () => {
  it.each([
    ['game', `import * as T from 'three'; console.log(T);`],
    ['game', `import type { Mesh } from 'three'; export type A = Mesh;`],
    ['game', `import { x } from 'three/addons/x.js'; console.log(x);`],
    ['game', `import '../render/view.ts';`],
    ['game', `import type { A } from '../levels/a.ts'; export type B = A;`],
    ['game', `export * from '../app/main.ts';`],
    ['game', `export { a } from '../app/main.ts';`],
    ['game', `export const a = () => import('three');`],
    ['game', `export const a = (b: string) => import(b);`],
    ['game', `export type A = import('three').Mesh;`],
    ['game', `import { readFileSync } from 'node:fs'; console.log(readFileSync);`],
    ['game', `export const a = import.meta.glob('../render/*.ts');`],
    ['game', `import { render } from 'preact'; console.log(render);`],
    ['levels', `import { step } from '../game/game.ts'; console.log(step);`],
    ['render', `import { step } from '../game/game.ts'; console.log(step);`],
    ['render', `import { type A, step } from '../game/game.ts'; export type B = A; step();`],
    ['render', `import { type A } from '../game/a.ts'; export type B = A;`],
    ['render', `import '../ui/overlay.tsx';`],
    ['render', `import { render } from 'preact'; console.log(render);`],
    ['ui', `import * as T from 'three'; console.log(T);`],
    ['audio', `import '../render/view.ts';`],
    ['app', `import '../tools/shots.ts';`],
  ])('refuses in %s/: %s', async (folder, code) => {
    expect(await problems(`${folder}/probe.ts`, code)).toEqual(['local/boundaries']);
  });

  it.each([
    ['game', `import R from '@dimforge/rapier3d-compat'; console.log(R);`],
    ['game', `import { a } from './a.ts'; console.log(a);`],
    ['levels', `import type { A } from '../game/a.ts'; export type B = A;`],
    ['render', `import type { A } from '../game/a.ts'; export type B = A;`],
    ['render', `export type { A } from '../game/a.ts';`],
    ['render', `import * as T from 'three/addons/x.js'; console.log(T);`],
    ['app', `import { a } from '../game/a.ts'; console.log(a);`],
  ])('allows in %s/: %s', async (folder, code) => {
    expect(await problems(`${folder}/probe.ts`, code)).toEqual([]);
  });

  it('looks at the real folder, however deep the file is', async () => {
    const code = `import { a } from '../../game/a.ts'; console.log(a);`;
    expect(await problems('render/stress/probe.ts', code)).toEqual(['local/boundaries']);
    expect(await problems('app/deep/probe.ts', code)).toEqual([]);
  });

  it('refuses a relative import without its extension', async () => {
    expect(await problems('app/probe.ts', `import '../game/a';`)).toEqual(['local/boundaries']);
  });
});

describe('ways around the rules', () => {
  it.each(['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'])(
    'cover .%s files',
    async (end) => {
      const code = `import 'three'; Math.random(); Date.now();`;
      const found = await problems(`game/probe.${end}`, code);
      expect(found.sort()).toEqual([
        'local/boundaries',
        'no-restricted-globals',
        'no-restricted-properties',
      ]);
    },
  );

  it.each(['lib="dom"', 'types="three"', 'path="../render/view.ts"'])(
    'refuse /// <reference %s />',
    async (what) => {
      const code = `/// <reference ${what} />\nexport const a = 1;`;
      expect(await problems('game/probe.ts', code)).toEqual([
        '@typescript-eslint/triple-slash-reference',
      ]);
    },
  );

  it('cannot be switched off by a comment in game/', async () => {
    const code = `/* eslint-disable */\nimport 'three';`;
    expect(await problems('game/probe.ts', code)).toContain('local/boundaries');
  });
});

describe('the rules stay repeatable', () => {
  it.each([
    [`export const a = Math.random();`, 'no-restricted-properties'],
    [`export const { random } = Math;`, 'no-restricted-properties'],
    [`export const a = Date.now();`, 'no-restricted-globals'],
    [`export const a = new Intl.DateTimeFormat().format();`, 'no-restricted-globals'],
    [`export const a = globalThis.Date.now();`, 'no-restricted-globals'],
  ])('refuses in game/: %s', async (code, rule) => {
    expect(await problems('game/probe.ts', code)).toEqual([rule]);
    expect(await problems('render/probe.ts', code)).toEqual([]);
  });
});
