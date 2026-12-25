/** Draws the wraith's movements in the browser, for tools/wraith-strips.ts. */
import {
  ACESFilmicToneMapping,
  AmbientLight,
  Bone,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Fog,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshLambertMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  type Quaternion,
  Scene as World,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from 'three';
import { loadWraith } from '../../render/characters/wraith/load.ts';
import { createSharedUniforms } from '../../render/material.ts';
import { Post } from '../../render/post.ts';
import { CURRENT_SETTINGS } from '../../render/settings.ts';
import type { WraithState } from '../../render/characters/wraith/state.ts';
import { FIGHT, RECOVER, SCENES, STRIKE, WINDUP, WraithPlay } from './scenes.ts';

declare global {
  interface Window {
    drawWraith?: (order: Order) => string;
    measureWraith?: (order: Look) => Seen;
    /** How much of the wraith changes too often while it winds up and strikes. */
    measureFlashes?: (order: Watch) => Flashes;
    /** What can be seen of its eyes. */
    measureEyes?: (order: Look & { readonly view: View }) => Eyes;
    /** Pixels of a dead wraith that lie lower than the floor it lies on. */
    pixelsUnderFloor?: (seconds: number) => number;
    /** The next pictures of the film, or none when it is over. */
    drawFilm?: (count: number) => string[];
    /** Goes on to a picture of the film without drawing those before it. */
    skipFilm?: (pictures: number) => void;
    /** Milliseconds that one update takes, on average. */
    timeUpdates?: () => number;
  }
}

export type View =
  'side' | 'front' | 'back' | 'player' | 'above' | 'close' | 'hood' | 'hem' | 'heap';
export type Place = keyof typeof PLACES_LIT;

/** A moment to measure: the last phase of `parts`, so many seconds after it began. */
export interface Look {
  readonly place: Place;
  readonly parts: readonly { phase: WraithState['phase']; length: number }[];
  readonly seconds: number;
  readonly revealed: number;
}

/** How much the wraith changes the picture where its whole body would be. */
export interface Seen {
  /** Mean change of lightness, 0 to 255. */
  readonly change: number;
  /** The share of pixels that change by more than `CLEARLY`. */
  readonly clearly: number;
  /** The share of them that get darker by as much. */
  readonly darker: number;
  readonly pixels: number;
}

/** Pixels around the eyes. */
export interface Eyes {
  /** So red that they warn. */
  readonly red: number;
  /** Much darker than what is behind the wraith. */
  readonly black: number;
}

export interface Watch {
  readonly place: Place;
  readonly revealed: number;
  /**
   * `flashes` are what can harm people with photosensitive epilepsy, as the WCAG count them. For
   * `shimmer` the body is held still, so that only its light can change, and much less counts.
   */
  readonly of: keyof typeof TOO_OFTEN;
}

export interface Flashes {
  /** The share of the pixels it covers that change too often. */
  readonly often: number;
  readonly pixels: number;
}

export interface Order {
  readonly name: string;
  readonly views: readonly View[];
  readonly pictures: number;
  /** Pictures in one line; without it all are in one line and each view has its own. */
  readonly across?: number;
  readonly place: Place;
  /** Instead of what the scene says. */
  readonly from?: number;
  readonly every?: number;
}

const SIZE = { width: 480, height: 480 };
const FILM = { width: 1280, height: 720 };
const STEP = 1 / 60;
/** Where each camera stands, seen from the wraith: radians to the left of its front, metres, metres up, and what it looks at. */
const PLACES: Readonly<
  Record<View, { turn: number; away: number; up: number; at: number; angle: number }>
> = {
  side: { turn: Math.PI / 2, away: 14, up: 1.7, at: 1.12, angle: 11.5 },
  front: { turn: 0, away: 14, up: 2, at: 1.12, angle: 11.5 },
  back: { turn: Math.PI - 0.12, away: 14, up: 2.4, at: 1.12, angle: 11.5 },
  /** The camera of the game: some 6 m behind the player, who stands 2 m from it. */
  player: { turn: 0.25, away: 8, up: 2, at: 1.1, angle: 26 },
  above: { turn: 0.5, away: 7, up: 6.5, at: 1.0, angle: 18 },
  close: { turn: 0.45, away: 6, up: 1.8, at: 1.55, angle: 13 },
  hood: { turn: Math.PI - 0.25, away: 4, up: 2.1, at: 1.7, angle: 13 },
  /** Low, for what lies on the floor. */
  heap: { turn: 1.1, away: 6, up: 1.6, at: 0.35, angle: 14 },
  hem: { turn: Math.PI - 0.4, away: 5, up: 1.5, at: 0.7, angle: 14 },
};
/** The film shows two views, one beside the other. */
const FILM_VIEWS = [
  { turn: Math.PI / 2 - 0.2, away: 8, up: 1.5, at: 1.15, angle: 24 },
  { turn: 0.3, away: 7, up: 2, at: 1.15, angle: 30 },
] as const;

const world = new World();
const renderer = new WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.toneMapping = ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
const eye = new PerspectiveCamera(20, 1, 0.1, 200);
// The game's own after-effects, since they decide whether shards and haze look good.
const post = new Post(renderer, world, eye, CURRENT_SETTINGS);

const sun = new DirectionalLight('#FFD9A0', 4.2);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(1024);
sun.shadow.normalBias = 0.03;
sun.shadow.bias = -0.0004;
Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 });
const sky = new HemisphereLight('#8FB4D0', '#6B5A3E', 1.5);
const everywhere = new AmbientLight('#FFFFFF', 0.15);
const floor = new Mesh(
  new PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
  // A little behind the lines, or it would hide them from afar.
  new MeshLambertMaterial({
    color: '#9A8869',
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 8,
  }),
);
floor.receiveShadow = true;
const grid: number[] = [];
for (let i = -120; i <= 120; i++) grid.push(-60, 0.002, i / 2, 60, 0.002, i / 2);
for (let i = -120; i <= 120; i++) grid.push(i / 2, 0.002, -60, i / 2, 0.002, 60);
const lines = new LineSegments(
  new BufferGeometry().setAttribute('position', new Float32BufferAttribute(grid, 3)),
  new LineBasicMaterial({ color: '#7D6D52' }),
);
world.add(sun, sun.target, sky, everywhere, floor, lines);
/** What is behind the wraith and how it is lit: in the open, in the pyramid, and before one stone. */
const sunny = { fog: new Fog('#E0BC8C', 35, 140), sun: '#FFD9A0', strong: 4.2, sky: 1.5 };
// Moonlight stands for what little there is inside the pyramid.
const gloomy = { fog: new Fog('#141826', 6, 30), sun: '#5A6AA0', strong: 0.9, sky: 0.5 };
const PLACES_LIT = {
  day: { ...sunny, back: new Color('#C9B28C') },
  dark: { ...gloomy, back: new Color('#141826') },
  limestone: { ...sunny, back: new Color('#C9B690') },
  /** As bright as the haze itself: before this it is hardest to see. */
  worn: { ...sunny, back: new Color('#6E675C') },
  basalt: { ...gloomy, back: new Color('#33323C') },
};

