/** Draws the guardian's movements in the browser, for tools/guardian-strips.ts. */
import {
  ACESFilmicToneMapping,
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  DirectionalLight,
  Float32BufferAttribute,
  Fog,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NoToneMapping,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  RingGeometry,
  Scene as World,
  Vector3,
  WebGLRenderer,
  type Camera,
} from 'three';
import { ATMOSPHERES } from '../../render/atmosphere.ts';
import { loadGuardian } from '../../render/characters/guardian/load.ts';
import { COVERS, shareOf, sweepHalf } from '../../render/characters/guardian/state.ts';
import { createSharedUniforms } from '../../render/material.ts';
import { PALETTE } from '../../render/palette.ts';
import { FIGHT, Play, SCENES, type Scene } from './scenes.ts';

declare global {
  interface Window {
    drawGuardian?: (name: string, views: readonly View[], pictures: number) => string;
    /** The next pictures of the film, or none when it is over. */
    drawFilm?: (count: number) => string[];
  }
}

export type View = 'side' | 'front' | 'back' | 'player' | 'near' | 'fire' | 'face';

const SIZE = { width: 480, height: 300 };
const FILM = { width: 1280, height: 720 };
const STEP = 1 / 60;
/** Metres from left to right of a picture without perspective. */
const WIDE = 11.5;
/** The camera of the game: behind the player, who stands between it and the head. */
const PLAYER = { away: 6, eyes: 2, angle: 50 };

const world = new World();
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true;

// Daylight, to judge shapes and movement by.
const day = new Group();
const sun = new DirectionalLight('#FFE0B0', 3.2);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(2048);
sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 });
sun.position.set(-6, 9, -7);
day.add(sun, sun.target, new HemisphereLight('#A8C0E0', '#8A7550', 1.5));
day.add(new AmbientLight('#FFFFFF', 0.2));
// Firelight, as in the pyramid of the game.
const night = new Group();
const { sky, fog, fire } = ATMOSPHERES.pyramid;
night.add(new HemisphereLight(sky.light, sky.ground, sky.intensity));
const braziers: Mesh[] = [];
const BRAZIERS = [
  [-3.4, -2.6],
  [3.4, -2.6],
  [-4.6, -8.5],
  [4.6, -8.5],
] as const;
for (const [x, z] of BRAZIERS) {
  const light = new PointLight(PALETTE.fire, fire, 8);
  light.position.set(x, 1.75, z);
  const stand = new Mesh(
    new BoxGeometry(0.5, 1.1, 0.5),
    new MeshLambertMaterial({ color: PALETTE.limestoneDark }),
  );
  stand.position.set(x, 0.55, z);
  const flame = new Mesh(
    new ConeGeometry(0.2, 0.55, 5),
    new MeshBasicMaterial({ color: PALETTE.fire }),
  );
  flame.position.set(x, 1.38, z);
  night.add(light, stand, flame);
  braziers.push(stand, flame);
}
const wall = new Mesh(
  new BoxGeometry(18, 9, 1),
  new MeshLambertMaterial({ color: PALETTE.limestoneDark }),
);
wall.position.set(0, 4.5, 4.2);
night.add(wall);

const floor = new Mesh(
  new PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
  // A little behind the lines, or it would hide them from afar.
  new MeshLambertMaterial({
    color: '#B8A888',
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 8,
  }),
);
floor.receiveShadow = true;
// Lines a metre apart lie still, so that anything that slides shows.
const grid: number[] = [];
for (let i = -30; i <= 30; i++) grid.push(-30, 0.002, i, 30, 0.002, i, i, 0.002, -30, i, 0.002, 30);
const lines = new LineBasicMaterial({ color: '#8E7D5F' });
world.add(day, night, floor);
world.add(
  new LineSegments(
    new BufferGeometry().setAttribute('position', new Float32BufferAttribute(grid, 3)),
    lines,
  ),
);

/** As tall as the warlock, to see how large everything is. */
const player = new Group();
const robe = new Mesh(
  new ConeGeometry(0.36, 1.75, 9),
  new MeshLambertMaterial({ color: '#2B2F5A' }),
);
robe.position.y = 0.875;
robe.castShadow = true;
player.add(robe);
world.add(player);

