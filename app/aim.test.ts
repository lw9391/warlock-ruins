import { describe, expect, it } from 'vitest';
import type { Element } from '../game/reactions.ts';
import type { Spell } from '../game/spells.ts';
import type { GameState } from '../game/state.ts';
import { reticleOf } from './aim.ts';

/** The reticle with this spell over something that reacts to these elements. */
function reticle(spell: Spell, affectedBy: readonly Element[], away = 3): Spell | null {
  const player = { x: 1, z: 2, spell } as GameState['player'];
  return reticleOf({
    player,
    aim: { x: 1, y: 1, z: 2 - away, on: 'thing', affectedBy, inReach: true },
  });
}

describe('the reticle', () => {
  it('takes the shape of a spell over what it does something to', () => {
    expect(reticle('ember', ['burn'])).toBe('ember');
    expect(reticle('force', ['burn', 'push'])).toBe('force');
    expect(reticle('frost', ['freeze'])).toBe('frost');
  });

  it('stays plain over everything else, and over what the rules tell nothing of', () => {
    expect(reticle('ember', ['push'])).toBeNull();
    expect(reticle('force', ['reveal'])).toBeNull();
    expect(reticle('ember', [])).toBeNull();
  });

  it('stays plain when the spell does not reach that far', () => {
    expect(reticle('force', ['push'], 7.9)).toBe('force');
    expect(reticle('force', ['push'], 8.1)).toBeNull();
    expect(reticle('ember', ['burn'], 20)).toBe('ember');
  });
});
