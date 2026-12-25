import type { Object3D, Texture } from 'three';
import type { MonsterKind } from '../../game/state.ts';
import type { ShownMonster } from '../blend.ts';
import { loadJaguar } from '../characters/beast/load.ts';
import type { SharedUniforms } from '../material.ts';

/** What the room uses of a monster's body, whoever made it. */
export interface MonsterFigure {
  /** Placed by the room. The body turns itself. */
  readonly root: Object3D;
  readonly textures: readonly Texture[];
  /**
   * False while not all of it can be seen. Then nothing that lies over the whole body is shown,
   * neither rime nor the flash of a hit nor its health: that would give away its place.
   */
  readonly whole?: boolean;
  /** `seconds` have passed in the game since the last picture. */
  update(seconds: number, shown: ShownMonster): void;
  /** It was put somewhere else, so nothing that swings goes on. */
  startAfresh(): void;
}

export interface MonsterParts {
  /** Address of public/assets/characters, ending in a slash. */
  readonly folder: string;
  readonly shared: SharedUniforms;
}

/** The only place that knows which body a kind of monster has. Each is downloaded once. */
const BODIES: Readonly<
  Record<MonsterKind, (parts: MonsterParts) => Promise<{ another(): MonsterFigure }>>
> = {
  jaguar: ({ folder, shared }) => loadJaguar(folder, shared),
};

/** Makes as many bodies of a kind as are asked for. */
export async function loadMonsters(
  kinds: readonly MonsterKind[],
  parts: MonsterParts,
): Promise<readonly MonsterFigure[]> {
  const loading = new Map([...new Set(kinds)].map((kind) => [kind, BODIES[kind](parts)]));
  const figures: MonsterFigure[] = [];
  for (const kind of kinds) {
    const body = await loading.get(kind);
    if (body) figures.push(body.another());
  }
  return figures;
}