/** What the rules would draw on the floor: only here, to see whether a blow lands in time. */
const danger = new MeshBasicMaterial({
  ...{ color: PALETTE.danger, transparent: true, opacity: 0.4, depthWrite: false },
});
const { slam, sweep } = COVERS;
const marks = [0, 1].map(() => ({
  circle: new Mesh(new CircleGeometry(slam.radius, 40).rotateX(-Math.PI / 2), danger),
  band: new Mesh(new BufferGeometry(), danger),
}));
for (const { circle, band } of marks) {
  circle.visible = band.visible = false;
  world.add(circle, band);
}

function light(kind: 'day' | 'night'): void {
  const dark = kind === 'night';
  day.visible = !dark;
  night.visible = dark;
  world.background = new Color(dark ? sky.top : '#A89B86');
  world.fog = dark ? new Fog(fog.colour, fog.near, fog.far) : null;
  renderer.toneMapping = dark ? ACESFilmicToneMapping : NoToneMapping;
  floor.material.color.set(dark ? PALETTE.limestone : '#B8A888');
  lines.color.set(dark ? '#5F5546' : '#8E7D5F');
}

const guardian = await loadGuardian(
  `${import.meta.env.BASE_URL}assets/characters/`,
  createSharedUniforms(),
);
world.add(guardian.root);

const tall = (WIDE * SIZE.height) / SIZE.width;
const flat = new OrthographicCamera(-WIDE / 2, WIDE / 2, tall / 2, -tall / 2, 0.1, 80);
const eye = new PerspectiveCamera(PLAYER.angle, SIZE.width / SIZE.height, 0.1, 100);

function cameraFor(view: View, play: Play): Camera {
  if (view === 'player' || view === 'fire') return behindPlayer(play);
  if (view === 'face') {
    eye.fov = 34;
    eye.updateProjectionMatrix();
    eye.position.set(-1.1, 1.9, -6.6);
    eye.lookAt(0, 2.05, 0);
    return eye;
  }
  if (view === 'near') {
    eye.fov = 42;
    eye.updateProjectionMatrix();
    eye.position.set(-3.4, 2.1, -7.4);
    eye.lookAt(0.2, 1.7, -0.6);
    return eye;
  }
  const at = new Vector3(0, tall / 2 - 0.5, view === 'side' ? -2.9 : 0);
  const way = {
    side: new Vector3(1, 0, 0),
    front: new Vector3(0, 0, -1),
    back: new Vector3(0, 0, 1),
  }[view];
  flat.position
    .copy(at)
    .addScaledVector(way, 30)
    .setY(at.y + (view === 'side' ? 3 : 6));
  flat.lookAt(at);
  return flat;
}

function behindPlayer({ player: { x, z } }: Play): Camera {
  eye.fov = PLAYER.angle;
  eye.updateProjectionMatrix();
  const away = new Vector3(x, 0, z - 0.0001).normalize();
  eye.position.set(x, 0, z).addScaledVector(away, PLAYER.away);
  // A little over the right shoulder, as in the game.
  eye.position.addScaledVector(new Vector3(-away.z, 0, away.x), -0.7).setY(PLAYER.eyes);
  eye.lookAt(x * 0.35, 1.5, 0);
  return eye;
}

function advance(play: Play): void {
  play.advance(STEP);
  guardian.update(STEP, play.state);
  player.position.set(play.player.x, 0, play.player.z);
  play.state.hands?.forEach((hand, i) => {
    const mark = marks[i];
    if (!mark) return;
    const { circle, band } = mark;
    const warns = hand.phase === 'windup' && hand.target !== null;
    circle.visible = warns && hand.act === 'slam';
    band.visible = warns && hand.act === 'sweep';
    if (!hand.target) return;
    circle.position.set(hand.target.x, 0.012, hand.target.z);
    circle.scale.setScalar(Math.max(0.02, shareOf(hand)));
    if (!band.visible) return;
    const filled = shareOf(hand);
    const half = sweepHalf(Math.hypot(hand.target.x, hand.target.z));
    const [radius, angle] = [
      Math.hypot(hand.target.x, hand.target.z),
      Math.atan2(-hand.target.z, hand.target.x),
    ];
    const [low, high] = [radius - sweep.across, radius + sweep.across];
    band.geometry.dispose();
    band.geometry = new RingGeometry(
      ...([low, high, 40, 1] as const),
      // From the side of the hand that comes.
      i === 0 ? angle + half * (1 - 2 * filled) : angle - half,
      2 * half * filled,
    ).rotateX(-Math.PI / 2);
    band.position.y = 0.012;
  });
  guardian.root.updateMatrixWorld(true);
}

