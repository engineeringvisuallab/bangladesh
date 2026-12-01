import * as THREE from 'three';
import type { WeaponId } from './Weapons';

/** No gun models in the Bangladesh game: an empty group keeps the model code working. */
export function makeGun(_id: WeaponId): THREE.Group {
  return new THREE.Group();
}
