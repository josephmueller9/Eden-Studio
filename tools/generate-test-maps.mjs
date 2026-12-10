#!/usr/bin/env node
/**
 * Generates representative test maps for Smart Map Import (they are NOT the Heroes of Eden map,
 * which has not been supplied). Both maps share one 180-degree rotationally symmetric MOBA layout:
 *
 *   - white paper background           -> empty space (not walkable)
 *   - green                            -> walkable ground (3 lanes, 2 bases, jungle paths)
 *   - blue                             -> river (water)
 *   - dark grey                        -> jungle walls
 *   - dark blue dots / red dots        -> blue / red turrets
 *   - orange dots                      -> monster camps
 *   - gold dots                        -> player spawns
 *
 * moba-clean.png      : crisp digital drawing (anti-aliased edges only)
 * moba-handdrawn.png  : wobbly strokes, a translucent yellow highlighter pass over the top lane,
 *                       per-pixel noise imitating phone-camera compression
 * moba-page.png       : a different, simpler map drawn the way many designers draw: framed on a page
 *                       with a legend under it, dark boundary lines (not walls) around the lane, an
 *                       objective emblem with a ring and a label, and turret dots with dark outlines
 *
 * Usage: node tools/generate-test-maps.mjs
 */
import { PNG } from 'pngjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'examples', 'maps');
const S = 600;

const COLORS = {
  paper: [255, 255, 255],
  ground: [127, 201, 127],
  water: [74, 144, 217],
  wall: [60, 60, 60],
  blueTurret: [31, 79, 216],
  redTurret: [216, 31, 31],
  camp: [255, 140, 0],
  spawn: [255, 205, 0],
  highlighter: [255, 235, 0],
};

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Canvas {
  constructor(w, h, bg) {
    this.w = w;
    this.h = h;
    this.d = new Float32Array(w * h * 3);
    for (let i = 0; i < w * h; i++) this.d.set(bg, i * 3);
  }
  blend(x, y, color, a) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    const i = (y * this.w + x) * 3;
    for (let k = 0; k < 3; k++) this.d[i + k] = this.d[i + k] * (1 - a) + color[k] * a;
  }
  /** Shape defined by signed distance function (negative inside) with analytic anti-aliasing. */
  sdf(bbox, dist, color, alpha = 1) {
    const [x0, y0, x1, y1] = bbox.map((v) => Math.round(v));
    for (let y = Math.max(0, y0 - 2); y <= Math.min(this.h - 1, y1 + 2); y++) {
      for (let x = Math.max(0, x0 - 2); x <= Math.min(this.w - 1, x1 + 2); x++) {
        const d = dist(x + 0.5, y + 0.5);
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        if (cov > 0) this.blend(x, y, color, cov * alpha);
      }
    }
  }
  circle(cx, cy, r, color, alpha = 1) {
    this.sdf([cx - r, cy - r, cx + r, cy + r], (x, y) => Math.hypot(x - cx, y - cy) - r, color, alpha);
  }
  polyline(points, width, color, alpha = 1) {
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const r = width / 2;
    this.sdf([Math.min(...xs) - r, Math.min(...ys) - r, Math.max(...xs) + r, Math.max(...ys) + r], (x, y) => {
      let best = Infinity;
      for (let i = 1; i < points.length; i++) best = Math.min(best, segDist(x, y, points[i - 1], points[i]));
      return best - r;
    }, color, alpha);
  }
  polygon(points, color, alpha = 1) {
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    this.sdf([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], (x, y) => {
      let best = Infinity;
      for (let i = 0; i < points.length; i++) best = Math.min(best, segDist(x, y, points[i], points[(i + 1) % points.length]));
      return inside(x, y, points) ? -best : best;
    }, color, alpha);
  }
  toPng(noise = 0, seed = 1) {
    const r = rng(seed);
    const png = new PNG({ width: this.w, height: this.h });
    for (let i = 0; i < this.w * this.h; i++) {
      for (let k = 0; k < 3; k++) {
        const n = noise ? (r() - 0.5) * 2 * noise : 0;
        png.data[i * 4 + k] = Math.max(0, Math.min(255, Math.round(this.d[i * 3 + k] + n)));
      }
      png.data[i * 4 + 3] = 255;
    }
    return PNG.sync.write(png);
  }
}

