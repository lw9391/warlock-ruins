import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  type Object3D,
} from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { NewEvent } from '../game/events.ts';
import { Game } from '../game/game.ts';
import type { GameState, MonsterState, ObjectState, Player, TrapState } from '../game/state.ts';
import { SIGHT_REACH, SIGHT_TICKS } from '../game/tuning.ts';
import { GREY_ROOM } from '../levels/grey-room.ts';
import { TICK_SECONDS } from '../render/blend.ts';
import type { Character } from '../render/characters/character.ts';
import { Effects } from '../render/effects/effects.ts';
import { createSharedUniforms } from '../render/material.ts';
import { Play } from '../render/play.ts';
import { PlayerFigure } from '../render/player-figure.ts';
import type { MonsterFigure } from '../render/room/monster-figure.ts';
import { RoomScene } from '../render/room/scene.ts';
import { CURRENT_SETTINGS } from '../render/settings.ts';

/** What a picture shows of made-up moments: everything of the game but the bodies themselves. */

class FakeBody implements Character, MonsterFigure {
  readonly root = new Group();
  readonly textures = [];
  readonly clipNames = [];
  readonly playing = 'idle';
  /** Not said by most bodies: they can always be seen. */
  whole?: boolean;
  /** Seconds that it was told of in all. */
  moved = 0;

  constructor(name: string) {
    this.root.name = name;
    this.root.add(new Mesh(new BoxGeometry(), new MeshBasicMaterial()));
  }

  orb = (target: Vector3): Vector3 => target.copy(this.root.position).setY(2);
  act = (): void => undefined;
  freeze = (): void => undefined;
  startAfresh = (): void => undefined;
  update(seconds: number): void {
    this.moved += seconds;
  }
}

let start: GameState;
beforeAll(async () => {
  start = (await Game.create(GREY_ROOM)).start;
});

interface Change {
  readonly player?: Partial<Player>;
  readonly jaguar?: Partial<MonsterState>;
  readonly darts?: Partial<TrapState>;
  readonly objects?: Readonly<Record<string, Partial<ObjectState>>>;
  readonly pulse?: GameState['pulse'];
}

function made(tick: number, { player, jaguar, darts, objects = {}, pulse = null }: Change) {
  return {
    ...start,
    tick,
    pulse,
    player: { ...start.player, ...player },
    monsters: start.monsters.map((monster) => ({ ...monster, ...jaguar })),
    traps: start.traps.map((trap) => ({ ...trap, ...darts })),
    objects: start.objects.map((object) => ({ ...object, ...objects[object.id] })),
  };
}

function stage() {
  const scene = new Scene();
  const effects = new Effects(scene, GREY_ROOM);
  const { particles, lanes } = effects;
  const [warlock, jaguar] = [new FakeBody('warlock'), new FakeBody('jaguar')];
  scene.add(warlock.root);
  const parts = { level: GREY_ROOM, settings: CURRENT_SETTINGS, shared: createSharedUniforms() };
  const room = new RoomScene(scene, { ...parts, particles, lanes }, [jaguar]);
  const figure = new PlayerFigure(scene, warlock);
  const play = new Play({ room, effects, figure, character: warlock });
  const camera = new PerspectiveCamera();
  let tick = 0;
  let last: GameState | undefined;
  return {
    warlock,
    jaguar,
    effects,
    lanes,
    find: (name: string): Object3D => {
      const found = scene.getObjectByName(name);
      if (!found) throw new Error(`there is no ${name}`);
      return found;
    },
    /** One tick goes by, or as many as told, and each is drawn. */
    show: (change: Change, { ticks = 1, events = [] as readonly NewEvent[] } = {}): void => {
      for (let i = 0; i < ticks; i++) {
        const now = made(++tick, change);
        if (i === 0)
          play.handle(
            events.map((event) => ({ ...event, tick })),
            now,
          );
        play.update({ previous: last ?? now, current: now, blend: 1 }, TICK_SECONDS, camera, false);
        last = now;
      }
    },
    /** The world stands still, but pictures go on, as after a hit. */
    standStill: (pictures: number): void => {
      if (!last) throw new Error('nothing was shown yet');
      const now = { ...last, hitStop: 3 };
      for (let i = 0; i < pictures; i++) {
        play.update({ previous: last, current: now, blend: i % 2 }, TICK_SECONDS, camera, false);
      }
    },
  };
}

