import type { Vector3 } from 'three';
import { BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, Scene } from 'three';
import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../game/events.ts';
import type { GameState, Player, PlayerAction } from '../game/state.ts';
import type { Act, Character } from './characters/character.ts';
import { TICK_SECONDS } from './blend.ts';
import { FlatMaterial } from './effects/cover.ts';
import { lookOf, PlayerFigure } from './player-figure.ts';

/** A body that writes down what it is told. */
class FakeBody implements Character {
  readonly root = new Group();
  readonly textures = [];
  readonly clipNames = [];
  playing = 'idle';
  /** Seconds into what it does. */
  into = 0;
  acts = 0;
  way = 0;

  constructor() {
    this.root.add(new Mesh(new BoxGeometry(), new MeshBasicMaterial()));
  }

  orb = (target: Vector3): Vector3 => target;
  act(action: Act): void {
    this.playing = action;
    this.into = 0;
    this.acts++;
  }
  startAfresh(): void {
    this.playing = 'idle';
  }
  freeze(): void {
    this.into = 0;
  }
  update(seconds: number, _: number, way = 0): void {
    this.way = way;
    this.into += seconds;
  }
}

const state = (tick: number, change: Partial<Player> = {}): GameState =>
  ({
    tick,
    player: {
      ...{ x: 0, y: 0, z: 0, feetY: 0, yaw: 0, speed: 0, onGround: true, health: 5 },
      ...{ doing: null, rollInvulnerable: false, hitInvulnerableTicks: 0, ...change },
    },
  }) as GameState;

const doing = (kind: PlayerAction['kind'], tick: number): Partial<Player> => ({
  doing: { kind, tick, length: 36, yaw: 0, spell: kind === 'cast' ? 'force' : null },
});

const HIT: GameEvent = {
  ...{ type: 'hit', who: 'player', by: 'jaguar', damage: 1, tick: 5 },
  ...{ at: { x: 0, y: 1, z: 0 }, spell: null },
};

/** How much of what is behind the middle of the body it hides, as its shader works it out. */
function coverOf(body: FakeBody): number {
  const { material } = body.root.children[0] as Mesh;
  if (!(material instanceof FlatMaterial)) return 1;
  const value = (name: string): number => Number(material.uniforms[name]?.value);
  return Math.min(1, value('cover') * Math.min(1, 0.25 + value('body')));
}

function setUp() {
  const body = new FakeBody();
  const figure = new PlayerFigure(new Scene(), body);
  const draw = (
    previous: GameState,
    current: GameState,
    blend: number,
    world: number,
    distance = 4,
  ) => {
    figure.update({ previous, current, blend }, world, TICK_SECONDS, new Color(), distance);
  };
  return { body, figure, draw };
}

describe('how the warlock looks', () => {
  const player = { rollInvulnerable: false, hitInvulnerableTicks: 0, doing: null };

  it('is an outline in exactly the ticks that let attacks pass', () => {
    const { figure, draw } = setUp();
    for (let tick = 1; tick <= 36; tick++) {
      const rollInvulnerable = tick >= 3 && tick <= 20;
      const now = state(tick, { ...doing('roll', tick), rollInvulnerable });
      draw(now, now, 1, TICK_SECONDS);
      expect(figure.shown.worn, `tick ${tick}`).toBe(rollInvulnerable);
      if (!rollInvulnerable) expect(figure.shown.images, `tick ${tick}`).toBe(0);
    }
  });

  it('leaves two images behind before the protection ends', () => {
    const { figure, draw } = setUp();
    const seen = Array.from({ length: 18 }, (_, i) => {
      const now = state(i + 3, { ...doing('roll', i + 3), rollInvulnerable: true });
      draw(now, now, 1, TICK_SECONDS);
      return figure.shown.images;
    });
    expect(seen[0]).toBe(1);
    expect(seen.at(-1)).toBe(2);
  });

  it('shows the outline above all, since it is a promise', () => {
    const rolls = { ...player, rollInvulnerable: true, hitInvulnerableTicks: 5 };
    expect(lookOf(rolls, true, 0.5)).toBe('outline');
    expect(lookOf(player, true, 4)).toBe('white');
  });

  it('blinks while a hit protects, and is there when that ends', () => {
    const looks = Array.from({ length: 40 }, (_, left) =>
      lookOf({ ...player, hitInvulnerableTicks: left }, false, 4),
    );
    expect(looks[0]).toBe('own');
    expect(looks.filter((look) => look === 'unseen')).toHaveLength(20);
  });

  it('does not blink while dying', () => {
    const { doing: dies } = state(1, doing('die', 30)).player;
    for (let left = 0; left < 40; left++) {
      expect(lookOf({ ...player, doing: dies, hitInvulnerableTicks: left }, false, 4)).toBe('own');
    }
  });

  it('never disappears before a wall, however close the camera is', () => {
    const { figure, draw, body } = setUp();
    const now = state(5);
    const covers = [2, 0.9, 0.7, 0.4, 0.1].map((distance) => {
      draw(now, now, 1, TICK_SECONDS, distance);
      expect(figure.shown.visible).toBe(true);
      return coverOf(body);
    });
    expect(covers[0]).toBe(1);
    expect(covers[4]).toBeGreaterThanOrEqual(0.25);
    expect(covers[4]).toBeLessThan(0.4);
    expect(covers).toEqual([...covers].sort((a, b) => b - a));
  });

  it('is white for a moment after a hit, also while the world stands still', () => {
    const { figure, draw } = setUp();
    const now = state(5);
    figure.handle([HIT], now);
    draw(now, now, 1, 0);
    expect(figure.shown.worn).toBe(true);
    for (let i = 0; i < 6; i++) draw(now, now, 1, 0);
    expect(figure.shown.worn).toBe(false);
  });

  it('fades when the camera is close', () => {
    expect(lookOf(player, false, 1.1)).toBe('own');
    expect(lookOf(player, false, 0.9)).toBe('faint');
  });
});

