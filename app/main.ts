import { Game } from '../game/game.ts';
import type { GameEvent } from '../game/events.ts';
import type { Intent } from '../game/intent.ts';
import { SPELLS } from '../game/spells.ts';
import type { GameState } from '../game/state.ts';
import { MAX_TICKS_PER_FRAME, TICKS_PER_SECOND } from '../game/tuning.ts';
import { GREY_ROOM } from '../levels/grey-room.ts';
import { OPEN_FLOOR } from '../levels/open-floor.ts';
import { ATMOSPHERES } from '../render/atmosphere.ts';
import { NoWebGlError, View } from '../render/view.ts';
import { brokenOff, cuesOf, paceOf, stepCue } from '../audio/cues.ts';
import { Speaker } from '../audio/speaker.ts';
import { Hud } from '../ui/hud.tsx';
import { showMessage, showPerf } from '../ui/overlay.tsx';
import { lookNow, reticleOf } from './aim.ts';
import { casesFor, TAKEN_BACK, zoneLight } from './compare/cases.ts';
import { compare, showCase } from './compare/compare.ts';
import { FrameTimes } from './frame-times.ts';
import { openFront } from './front.ts';
import { Input, listen } from './input.ts';
import { Loop } from './loop.ts';
import { readOptions, type Options } from './options.ts';
import { Script } from './test-hook.ts';

const spellCosts = {
  ember: SPELLS.ember.mana,
  force: SPELLS.force.mana,
  frost: SPELLS.frost.mana,
};
/** How often the measurements are written out, in milliseconds. */
const PERF_EVERY = 500;
/** The picture's time goes no further in one frame than the rules do, in seconds. */
const LONGEST_FRAME = MAX_TICKS_PER_FRAME / TICKS_PER_SECOND;
/** The moment, in seconds, that every photograph shows. */
const PHOTO_MOMENT = 4;

interface Places {
  readonly canvas: HTMLCanvasElement;
  readonly hud: HTMLElement;
  /** Messages and measurements. */
  readonly ui: HTMLElement;
  readonly screen: HTMLElement;
}

