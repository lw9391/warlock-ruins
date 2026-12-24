import { beforeAll, describe, expect, it } from 'vitest';
import { Game } from '../game/game.ts';
import type { Spell } from '../game/spells.ts';
import type { GameState } from '../game/state.ts';
import { GREY_ROOM } from '../levels/grey-room.ts';
import { reticleOf } from './aim.ts';

let start: GameState;
beforeAll(async () => {
  ({ start } = await Game.create(GREY_ROOM));
});

/** The reticle with this spell over this thing, so many metres away. */
function reticle(spell: Spell, on: string | null, away = 3, change: Partial<GameState> = {}) {
  const { x, y, z } = start.player;
  const player = { ...start.player, spell };
  const aim = { x, y, z: z - away, on };
  return reticleOf(GREY_ROOM, { ...start, player, aim, ...change });
}

describe('the reticle', () => {
  it.each([
    ['ember', 'brazier-floor'],
    ['ember', 'vines'],
    ['ember', 'jaguar'],
    ['force', 'block'],
    ['force', 'jaguar'],
    ['frost', 'pool'],
    ['frost', 'darts'],
  ] as const)('takes the shape of %s over %s', (spell, on) => {
    expect(reticle(spell, on)).toBe(spell);
  });

  it.each([
    ['ember', 'block'],
    ['ember', 'pool'],
    ['force', 'brazier-floor'],
    ['frost', 'vines'],
    ['ember', 'shrine'],
    ['ember', null],
  ] as const)('stays plain for %s over %s', (spell, on) => {
    expect(reticle(spell, on)).toBeNull();
  });

  it('stays plain when the spell does not reach that far', () => {
    expect(reticle('force', 'block', 7.9)).toBe('force');
    expect(reticle('force', 'block', 8.1)).toBeNull();
    expect(reticle('ember', 'vines', 20)).toBe('ember');
  });

  it('never tells of something hidden, whatever the rules say', () => {
    const vines = (hidden: boolean) => ({
      objects: start.objects.map((object) =>
        object.id === 'vines' ? { ...object, hidden } : object,
      ),
    });
    expect(reticle('ember', 'vines', 2, vines(false))).toBe('ember');
    expect(reticle('ember', 'vines', 2, vines(true))).toBeNull();
  });
});
