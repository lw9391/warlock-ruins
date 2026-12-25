import {
  ACESFilmicToneMapping,
  Material,
  PCFShadowMap,
  PerspectiveCamera,
  RedFormat,
  Scene,
  Vector3,
  WebGLRenderer,
  type Texture,
} from 'three';
import type { GameEvent } from '../game/events.ts';
import type { Level } from '../game/level.ts';
import type { GameState, Player } from '../game/state.ts';
import { Lighting, type ZoneName } from './atmosphere.ts';
import { blendCamera, blendPlayer, isJump, TICK_SECONDS, type Moment } from './blend.ts';
import { CameraRig } from './camera-rig.ts';
import type { Act, Character } from './characters/character.ts';
import { Warlock } from './characters/warlock.ts';
import { Effects } from './effects/effects.ts';
import { GLOW_OF, LIGHT_OF } from './effects/signs.ts';
import { GpuTimer, type GpuTime } from './gpu-timer.ts';
import type { HeroName } from './heroes/load.ts';
import { createSharedUniforms, type SharedUniforms } from './material.ts';
import { PlayerFigure } from './player-figure.ts';
import { Post } from './post.ts';
import { RoomScene } from './room/scene.ts';
import { CURRENT_SETTINGS, type RenderSettings } from './settings.ts';
import { StressScene } from './stress/scene.ts';

/** The game's room, or the scene that is as heavy as the budgets allow. */
export type SceneName = 'room' | 'stress';

/** What a scene has to offer. The view adds the light, the player and the after-effects. */
interface World {
  /** Places that hold fire, for the point lights. */
  readonly fires: readonly Vector3[];
  readonly characterMaterial: Material;
  /** The textures in use. */
  readonly textures: readonly Texture[];
  configure(settings: RenderSettings): void;
}

/** What the game itself has on top of what is measured in the stress scene. */
interface Play {
  readonly room: RoomScene;
  readonly effects: Effects;
  readonly figure: PlayerFigure;
}

/**
 * Fixed views for screenshots and for checking the budgets. `play` follows the player, and `room`
 * shows the whole room from above. The others are for the stress scene.
 */
export type CameraName = 'play' | 'start' | 'overview' | 'warlock' | 'jaguar' | 'room';

type Place = readonly [x: number, y: number, z: number];

export const CAMERAS: Readonly<
  Record<CameraName, { readonly from: Place; readonly to: Place } | null>
> = {
  play: null,
  start: { from: [0.6, 2.6, 8.5], to: [0, 1.6, -9] },
  overview: { from: [-6, 8, 13], to: [1, 0, -7] },
  warlock: { from: [-1.7, 1.7, -2.6], to: [0, 1.05, 0] },
  room: { from: [0, 30, 20], to: [0, 0, -4] },
  jaguar: { from: [-0.6, 1.4, -1.6], to: [-3.3, 0.75, -3.1] },
};

/** DESIGN, section 9. */
const FIELD_OF_VIEW = 60;
/**
 * The stress scene keeps the camera it was measured with, which knows no walls and does not turn.
 * In the room the rules say where the camera is.
 */
const STRESS_CAMERA = { height: 1.5, behind: 4.5, right: 0.6 };
/** The stress scene has no `PlayerFigure`, but the bodies are compared there while they act. */
const STRESS_ACTS: Partial<Record<GameEvent['type'], Act>> = {
  'spell-cast': 'cast',
  'sight-pulse': 'sight',
  rolled: 'roll',
  'heal-started': 'heal',
};

export interface ViewOptions {
  readonly canvas: HTMLCanvasElement;
  /** Address of public/assets, ending in a slash. */
  readonly assets: string;
  readonly scene: SceneName;
  readonly level: Level;
  readonly zone: ZoneName;
  /** One of the bodies being compared, instead of the present warlock. */
  readonly hero: HeroName | undefined;
}

export interface ViewStats {
  readonly drawCalls: number;
  readonly triangles: number;
  /** Textures and the shadow map: what the budget limits. */
  readonly textureMegabytes: number;
  /** Buffers of the after-effects, which depend only on the size of the picture. */
  readonly bufferMegabytes: number;
  readonly width: number;
  readonly height: number;
  readonly gpuMilliseconds: number | undefined;
  readonly gpuName: string;
  /** What exists on the graphics card, to notice anything that is never freed. */
  readonly existing: {
    readonly programs: number;
    readonly textures: number;
    readonly geometries: number;
  };
}

/** The browser cannot draw in 3D: no WebGL 2, or it is switched off. */
export class NoWebGlError extends Error {}

/** Everything that is drawn. It reads the game's state and events and never changes them. */
export class View {
  readonly warlock: Character;
  readonly #renderer: WebGLRenderer;
  readonly #scene: Scene;
  readonly #camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 400);
  #post: Post;
  readonly #lighting: Lighting;
  readonly #world: World;
  readonly #play: Play | undefined;
  readonly #stress: StressScene | undefined;
  readonly #shared: SharedUniforms;
  readonly #timer: GpuTimer;
  readonly #gpuName: string;
  readonly #rig = new CameraRig();
  readonly #orb = new Vector3();
  #cameraName: CameraName = 'play';
  #seconds = 0;
  #pictures = 0;
  #shown: Player | undefined;
  /** The moment of the game that was drawn last, in ticks. */
  #tick = 0;

