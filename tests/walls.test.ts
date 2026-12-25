import { beforeAll, describe, expect, it } from 'vitest';
import { Game } from '../game/game.ts';
import { IDLE } from '../game/intent.ts';
import type { Solid } from '../game/level.ts';
import { Physics } from '../game/physics.ts';
import type { Point } from '../game/shapes.ts';
import { testLevel } from '../game/test-level.ts';
import { PLAYER_HEIGHT, PLAYER_RADIUS, STEP_HEIGHT } from '../game/tuning.ts';
import type { Moved, Walker } from '../game/walker.ts';
import { GREY_ROOM } from '../levels/grey-room.ts';

/** The same numbers in the same order every time. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** How deep the player's body is inside a box, worked out without the code that is tested. */
function depth({ x, y, z }: Point, box: Solid): number {
  const up = Math.min(y + PLAYER_HEIGHT - box.y, box.y + box.height - y);
  const [dx, dz] = [Math.abs(x - box.x) - box.width / 2, Math.abs(z - box.z) - box.depth / 2];
  const aside = PLAYER_RADIUS - Math.hypot(Math.max(dx, 0), Math.max(dz, 0));
  return Math.min(up, aside);
}

let room: Game;
let walker: Walker;
/** All that is solid at the start, ramps apart: how deep one is in those is not asked here. */
let boxes: readonly Solid[];
beforeAll(async () => {
  room = await Game.create(GREY_ROOM);
  const physics = await Physics.create(GREY_ROOM);
  physics.arrange(room.start);
  walker = physics.createWalker(PLAYER_RADIUS, PLAYER_HEIGHT);
  boxes = [
    ...GREY_ROOM.solids.filter(({ risesTo }) => risesTo === undefined),
    ...GREY_ROOM.shrines,
    ...GREY_ROOM.objects.filter((_, i) => room.start.objects[i]?.solid),
  ];
});

describe('running against walls at a slant', () => {
  it.each([
    [13.5, -9.94, -0.193, false],
    [13.35, -10.11, -0.548, true],
    [-13.48, -5.6, 0.6, true],
    [-13.65, -5.25, 0.688, false],
  ])('never lifts the player: from %f, %f towards %f', (x, z, aimYaw, sprint) => {
    let state = { ...room.start, player: { ...room.start.player, x, z } };
    for (let i = 0; i < 400 && state.player.health === 5; i++) {
      state = room.step(state, { ...IDLE, moveForward: 1, sprint, aimYaw }).state;
      expect(state.player.y).toBeLessThan(1e-6);
    }
  });

  it('never ends inside of anything or where nobody can get, from anywhere and at any speed', () => {
    const next = random(1);
    let runs = 0;
    let falls = 0;
    const wrong: unknown[] = [];
    while (runs < 1500) {
      const [x, z] = [-13.6 + next() * 27.2, -19.6 + next() * 31.2];
      const starts = { x, y: 0, z, onGround: true };
      if (boxes.some((box) => depth({ x, y: 1e-6, z }, box) > 0)) continue;
      runs++;
      const yaw = next() * 7;
      const speed = [2.5, 5, 7, 7.5, 13][Math.floor(next() * 5)] ?? 5;
      const [byX, byZ] = [(Math.sin(yaw) * speed) / 60, (Math.cos(yaw) * speed) / 60];
      let at: Moved = starts;
      for (let i = 0; i < 220; i++) {
        const before = at;
        at = at.onGround ? walker.walk(at, byX, byZ) : walker.fall(at, byX, byZ, 0.1);
        // Asking this 300,000 times with `expect` would take a minute.
        const isWrong =
          boxes.some((box) => depth(at, box) > 1e-6) ||
          at.y - before.y > STEP_HEIGHT + 1e-6 ||
          at.y > 1.52 + 1e-6 ||
          // The ledge that is a little too high, and the one that needs the hidden step.
          (at.x < -10.31 && at.z < -17.81 && at.y > 0.4) ||
          (at.x > -2.69 && at.x < 0.69 && at.z < -17.31 && at.y > 0.4);
        if (isWrong) wrong.push({ before, at, byX, byZ });
        if (at.y < -1.5) {
          falls++;
          break;
        }
      }
    }
    expect(wrong.slice(0, 3)).toEqual([]);
    expect(falls).toBeGreaterThan(20);
  });

  it.each([0.381, 0.385, 0.4, 0.45, 0.55])(
    'climbs no step of %f m, however it is taken',
    async (height) => {
      const floor = { x: 0, y: -1, z: 0, width: 80, height: 1, depth: 40 };
      const step = { x: 0, y: 0, z: -10, width: 80, height, depth: 16 };
      const physics = await Physics.create(testLevel({ solids: [floor, step] }));
      physics.arrange({ objects: [], monsters: [] });
      const body = physics.createWalker(PLAYER_RADIUS, PLAYER_HEIGHT);
      const next = random(height * 1000);
      for (let run = 0; run < 100; run++) {
        const yaw = Math.PI + (next() - 0.5) * 3;
        const speed = 0.5 + next() * 7;
        let at: Moved = { x: 0, y: 0, z: -1 - next() * 0.7, onGround: true };
        for (let i = 0; i < 250; i++) {
          at = body.walk(at, (Math.sin(yaw) * speed) / 60, (Math.cos(yaw) * speed) / 60);
        }
        expect(at.y).toBe(0);
      }
    },
  );
});
