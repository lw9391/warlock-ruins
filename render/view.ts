import {
  ACESFilmicToneMapping,
  Material,
  PCFShadowMap,
  PerspectiveCamera,
  RedFormat,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { GameEvent, GameState, Player } from '../game/game.ts';
import { Lighting, type ZoneName } from './atmosphere.ts';
import { blendPlayer } from './blend.ts';
import type { Character } from './characters/character.ts';
import { Warlock } from './characters/warlock.ts';
import { GpuTimer, type GpuTime } from './gpu-timer.ts';
import type { HeroName } from './heroes/load.ts';
import { createSharedUniforms, type SharedUniforms } from './material.ts';
import { Post } from './post.ts';
import { CURRENT_SETTINGS, type RenderSettings } from './settings.ts';
import { StressScene } from './stress/scene.ts';

/** Fixed views for screenshots and for checking the budgets. `play` follows the player. */
export type CameraName = 'play' | 'start' | 'overview' | 'warlock' | 'jaguar';

type Place = readonly [x: number, y: number, z: number];

export const CAMERAS: Readonly<
  Record<CameraName, { readonly from: Place; readonly to: Place } | null>
> = {
  play: null,
  start: { from: [0.6, 2.6, 8.5], to: [0, 1.6, -9] },
  overview: { from: [-6, 8, 13], to: [1, 0, -7] },
  warlock: { from: [-1.7, 1.7, -2.6], to: [0, 1.05, 0] },
  jaguar: { from: [-0.6, 1.4, -1.6], to: [-3.3, 0.75, -3.1] },
};

/** DESIGN, section 9. Aiming, collision and settings come with task 1.2. */
const FOLLOW = { height: 1.5, behind: 4.5, right: 0.6, fieldOfView: 60 };

export interface ViewOptions {
  readonly canvas: HTMLCanvasElement;
  /** Address of public/assets, ending in a slash. */
  readonly assets: string;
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
  readonly #camera = new PerspectiveCamera(FOLLOW.fieldOfView, 1, 0.1, 400);
  #post: Post;
  readonly #lighting: Lighting;
  readonly #stress: StressScene;
  readonly #shared: SharedUniforms;
  readonly #timer: GpuTimer;
  readonly #gpuName: string;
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
    const stress = new StressScene(scene, shared, {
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
      : await Warlock.load(`${folder}warlock.glb`, stress.characterMaterial);
    scene.add(warlock.root);
    return new View(renderer, scene, shared, lighting, stress, warlock);
  }

  private constructor(
    renderer: WebGLRenderer,
    scene: Scene,
    shared: SharedUniforms,
    lighting: Lighting,
    stress: StressScene,
    warlock: Character,
  ) {
    this.#renderer = renderer;
    this.#scene = scene;
    this.#shared = shared;
    this.#lighting = lighting;
    this.#stress = stress;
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
    this.#stress.configure(settings);
    this.#post = new Post(this.#renderer, this.#scene, this.#camera, settings);
    const { width, height } = this.#renderer.domElement;
    this.#post.setSize(width, height);
  }

  setCamera(name: CameraName): void {
    this.#cameraName = name;
  }

  /** `state` is that after the tick of these events. */
  handle(events: readonly GameEvent[], state: GameState): void {
    for (const event of events) this.warlock.act(event.action, state.player.speed);
  }

  /**
   * Draws the game between two ticks, `seconds` after the last picture. Returns the number of the
   * picture, under which its GPU time arrives later.
   */
  draw(previous: GameState, current: GameState, blend: number, seconds: number): number {
    this.#seconds += seconds;
    const player = blendPlayer(previous.player, current.player, blend);
    this.#shown = player;
    const feet = new Vector3(player.x, player.y, player.z);

    const { root } = this.warlock;
    root.position.copy(feet);
    // The pack's characters face +Z, the game's zero direction is -Z.
    root.rotation.y = player.yaw + Math.PI;
    this.warlock.update(seconds, player.speed);

    this.#shared.time.value = this.#seconds;
    this.#placeCamera(feet);
    this.#stress.update(feet, this.#seconds);
    this.#lighting.update(feet, this.#camera.position, this.#stress.fires, this.#seconds);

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
    const pictures = [...this.#stress.textures, ...this.warlock.textures];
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

  #placeCamera(feet: Vector3): void {
    const fixed = CAMERAS[this.#cameraName];
    if (fixed) {
      this.#camera.position.set(...fixed.from);
      this.#camera.lookAt(...fixed.to);
      return;
    }
    this.#camera.position.set(
      feet.x + FOLLOW.right,
      feet.y + FOLLOW.height + 0.5,
      feet.z + FOLLOW.behind,
    );
    this.#camera.lookAt(feet.x + FOLLOW.right, feet.y + FOLLOW.height, feet.z);
  }
}