const isSeen = (item: Object3D | null): boolean => !item || (item.visible && isSeen(item.parent));
const filled = (stage: { lanes: Effects['lanes'] }): readonly unknown[] =>
  stage.lanes.shown.map((mesh) => {
    expect(isSeen(mesh)).toBe(true);
    return mesh.material.uniforms['filled']?.value as unknown;
  });

const LANE = { x: 0, y: 0, z: -11, yaw: 0.4, length: 4, width: 1.4 };
const attack = (phase: MonsterState['phase'], tick: number, length: number): Change => ({
  jaguar: { phase, tick, length, lane: phase === 'recover' ? null : LANE },
});
const touched = (who: string, did: 'burn-away' | 'freeze' | 'show'): NewEvent => ({
  ...{ type: 'reacted', who, did, at: LANE },
});

describe('the red shape of an attack', () => {
  it('fills while a monster winds up, is full in the strike, and is gone after it', () => {
    const room = stage();
    const shares = [6, 15, 24].map((tick) => {
      room.show(attack('windup', tick, 30));
      return filled(room);
    });
    expect(shares).toEqual([[0.2], [0.5], [0.8]]);
    room.show(attack('strike', 2, 10));
    expect(filled(room)).toEqual([1]);
    room.show(attack('recover', 2, 40));
    expect(filled(room)).toEqual([]);
  });

  it('fills while darts warn, stays in the strike, and is gone after it', () => {
    const room = stage();
    const shares = [6, 15, 24].map((tick) => {
      room.show({ darts: { phase: 'warning', tick, length: 30 } });
      return filled(room);
    });
    expect(shares).toEqual([[0.2], [0.5], [0.8]]);
    room.show({ darts: { phase: 'strike', tick: 2, length: 6 } });
    expect(filled(room)).toEqual([1]);
    room.show({ darts: { phase: 'rest', tick: 2, length: 6 } });
    expect(filled(room)).toEqual([]);
  });
});