const wraith = await loadWraith(
  `${import.meta.env.BASE_URL}assets/characters/`,
  createSharedUniforms(),
);
world.add(wraith.root);

function light(name: Place): void {
  const now = PLACES_LIT[name];
  world.background = now.back;
  world.fog = now.fog;
  // A stone is all there is behind it, from the crown to the hem.
  floor.visible = lines.visible = name === 'day' || name === 'dark';
  sun.color.set(now.sun);
  sun.intensity = now.strong;
  sky.intensity = now.sky;
  const { position } = wraith.root;
  sun.position.copy(position).add(new Vector3(-3.6, 5, -3.2));
  sun.target.position.copy(position);
}

function look(
  view: { turn: number; away: number; up: number; at: number; angle: number },
  yaw: number,
): void {
  const { x, y, z } = wraith.root.position;
  const angle = yaw + view.turn;
  eye.fov = view.angle;
  eye.position.set(x - Math.sin(angle) * view.away, y + view.up, z - Math.cos(angle) * view.away);
  eye.lookAt(x, y + view.at, z);
  eye.updateProjectionMatrix();
}

function sized(width: number, height: number): void {
  renderer.setSize(width, height, false);
  post.setSize(width, height);
  eye.aspect = width / height;
}

function canvasOf(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  const onto = canvas.getContext('2d');
  if (!onto) throw new Error('No canvas');
  onto.fillStyle = '#FFFFFF';
  return onto;
}