function segDist(px, py, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - a[0]) * dx + (py - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

function inside(x, y, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const rot = ([x, y]) => [S - x, S - y];

/** Subdivide and perturb a polyline to imitate a hand-drawn stroke. */
function wobble(points, amount, seed) {
  if (!amount) return points;
  const r = rng(seed);
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(2, Math.round(len / 18));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const nx = -(by - ay) / len;
      const ny = (bx - ax) / len;
      const w = (r() - 0.5) * 2 * amount * Math.sin(Math.PI * t + 0.3);
      out.push([ax + (bx - ax) * t + nx * w, ay + (by - ay) * t + ny * w]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

function drawLayout(c, hand) {
  const w = hand ? 4 : 0;
  let seed = 10;
  const sym = (fn) => {
    fn((p) => p, 0);
    fn(rot, 1);
  };
  // river (drawn first; lanes cross over it)
  c.polyline(wobble([[60, 60], [300, 300], [540, 540]], w, seed++), 34, COLORS.water);
  // bases
  sym((t) => {
    const [x, y] = t([85, 515]);
    c.circle(x, y, 68, COLORS.ground);
  });
  // lanes
  const top = [[85, 515], [70, 300], [70, 75], [300, 70], [515, 85]];
  const mid = [[85, 515], [515, 85]];
  const bot = top.map(rot);
  for (const lane of [top, mid, bot]) c.polyline(wobble(lane, w, seed++), 40, COLORS.ground);
  // jungle paths and clearings (symmetric pairs)
  sym((t, k) => {
    c.polyline(wobble([t([140, 300]), t([230, 250]), t([300, 175])], w, 40 + k), 26, COLORS.ground);
    c.polyline(wobble([t([300, 425]), t([370, 350]), t([460, 300])], w, 50 + k), 26, COLORS.ground);
    const [cx, cy] = t([215, 225]);
    c.circle(cx, cy, 30, COLORS.ground);
    const [dx, dy] = t([385, 375]);
    c.circle(dx, dy, 30, COLORS.ground);
  });
  // jungle walls
  sym((t) => {
    c.polygon([t([120, 120]), t([190, 120]), t([190, 170]), t([120, 170])], COLORS.wall);
    c.polygon([t([255, 330]), t([310, 310]), t([330, 365]), t([275, 385])], COLORS.wall);
  });
  // structures: turrets (team colored), camps, spawns
  const blueTurrets = [[70, 380], [70, 200], [175, 425], [230, 370], [220, 530], [400, 530]];
  for (const p of blueTurrets) {
    const [x, y] = p;
    c.circle(x, y, 8, COLORS.blueTurret);
    const [rx, ry] = rot(p);
    c.circle(rx, ry, 8, COLORS.redTurret);
  }
  for (const p of [[215, 225], [140, 300]]) {
    c.circle(p[0], p[1], 7, COLORS.camp);
    const [rx, ry] = rot(p);
    c.circle(rx, ry, 7, COLORS.camp);
  }
  c.circle(60, 540, 9, COLORS.spawn);
  c.circle(540, 60, 9, COLORS.spawn);
  if (hand) {
    // translucent highlighter pass over part of the top lane (it creates a mixed yellow-green)
    c.polyline(wobble([[70, 290], [70, 90]], 3, 99), 30, COLORS.highlighter, 0.35);
  }
}

/** A framed map on a page: boundary lines, an emblem with a label, outlined turret dots and a legend. */
function drawPage(c) {
  const PAGE = { tan: [252, 229, 197], navy: [30, 61, 83], black: [16, 20, 21], red: [245, 107, 105], darkRed: [148, 24, 23], cyan: [8, 223, 250] };
  const frame = [[60, 40], [540, 40], [540, 500], [60, 500]];
  c.polygon(frame, COLORS.ground);
  // the lane, edged by boundary lines
  c.polyline([[60, 500], [540, 40]], 64, PAGE.navy);
  c.polyline([[60, 500], [540, 40]], 52, PAGE.tan);
  // the page around the frame stays paper (the lane is cut off at the frame)
  for (const r of [[[0, 0], [600, 0], [600, 40], [0, 40]], [[0, 500], [600, 500], [600, 600], [0, 600]], [[0, 0], [60, 0], [60, 600], [0, 600]], [[540, 0], [600, 0], [600, 600], [540, 600]]])
    c.polygon(r, COLORS.paper);
  // the frame itself is a boundary line
  c.polyline([...frame, frame[0]], 6, PAGE.navy);
  // walls
  c.polygon([[110, 90], [230, 80], [250, 130], [120, 150]], PAGE.black);
  c.polygon([[380, 330], [450, 300], [480, 360], [400, 420]], PAGE.black);
  // objective emblem: red disk, dark-red ring, red centre, a black label
  c.circle(170, 300, 40, PAGE.red);
  c.sdf([130, 260, 210, 340], (x, y) => Math.abs(Math.hypot(x - 170, y - 300) - 27) - 4, PAGE.darkRed);
  for (let k = 0; k < 5; k++) c.polygon([[150 + k * 9, 295], [156 + k * 9, 295], [156 + k * 9, 306], [150 + k * 9, 306]], PAGE.black);
  // turrets on the lane, each a cyan dot with a dark outline
  for (const [x, y] of [[150, 414], [250, 318], [350, 222], [450, 126]]) {
    c.circle(x, y, 13, PAGE.black);
    c.circle(x, y, 9, PAGE.cyan);
  }
  // legend under the map: a boundary-line sample and a line of text
  c.polyline([[110, 552], [170, 552]], 6, PAGE.navy);
  for (let k = 0; k < 14; k++) c.polygon([[190 + k * 16, 545], [201 + k * 16, 545], [201 + k * 16, 560], [190 + k * 16, 560]], PAGE.black);
}

mkdirSync(OUT, { recursive: true });
const clean = new Canvas(S, S, COLORS.paper);
drawLayout(clean, false);
writeFileSync(join(OUT, 'moba-clean.png'), clean.toPng(0));
const hand = new Canvas(S, S, COLORS.paper);
drawLayout(hand, true);
writeFileSync(join(OUT, 'moba-handdrawn.png'), hand.toPng(7, 7));
const page = new Canvas(S, S, COLORS.paper);
drawPage(page);
writeFileSync(join(OUT, 'moba-page.png'), page.toPng(0));
console.log(`Wrote test maps to ${OUT}`);
