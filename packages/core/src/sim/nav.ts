/**
 * Grid navigation for the reference simulation: rasterises the navigable area of a build
 * manifest (ground eroded by the agent radius, minus blocking entity footprints) and finds paths
 * with A* (8 directions, no corner cutting) followed by line-of-sight smoothing.
 */
import type { BuildManifest } from '../build.js';
import { fromEngine, navigableGeometry } from '../build.js';
import type { PolygonGeom, Vec2 } from '../schema.js';

export class NavGrid {
  readonly cols: number;
  readonly rows: number;
  readonly walkable: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
    readonly cell: number,
  ) {
    this.cols = Math.max(1, Math.ceil(width / cell));
    this.rows = Math.max(1, Math.ceil(height / cell));
    this.walkable = new Uint8Array(this.cols * this.rows);
  }

  static fromManifest(manifest: BuildManifest, cell = 0.5): NavGrid {
    const grid = new NavGrid(manifest.mapWidth, manifest.mapHeight, cell);
    grid.fillPolygons(navigableGeometry(manifest), 1);
    for (const e of manifest.entities) {
      if (!e.blocking) continue;
      const c = fromEngine(e.position, manifest.mapHeight);
      grid.fillCircle(c, e.radius + manifest.agentRadius * 0.5, 0);
    }
    return grid;
  }

  index(cx: number, cy: number): number {
    return cy * this.cols + cx;
  }

  cellOf(p: Vec2): { cx: number; cy: number } {
    return { cx: Math.floor(p.x / this.cell), cy: Math.floor(p.y / this.cell) };
  }

  center(cx: number, cy: number): Vec2 {
    return { x: (cx + 0.5) * this.cell, y: (cy + 0.5) * this.cell };
  }

  inBounds(cx: number, cy: number): boolean {
    return cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows;
  }

  isCellWalkable(cx: number, cy: number): boolean {
    return this.inBounds(cx, cy) && this.walkable[this.index(cx, cy)] === 1;
  }

  isWalkable(p: Vec2): boolean {
    const { cx, cy } = this.cellOf(p);
    return this.isCellWalkable(cx, cy);
  }

  /** Scanline fill (even-odd over all rings) of cell centers. */
  fillPolygons(geoms: PolygonGeom[], value: 0 | 1): void {
    const rings = geoms.flatMap((g) => [g.outer, ...g.holes]);
    for (let cy = 0; cy < this.rows; cy++) {
      const y = (cy + 0.5) * this.cell;
      const xs: number[] = [];
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const a = ring[i];
          const b = ring[j];
          if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
        }
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil(xs[k] / this.cell - 0.5));
        const c1 = Math.min(this.cols - 1, Math.floor(xs[k + 1] / this.cell - 0.5));
        for (let cx = c0; cx <= c1; cx++) this.walkable[this.index(cx, cy)] = value;
      }
    }
  }

  fillCircle(c: Vec2, r: number, value: 0 | 1): void {
    const { cx: x0, cy: y0 } = this.cellOf({ x: c.x - r, y: c.y - r });
    const { cx: x1, cy: y1 } = this.cellOf({ x: c.x + r, y: c.y + r });
    for (let cy = Math.max(0, y0); cy <= Math.min(this.rows - 1, y1); cy++) {
      for (let cx = Math.max(0, x0); cx <= Math.min(this.cols - 1, x1); cx++) {
        const p = this.center(cx, cy);
        if (Math.hypot(p.x - c.x, p.y - c.y) <= r) this.walkable[this.index(cx, cy)] = value;
      }
    }
  }

  walkableCount(): number {
    let n = 0;
    for (let i = 0; i < this.walkable.length; i++) n += this.walkable[i];
    return n;
  }

  nearestWalkable(p: Vec2, maxRadiusCells = 40): Vec2 | null {
    const { cx, cy } = this.cellOf(p);
    if (this.isCellWalkable(cx, cy)) return p;
    for (let r = 1; r <= maxRadiusCells; r++) {
      let best: Vec2 | null = null;
      let bestD = Infinity;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (!this.isCellWalkable(cx + dx, cy + dy)) continue;
          const c = this.center(cx + dx, cy + dy);
          const d = Math.hypot(c.x - p.x, c.y - p.y);
          if (d < bestD) {
            bestD = d;
            best = c;
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  /**
   * Exact grid line of sight: walks every cell the segment a-b passes through (Amanatides-Woo
   * traversal) and is true when all of them are walkable. Passing exactly through a cell corner
   * needs both side cells walkable, like A* (no corner cutting). Point sampling is not enough: a
   * segment can clip the corner of a blocked cell between two samples. The C# port
   * (Runtime/Core/Navigation.cs) performs the same operations in the same order.
   */
  lineOfSight(a: Vec2, b: Vec2): boolean {
    const cell = this.cell;
    let cx = Math.floor(a.x / cell);
    let cy = Math.floor(a.y / cell);
    if (!this.isCellWalkable(cx, cy)) return false;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
    const tDeltaX = stepX !== 0 ? cell / Math.abs(dx) : Infinity;
    const tDeltaY = stepY !== 0 ? cell / Math.abs(dy) : Infinity;
    let tMaxX = stepX > 0 ? ((cx + 1) * cell - a.x) / dx : stepX < 0 ? (cx * cell - a.x) / dx : Infinity;
    let tMaxY = stepY > 0 ? ((cy + 1) * cell - a.y) / dy : stepY < 0 ? (cy * cell - a.y) / dy : Infinity;
    for (let guard = 0; guard < 1_000_000; guard++) {
      const t = Math.min(tMaxX, tMaxY);
      if (t >= 1) break;
      if (Math.abs(tMaxX - tMaxY) < 1e-12) {
        if (!this.isCellWalkable(cx + stepX, cy) || !this.isCellWalkable(cx, cy + stepY)) return false;
        cx += stepX;
        cy += stepY;
        tMaxX += tDeltaX;
        tMaxY += tDeltaY;
      } else if (tMaxX < tMaxY) {
        cx += stepX;
        tMaxX += tDeltaX;
      } else {
        cy += stepY;
        tMaxY += tDeltaY;
      }
      if (!this.isCellWalkable(cx, cy)) return false;
    }
    return this.isWalkable(b);
  }

  /** A* path from a to b (both snapped to walkable cells). Returns null when unreachable. */
  findPath(a: Vec2, b: Vec2): Vec2[] | null {
    const start = this.nearestWalkable(a, 6);
    const goal = this.nearestWalkable(b);
    if (!start || !goal) return null;
    if (this.lineOfSight(start, goal)) return [goal];
    const s = this.cellOf(start);
    const g = this.cellOf(goal);
    const n = this.cols * this.rows;
    const gScore = new Float64Array(n).fill(Infinity);
    const came = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const heap = new MinHeap();
    const si = this.index(s.cx, s.cy);
    const gi = this.index(g.cx, g.cy);
    gScore[si] = 0;
    const h = (cx: number, cy: number) => {
      const ddx = Math.abs(cx - g.cx);
      const ddy = Math.abs(cy - g.cy);
      return Math.max(ddx, ddy) + (Math.SQRT2 - 1) * Math.min(ddx, ddy);
    };
    heap.push(si, h(s.cx, s.cy));
    let found = false;
    let expanded = 0;
    while (heap.size) {
      const cur = heap.pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      if (cur === gi) {
        found = true;
        break;
      }
      if (++expanded > n) break;
      const cx = cur % this.cols;
      const cy = (cur - cx) / this.cols;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (!this.isCellWalkable(nx, ny)) continue;
          if (dx && dy && (!this.isCellWalkable(cx + dx, cy) || !this.isCellWalkable(cx, cy + dy))) continue;
          const ni = this.index(nx, ny);
          if (closed[ni]) continue;
          const cost = gScore[cur] + (dx && dy ? Math.SQRT2 : 1);
          if (cost < gScore[ni]) {
            gScore[ni] = cost;
            came[ni] = cur;
            heap.push(ni, cost + h(nx, ny));
          }
        }
      }
    }
    if (!found) return null;
    const cells: Vec2[] = [];
    for (let c = gi; c !== -1 && c !== si; c = came[c]) {
      const cx = c % this.cols;
      cells.push(this.center(cx, (c - cx) / this.cols));
    }
    cells.reverse();
    cells[cells.length - 1] = goal;
    // smoothing: skip intermediate points while there is line of sight
    const out: Vec2[] = [];
    let from = start;
    let i = 0;
    while (i < cells.length) {
      let j = cells.length - 1;
      while (j > i && !this.lineOfSight(from, cells[j])) j--;
      out.push(cells[j]);
      from = cells[j];
      i = j + 1;
    }
    return out;
  }
}

class MinHeap {
  private items: number[] = [];
  private prio: number[] = [];
  get size(): number {
    return this.items.length;
  }
  push(item: number, p: number): void {
    this.items.push(item);
    this.prio.push(p);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.prio[parent] <= this.prio[i]) break;
      this.swap(i, parent);
      i = parent;
    }
  }
  pop(): number {
    const top = this.items[0];
    const lastItem = this.items.pop()!;
    const lastPrio = this.prio.pop()!;
    if (this.items.length) {
      this.items[0] = lastItem;
      this.prio[0] = lastPrio;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < this.items.length && this.prio[l] < this.prio[m]) m = l;
        if (r < this.items.length && this.prio[r] < this.prio[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number): void {
    [this.items[a], this.items[b]] = [this.items[b], this.items[a]];
    [this.prio[a], this.prio[b]] = [this.prio[b], this.prio[a]];
  }
}
