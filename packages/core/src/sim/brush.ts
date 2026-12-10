/**
 * Brush as trees: deterministic tree positions inside every grove zone that blocks sight.
 * Trees stand on a jittered grid, close enough that the canopy hides what is inside but with
 * room to walk between the thin trunks (trees never block movement). The C# port
 * (Runtime/Core/BrushTrees.cs) must give identical positions; the Unity parity check compares them.
 */
import type { BuildManifest } from '../build.js';

export interface BrushTree {
  zoneId: string;
  /** Engine coordinates (x, z), like build-manifest vertices. */
  x: number;
  z: number;
  /** Size multiplier (0.8 to 1.3). */
  scale: number;
}

/** Grid spacing between tree centres (m). */
export const BRUSH_TREE_SPACING = 1.8;

function hash(a: number, b: number, c: number): number {
  let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function inTri(px: number, pz: number, ax: number, az: number, bx: number, bz: number, cx: number, cz: number): boolean {
  const d1 = (px - bx) * (az - bz) - (ax - bx) * (pz - bz);
  const d2 = (px - cx) * (bz - cz) - (bx - cx) * (pz - cz);
  const d3 = (px - ax) * (cz - az) - (cx - ax) * (pz - az);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

export function brushTrees(manifest: BuildManifest, spacing = BRUSH_TREE_SPACING): BrushTree[] {
  const out: BrushTree[] = [];
  manifest.zones.forEach((zone, zi) => {
    if (zone.zoneType !== 'grove') return;
    const blocks = zone.props.find((p) => p.key === 'blocksSight');
    if (blocks && blocks.type === 'bool' && !blocks.bool) return;
    const v = zone.vertices;
    if (!zone.triangles.length) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < v.length; i += 3) {
      minX = Math.min(minX, v[i]);
      maxX = Math.max(maxX, v[i]);
      minZ = Math.min(minZ, v[i + 2]);
      maxZ = Math.max(maxZ, v[i + 2]);
    }
    const gx0 = Math.floor(minX / spacing);
    const gx1 = Math.floor(maxX / spacing);
    const gz0 = Math.floor(minZ / spacing);
    const gz1 = Math.floor(maxZ / spacing);
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const h = hash(gx, gz, zi + 1);
        const x = (gx + 0.5) * spacing + ((h & 0xffff) / 65535 - 0.5) * spacing * 0.6;
        const z = (gz + 0.5) * spacing + (((h >>> 16) & 0xffff) / 65535 - 0.5) * spacing * 0.6;
        let inside = false;
        for (let t = 0; t < zone.triangles.length && !inside; t += 3) {
          const a = zone.triangles[t] * 3;
          const b = zone.triangles[t + 1] * 3;
          const c = zone.triangles[t + 2] * 3;
          inside = inTri(x, z, v[a], v[a + 2], v[b], v[b + 2], v[c], v[c + 2]);
        }
        if (inside) out.push({ zoneId: zone.id, x, z, scale: 0.8 + (((h >>> 8) & 0xff) / 255) * 0.5 });
      }
    }
  });
  return out;
}
