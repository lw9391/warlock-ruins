import { Mesh, MeshStandardMaterial, type Material, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { bodyMaterial } from '../../heroes/material.ts';
import type { SharedUniforms } from '../../material.ts';
import { Guardian, newLights, type OwnLights } from './guardian.ts';

/** `folder` is the address of the characters' files, ending in a slash. */
export async function loadGuardian(folder: string, shared: SharedUniforms): Promise<Guardian> {
  const { scene } = await new GLTFLoader().loadAsync(`${folder}guardian.glb`);
  return guardianFrom(scene, shared);
}

/** Guardians from one body in its resting pose. The body itself is only copied. */
export function guardianFrom(body: Object3D, shared: SharedUniforms): Guardian {
  const make = (): Guardian => {
    const own = clone(body);
    const lights = newLights();
    return new Guardian(own, lights, dress(own, shared, lights), make);
  };
  return make();
}

/**
 * The character's material of the world with four differences: `_glow` is 1 at the eyes, which have a
 * colour of their own instead of that of the chosen spell, and 2 to 3 where fire burns; the light
 * edge is as strong as this body wants it; and some of its firelight comes back from the floor.
 */
function ownMaterial(
  shared: SharedUniforms,
  from: MeshStandardMaterial,
  { eyes, fire, edge, floor }: OwnLights,
): Material {
  const material = bodyMaterial({ ...shared, spellColour: { value: eyes } }, from);
  const rewrite = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    rewrite(shader, renderer);
    Object.assign(shader.uniforms, {
      fireColour: { value: fire },
      edgeColour: { value: edge },
      floorColour: { value: floor },
    });
    const changes = [
      [
        'uniform vec3 spellColour;',
        'uniform vec3 spellColour, fireColour, edgeColour, floorColour;',
      ],
      [
        'spellColour * vGlow * 4.0',
        '(vGlow > 1.5 ? fireColour * (vGlow - 2.0) : spellColour * vGlow * 4.0)',
      ],
      [
        'vec3(0.10, 0.11, 0.16) * edge * edge * edge;',
        `edgeColour * edge * edge * edge;
          float down = 0.5 - 0.5 * inverseTransformDirection(normal, viewMatrix).y;
          totalEmissiveRadiance += diffuseColor.rgb * floorColour * (0.35 + down);`,
      ],
    ] as const;
    for (const [before, after] of changes) {
      if (!shader.fragmentShader.includes(before))
        throw new Error(`The material of the world has no "${before}" any more`);
      shader.fragmentShader = shader.fragmentShader.replace(before, after);
    }
  };
  // Three does not see that the text has been replaced (render/material.ts).
  material.customProgramCacheKey = () => 'guardian';
  return material;
}

function dress(body: Object3D, shared: SharedUniforms, lights: OwnLights): readonly Texture[] {
  const textures = new Set<Texture>();
  body.traverse((item) => {
    if (!(item instanceof Mesh)) return;
    const from: unknown = item.material;
    if (!(from instanceof MeshStandardMaterial)) throw new Error('The guardian has one material');
    for (const texture of [from.map, from.normalMap]) if (texture) textures.add(texture);
    item.material = ownMaterial(shared, from, lights);
    item.castShadow = true;
    item.receiveShadow = true;
    // Its bounds are those of the resting pose, and the hands go far out of them.
    item.frustumCulled = false;
  });
  return [...textures];
}
