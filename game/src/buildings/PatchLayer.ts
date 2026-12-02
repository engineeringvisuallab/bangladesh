/**
 * PATCHES (public/data/patches/<id>.json, 10 m cells, game metres): small areas where the land use was READ FROM A SATELLITE VIEW (tools/preprocess/make_patch_from_image.py),
 * not guessed from the road mix. The image is not in the game, only these digit rows:  c = class (0 unknown, 1 built-up, 2 water, 3 trees / park),
 * d = roof share 0..9 (x10 %), h = storeys (0 none, 1..9, a = 10; an ESTIMATE from shadows, low confidence).
 * The planner uses a patch to pack plots close together (houses wall to wall), to pick the building height class, and to leave lakes and parks empty.
 */
export interface PatchCell { c: number; d: number; h: number }

interface Patch { id: string; cell: number; cols: number; rows: number; x0: number; z0: number; c: Uint8Array; d: Uint8Array; h: Uint8Array }

export class PatchLayer {
  constructor(private patches: Patch[]) {}

  /** Fills `out` and returns true when (x, z) is inside a patch. */
  sample(x: number, z: number, out: PatchCell): boolean {
    for (const p of this.patches) {
      const c = Math.floor((x - p.x0) / p.cell), r = Math.floor((z - p.z0) / p.cell);
      if (c < 0 || r < 0 || c >= p.cols || r >= p.rows) continue;
      const i = r * p.cols + c;
      out.c = p.c[i]; out.d = p.d[i]; out.h = p.h[i];
      return true;
    }
    return false;
  }
}

const unpack = (rows: string[], hex: boolean): Uint8Array => {
  const cols = rows[0].length, a = new Uint8Array(rows.length * cols);
  for (let r = 0; r < rows.length; r++) for (let c = 0; c < cols; c++) a[r * cols + c] = parseInt(rows[r][c], hex ? 16 : 10);
  return a;
};

/** Browser: loads patches/index.json and every patch it lists. Null when there are none. */
export async function loadPatches(): Promise<PatchLayer | null> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  try {
    const idx = (await (await fetch(`${base}data/patches/index.json`)).json()) as { patches: string[] };
    const list: Patch[] = [];
    for (const id of idx.patches) {
      const res = await fetch(`${base}data/patches/${id}.json`);
      if (!res.ok) continue;
      const j = (await res.json()) as { cell: number; cols: number; rows: number; x0: number; z0: number; c: string[]; d: string[]; h: string[] };
      list.push({ id, cell: j.cell, cols: j.cols, rows: j.rows, x0: j.x0, z0: j.z0, c: unpack(j.c, false), d: unpack(j.d, false), h: unpack(j.h, true) });
    }
    return list.length ? new PatchLayer(list) : null;
  } catch {
    return null;
  }
}