async function start(places: Places, options: Options): Promise<void> {
  const { canvas, ui } = places;
  const level = options.scene === 'room' ? GREY_ROOM : OPEN_FLOOR;
  const game = await Game.create(level);
  const view = await View.create({
    scene: options.scene,
    level,
    canvas,
    assets: `${import.meta.env.BASE_URL}assets/`,
    zone: options.zone,
    hero: options.hero,
  });

  const fit = (): void => {
    // The pixel ratio is capped at 1 (ART_DIRECTION, section 8). It is lower than 1 when the page
    // is zoomed out, and drawing more pixels than the screen shows would be a waste.
    const scale = options.scale * (options.perf ? 1 : Math.min(1, devicePixelRatio));
    const [width, height] = options.perf ? [1920, 1080] : [innerWidth, innerHeight];
    view.setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  };
  canvas.classList.toggle('fixed-size', options.perf);
  fit();
  const initial = game.start;
  await view.warmUp(initial);
  showMessage(ui, null);
  if (options.compare) {
    await compare(view, ui, initial, { zone: options.zone, short: options.test });
    return;
  }

  const hud = options.scene === 'room' ? new Hud(places.hud, spellCosts) : undefined;
  const speaker = options.scene === 'room' ? new Speaker() : undefined;
  view.onStep = (speed) => speaker?.play(stepCue(speed));
  const hear = (events: readonly GameEvent[], before: GameState, now: GameState): void => {
    if (!speaker) return;
    for (const who of brokenOff(events)) speaker.breakOff(who);
    for (const cue of cuesOf(events, before, now, level)) speaker.play(cue);
    speaker.keepPace((who) => paceOf(now, who));
  };
  const input = new Input();
  listen(input, window, canvas);
  const script = new Script();
  const loop: Loop = new Loop({
    initial,
    step: (state, intent) => game.step(state, intent),
    nextIntent: (): Intent => {
      const scripted = script.take();
      // Whoever plays on after a script looks where it looked.
      if (scripted) input.look = { yaw: scripted.aimYaw, pitch: scripted.aimPitch };
      return scripted ?? input.take(loop.current.player.spell);
    },
    onTick: (state, events) => {
      view.handle(events, state);
      hud?.handle(events);
      hear(events, loop.previous, state);
      script.ticked(state);
    },
  });
  /** Draws two states of the rules and what the UI shows of the second. */
  const draw = (previous: GameState, current: GameState, blend: number, seconds: number): void => {
    view.draw(previous, current, blend, seconds);
    speaker?.listenFrom(current.camera);
    hud?.show(current, reticleOf(current));
  };
  addEventListener('resize', () => {
    fit();
    // A new size empties the canvas, and nothing else draws during a pause.
    if (loop.paused) draw(loop.previous, loop.current, loop.blend, 0);
  });
  if (options.front) {
    openFront({
      surface: canvas,
      screen: places.screen,
      onRun: (running) => {
        loop.paused = !running;
        input.active = running;
      },
      onSettings: (settings) => {
        input.mouse = settings;
        if (speaker) speaker.volume = settings.volume;
      },
      onSound: (on) => {
        if (speaker) speaker.running = on;
      },
    });
  }

  if (options.test) {
    const cases = [...casesFor(zoneLight(ATMOSPHERES[options.zone])), ...TAKEN_BACK];
    window.warlockTest = {
      state: () => loop.current,
      stats: () => view.stats,
      play: (intents) => {
        if (loop.paused) throw new Error('The game is held still');
        return script.play(intents);
      },
      drawn: () => ({
        previous: loop.previous.player,
        current: loop.current.player,
        shown: view.shown ?? loop.current.player,
        movement: view.warlock.playing,
      }),
      photograph: (camera) => {
        loop.paused = true;
        view.holdAt(PHOTO_MOMENT);
        view.setCamera(camera);
        draw(loop.previous, loop.current, loop.blend, 0);
      },
      show: (state, events, seconds) => {
        loop.paused = true;
        view.handle(events, state);
        hud?.handle(events);
        hear(events, state, state);
        draw(state, state, 1, seconds);
      },
      look: (state, yaw, pitch) => lookNow(game, [state, state], { yaw, pitch })[1],
      heard: () => speaker?.heard ?? [],
      cases: () => cases.map(({ name }) => name),
      showCase: async (name) => {
        const wanted = cases.find((one) => one.name === name);
        if (!wanted) throw new Error(`There is no case "${name}"`);
        loop.paused = true;
        await showCase(view, loop.current, wanted, [innerWidth, innerHeight]);
        view.draw(loop.current, loop.current, 0, 0);
      },
      clips: () => view.warlock.clipNames,
      poseWarlock: (clip, seconds) => {
        loop.paused = true;
        view.warlock.freeze(clip, seconds);
      },
    };
  }

  const times = new FrameTimes();
  let last: number | undefined;
  let written = 0;
  // No frames come while the page is hidden. That gap says nothing about speed.
  document.addEventListener('visibilitychange', () => {
    last = undefined;
    times.clear();
  });
  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    const passed = Math.max(0, now - (last ?? now));
    last = now;
    const started = performance.now();
    loop.frame(now);
    // A picture taken for a test must stay as it is.
    if (!loop.paused) {
      const pair = [loop.previous, loop.current] as const;
      // The stress scene has a fixed camera and is measured without this.
      const [previous, current] = options.scene === 'room' ? lookNow(game, pair, input.look) : pair;
      draw(previous, current, loop.blend, Math.min(passed / 1000, LONGEST_FRAME));
    }
    if (!options.perf || passed === 0) return;

    times.add(passed, performance.now() - started);
    const summary = times.summary();
    if (!summary || now - written < PERF_EVERY) return;
    written = now;
    showPerf(ui, {
      ...view.stats,
      zone: options.zone,
      framesPerSecond: summary.framesPerSecond,
      frameMilliseconds: summary.average,
      slowestMilliseconds: summary.slowest,
      workMilliseconds: summary.work,
    });
  };
  requestAnimationFrame(frame);
}

function find(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`The page is missing its #${id}`);
  return found;
}

const canvas = document.querySelector<HTMLCanvasElement>('#view');
if (!canvas) throw new Error('The page is missing its canvas');
const places = { canvas, hud: find('hud'), ui: find('ui'), screen: find('screen') };

showMessage(places.ui, 'Loading…');
start(places, readOptions(location.search)).catch((error: unknown) => {
  showMessage(
    places.ui,
    error instanceof NoWebGlError
      ? 'The game could not start. It needs a browser with WebGL 2.'
      : 'The game could not be loaded. Check your connection, then reload the page.',
  );
  throw error;
});
