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
import type { Action } from '../game/intent.ts';
import type { Level } from '../game/level.ts';
import type { GameState, Player } from '../game/state.ts';
import { Lighting, type ZoneName } from './atmosphere.ts';
import { blendCamera, blendPlayer, isJump, type Moment } from './blend.ts';
import { CameraRig, StepSmoother } from './camera-rig.ts';
import type { Character } from './characters/character.ts';
import { Warlock } from './characters/warlock.ts';
import { GpuTimer, type GpuTime } from './gpu-timer.ts';
import type { HeroName } from './heroes/load.ts';
import { createSharedUniforms, type SharedUniforms } from './material.ts';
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
  update(player: Vector3, seconds: number, moment: Moment): void;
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

const ACTION_OF: Partial<Record<GameEvent['type'], Action>> = {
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
  readonly #sceneName: SceneName;
  readonly #shared: SharedUniforms;
  readonly #timer: GpuTimer;
  readonly #gpuName: string;
  readonly #rig = new CameraRig();
  readonly #cameraSteps = new StepSmoother();
  readonly #figureSteps = new StepSmoother();
  #cameraName: CameraName = 'play';
  #seconds = 0;
  #pictures = 0;
  #shown: Player | undefined;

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
    const world =
      options.scene === 'room'
        ? new RoomScene(scene, shared, options.level, CURRENT_SETTINGS)
        : new StressScene(scene, shared, {
            realShadows: lighting.hasShadows,
            landmark: lighting.hasLandmark,
            settings: CURRENT_SETTINGS,
          });
    const folder = `${options.assets}characters/`;
    const { hero } = options;
    const warlock = hero
      ? await import('./heroes/load.ts').then(({ loadHero }) =>
          loadHero(`${folder}heroes/`, hero, shared),
        )
      : await Warlock.load(`${folder}warlock.glb`, world.characterMaterial);
    scene.add(warlock.root);
    return new View(renderer, scene, shared, lighting, world, options.scene, warlock);
  }

  private constructor(
    renderer: WebGLRenderer,
    scene: Scene,
    shared: SharedUniforms,
    lighting: Lighting,
    world: World,
    sceneName: SceneName,
    warlock: Character,
  ) {
    this.#renderer = renderer;
    this.#scene = scene;
    this.#shared = shared;
    this.#lighting = lighting;
    this.#world = world;
    this.#sceneName = sceneName;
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

  setCamera(name: CameraName): void {
    this.#cameraName = name;
  }

  /** `state` is that after the tick of these events. */
  handle(events: readonly GameEvent[], state: GameState): void {
    for (const event of events) {
      const action = ACTION_OF[event.type];
      if (action !== undefined) this.warlock.act(action, state.player.speed);
      if (event.type === 'returned') this.warlock.startAfresh();
    }
  }

  /**
   * Draws the game between two ticks, `seconds` after the last picture. Returns the number of the
   * picture, under which its GPU time arrives later.
   */
  draw(previous: GameState, current: GameState, blend: number, seconds: number): number {
    this.#seconds += seconds;
    const player = blendPlayer(previous.player, current.player, blend);
    if (this.#shown && isJump(this.#shown, player)) this.#rig.reset();
    this.#shown = player;
    const feet = new Vector3(player.x, player.feetY, player.z);
    feet.y += this.#figureSteps.update(player.feetY, seconds, player.onGround);

    const { root } = this.warlock;
    root.position.copy(feet);
    // The pack's characters face +Z, the game's zero direction is -Z.
    root.rotation.y = player.yaw + Math.PI;
    this.warlock.update(seconds, player.speed);

    this.#shared.time.value = this.#seconds;
    this.#placeCamera(feet, { previous, current, blend }, seconds);
    this.#world.update(feet, this.#seconds, { previous, current, blend });
    this.#lighting.update(feet, this.#camera.position, this.#world.fires, this.#seconds);

    this.#renderer.info.reset();
    this.#timer.begin(++this.#pictures);
    this.#post.render(seconds);
    this.#timer.end();
    return this.#pictures;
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
    this.draw(state, state, 0, 0);
  }

  #placeCamera(feet: Vector3, { previous, current, blend }: Moment, seconds: number): void {
    const { player, camera, aim } = current;
    const height = blendPlayer(previous.player, player, blend).y;
    const lift = this.#cameraSteps.update(height, seconds, player.onGround);
    const fixed = CAMERAS[this.#cameraName];
    if (fixed) {
      this.#camera.position.set(...fixed.from);
      this.#camera.lookAt(...fixed.to);
      return;
    }
    if (this.#sceneName === 'room') {
      const reach = Math.hypot(aim.x - camera.x, aim.y - camera.y, aim.z - camera.z);
      const seen = blendCamera(previous.camera, camera, blend);
      this.#rig.place(this.#camera, seen, reach, seconds, { lift, roll: 0 });
      return;
    }
    const { height: above, behind, right } = STRESS_CAMERA;
    this.#camera.position.set(feet.x + right, feet.y + above + 0.5, feet.z + behind);
    this.#camera.lookAt(feet.x + right, feet.y + above, feet.z);
  }
}
