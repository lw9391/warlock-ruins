import {
  BackSide,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  MeshDepthMaterial,
  PointLight,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Scene,
} from 'three';
import { lightPatternTexture } from './grain.ts';
import type { SharedUniforms } from './material.ts';
import { PALETTE } from './palette.ts';
import type { RenderSettings } from './settings.ts';

/** The light of a zone: ART_DIRECTION, section 3. */
interface Atmosphere {
  readonly sun: {
    readonly colour: string;
    readonly intensity: number;
    readonly elevation: number;
  } | null;
  readonly sky: {
    readonly top: string;
    readonly horizon: string;
    readonly light: string;
    readonly ground: string;
    readonly intensity: number;
  };
  readonly fog: { readonly colour: string; readonly near: number; readonly far: number };
  readonly pattern: 'leaves' | 'water' | null;
  /** Radius in metres of the round hole that the light falls through, if there is one. */
  readonly shaftRadius?: number;
  readonly fire: number;
  /** Whether the pyramid can be seen in the distance. */
  readonly landmark: boolean;
}

const FULL_SUN = 4.6;

export const ATMOSPHERES = {
  plaza: {
    sun: { colour: '#FFD9A0', intensity: FULL_SUN, elevation: 25 },
    sky: {
      top: PALETTE.skyTop,
      horizon: PALETTE.skyHorizon,
      light: '#8FB4D0',
      ground: '#6B5A3E',
      intensity: 1.5,
    },
    fog: { colour: PALETTE.fogPlaza, near: 35, far: 140 },
    pattern: null,
    fire: 9,
    landmark: true,
  },
  // The Approach and the Jungle Court.
  jungle: {
    sun: { colour: '#FFE2B0', intensity: FULL_SUN * 0.6, elevation: 40 },
    sky: {
      top: PALETTE.skyTop,
      horizon: '#8FA588',
      light: '#86A892',
      ground: '#3B4030',
      intensity: 1.3,
    },
    fog: { colour: PALETTE.fogJungle, near: 12, far: 60 },
    pattern: 'leaves',
    fire: 9,
    landmark: true,
  },
  cenote: {
    // One cold shaft from above.
    sun: { colour: '#BFE0F5', intensity: 3, elevation: 80 },
    sky: {
      top: '#24384A',
      horizon: '#1C2C3A',
      light: '#5B7E96',
      ground: '#26323A',
      intensity: 0.8,
    },
    fog: { colour: '#1C2C3A', near: 8, far: 40 },
    pattern: 'water',
    shaftRadius: 9,
    fire: 9,
    landmark: false,
  },
  pyramid: {
    sun: null,
    sky: {
      top: PALETTE.fogIndoors,
      horizon: PALETTE.fogIndoors,
      light: '#4A4F78',
      ground: PALETTE.shadow,
      intensity: 0.45,
    },
    fog: { colour: PALETTE.fogIndoors, near: 6, far: 30 },
    pattern: null,
    fire: 16,
    landmark: false,
  },
} as const satisfies Record<string, Atmosphere>;

export type ZoneName = keyof typeof ATMOSPHERES;

const SHADOW_MAP = 2048;
/** The shadow map covers a square of this many metres around the player. */
const SHADOW_SPAN = 40;
const SUN_DISTANCE = 60;
const POINT_LIGHTS = 4;
/** Before everything else. */
const SKY_FIRST = -1;
/** How far a brazier reaches, in metres. */
const FIRE_REACH = 8;

/** Light that a spell gives for a moment. */
export interface Glow {
  readonly at: Vector3;
  readonly colour: Color;
  readonly intensity: number;
}

/** Sun, sky, fog and the fixed pool of point lights. Their number never changes. */
export class Lighting {
  readonly #atmosphere: Atmosphere;
  readonly #sun = new DirectionalLight();
  readonly #towardsSun = new Vector3();
  readonly #points: readonly PointLight[];
  readonly #sky: Mesh;
  readonly #scene: Scene;
  /** Draws the shadow map in place of Three's own material. */
  #shadowMaterial: MeshDepthMaterial | undefined;

  constructor(scene: Scene, zone: ZoneName, shared: SharedUniforms) {
    const atmosphere: Atmosphere = ATMOSPHERES[zone];
    this.#atmosphere = atmosphere;
    this.#scene = scene;
    const { sun, sky, fog, pattern } = atmosphere;

    scene.fog = new Fog(fog.colour, fog.near, fog.far);
    scene.add(new HemisphereLight(sky.light, sky.ground, sky.intensity));

    const elevation = ((sun?.elevation ?? 90) * Math.PI) / 180;
    this.#towardsSun
      .set(-0.55, 0, -0.83)
      .normalize()
      .multiplyScalar(Math.cos(elevation))
      .setY(Math.sin(elevation));
    const { x, y, z } = this.#towardsSun;
    shared.sunSlant.value.set(-x / y, -z / y);
    shared.shaftRadius.value = atmosphere.shaftRadius ?? 0;
    if (sun) {
      this.#sun.color.set(sun.colour);
      this.#sun.intensity = sun.intensity;
      this.#sun.castShadow = true;
      this.#sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
      this.#sun.shadow.normalBias = 0.05;
      this.#sun.shadow.bias = -0.0004;
      const { camera } = this.#sun.shadow;
      camera.left = camera.bottom = -SHADOW_SPAN / 2;
      camera.right = camera.top = SHADOW_SPAN / 2;
      camera.near = 1;
      camera.far = SUN_DISTANCE * 2;
      scene.add(this.#sun, this.#sun.target);
    }

    if (pattern) {
      shared.lightPattern.value = lightPatternTexture(pattern);
      shared.lightPatternAmount.value = 1;
    }

    this.#points = Array.from({ length: POINT_LIGHTS }, () => {
      const light = new PointLight(PALETTE.fire, atmosphere.fire, FIRE_REACH);
      scene.add(light);
      return light;
    });

