import { Vector3, type Material, type Mesh, type Object3D } from 'three';
import { boneOf } from './pose.ts';
import { RoundParts, type Outline } from './round-parts.ts';
import { middleOfFist } from './staff.ts';

/** Amber, since red is only for danger and jade only for secrets and rewards. */
const DRINK = '#F0A030';
const GLASS = '#C98A3A';
const LEATHER = '#5A4030';

/** Metres along the flask, from the middle of the hand that holds it to its neck. */
const BELLY: Outline = [
  [-0.075, 0],
  [-0.075, 0.026],
  [-0.05, 0.046],
  [-0.01, 0.05],
  [0.03, 0.036],
];
const NECK: Outline = [
  [0.03, 0.036],
  [0.05, 0.016],
  [0.1, 0.014],
  [0.1, 0.02],
  [0.115, 0.02],
  [0.115, 0],
];
const STRAP: Outline = [
  [-0.03, 0.05],
  [-0.03, 0.053],
  [-0.012, 0.053],
  [-0.012, 0.05],
];

/** In seconds of the clip `heal`: from the hand at the belt until it is there again (gestures.py). */
export const FLASK_SHOWN = { from: 0.24, to: 1.44 } as const;

/** What the player drinks from, in the closed left hand. Along +Y, with its neck by the thumb. */
export function createFlask(material: Material, body: Object3D): Mesh {
  const parts = new RoundParts();
  parts.add(BELLY, 9, DRINK);
  parts.add(NECK, 9, GLASS);
  parts.add(STRAP, 9, LEATHER);
  const flask = parts.mesh(material);
  flask.name = 'flask';
  flask.visible = false;
  const hand = boneOf(body, 'hand_l');
  body.updateMatrixWorld(true);
  const joint = (name: string): Vector3 =>
    hand.worldToLocal(boneOf(body, name).getWorldPosition(new Vector3()));
  const towardsThumb = joint('index_01_l').sub(joint('pinky_01_l')).normalize();
  flask.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), towardsThumb);
  flask.position.copy(middleOfFist(body, 'l', hand));
  hand.add(flask);
  return flask;
}
