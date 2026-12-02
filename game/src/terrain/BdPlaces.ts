/**
 * PLACE LIST for the travel box (key 0): Division > District > Thana > Union with the centre of each in game metres.
 * Made offline by tools/preprocess/make_bd_places.py (public/data/bd_places.json). The centre is always inside the polygon.
 * File: { divisions: [name, x, z][], districts: [name, parent, x, z][], thanas: [...], unions: [...] } (parent = index one list up).
 */
export interface PlaceFile {
  divisions: [string, number, number][];
  districts: [string, number, number, number][];
  thanas: [string, number, number, number][];
  unions: [string, number, number, number][];
}
export type PlaceLevel = 'division' | 'district' | 'thana' | 'union';
export interface Place { level: PlaceLevel; index: number; name: string; x: number; z: number }

export class BdPlaces {
  private kids = new Map<string, Place[]>();
  private divs: Place[];

  constructor(f: PlaceFile) {
    const byName = (a: Place, b: Place): number => a.name.localeCompare(b.name);
    this.divs = f.divisions.map(([name, x, z], index) => ({ level: 'division' as const, index, name, x, z })).sort(byName);
    const add = (level: PlaceLevel, list: [string, number, number, number][]): void => {
      list.forEach(([name, parent, x, z], index) => {
        const key = `${level}:${parent}`;
        let a = this.kids.get(key);
        if (!a) this.kids.set(key, (a = []));
        a.push({ level, index, name, x, z });
      });
    };
    add('district', f.districts); add('thana', f.thanas); add('union', f.unions);
    for (const a of this.kids.values()) a.sort(byName);
  }

  get divisions(): Place[] { return this.divs; }
  /** Every division, district, thana and union as one flat list. */
  all(): Place[] {
    const out: Place[] = [...this.divs];
    for (const a of this.kids.values()) out.push(...a);
    return out;
  }
  districtsOf(division: number): Place[] { return this.kids.get(`district:${division}`) ?? []; }
  thanasOf(district: number): Place[] { return this.kids.get(`thana:${district}`) ?? []; }
  unionsOf(thana: number): Place[] { return this.kids.get(`union:${thana}`) ?? []; }
}

let current: BdPlaces | null = null;
export function setBdPlaces(p: BdPlaces | null): void { current = p; }
export function getBdPlaces(): BdPlaces | null { return current; }