describe('what the body does', () => {
  it('flinches at a hit, but not out of a spell that goes on', () => {
    const after = (change: Partial<Player>): string => {
      const { figure, draw, body } = setUp();
      const now = state(5, change);
      draw(now, now, 1, TICK_SECONDS);
      figure.handle([HIT], now);
      return body.playing;
    };
    expect(after({})).toBe('hit');
    expect(after(doing('roll', 25))).toBe('hit');
    expect(after(doing('cast', 5))).toBe('force');
    expect(after(doing('sight', 5))).toBe('sight');
  });

  it('leaves no image of what is hidden, such as the flask, when it rolls', () => {
    const body = new FakeBody();
    const flask = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    flask.visible = false;
    body.root.add(flask);
    const scene = new Scene();
    const figure = new PlayerFigure(scene, body);
    const now = state(5, { ...doing('roll', 5), rollInvulnerable: true });
    figure.update({ previous: now, current: now, blend: 1 }, 0, TICK_SECONDS, new Color(), 4);
    const images = scene.children.filter(({ name, visible }) => name === 'after-image' && visible);
    expect(images).toHaveLength(1);
  });

  it('turns to the aim for a spell, and to where it goes otherwise', () => {
    const { body, draw } = setUp();
    const turned = (kind: PlayerAction['kind']): number => {
      const { doing: action } = doing(kind, 3);
      const now = state(5, { yaw: 1, doing: action ? { ...action, yaw: -0.5 } : null });
      draw(now, now, 1, TICK_SECONDS);
      return body.root.rotation.y - Math.PI;
    };
    expect(turned('cast')).toBeCloseTo(-0.5);
    expect(turned('sight')).toBeCloseTo(-0.5);
    expect(turned('roll')).toBeCloseTo(1);
  });

  it('knows which way it goes while it looks at the aim', () => {
    const { body, draw } = setUp();
    const way = (kind: PlayerAction['kind'], x: number, z: number, speed = 2.5): number => {
      const now = state(6, { x, z, speed, ...doing(kind, 3) });
      draw(state(5, { speed, ...doing(kind, 2) }), now, 1, TICK_SECONDS);
      return body.way;
    };
    // The aim is ahead, which is -Z.
    expect(way('cast', 0, -0.04)).toBeCloseTo(0);
    expect(way('cast', -0.04, 0)).toBeCloseTo(Math.PI / 2);
    expect(way('cast', 0.04, 0)).toBeCloseTo(-Math.PI / 2);
    expect(Math.abs(way('cast', 0, 0.04))).toBeCloseTo(Math.PI);
    expect(way('cast', 0.04, 0, 0)).toBe(0);
    expect(way('roll', 0.04, 0)).toBe(0);
  });

  it('is as far into a movement as the rules are, however late it is first drawn', () => {
    const { body, draw } = setUp();
    draw(state(9, doing('cast', 4)), state(10, doing('cast', 5)), 0.5, 0.2);
    expect(body.playing).toBe('force');
    expect(body.into).toBeCloseTo(4.5 * TICK_SECONDS);
    draw(state(11, doing('cast', 6)), state(12, doing('cast', 7)), 0.5, 2 * TICK_SECONDS);
    expect(body.into).toBeCloseTo(6.5 * TICK_SECONDS);
    expect(body.acts).toBe(1);
  });

  it('stands still while the world does', () => {
    const { body, draw } = setUp();
    const now = state(10, doing('roll', 5));
    draw(now, now, 1, TICK_SECONDS);
    const { into } = body;
    for (let i = 0; i < 5; i++) draw({ ...now }, { ...now }, i / 5, 0);
    expect(body.into).toBe(into);
    expect(body.acts).toBe(1);
  });

  it('starts again when the same thing is done once more', () => {
    const { body, draw } = setUp();
    draw(state(29, doing('cast', 15)), state(30, doing('cast', 16)), 1, TICK_SECONDS);
    draw(state(30, doing('cast', 16)), state(31, doing('cast', 1)), 1, TICK_SECONDS);
    expect(body.acts).toBe(2);
    expect(body.into).toBeCloseTo(TICK_SECONDS);
  });
});
