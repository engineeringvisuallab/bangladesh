import * as THREE from 'three';

/** Brand logos on the vehicles are removed for the Bangladesh game: these placeholders draw nothing. Put the Bangladesh livery here later. */
export const EV_TEAL = 0x1fd1b0;
export type LogoStyle = 'mark' | 'wordmark' | 'badge';
export function makeLogoTexture(_style: LogoStyle, _dark = false): THREE.CanvasTexture | null {
  return null;
}