describe('what spells change', () => {
  it('is hidden until Sight shows it, and stays whole when it is shown again', () => {
    const room = stage();
    const step = room.find('step');
    room.show({});
    expect(isSeen(step)).toBe(false);
    const shown = { objects: { 'hidden-step': { hidden: false, solid: true, shownTicks: 400 } } };
    room.show(shown, { events: [touched('hidden-step', 'show')], ticks: 60 });
    expect(isSeen(step)).toBe(true);
    room.show(shown, { events: [touched('hidden-step', 'show')] });
    expect(isSeen(step)).toBe(true);
    room.show({});
    expect(isSeen(step)).toBe(false);
  });

  it.each(GREY_ROOM.objects.map(({ id }) => id))('shows nothing of a hidden %s', (id) => {
    const room = stage();
    // Solid as it may be, as a hidden wall is.
    room.show({ objects: { [id]: { hidden: true, solid: true } } });
    expect(isSeen(room.find(id))).toBe(false);
    room.show({ objects: { [id]: { hidden: false } } });
    expect(isSeen(room.find(id))).toBe(true);
  });

  it('shows ice only where somebody can stand', () => {
    const room = stage();
    const sheet = room.find('sheet');
    room.show({ objects: { pool: { frozenTicks: 400, solid: false } } });
    expect(isSeen(sheet)).toBe(false);
    room.show({ objects: { pool: { frozenTicks: 400, solid: true } } });
    expect(isSeen(sheet)).toBe(true);
    room.show({ objects: { pool: { frozenTicks: 0, solid: true } } });
    expect(isSeen(sheet)).toBe(true);
  });

  it('spreads ice over water, but never again over ice', () => {
    const room = stage();
    const sheet = room.find('sheet');
    const [frozen, events] = [{ frozenTicks: 400, solid: true }, [touched('pool', 'freeze')]];
    const thawing = { frozenTicks: 200, solid: true };
    room.show({});
    room.show({ objects: { pool: frozen } }, { events });
    expect(sheet.scale.x).toBeLessThan(0.5);
    room.show({ objects: { pool: thawing } }, { ticks: 60 });
    expect(sheet.scale.x).toBe(1);
    // A second Frost: it lasts longer again, but it is there already.
    room.show({ objects: { pool: frozen } }, { events });
    expect(sheet.scale.x).toBe(1);
    room.show({ objects: { pool: { solid: false } } });
    room.show({ objects: { pool: frozen } }, { events });
    expect(sheet.scale.x).toBeLessThan(0.5);
  });

  it('puts ice over the holes for as long as the darts are frozen', () => {
    const room = stage();
    const ice = room.find('dart-ice');
    room.show({});
    expect(isSeen(ice)).toBe(false);
    room.show({ darts: { frozenTicks: 1 } });
    expect(isSeen(ice)).toBe(true);
  });

  it('has vines burn for a second, and then they are gone', () => {
    const room = stage();
    const vines = room.find('vines');
    const burnt = { objects: { vines: { burnt: true, solid: false } } };
    room.show({});
    expect(isSeen(vines)).toBe(true);
    room.show(burnt, { events: [touched('vines', 'burn-away')], ticks: 30 });
    expect(isSeen(vines)).toBe(true);
    room.show(burnt, { ticks: 32 });
    expect(isSeen(vines)).toBe(false);
  });

  it('gives nothing away that is hidden', () => {
    const room = stage();
    const groove = room.find('groove');
    room.show({ objects: { block: { hidden: true, solid: true } } });
    expect(isSeen(groove)).toBe(false);
    const block = GREY_ROOM.objects.find(({ id }) => id === 'block');
    if (!block) throw new Error('the room has no block');
    const at = { x: block.x, y: block.y + 0.6, z: block.z + block.depth / 2 };
    const landed: NewEvent = {
      ...{ type: 'spell-landed', spell: 'ember', at, on: null, reacted: false },
    };
    const marks = room.find('marks');
    expect(marks.visible).toBe(false);
    // Soot, as on any other stone, and on its face.
    room.show({ objects: { block: { hidden: true, solid: true } } }, { events: [landed] });
    expect(marks.visible).toBe(true);
    if (!(marks instanceof InstancedMesh)) throw new Error('marks are drawn all at once');
    const place = new Matrix4();
    marks.getMatrixAt(0, place);
    const faces = new Vector3().setFromMatrixColumn(place, 2).normalize();
    expect(faces.z).toBeCloseTo(1);
    room.show({ objects: { block: { hidden: false } } });
    expect(isSeen(groove)).toBe(true);
  });
});

describe('a monster that cannot be seen', () => {
  it('is not given away by rime, by the flash of a hit or by its health', () => {
    const room = stage();
    const { jaguar } = room;
    const [body] = jaguar.root.children;
    if (!(body instanceof Mesh)) throw new Error('there is no body');
    const own: unknown = body.material;
    const rime = body.children[0] ?? null;
    if (!rime) throw new Error('there is no rime');
    const what = { who: 'jaguar', by: 'player', damage: 10, spell: 'ember' } as const;
    const hit = { type: 'hit', ...what, at: { x: 0, y: 1, z: 0 } } as const;
    const frozen = { jaguar: { slowTicks: 100 } };

    room.show(frozen, { events: [hit] });
    expect(body.material).not.toBe(own);
    expect(isSeen(room.find('health-bar'))).toBe(true);
    room.show(frozen, { ticks: 20 });
    expect(isSeen(rime)).toBe(true);

    jaguar.whole = false;
    room.show(frozen, { events: [hit] });
    expect(body.material).toBe(own);
    expect(isSeen(rime)).toBe(false);
    expect(isSeen(room.find('health-bar'))).toBe(false);
  });
});