function canvasOf(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  const onto = canvas.getContext('2d');
  if (!onto) throw new Error('No canvas');
  onto.fillStyle = '#FFFFFF';
  return onto;
}

function start(scene: Scene): Play {
  guardian.startAfresh();
  const play = new Play(scene);
  guardian.update(0, play.state);
  return play;
}

/** What it does, in a few words. */
function labelOf({ state }: Play): string {
  const hands = (state.hands ?? []).map(({ act, phase, seconds }) =>
    ['slam', 'sweep', 'volley'].includes(act)
      ? `${act} ${phase} ${seconds.toFixed(2)}`
      : `${act} ${seconds.toFixed(2)}`,
  );
  return hands.join('  |  ');
}

window.drawGuardian = (name, views, pictures) => {
  const scene = SCENES.find((other) => other.name === name);
  if (!scene) throw new Error(`No movement "${name}"`);
  renderer.setSize(SIZE.width, SIZE.height, false);
  eye.aspect = SIZE.width / SIZE.height;
  // One view alone is laid out in lines of three.
  const across = views.length === 1 ? 3 : pictures;
  const down = views.length === 1 ? Math.ceil(pictures / across) : views.length;
  const onto = canvasOf(SIZE.width * across, SIZE.height * down);
  onto.font = '13px sans-serif';
  const play = start(scene);
  const { from = 0, every } = scene;
  for (let picture = 0; picture < pictures;) {
    if (play.time >= from + picture * every - 1e-6) {
      views.forEach((view, row) => {
        light(view === 'fire' ? 'night' : 'day');
        renderer.render(world, cameraFor(view, play));
        const [column, line] =
          views.length === 1 ? [picture % across, Math.floor(picture / across)] : [picture, row];
        onto.drawImage(renderer.domElement, column * SIZE.width, line * SIZE.height);
        const label = `${(play.time - from).toFixed(2)} s   ${labelOf(play)}`;
        onto.fillText(label, column * SIZE.width + 8, line * SIZE.height + 17);
      });
      picture += 1;
    }
    advance(play);
  }
  return onto.canvas.toDataURL('image/png');
};

let film: { readonly play: Play; readonly onto: CanvasRenderingContext2D } | undefined;

/** The whole picture is what the player sees; a smaller one shows it from the side. */
const INSET = { width: 416, height: 234 };

function drawPicture(scene: Scene): string | undefined {
  if (!film) {
    film = { play: start(scene), onto: canvasOf(FILM.width, FILM.height) };
    film.onto.font = '600 20px sans-serif';
    light('night');
  }
  const { play, onto } = film;
  advance(play);
  advance(play);
  if (play.over) return undefined;
  eye.aspect = FILM.width / FILM.height;
  renderer.setSize(FILM.width, FILM.height, false);
  renderer.render(world, behindPlayer(play));
  onto.drawImage(renderer.domElement, 0, 0);
  renderer.setSize(INSET.width, INSET.height, false);
  // They would stand before it.
  for (const thing of braziers) thing.visible = false;
  renderer.render(world, beside());
  for (const thing of braziers) thing.visible = true;
  // Down there nothing but floor is hidden.
  const [left, top] = [FILM.width - INSET.width - 16, FILM.height - INSET.height - 16];
  onto.drawImage(renderer.domElement, left, top);
  onto.strokeStyle = '#5F5546';
  onto.strokeRect(left, top, INSET.width, INSET.height);
  onto.fillText(labelOf(play), 18, 32);
  return onto.canvas.toDataURL('image/jpeg', 0.92);
}

function beside(): Camera {
  eye.fov = 44;
  eye.updateProjectionMatrix();
  eye.position.set(11, 2.6, -4.6);
  eye.lookAt(0, 1.7, -4);
  return eye;
}

window.drawFilm = (count) => {
  const pictures: string[] = [];
  while (pictures.length < count) {
    const picture = drawPicture(FIGHT);
    if (picture === undefined) break;
    pictures.push(picture);
  }
  return pictures;
};
