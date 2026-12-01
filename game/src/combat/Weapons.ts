/** Weapons are not part of the Bangladesh game (yet). Types stay so the human model code compiles. */
export type WeaponId = 'pistol' | 'combatPistol' | 'heavyPistol' | 'revolver' | 'microSmg' | 'smg' | 'ak47' | 'carbineRifle' | 'shotgun' | 'sniperRifle';
export interface WeaponSpec { id: WeaponId; gunLength: number; auto: boolean; interval: number }
export function weaponSpec(id: WeaponId): WeaponSpec {
  return { id, gunLength: 0.3, auto: false, interval: 0.3 };
}
