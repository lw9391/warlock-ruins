import { PerspectiveCamera, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { lookNow } from '../app/aim.ts';
import { Game } from '../game/game.ts';
import { IDLE } from '../game/intent.ts';
import type { GameState } from '../game/state.ts';
import { GREY_ROOM } from '../levels/grey-room.ts';
import { TICK_SECONDS } from '../render/blend.ts';
import { CameraRig, StepSmoother } from '../render/camera-rig.ts';
import { EVERYWHERE, insideStone } from './inside-stone.ts';

let game: Game;
beforeAll(async () => {
  game = await Game.create(GREY_ROOM);
});

/** Every tick of a run from one place to the next. */
function run(places: readonly (readonly [x: number, z: number])[], look = 0): GameState[] {
  const states = [game.start];
  let state = game.start;
  for (const [x, z] of places) {
    for (let i = 0; i < 600 && Math.hypot(x - state.player.x, z - state.player.z) > 0.15; i++) {
      const way = Math.atan2(state.player.x - x, state.player.z - z);
      const aimYaw = way + look;
      const [moveForward, moveRight] = [Math.cos(look), Math.sin(look)];
      state = game.step(state, { ...IDLE, moveForward, moveRight, aimYaw }).state;
      states.push(state);
    }
  }
  return states;
}

/** What the picture shows of each tick. */
function film(states: readonly GameState[]) {
  const [rig, steps, camera] = [new CameraRig(), new StepSmoother(), new PerspectiveCamera()];
  return states.map((state) => {
    const { aim, player } = state;
    const at = new Vector3(state.camera.x, state.camera.y, state.camera.z);
    const target = new Vector3(aim.x, aim.y, aim.z);
    const lift = steps.update(player.y, TICK_SECONDS, player.onGround);
    rig.place(camera, state.camera, at.distanceTo(target), TICK_SECONDS, { lift, roll: 0.02 });
    camera.updateMatrixWorld();
    return { state, position: camera.position.clone(), target: target.project(camera), lift };
  });
}

/** How much a height jerks: the mean change of its change from tick to tick. */
const jerk = (heights: readonly number[]): number => {
  const changes = heights.slice(1).map((height, i) => height - (heights[i] ?? height));
  const jumps = changes.slice(1).map((change, i) => Math.abs(change - (changes[i] ?? change)));
  return jumps.reduce((sum, jump) => sum + jump, 0) / jumps.length;
};

describe('the camera that draws', () => {
  it('always has under the reticle what the rules have there', () => {
    const pictures = film(run(EVERYWHERE));
    expect(pictures.some(({ lift }) => Math.abs(lift) > 0.1)).toBe(true);
    const furthest = Math.max(
      ...pictures.map(({ target }) => Math.max(Math.abs(target.x), Math.abs(target.y))),
    );
    // Shares of half the picture.
    expect(furthest).toBeLessThan(1e-5);
  });

  it.each([0, 1.2, -2.4])('is never inside a wall, looking %s to the side', (look) => {
    for (const { state, position } of film(run(EVERYWHERE, look))) {
      expect(insideStone(position, state), JSON.stringify(position)).toBe(false);
    }
  });

  it('goes up stairs more evenly than the rules do', () => {
    const states = run([
      [7, 3.7],
      [12, 3.7],
    ]);
    const pictures = film(states);
    const drawn = jerk(pictures.map(({ position }) => position.y));
    expect(drawn).toBeLessThan(jerk(states.map(({ camera }) => camera.y)) * 0.6);
    // And it is there in the end.
    expect(pictures.at(-1)?.lift).toBeCloseTo(0, 1);
  });

  it('comes closer at once, and goes back within 0.4 s', () => {
    const [rig, camera] = [new CameraRig(), new PerspectiveCamera()];
    const at = (distance: number, seconds: number): number => {
      const seen = { x: 0, y: 1.5, z: distance, yaw: 0, pitch: 0, distance };
      rig.place(camera, seen, distance + 9, seconds, { lift: 0, roll: 0 });
      return camera.position.z;
    };
    expect(at(4.5, 0.1)).toBeCloseTo(4.5);
    expect(at(1, 0.001)).toBeCloseTo(1);
    expect(at(4.5, 0.05)).toBeLessThan(2.5);
    expect(at(4.5, 0.35)).toBeGreaterThan(4.2);
    at(1, 0.001);
    rig.reset();
    expect(at(4.5, 0)).toBeCloseTo(4.5);
  });

  it('does not take being put somewhere for a step, nor a fall', () => {
    const steps = new StepSmoother();
    steps.update(0, 0.016, true);
    expect(steps.update(0.3, 0, true)).toBeCloseTo(-0.3);
    expect(steps.update(5, 0, true)).toBe(0);
    expect(steps.update(4.8, 0, false)).toBe(0);
  });
});

describe('looking around between two ticks', () => {
  it('shows what the next tick finds, and changes nothing else', () => {
    const states = run([[0, 0]]);
    const pair = [states.at(-2) ?? game.start, states.at(-1) ?? game.start] as const;
    const look = { yaw: 0.7, pitch: -0.3 };
    const [previous, current] = lookNow(game, pair, look);
    const next = game.step({ ...pair[1], hitStop: 1 }, { ...IDLE, aimYaw: 0.7, aimPitch: -0.3 });
    expect(current).toEqual({ ...pair[1], camera: next.state.camera, aim: next.state.aim });
    expect(previous.camera).toMatchObject({ yaw: 0.7, pitch: -0.3 });
    expect(previous.player).toBe(pair[0].player);
  });
});
