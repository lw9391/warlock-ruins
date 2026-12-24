import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** The files that may name a spell, a thing or a monster: rows of data, their types and tests. */
const DATA = ['spells.ts', 'objects.ts', 'monsters.ts', 'traps.ts', 'level.ts', 'state.ts'];
/** Which key chooses which spell, which spell comes first, and how wide each kind's walker is. */
const EXCEPTIONS: Readonly<Record<string, readonly string[]>> = {
  'acting.ts': ['ember', 'force', 'frost'],
  'player.ts': ['ember'],
  'game.ts': ['jaguar'],
};
const NAMES = /\b(ember|force|frost|brazier|vines|block|water|step|jaguar|darts)\b/g;

describe('spells and things meet through elements only', () => {
  const files = readdirSync('game').filter(
    (file) => file.endsWith('.ts') && !file.includes('test') && !DATA.includes(file),
  );

  it.each(files)('%s names none of them in code', (file) => {
    const code = readFileSync(`game/${file}`, 'utf8').replace(/\/\*[^]*?\*\/|\/\/.*/g, '');
    const quoted = [
      ...code.matchAll(/'[^'\n]*'|MONSTERS\.\w+|OBJECTS\.\w+|TRAPS\.\w+|SPELLS\.\w+/g),
    ]
      .map(([text]) => text)
      .filter((text) => !text.endsWith(".ts'"));
    const named = quoted.flatMap((text) => text.match(NAMES) ?? []);
    const allowed = EXCEPTIONS[file] ?? [];
    expect(named.filter((name) => !allowed.includes(name))).toEqual([]);
  });
});