function advance(play: WraithPlay): void {
  play.advance(STEP);
  play.carry(wraith.root.position, STEP);
  wraith.update(STEP, play.shown);
}

function start(play: WraithPlay): void {
  wraith.startAfresh();
  wraith.root.position.set(0, 0, 0);
  wraith.update(0, play.shown);
}

window.drawWraith = ({ name, views, pictures, across, place, from: begins, every: apart }) => {
  const scene = SCENES.find((other) => other.name === name);
  if (!scene) throw new Error(`No movement "${name}"`);
  const [from, every] = [begins ?? scene.from ?? 0, apart ?? scene.every];
  sized(SIZE.width, SIZE.height);
  const columns = across ?? pictures;
  const down = across === undefined ? views.length : Math.ceil(pictures / across);
  const onto = canvasOf(SIZE.width * columns, SIZE.height * down);
  onto.font = '14px sans-serif';
  const play = new WraithPlay(scene);
  start(play);
  for (let picture = 0; picture < pictures; picture++) {
    while (play.time < from + picture * every - 1e-6) advance(play);
    light(place);
    views.forEach((view, row) => {
      look(PLACES[view], play.state.yaw);
      post.render(STEP);
      const [column, line] =
        across === undefined ? [picture, row] : [picture % across, Math.floor(picture / across)];
      onto.drawImage(renderer.domElement, column * SIZE.width, line * SIZE.height);
      const { phase, seconds } = play.state;
      const label = `${name}  ${(play.time - from).toFixed(2)} s   ${phase} ${seconds.toFixed(2)}`;
      onto.fillText(label, column * SIZE.width + 8, line * SIZE.height + 17);
    });
  }
  return onto.canvas.toDataURL('image/png');
};

/** A change of lightness that one cannot overlook, 0 to 255. */
const CLEARLY = 12;
const MEASURED = { width: 480, height: 480 };

/** The picture as it is now: red, green, blue and alpha of each pixel. */
function picture(): Uint8ClampedArray {
  post.render(STEP);
  const onto = canvasOf(MEASURED.width, MEASURED.height);
  onto.drawImage(renderer.domElement, 0, 0);
  return onto.getImageData(0, 0, MEASURED.width, MEASURED.height).data;
}

/** One number for each pixel of the picture as it is now, from its red, green and blue. */
function measured(colour: (value: number) => number): Float32Array {
  const data = picture();
  const result = new Float32Array(data.length / 4);
  for (let i = 0; i < result.length; i++) {
    const [red = 0, green = 0, blue = 0] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
    result[i] = 0.2126 * colour(red) + 0.7152 * colour(green) + 0.0722 * colour(blue);
  }
  return result;
}

/** How light it looks, 0 to 255. */
const lightness = (): Float32Array => measured((value) => value);

/** How much light it gives, 0 to 1. */
const LINEAR = Array.from(
  { length: 256 },
  (_, i) => new Color().setRGB(i / 255, 0, 0, SRGBColorSpace).r,
);
const luminance = (): Float32Array => measured((value) => LINEAR[value] ?? 0);

/** Plays to a moment of the last part, as the strips do. */
function playTo({ parts, seconds }: Pick<Look, 'parts' | 'seconds'>, revealed: number): void {
  const play = new WraithPlay({ name: '', every: 1, parts, revealed: [[0, revealed]] });
  start(play);
  const before = parts.slice(0, -1).reduce((sum, { length }) => sum + length, 0);
  while (play.time < before + seconds - 1e-6) advance(play);
}