    this.#sky = skyDome(sky.top, sky.horizon);
    scene.add(this.#sky);
  }

  /** Slow: shaders are compiled again before the next picture. */
  configure(settings: RenderSettings): void {
    this.#sun.castShadow = this.#atmosphere.sun !== null && settings.sunShadows;
    if (!this.#sun.castShadow) {
      this.#sun.shadow.dispose();
      this.#sun.shadow.map = null;
    }
    for (const light of this.#points) light.visible = settings.pointLights;
    this.#sky.renderOrder = settings.drawOrder === 'near-first' ? 1 : SKY_FIRST;

    // Three's own material always fills the unused colours. It also keeps a shader for every number
    // of lights there has been and cannot be reached to free them, so with fewer lights an equal
    // one stands in for it.
    const before = this.#shadowMaterial;
    before?.dispose();
    this.#shadowMaterial =
      settings.shadowMapColour && settings.pointLights
        ? undefined
        : new MeshDepthMaterial({ colorWrite: settings.shadowMapColour });
    this.#scene.traverse((item) => {
      if (!item.castShadow || !(item instanceof Mesh)) return;
      // Whoever has a way of its own to throw a shadow keeps it, like the unseen wraith.
      if (item.customDepthMaterial === before) item.customDepthMaterial = this.#shadowMaterial;
    });
  }

  /** Indoors, characters stand on a soft blob instead of a real shadow. */
  get hasShadows(): boolean {
    return this.#sun.castShadow;
  }

  get hasLandmark(): boolean {
    return this.#atmosphere.landmark;
  }

  /** Memory of the shadow map, in bytes. */
  get shadowBytes(): number {
    // Three keeps a colour and a depth texture, with 4 bytes per pixel each.
    return this.hasShadows ? SHADOW_MAP * SHADOW_MAP * 8 : 0;
  }

  /**
   * Moves the shadows with the player, and gives the point lights to spells and then to the
   * nearest fires.
   */
  update(
    player: Vector3,
    eye: Vector3,
    fires: readonly Vector3[],
    seconds: number,
    glows: readonly Glow[] = [],
  ): void {
    // Move in whole texels, so that the edges of shadows do not crawl while walking.
    const texel = SHADOW_SPAN / SHADOW_MAP;
    const { camera } = this.#sun.shadow;
    const target = this.#sun.target.position;
    const inLight = player.clone().applyQuaternion(camera.quaternion.clone().invert());
    inLight.x = Math.round(inLight.x / texel) * texel;
    inLight.y = Math.round(inLight.y / texel) * texel;
    target.copy(inLight.applyQuaternion(camera.quaternion));
    this.#sun.position.copy(target).addScaledVector(this.#towardsSun, SUN_DISTANCE);

    const nearest = [...fires].sort(
      (a, b) => a.distanceToSquared(player) - b.distanceToSquared(player),
    );
    this.#points.forEach((light, i) => {
      const glow = glows[i];
      if (glow) {
        light.color.copy(glow.colour);
        light.intensity = glow.intensity;
        light.position.copy(glow.at);
        return;
      }
      light.color.set(PALETTE.fire);
      const fire = nearest[i - glows.length];
      // A light without a fire stays in the scene, but dark.
      light.intensity = fire ? this.#atmosphere.fire * (0.9 + 0.1 * Math.sin(seconds * 11 + i)) : 0;
      if (fire) light.position.copy(fire);
    });

    this.#sky.position.copy(eye);
  }
}

function skyDome(top: string, horizon: string): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { top: { value: new Color(top) }, horizon: { value: new Color(horizon) } },
    vertexShader: /* glsl */ `
      varying float vUp;
      void main() {
        vUp = normalize(position).y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top;
      uniform vec3 horizon;
      varying float vUp;
      void main() {
        gl_FragColor = vec4(mix(horizon, top, smoothstep(0.0, 0.55, vUp)), 1.0);
      }`,
  });
  const dome = new Mesh(new SphereGeometry(200, 16, 12), material);
  dome.renderOrder = SKY_FIRST;
  dome.frustumCulled = false;
  return dome;
}