  static async create(options: ViewOptions): Promise<View> {
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({
        canvas: options.canvas,
        // The after-effects smooth the edges.
        antialias: false,
        powerPreference: 'high-performance',
      });
    } catch (cause) {
      throw new NoWebGlError('No WebGL 2 context', { cause });
    }
    const scene = new Scene();
    const shared = createSharedUniforms();
    const lighting = new Lighting(scene, options.zone, shared);
    const folder = `${options.assets}characters/`;
    const { hero, level } = options;
    const effects = options.scene === 'room' ? new Effects(scene, level) : undefined;
    const world = effects
      ? await RoomScene.load(scene, {
          particles: effects.particles,
          lanes: effects.lanes,
          shared,
          level,
          settings: CURRENT_SETTINGS,
          folder,
        })
      : new StressScene(scene, shared, {
          realShadows: lighting.hasShadows,
          landmark: lighting.hasLandmark,
          settings: CURRENT_SETTINGS,
        });
    const warlock = hero
      ? await import('./heroes/load.ts').then(({ loadHero }) =>
          loadHero(`${folder}heroes/`, hero, shared),
        )
      : await Warlock.load(`${folder}warlock.glb`, world.characterMaterial);
    scene.add(warlock.root);
    const play =
      effects && world instanceof RoomScene
        ? { room: world, effects, figure: new PlayerFigure(scene, warlock) }
        : undefined;
    return new View(renderer, scene, shared, lighting, world, play, warlock);
  }

  private constructor(
    renderer: WebGLRenderer,
    scene: Scene,
    shared: SharedUniforms,
    lighting: Lighting,
    world: World,
    play: Play | undefined,
    warlock: Character,
  ) {
    this.#renderer = renderer;
    this.#scene = scene;
    this.#shared = shared;
    this.#lighting = lighting;
    this.#world = world;
    this.#play = play;
    this.#stress = world instanceof StressScene ? world : undefined;
    this.warlock = warlock;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    // A frame is many draws: shadows, scene and after-effects. Count them together.
    renderer.info.autoReset = false;
    this.#post = new Post(renderer, scene, this.#camera, CURRENT_SETTINGS);

    const gl = renderer.getContext() as WebGL2RenderingContext;
    this.#timer = new GpuTimer(gl);
    const names = gl.getExtension('WEBGL_debug_renderer_info');
    this.#gpuName = String(gl.getParameter(names?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  }

  /** The size of the picture in real pixels. How large it is shown is up to the page. */
  setSize(width: number, height: number): void {
    this.#renderer.setPixelRatio(1);
    this.#renderer.setSize(width, height, false);
    this.#post.setSize(width, height);
    if (this.#play) this.#play.effects.particles.height = height;
    this.#camera.aspect = width / height;
    this.#camera.updateProjectionMatrix();
  }

  /**
   * Changes how the picture is made, and frees what only the old way needed. Slow: call `warmUp`
   * before the next picture.
   */
  configure(settings: RenderSettings): void {
    this.#post.dispose();
    // Three compiles even unlit materials again for another number of lights, and keeps the old
    // shaders until the material is thrown away. It can be used again right after.
    this.#scene.traverse((item) => {
      if (!('material' in item)) return;
      for (const material of [item.material].flat()) {
        if (material instanceof Material) material.dispose();
      }
    });
    this.#lighting.configure(settings);
    this.#world.configure(settings);
    this.#post = new Post(this.#renderer, this.#scene, this.#camera, settings);
    const { width, height } = this.#renderer.domElement;
    this.#post.setSize(width, height);
  }

  /** Called when a foot takes over the weight, with the speed in metres per second. */
  set onStep(listener: (speed: number) => void) {
    if (this.#play) this.#play.figure.onStep = listener;
  }

  setCamera(name: CameraName): void {
    this.#cameraName = name;
  }

  /** `state` is that after the tick of these events. */
  handle(events: readonly GameEvent[], state: GameState): void {
    if (events.length === 0) return;
    if (!this.#play) {
      for (const event of events) {
        const act = STRESS_ACTS[event.type];
        const still = event.type === 'rolled' && event.backwards;
        if (act) this.warlock.act(act, still ? 0 : Math.max(1, state.player.speed));
        if (event.type === 'returned') this.warlock.startAfresh();
      }
      return;
    }
    const { room, effects, figure } = this.#play;
    figure.handle(events, state);
    effects.handle(events, state);
    room.handle(events);
  }

  /**
   * Draws the game between two ticks, `seconds` after the last picture. Returns the number of the
   * picture, under which its GPU time arrives later.
   */
  draw(previous: GameState, current: GameState, blend: number, seconds: number): number {
    this.#seconds += seconds;
    const moment = { previous, current, blend };
    const player = blendPlayer(previous.player, current.player, blend);
    if (this.#shown && isJump(this.#shown, player)) this.#rig.reset();
    this.#shown = player;
    const feet = new Vector3(player.x, player.feetY, player.z);
    this.#shared.time.value = this.#seconds;

    if (this.#play) this.#drawPlay(this.#play, moment, seconds);
    else {
      const { root } = this.warlock;
      root.position.copy(feet);
      // The pack's characters face +Z, the game's zero direction is -Z.
      root.rotation.y = player.yaw + Math.PI;
      this.warlock.update(seconds, player.speed);
      this.#placeStressCamera(feet);
      this.#stress?.update(feet, this.#seconds);
    }
    const eye = this.#camera.position;
    const glows = this.#play?.effects.glows;
    this.#lighting.update(feet, eye, this.#world.fires, this.#seconds, glows);

    this.#renderer.info.reset();
    this.#timer.begin(++this.#pictures);
    this.#post.render(seconds);
    this.#timer.end();
    return this.#pictures;
  }

  #drawPlay({ room, effects, figure }: Play, moment: Moment, seconds: number): void {
    const { current } = moment;
    const world = this.#passed(moment, seconds);
    this.#placeCamera(moment, world, effects);
    const { player } = current;
    // The chosen spell may change before a cast is over.
    const spell = player.doing?.spell ?? player.spell;
    this.#shared.spellColour.value.copy(GLOW_OF[spell]);
    // A camera that stands somewhere else never comes too near.
    const distance = CAMERAS[this.#cameraName] ? Infinity : this.#rig.distance;
    figure.update(moment, world, seconds, LIGHT_OF[spell], distance);
    room.update(moment, this.#camera, world, seconds);
    effects.update(moment, this.warlock.orb(this.#orb), world, seconds);
  }

  /**
   * Seconds that have passed in the game since the last picture. None in hit-stop, and then bodies
   * and effects stand still with the rest. One state by itself is a made-up moment, for which
   * `seconds` have to do.
   */
  #passed({ previous, current, blend }: Moment, seconds: number): number {
    const tick = previous.tick + (current.tick - previous.tick) * blend;
    const passed = Math.max(0, tick - this.#tick) * TICK_SECONDS;
    this.#tick = tick;
    return previous === current ? seconds : passed;
  }

  /** Whether the browser can tell how long the graphics card works. */
  get hasGpuTimer(): boolean {
    return this.#timer.available;
  }

  /** Calls back with the GPU time of every picture, a few frames after it was drawn. */
  onGpuTime(listener: ((time: GpuTime) => void) | undefined): void {
    this.#timer.onTime = listener;
  }

  /** Puts everything that moves by itself at a fixed moment, so that pictures can be compared. */
  holdAt(seconds: number): void {
    this.#seconds = seconds;
  }

  /** The player as last drawn. */
  get shown(): Player | undefined {
    return this.#shown;
  }

  get stats(): ViewStats {
    const { render, memory, programs } = this.#renderer.info;
    const { width, height } = this.#renderer.domElement;
    const pictures = [...this.#world.textures, ...this.warlock.textures];
    const textures = pictures.reduce((sum, texture) => {
      const { width: w, height: h } = texture.image as { width: number; height: number };
      const bytes = texture.format === RedFormat ? 1 : 4;
      // A third more for the smaller copies.
      return sum + (w * h * bytes * 4) / 3;
    }, this.#lighting.shadowBytes);
    return {
      drawCalls: render.calls,
      triangles: Math.round(render.triangles),
      textureMegabytes: textures / 2 ** 20,
      bufferMegabytes: this.#post.bytes / 2 ** 20,
      width,
      height,
      gpuMilliseconds: this.#timer.milliseconds,
      gpuName: this.#gpuName,
      existing: {
        programs: programs?.length ?? 0,
        textures: memory.textures,
        geometries: memory.geometries,
      },
    };
  }

  /** Does the slow work of the first frame early: shaders, textures and one hidden picture. */
  async warmUp(state: GameState): Promise<void> {
    await this.#post.compile(this.#scene, this.#camera);
    if (this.#play) {
      // The one look for which something is still compiled when it is first drawn.
      const rolling = { ...state, player: { ...state.player, rollInvulnerable: true } };
      this.draw(rolling, rolling, 0, 0);
    }
    this.draw(state, state, 0, 0);
  }

  /** Where the rules have the camera, but smoother. */
  #placeCamera(moment: Moment, seconds: number, { unrest }: Effects): void {
    if (this.#placeFixedCamera()) return;
    this.#rig.place(this.#camera, blendCamera(moment), seconds, unrest);
  }

  #placeStressCamera(feet: Vector3): void {
    if (this.#placeFixedCamera()) return;
    const { height, behind, right } = STRESS_CAMERA;
    this.#camera.position.set(feet.x + right, feet.y + height + 0.5, feet.z + behind);
    this.#camera.lookAt(feet.x + right, feet.y + height, feet.z);
  }

  #placeFixedCamera(): boolean {
    const fixed = CAMERAS[this.#cameraName];
    if (!fixed) return false;
    this.#camera.position.set(...fixed.from);
    this.#camera.lookAt(...fixed.to);
    return true;
  }
}
