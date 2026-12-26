import { Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { NewEvent } from '../game/events.ts';
import type { GameState, Player } from '../game/state.ts';
import { GREY_ROOM } from '../levels/grey-room.ts';
import { TICK_SECONDS } from '../render/blend.ts';
import { Effects } from '../render/effects/effects.ts';

const player = { x: 0, y: 0, z: 0, feetY: 0, yaw: 0, onGround: true, doing: null, spell: 'ember' };
const STATE = {
  tick: 1,
  player,
  monsters: [],
  objects: [],
  projectiles: [],
} as unknown as GameState;
const AT = { x: -1.5, y: 1, z: -2.4 };
const ORB = new Vector3(0, 2, 0);

function setUp() {
  const scene = new Scene();
  const effects = new Effects(scene, GREY_ROOM);
  const draw = (seconds: number, state = STATE): void => {
    effects.update({ previous: state, current: state, blend: 1 }, ORB, seconds, seconds);
  };
  const happen = (...events: NewEvent[]): void => {
    effects.handle(
      events.map((event) => ({ ...event, tick: 1 })),
      STATE,
    );
  };
  return { scene, effects, draw, happen };
}

const landed = (on: string | null, reacted: boolean): NewEvent => ({
  type: 'spell-landed',
  spell: 'ember',
  at: AT,
  on,
  reacted,
});

describe('effects', () => {
  it('make nothing new while playing', () => {
    const { scene, effects, draw, happen } = setUp();
    const parts = scene.children.length;
    const bolt = {
      spell: 'ember',
      ...AT,
      velocity: { x: 0, y: 0, z: -28 },
      reach: 9,
      bend: 0,
    } as const;
    const state = { ...STATE, projectiles: [1, 2, 3, 4].map((id) => ({ ...bolt, id })) };
    for (let i = 0; i < 200; i++) {
      happen(landed(null, false), {
        type: 'hit',
        ...{ who: 'jaguar', by: 'player', damage: 1, at: AT, spell: 'frost' },
      });
      draw(TICK_SECONDS, state);
      expect(effects.glows.length).toBeLessThanOrEqual(2);
    }
    expect(scene.children).toHaveLength(parts);
  });

  it('gather light at the raised staff until the spell leaves or is broken off', () => {
    const doing = { kind: 'cast', tick: 5, length: 54, yaw: 0, spell: 'ember' };
    const casts = { ...STATE, player: { ...player, doing } } as unknown as GameState;
    const { effects, draw, happen } = setUp();
    const brightness = (): number => effects.glows[0]?.intensity ?? 0;
    happen({ type: 'cast-started', spell: 'ember' });
    draw(0.1, casts);
    const early = brightness();
    draw(0.25, casts);
    expect(early).toBeGreaterThan(0);
    expect(brightness()).toBeGreaterThan(early);
    expect(effects.particles.alive).toBeGreaterThan(5);
    happen({ type: 'cast-broken-off' });
    draw(TICK_SECONDS, casts);
    expect(effects.glows).toEqual([]);
    // Also when the caster dies.
    happen({ type: 'cast-started', spell: 'ember' });
    draw(0.2, casts);
    draw(TICK_SECONDS);
    expect(effects.glows).toEqual([]);
  });

  it('are over after a while', () => {
    const { effects, draw, happen } = setUp();
    happen(landed('vines', true), { type: 'healed' }, { type: 'rested', shrine: 'shrine' });
    draw(TICK_SECONDS);
    expect(effects.particles.alive).toBeGreaterThan(0);
    for (let i = 0; i < 180; i++) draw(TICK_SECONDS);
    expect(effects.particles.alive).toBe(0);
    expect(effects.glows).toEqual([]);
  });

  it('give light where a spell works or meets stone, and none for the wrong spell', () => {
    const glows = ([on, reacted]: readonly [string | null, boolean]): number => {
      const { effects, happen } = setUp();
      happen(landed(on, reacted));
      return effects.glows.length;
    };
    expect(glows(['brazier-floor', true])).toBe(1);
    expect(glows([null, false])).toBe(1);
    expect(glows(['pool', false])).toBe(0);
  });

  it('shake the picture when the player is hit, and only then', () => {
    const shaken = (who: string): number => {
      const { effects, draw, happen } = setUp();
      happen({ type: 'hit', who, by: 'x', damage: 1, at: AT, spell: null });
      let most = 0;
      for (let i = 0; i < 30; i++) {
        draw(TICK_SECONDS);
        most = Math.max(most, Math.abs(effects.unrest.roll) + effects.unrest.push);
      }
      expect(Math.abs(effects.unrest.roll) + effects.unrest.push).toBe(0);
      return most;
    };
    expect(shaken('player')).toBeGreaterThan(0.01);
    expect(shaken('jaguar')).toBe(0);
  });

  it('darken the picture only at the end of dying', () => {
    const { scene, draw } = setUp();
    const dark = (tick: number): unknown => {
      const doing: Player['doing'] = { kind: 'die', tick, length: 90, yaw: 0, spell: null };
      draw(0, { ...STATE, player: { ...STATE.player, doing } });
      return veil(scene);
    };
    expect(dark(30)).toBe(0);
    expect(dark(90)).toBe(1);
  });
});

function veil(scene: Scene): unknown {
  let dark: unknown;
  scene.traverse((item) => {
    if (item.name !== 'veil' || !('material' in item)) return;
    const { uniforms } = item.material as { uniforms: Record<string, { value: unknown }> };
    dark = uniforms['dark']?.value;
  });
  return dark;
}