window.measureWraith = ({ place, revealed, ...moment }) => {
  sized(MEASURED.width, MEASURED.height);
  const seen = (share: number): readonly [Float32Array, Float32Array] => {
    playTo(moment, share);
    light(place);
    look({ ...PLACES.player, angle: 17 }, 0);
    wraith.root.visible = false;
    const without = lightness();
    wraith.root.visible = true;
    return [without, lightness()];
  };
  // The shadow of the whole body lies on the floor, so there only what is far above it counts.
  const [empty, whole] = seen(1);
  const [, now] = seen(revealed);
  const above = MEASURED.width * MEASURED.height * (floor.visible ? 0.62 : 1);
  let [sum, clearly, darker, pixels] = [0, 0, 0, 0];
  for (let i = 0; i < above; i++) {
    const [without = 0, body = 0, shown = 0] = [empty[i], whole[i], now[i]];
    if (Math.abs(body - without) < 3) continue;
    const change = Math.abs(shown - without);
    pixels++;
    sum += change;
    if (change > CLEARLY) clearly++;
    if (without - shown > CLEARLY) darker++;
  }
  return { change: sum / pixels, clearly: clearly / pixels, darker: darker / pixels, pixels };
};

/**
 * Changes of relative luminance to and fro by `change` or more, and how many there may be in any
 * second. Two make a flash, and three flashes are allowed. The shimmer comes, goes, and each shard
 * may change once between.
 */
const TOO_OFTEN = {
  flashes: { change: 0.1, most: 6 },
  shimmer: { change: 0.02, most: 3 },
} as const;
/** Seconds before the wind-up from which it is watched, and after it: the strike and what follows. */
const WATCHED = { before: 0.3, after: 0.7 } as const;

/** The bones as they are now, and what puts them there again. */
function pose(): () => void {
  const bones: (readonly [Object3D, Vector3, Quaternion])[] = [];
  wraith.root.traverse((bone) => {
    if (bone instanceof Bone) bones.push([bone, bone.position.clone(), bone.quaternion.clone()]);
  });
  return () => {
    for (const [bone, place, turn] of bones) {
      bone.position.copy(place);
      bone.quaternion.copy(turn);
    }
  };
}

window.measureFlashes = ({ place, revealed, of }) => {
  sized(MEASURED.width, MEASURED.height);
  const parts = [{ phase: 'approach', length: 1 }, WINDUP, STRIKE, RECOVER] as const;
  const play = new WraithPlay({ name: '', every: 1, parts, revealed: [[0, revealed]] });
  start(play);
  while (play.time < 1 - WATCHED.before) advance(play);
  light(place);
  look({ ...PLACES.player, angle: 17 }, 0);
  wraith.root.visible = false;
  const empty = luminance();
  wraith.root.visible = true;

  const { change: least, most } = TOO_OFTEN[of];
  const holdStill = of === 'shimmer' ? pose() : undefined;
  const covered = new Uint8Array(empty.length);
  const often = new Uint8Array(empty.length);
  /** The lightest or darkest since the last change, and the way that went: 1 is lighter. */
  const extreme = luminance();
  const way = new Int8Array(empty.length);
  const count = new Uint16Array(empty.length);
  /** The times of the last changes of each pixel. */
  const times = new Float32Array(empty.length * most).fill(-Infinity);
  while (play.time < 1 + WINDUP.length + WATCHED.after) {
    advance(play);
    holdStill?.();
    luminance().forEach((now, i) => {
      if (Math.abs(now - (empty[i] ?? 0)) > 0.01) covered[i] = 1;
      const [from = 0, went = 0, counted = 0] = [extreme[i], way[i], count[i]];
      const change = now - from;
      if (change * went > 0) extreme[i] = now;
      if (Math.abs(change) < least || change * went > 0) return;
      extreme[i] = now;
      way[i] = Math.sign(change);
      const at = i * most + (counted % most);
      // One too many: it comes within a second of the one that is `most` changes back.
      if (play.time - (times[at] ?? 0) <= 1) often[i] = 1;
      times[at] = play.time;
      count[i] = counted + 1;
    });
  }
  const pixels = covered.reduce((sum, one) => sum + one, 0);
  return { often: often.reduce((sum, one) => sum + one, 0) / pixels, pixels };
};

/** Metres around the middle between the eyes, seen from the bone of the mask, in which they lie. */
const EYES = { middle: new Vector3(0, 0.02, 0.1), around: 0.1 } as const;
/** A red as in PALETTE.danger, and what counts as black: a share of the light behind it. */
const RED = { least: 150, over: 1.9 } as const;
const BLACK = 0.45;

