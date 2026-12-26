import {
  AdditiveBlending,
  Color,
  Mesh,
  NormalBlending,
  ShaderMaterial,
  Skeleton,
  SkinnedMesh,
  type Material,
  type Object3D,
  type Scene,
} from 'three';

interface Look {
  readonly edge: number;
  readonly body: number;
  readonly cover: number;
  readonly thin?: number;
}

/**
 * The flat look of a body: a glowing edge, and `body` of the same colour in between. It takes the
 * place of a body's own material, so it knows skeletons but neither light nor fog.
 */
export class FlatMaterial extends ShaderMaterial {
  constructor(options: { readonly adds: boolean }) {
    super({
      transparent: true,
      // Without it the inside of a robe would shine through its front.
      depthWrite: true,
      blending: options.adds ? AdditiveBlending : NormalBlending,
      uniforms: {
        colour: { value: new Color() },
        edge: { value: 1 },
        body: { value: 0 },
        cover: { value: 1 },
        thin: { value: 1.6 },
      },
      vertexShader: /* glsl */ `
        #include <common>
        #include <skinning_pars_vertex>
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          #include <beginnormal_vertex>
          #include <skinbase_vertex>
          #include <skinnormal_vertex>
          #include <defaultnormal_vertex>
          vNormal = normalize(transformedNormal);
          #include <begin_vertex>
          #include <skinning_vertex>
          #include <project_vertex>
          vView = -mvPosition.xyz;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 colour;
        uniform float edge;
        uniform float body;
        uniform float cover;
        uniform float thin;
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vView)));
          float share = edge * pow(rim, thin) + body;
          // More than all would take light away from what is behind.
          gl_FragColor = vec4(colour * share, min(1.0, cover * min(1.0, 0.25 + share)));
        }`,
    });
  }

  /** `thin` is how close to the edge the light keeps: more is thinner. */
  look(colour: Color, { thin = 1.6, ...rest }: Look): this {
    const look = { thin, ...rest };
    const { uniforms } = this;
    (uniforms['colour']?.value as Color).copy(colour);
    for (const name of ['edge', 'body', 'cover', 'thin'] as const) {
      const uniform = uniforms[name];
      if (uniform) uniform.value = look[name];
    }
    return this;
  }
}

function meshesOf(root: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  root.traverse((item) => {
    if (item instanceof Mesh) meshes.push(item as Mesh);
  });
  return meshes;
}

/** Another mesh of the same shape, on this skeleton if the shape has bones. */
function copyOf(from: Mesh, material: Material, skeleton: Skeleton | null): Mesh {
  if (!(from instanceof SkinnedMesh) || !skeleton) return new Mesh(from.geometry, material);
  const copy = new SkinnedMesh(from.geometry, material);
  copy.bind(skeleton, from.bindMatrix);
  return copy;
}

/** After the danger shapes, which a body that can be seen through would otherwise cut out. */
const ORDER = 2;

/** The meshes of a body, which wears its own materials or one flat look for all. */
export class Cover {
  readonly #parts: readonly {
    readonly mesh: Mesh;
    readonly own: Material | Material[];
    readonly order: number;
  }[];
  #worn: Material | null = null;

  constructor(root: Object3D) {
    this.#parts = meshesOf(root).map((mesh) => ({
      mesh,
      own: mesh.material,
      order: mesh.renderOrder,
    }));
  }

  get worn(): Material | null {
    return this.#worn;
  }

  wear(material: Material | null): void {
    if (material === this.#worn) return;
    this.#worn = material;
    for (const { mesh, own, order } of this.#parts) {
      mesh.material = material ?? own;
      mesh.renderOrder = material ? ORDER : order;
    }
  }
}

/** Numbers in a matrix. */
const MATRIX = 16;

/** A skeleton that stays in the pose it was given, whatever its bones do afterwards. */
class StillSkeleton extends Skeleton {
  readonly #from: Skeleton;

  constructor(from: Skeleton) {
    super(from.bones, from.boneInverses);
    this.#from = from;
  }

  take(): void {
    this.#from.update();
    // Bones go to the graphics card as a texture, whose array is larger than they need.
    if (!this.boneTexture) this.computeBoneTexture();
    const matrices = this.#from.boneMatrices?.subarray(0, this.bones.length * MATRIX);
    this.boneMatrices?.set(matrices ?? []);
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }

  /** Three calls this before every picture. Doing nothing is the point. */
  override update(): void {
    return;
  }
}

/** A picture of a body as it was at one moment, which stays where it was. */
export class AfterImage {
  /** It hides its own far side, which would make one bright tangle of it. */
  readonly material = new FlatMaterial({ adds: true });
  readonly #parts: readonly {
    readonly from: Mesh;
    readonly image: Mesh;
    readonly skeleton: StillSkeleton | null;
  }[];

  constructor(scene: Scene, root: Object3D) {
    this.#parts = meshesOf(root).map((from) => {
      const skeleton = from instanceof SkinnedMesh ? new StillSkeleton(from.skeleton) : null;
      const image = copyOf(from, this.material, skeleton);
      image.name = 'after-image';
      // Bones hold places in the world. Without any, the whole place is copied.
      image.matrixAutoUpdate = false;
      image.frustumCulled = false;
      image.visible = false;
      image.renderOrder = 3;
      scene.add(image);
      return { from, image, skeleton };
    });
  }

  get visible(): boolean {
    return this.#parts.some(({ image }) => image.visible);
  }

  /** The body has to be in its place already, with the matrices of its bones up to date. */
  take(): void {
    for (const { from, image, skeleton } of this.#parts) {
      if (skeleton) skeleton.take();
      else image.matrix.copy(from.matrixWorld);
      image.matrixWorldNeedsUpdate = true;
      // The flask, for example, is hidden but for a drink.
      image.visible = from.visible;
    }
  }

  hide(): void {
    for (const { image } of this.#parts) image.visible = false;
  }
}

/** A second skin over a body, such as rime. It moves with the body and costs one draw call. */
export class Skin {
  readonly material = new FlatMaterial({ adds: true });
  readonly #meshes: readonly Mesh[];

  constructor(root: Object3D) {
    this.material.depthWrite = false;
    this.material.polygonOffset = true;
    this.material.polygonOffsetFactor = -1;
    this.material.polygonOffsetUnits = -1;
    this.#meshes = meshesOf(root).map((from) => {
      const skin = copyOf(from, this.material, from instanceof SkinnedMesh ? from.skeleton : null);
      skin.name = 'skin';
      skin.frustumCulled = false;
      skin.visible = false;
      from.add(skin);
      return skin;
    });
  }

  set visible(visible: boolean) {
    for (const mesh of this.#meshes) mesh.visible = visible;
  }

  get visible(): boolean {
    return this.#meshes.some((mesh) => mesh.visible);
  }
}
