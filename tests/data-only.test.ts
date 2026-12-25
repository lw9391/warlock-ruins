import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MONSTERS } from '../game/monsters.ts';
import { OBJECTS } from '../game/objects.ts';
import { SPELLS } from '../game/spells.ts';
import { TRAPS } from '../game/traps.ts';
import { GREY_ROOM } from '../levels/grey-room.ts';

/** The files that may name a spell, a thing or a monster: rows of data, their types and tests. */
const DATA = ['spells.ts', 'objects.ts', 'monsters.ts', 'traps.ts', 'level.ts', 'state.ts'];
/**
 * Which key chooses which spell, and which spell comes first. And a shrine is a place to come back
 * to, whatever it is called.
 */
const EXCEPTIONS: Readonly<Record<string, readonly string[]>> = {
  'acting.ts': ['ember', 'force', 'frost'],
  'events.ts': ['shrine'],
  'game.ts': ['shrine'],
  'player.ts': ['ember'],
};
/** Every spell and every kind of thing, and the names that the level gives to its things. */
const NAMES = [
  ...[SPELLS, OBJECTS, MONSTERS, TRAPS].flatMap((table) => Object.keys(table)),
  ...[GREY_ROOM.objects, GREY_ROOM.monsters, GREY_ROOM.traps, GREY_ROOM.shrines].flatMap((list) =>
    list.map(({ id }) => id),
  ),
];
const NAME = new RegExp(`(?<![\\w-])(${NAMES.join('|')})(?![\\w-])`, 'g');

describe('spells and things meet through elements only', () => {
  it('knows the names that it looks for', () => {
    expect(NAMES).toEqual(expect.arrayContaining(['ember', 'vines', 'jaguar', 'darts', 'pool']));
    expect("'pool' or 'step'".match(NAME)).toEqual(['pool', 'step']);
  });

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
    const named = quoted.flatMap((text) => text.match(NAME) ?? []);
    const allowed = EXCEPTIONS[file] ?? [];
    expect(named.filter((name) => !allowed.includes(name))).toEqual([]);
  });
});