describe('a dead monster', () => {
  it('lies for a moment, falls to dust, and is gone', () => {
    const room = stage();
    const { root } = room.jaguar;
    const dead = (tick: number): Change => ({ jaguar: { phase: 'dead', tick, length: 96 } });
    room.show(dead(68));
    expect(isSeen(root)).toBe(true);
    expect(root.position.y).toBe(0);
    const before = room.effects.particles.alive;
    // The dust is there before the body goes.
    for (let tick = 69; tick < 80; tick++) room.show(dead(tick));
    expect(room.effects.particles.alive).toBeGreaterThan(before + 10);
    expect(root.position.y).toBe(0);
    for (let tick = 80; tick < 96; tick++) room.show(dead(tick));
    expect(isSeen(root)).toBe(true);
    expect(root.position.y).toBeLessThan(-0.2);
    expect(room.effects.particles.alive).toBeGreaterThan(before + 60);
    room.show(dead(96));
    expect(isSeen(root)).toBe(false);
  });
});

describe('a picture while the world stands still', () => {
  it('moves neither bodies nor effects', () => {
    const room = stage();
    const at = { x: 1, y: 1, z: 1 };
    const landed: NewEvent = {
      ...{ type: 'spell-landed', spell: 'ember', at, on: null, reacted: false },
    };
    room.show({}, { events: [landed], ticks: 3 });
    const { warlock, jaguar, effects } = room;
    const before = [warlock.moved, jaguar.moved, effects.particles.alive];
    expect(effects.particles.alive).toBeGreaterThan(0);
    // Longer than any spark lives.
    room.standStill(400);
    expect([warlock.moved, jaguar.moved, effects.particles.alive]).toEqual(before);
    room.show({}, { ticks: 400 });
    expect(warlock.moved).toBeGreaterThan(5);
    expect(effects.particles.alive).toBe(0);
  });

  it('ends the white of a hit nevertheless', () => {
    const room = stage();
    const jaguar = room.jaguar.root.children[0] as Mesh;
    const own = jaguar.material;
    const at = { x: 0, y: 1, z: 0 };
    const hit: NewEvent = {
      ...{ type: 'hit', who: 'jaguar', by: 'player', damage: 1, at, spell: 'ember' },
    };
    room.show({}, { events: [hit] });
    expect(jaguar.material).not.toBe(own);
    room.standStill(12);
    expect(jaguar.material).toBe(own);
  });
});

describe('the sphere of Sight', () => {
  it('is as large as what the rules reveal in the same tick', () => {
    const room = stage();
    const at = { x: 0, y: 0, z: 0 };
    for (const tick of [1, 12, SIGHT_TICKS]) {
      room.show({ pulse: { ...at, tick, length: SIGHT_TICKS, reach: SIGHT_REACH } });
      const sphere = room.find('sight-sphere');
      expect(isSeen(sphere)).toBe(true);
      expect(sphere.scale.x).toBeCloseTo((SIGHT_REACH * tick) / SIGHT_TICKS);
    }
  });
});

describe('the light at the orb', () => {
  it('is one light, however many pictures are drawn, and goes out', () => {
    const room = stage();
    const cast: NewEvent = { type: 'spell-cast', spell: 'ember', from: LANE, to: LANE, cone: null };
    room.show({}, { events: [cast] });
    const { particles } = room.effects;
    const before = particles.alive;
    room.standStill(50);
    expect(particles.alive).toBe(before);
    room.show({}, { ticks: 400 });
    expect(particles.alive).toBe(0);
    expect(room.find('particles').visible).toBe(false);
  });
});