window.measureEyes = ({ place, revealed, view, ...moment }) => {
  sized(MEASURED.width, MEASURED.height);
  playTo(moment, revealed);
  light(place);
  look(PLACES[view], 0);
  wraith.root.visible = false;
  const empty = lightness();
  wraith.root.visible = true;
  const data = picture();
  const now = lightness();

  const mask = wraith.root.getObjectByName('mask');
  if (!mask) throw new Error('No mask');
  const middle = mask.localToWorld(EYES.middle.clone());
  const side = new Vector3(EYES.around, 0, 0).applyQuaternion(eye.quaternion).add(middle);
  const [at, edge] = [middle.project(eye), side.project(eye)];
  const [x, y] = [((at.x + 1) / 2) * MEASURED.width, ((1 - at.y) / 2) * MEASURED.height];
  const around = Math.abs(edge.x - at.x) * (MEASURED.width / 2);

  let [red, black] = [0, 0];
  now.forEach((shown, i) => {
    if (Math.hypot((i % MEASURED.width) - x, Math.floor(i / MEASURED.width) - y) > around) return;
    const [r = 0, g = 0, b = 0] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
    if (r > RED.least && r > RED.over * Math.max(g, b)) red++;
    if (shown < BLACK * (empty[i] ?? 0)) black++;
  });
  return { red, black };
};

window.pixelsUnderFloor = (seconds) => {
  sized(MEASURED.width, MEASURED.height);
  const parts = [
    { phase: 'approach', length: 1 },
    { phase: 'dead', length: 1.6 },
  ] as const;
  playTo({ parts, seconds }, 1);
  light('day');
  floor.visible = lines.visible = false;
  // As far down as the floor, looking level: the middle of the picture is the floor.
  look({ turn: 0.6, away: 60, up: 0, at: 0, angle: 2.4 }, 0);
  const shown = lightness();
  wraith.root.visible = false;
  const without = lightness();
  floor.visible = lines.visible = wraith.root.visible = true;
  let count = 0;
  // Two lines less, for smoothed edges.
  for (let i = MEASURED.width * (MEASURED.height / 2 + 2); i < shown.length; i++)
    if (Math.abs((shown[i] ?? 0) - (without[i] ?? 0)) > 3) count++;
  return count;
};

let film:
  { readonly play: WraithPlay; look: number; readonly onto: CanvasRenderingContext2D } | undefined;

function next(): boolean {
  if (!film) {
    film = { play: new WraithPlay(FIGHT), look: 0, onto: canvasOf(FILM.width, FILM.height) };
    film.onto.font = '600 22px sans-serif';
    start(film.play);
  }
  advance(film.play);
  advance(film.play);
  film.look += (film.play.state.yaw - film.look) * 0.05;
  return !film.play.over;
}

window.skipFilm = (pictures) => {
  for (let i = 0; i < pictures; i++) next();
};

window.drawFilm = (count) => {
  const pictures: string[] = [];
  while (pictures.length < count && next()) {
    if (!film) break;
    const { play, onto } = film;
    const width = FILM.width / 2;
    sized(width, FILM.height);
    light('day');
    FILM_VIEWS.forEach((view, i) => {
      look(view, film?.look ?? 0);
      post.render(STEP);
      onto.drawImage(renderer.domElement, i * width, 0);
    });
    const { phase, speed } = play.state;
    onto.fillText(`${phase}   ${speed.toFixed(1)} m/s`, 16, 32);
    const { revealed = 1 } = play.shown;
    onto.fillText(revealed === 0 ? 'unseen' : revealed < 1 ? 'Spirit Sight' : '', 16, 60);
    pictures.push(onto.canvas.toDataURL('image/jpeg', 0.92));
  }
  return pictures;
};

window.timeUpdates = () => {
  const play = new WraithPlay(FIGHT);
  start(play);
  let [spent, count] = [0, 0];
  while (!play.over) {
    play.advance(STEP);
    play.carry(wraith.root.position, STEP);
    const from = performance.now();
    wraith.update(STEP, play.shown);
    wraith.root.updateMatrixWorld(true);
    spent += performance.now() - from;
    count++;
  }
  return spent / count;
};
