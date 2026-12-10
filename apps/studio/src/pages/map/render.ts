/** Canvas rendering of the blueprint and functional map views. */
import {
  defaultRegistry,
  entityValues,
  fromEngine,
  resolveEntityProperties,
  symmetryGuide,
  transformPointBy,
  type BuildManifest,
  type EdenProject,
  type ElementRef,
  type ElementTransform,
  type EntityInstance,
  type GameMap,
  type MapPath,
  type NavGrid,
  type PolygonGeom,
  type Registry,
  type SymmetryGhost,
  type Vec2,
  type Bounds,
  mapGeometry,
} from '@eden/core';

export interface Viewport {
  /** Pixels per meter. */
  scale: number;
  /** Screen position (CSS px) of map origin. */
  ox: number;
  oy: number;
}

export const toScreen = (v: Viewport, p: Vec2): Vec2 => ({ x: p.x * v.scale + v.ox, y: p.y * v.scale + v.oy });
export const toMap = (v: Viewport, p: Vec2): Vec2 => ({ x: (p.x - v.ox) / v.scale, y: (p.y - v.oy) / v.scale });

export function fitView(map: GameMap, width: number, height: number, margin = 24): Viewport {
  const scale = Math.max(0.5, Math.min((width - margin * 2) / map.width, (height - margin * 2) / map.height));
  return { scale, ox: (width - map.width * scale) / 2, oy: (height - map.height * scale) / 2 };
}

export function zoomAt(v: Viewport, screen: Vec2, factor: number): Viewport {
  const scale = Math.min(400, Math.max(0.2, v.scale * factor));
  const m = toMap(v, screen);
  return { scale, ox: screen.x - m.x * scale, oy: screen.y - m.y * scale };
}

export interface DrawingPreview {
  kind: 'stroke' | 'erase' | 'outline' | 'rect' | 'ellipse' | 'polygon' | 'path' | 'marquee' | 'measure';
  points: Vec2[];
  width?: number;
  color?: string;
  cursor?: Vec2;
}

export interface RenderInput {
  project: EdenProject;
  map: GameMap;
  view: Viewport;
  width: number;
  height: number;
  selection: ElementRef[];
  hover?: ElementRef;
  transform?: ElementTransform;
  ghosts: SymmetryGhost[];
  activeGhostId?: string;
  drawing?: DrawingPreview;
  reference?: CanvasImageSource | null;
  showGrid: boolean;
  showRanges: boolean;
  mode: 'blueprint' | 'functional';
  functional?: { manifest: BuildManifest; navImage: HTMLCanvasElement | null };
  measure?: { a: Vec2; b: Vec2 } | null;
  handles: boolean;
  selectionBox?: Bounds;
  registry?: Registry;
}

const SEL = '#1e88e5';
const GHOST = '#f5a300';

function teamColor(project: EdenProject, team: string | undefined | null): string | undefined {
  if (!team) return undefined;
  return project.teams.find((t) => t.id === team)?.color ?? '#888';
}

function tracePolys(ctx: CanvasRenderingContext2D, v: Viewport, geoms: PolygonGeom[]) {
  ctx.beginPath();
  for (const g of geoms) {
    for (const ring of [g.outer, ...g.holes]) {
      ring.forEach((p, i) => {
        const s = toScreen(v, p);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.closePath();
    }
  }
}

function withAlpha(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function applyT(t: ElementTransform | undefined, selected: boolean) {
  return (p: Vec2) => (t && selected ? transformPointBy(p, t) : p);
}

export function render(ctx: CanvasRenderingContext2D, input: RenderInput): void {
  const { project, map, view: v, width, height } = input;
  const registry = input.registry ?? defaultRegistry;
  const selIds = new Set(input.selection.map((s) => s.id));
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#d8d3c7';
  ctx.fillRect(0, 0, width, height);

  // map area
  const o = toScreen(v, { x: 0, y: 0 });
  const mw = map.width * v.scale;
  const mh = map.height * v.scale;
  const walkCat = project.categories.find((c) => c.id === 'cat_walkable');
  ctx.fillStyle = map.baseSurface === 'walkable' ? (walkCat?.color ?? '#7fbf6a') : '#6f746d';
  ctx.fillRect(o.x, o.y, mw, mh);
  if (map.baseSurface === 'void') {
    ctx.save();
    ctx.beginPath();
    ctx.rect(o.x, o.y, mw, mh);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let d = -mh; d < mw; d += 14) {
      ctx.beginPath();
      ctx.moveTo(o.x + d, o.y);
      ctx.lineTo(o.x + d + mh, o.y + mh);
      ctx.stroke();
    }
    ctx.restore();
  }

  // reference image
  const ref = map.reference;
  const refLayer = map.layers.find((l) => l.kind === 'reference');
  if (ref && ref.visible && input.reference && (refLayer?.visible ?? true)) {
    ctx.save();
    ctx.globalAlpha = ref.opacity * (refLayer?.opacity ?? 1);
    const p = toScreen(v, { x: ref.x, y: ref.y });
    const m0 = toScreen(v, { x: 0, y: 0 });
    ctx.beginPath();
    ctx.rect(m0.x, m0.y, map.width * v.scale, map.height * v.scale);
    ctx.clip();
    ctx.imageSmoothingEnabled = v.scale * (ref.width / 100) < 40;
    ctx.drawImage(input.reference, p.x, p.y, ref.width * v.scale, ref.height * v.scale);
    ctx.restore();
  }

  const catById = new Map(project.categories.map((c) => [c.id, c]));

  for (const layer of map.layers) {
    if (!layer.visible) continue;
    ctx.save();
    ctx.globalAlpha = layer.opacity;
    // shapes
    for (const s of map.shapes) {
      if (s.layerId !== layer.id) continue;
      const cat = catById.get(s.categoryId);
      const sel = selIds.has(s.id);
      const geom = sel && input.transform ? mapGeometry(s.geometry, applyT(input.transform, true)) : s.geometry;
      tracePolys(ctx, v, geom);
      ctx.fillStyle = cat?.color ?? '#ff00ff';
      ctx.fill('evenodd');
      if (cat?.surface === 'blocking') {
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      if (sel || input.hover?.id === s.id) {
        ctx.strokeStyle = sel ? SEL : 'rgba(30,136,229,0.6)';
        ctx.lineWidth = sel ? 2.5 : 1.5;
        ctx.setLineDash(sel ? [] : [4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    // zones
    for (const z of map.zones) {
      if (z.layerId !== layer.id) continue;
      const sel = selIds.has(z.id);
      const zt = registry.zoneType(z.zoneType);
      const color = (typeof z.properties.categoryId === 'string' && catById.get(z.properties.categoryId)?.color) || zt?.color || '#9b59b6';
      const geom = sel && input.transform ? mapGeometry(z.geometry, applyT(input.transform, true)) : z.geometry;
      tracePolys(ctx, v, geom);
      ctx.fillStyle = withAlpha(color, z.properties.providesGround ? 0.85 : 0.28);
      ctx.fill('evenodd');
      ctx.strokeStyle = sel ? SEL : withAlpha(color, 0.95);
      ctx.lineWidth = sel ? 2.5 : 1.5;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (v.scale > 3) {
        const b = geom[0]?.outer[0];
        if (b) {
          const sp = toScreen(v, b);
          ctx.fillStyle = 'rgba(0,0,0,0.65)';
          ctx.font = '11px system-ui';
          ctx.fillText(z.name, sp.x + 4, sp.y + 13);
        }
      }
    }
    // paths
    for (const p of map.paths) {
      if (p.layerId !== layer.id) continue;
      drawPath(ctx, v, p, selIds.has(p.id), input.transform, teamColor(project, p.team) ?? '#3a3a3a', input.hover?.id === p.id);
    }
    // entities
    for (const e of map.entities) {
      if (e.layerId !== layer.id) continue;
      const sel = selIds.has(e.id);
      const pos = sel ? applyT(input.transform, true)(e.position) : e.position;
      const rot = sel && input.transform?.kind === 'rotate' ? e.rotation + input.transform.degrees : e.rotation;
      if ((sel && input.showRanges) || input.mode === 'functional') drawRanges(ctx, v, project, e, pos, registry, sel);
      drawEntity(ctx, v, project, e, pos, rot, sel, input.hover?.id === e.id, registry, 1);
    }
    ctx.restore();
  }

  if (input.mode === 'functional' && input.functional) drawFunctional(ctx, v, input.functional, map);

  // grid
  if (input.showGrid && map.gridSize > 0) {
    let step = map.gridSize;
    while (step * v.scale < 8) step *= 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(o.x, o.y, mw, mh);
    ctx.clip();
    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= map.width + 1e-6; x += step) {
      const sx = Math.round(o.x + x * v.scale) + 0.5;
      ctx.moveTo(sx, o.y);
      ctx.lineTo(sx, o.y + mh);
    }
    for (let y = 0; y <= map.height + 1e-6; y += step) {
      const sy = Math.round(o.y + y * v.scale) + 0.5;
      ctx.moveTo(o.x, sy);
      ctx.lineTo(o.x + mw, sy);
    }
    ctx.stroke();
    ctx.restore();
  }

  // map border
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(o.x, o.y, mw, mh);

  // symmetry guide
  if (map.symmetry.mode !== 'off' || Object.values(map.symmetry.overrides).some((m) => m !== 'off')) {
    const g = symmetryGuide(map);
    ctx.save();
    ctx.strokeStyle = 'rgba(214, 51, 132, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 6]);
    if (g.kind === 'line') {
      const a = toScreen(v, g.a);
      const b = toScreen(v, g.b);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    } else {
      const c = toScreen(v, g.p);
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(c.x, c.y, 9, 0, Math.PI * 2);
      ctx.moveTo(c.x - 14, c.y);
      ctx.lineTo(c.x + 14, c.y);
      ctx.moveTo(c.x, c.y - 14);
      ctx.lineTo(c.x, c.y + 14);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ghosts
  for (const g of input.ghosts) drawGhost(ctx, v, project, g, g.id === input.activeGhostId, registry);

  // selection handles
  if (input.handles && input.selectionBox) drawHandles(ctx, v, input.selectionBox, input.transform);

  // drawing preview
  if (input.drawing) drawPreview(ctx, v, input.drawing);

  // measurement
  if (input.measure) drawMeasure(ctx, v, input.measure.a, input.measure.b);
}

function drawPath(ctx: CanvasRenderingContext2D, v: Viewport, p: MapPath, sel: boolean, t: ElementTransform | undefined, color: string, hover: boolean) {
  const pts = p.points.map((pt) => toScreen(v, sel ? applyT(t, true)(pt) : pt));
  if (pts.length === 0) return;
  ctx.save();
  ctx.strokeStyle = sel ? SEL : color;
  ctx.lineWidth = sel ? 4 : hover ? 4 : 3;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (p.kind === 'patrol') ctx.setLineDash([10, 6]);
  ctx.beginPath();
  pts.forEach((s, i) => (i === 0 ? ctx.moveTo(s.x, s.y) : ctx.lineTo(s.x, s.y)));
  if (p.loop && pts.length > 2) ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
  // direction arrows
  ctx.fillStyle = ctx.strokeStyle as string;
  const segs = p.loop ? pts.length : pts.length - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 30) continue;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    ctx.beginPath();
    ctx.moveTo(mx + Math.cos(ang) * 7, my + Math.sin(ang) * 7);
    ctx.lineTo(mx + Math.cos(ang + 2.5) * 7, my + Math.sin(ang + 2.5) * 7);
    ctx.lineTo(mx + Math.cos(ang - 2.5) * 7, my + Math.sin(ang - 2.5) * 7);
    ctx.fill();
  }
  if (sel) {
    pts.forEach((s, i) => {
      ctx.beginPath();
      ctx.arc(s.x, s.y, i === 0 ? 6 : 5, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 ? '#2e7d32' : 'white';
      ctx.fill();
      ctx.strokeStyle = SEL;
      ctx.lineWidth = 2;
      ctx.stroke();
    });
  } else if (pts[0]) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawEntity(
  ctx: CanvasRenderingContext2D,
  v: Viewport,
  project: EdenProject,
  e: EntityInstance,
  pos: Vec2,
  rotation: number,
  sel: boolean,
  hover: boolean,
  registry: Registry,
  alpha: number,
) {
  const type = registry.entityType(e.typeId);
  const s = toScreen(v, pos);
  const r = Math.max(7, (type?.radius ?? 1) * e.scale * v.scale);
  const team = teamColor(project, e.team ?? (e.templateId ? project.templates.find((t) => t.id === e.templateId)?.team : undefined));
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.beginPath();
  ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
  ctx.fillStyle = type?.color ?? '#999';
  ctx.fill();
  ctx.lineWidth = team ? 3 : 1.5;
  ctx.strokeStyle = team ?? 'rgba(0,0,0,0.5)';
  ctx.stroke();
  // facing
  const a = ((rotation - 90) * Math.PI) / 180;
  ctx.beginPath();
  ctx.moveTo(s.x + Math.cos(a) * r * 0.55, s.y + Math.sin(a) * r * 0.55);
  ctx.lineTo(s.x + Math.cos(a) * (r + 5), s.y + Math.sin(a) * (r + 5));
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = 'white';
  ctx.font = `bold ${Math.max(9, Math.min(16, r))}px system-ui`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(type?.glyph ?? '?', s.x, s.y + 0.5);
  if (sel || hover) {
    ctx.beginPath();
    ctx.arc(s.x, s.y, r + 4, 0, Math.PI * 2);
    ctx.strokeStyle = sel ? SEL : 'rgba(30,136,229,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (v.scale > 4 && e.name) {
    ctx.font = '11px system-ui';
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillText(e.name, s.x, s.y + r + 10);
  }
  ctx.restore();
}

function drawRanges(ctx: CanvasRenderingContext2D, v: Viewport, project: EdenProject, e: EntityInstance, pos: Vec2, registry: Registry, sel: boolean) {
  const resolved = resolveEntityProperties(e, project.templates, registry);
  const s = toScreen(v, pos);
  ctx.save();
  for (const r of Object.values(resolved)) {
    if (!r.def.spatial || typeof r.value !== 'number' || r.value <= 0) continue;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r.value * v.scale, 0, Math.PI * 2);
    ctx.strokeStyle = r.def.spatial.color;
    ctx.globalAlpha = sel ? 0.9 : 0.45;
    ctx.lineWidth = sel ? 2 : 1;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    if (sel) {
      ctx.fillStyle = withAlpha(r.def.spatial.color, 0.06);
      ctx.fill();
      ctx.setLineDash([]);
      ctx.font = '11px system-ui';
      ctx.fillStyle = r.def.spatial.color;
      ctx.globalAlpha = 1;
      ctx.fillText(`${r.def.label} ${r.value} m`, s.x + r.value * v.scale * 0.72 + 4, s.y - r.value * v.scale * 0.72 - 4);
    }
  }
  ctx.restore();
}

function drawFunctional(ctx: CanvasRenderingContext2D, v: Viewport, f: NonNullable<RenderInput['functional']>, map: GameMap) {
  const o = toScreen(v, { x: 0, y: 0 });
  if (f.navImage) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 0.55;
    ctx.drawImage(f.navImage, o.x, o.y, map.width * v.scale, map.height * v.scale);
    ctx.restore();
  }
  // blocking entities
  ctx.save();
  for (const e of f.manifest.entities) {
    if (!e.blocking) continue;
    const c = toScreen(v, fromEngine(e.position, f.manifest.mapHeight));
    ctx.beginPath();
    ctx.arc(c.x, c.y, e.radius * v.scale, 0, Math.PI * 2);
    ctx.strokeStyle = '#b71c1c';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
  }
  ctx.restore();
}

/** Rasterize the navigation grid (1 pixel per cell) for the functional overlay. */
export function navImage(nav: NavGrid): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = nav.cols;
  c.height = nav.rows;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(nav.cols, nav.rows);
  for (let i = 0; i < nav.walkable.length; i++) {
    const w = nav.walkable[i];
    img.data[i * 4] = w ? 40 : 160;
    img.data[i * 4 + 1] = w ? 200 : 20;
    img.data[i * 4 + 2] = w ? 90 : 20;
    img.data[i * 4 + 3] = w ? 120 : 150;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function drawGhost(ctx: CanvasRenderingContext2D, v: Viewport, project: EdenProject, g: SymmetryGhost, active: boolean, registry: Registry) {
  ctx.save();
  ctx.globalAlpha = active ? 0.75 : 0.4;
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = GHOST;
  ctx.lineWidth = 2;
  if (g.kind === 'paint' || g.kind === 'erase') {
    tracePolys(ctx, v, g.geometry);
    if (g.kind === 'paint') {
      const color =
        g.target.kind === 'category' ? (project.categories.find((c) => c.id === (g.target as { categoryId: string }).categoryId)?.color ?? GHOST) : (registry.zoneType(g.target.zoneType)?.color ?? GHOST);
      ctx.fillStyle = withAlpha(color, 0.45);
      ctx.fill('evenodd');
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fill('evenodd');
    }
    ctx.stroke();
  } else {
    const el = g.kind === 'element' ? g.element : g.preview;
    if (el.kind === 'entity') {
      drawEntity(ctx, v, project, el.item, el.item.position, el.item.rotation, false, false, registry, 0.8);
      const s = toScreen(v, el.item.position);
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(10, (registry.entityType(el.item.typeId)?.radius ?? 1) * v.scale) + 5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (el.kind === 'path') {
      const pts = el.item.points.map((p) => toScreen(v, p));
      ctx.beginPath();
      pts.forEach((s, i) => (i === 0 ? ctx.moveTo(s.x, s.y) : ctx.lineTo(s.x, s.y)));
      ctx.lineWidth = 4;
      ctx.stroke();
    } else {
      tracePolys(ctx, v, el.item.geometry);
      ctx.fillStyle = 'rgba(245,163,0,0.25)';
      ctx.fill('evenodd');
      ctx.stroke();
    }
  }
  ctx.restore();
}

export const HANDLE_SIZE = 10;

export function handlePositions(v: Viewport, b: Bounds): { id: 'nw' | 'ne' | 'sw' | 'se' | 'rot'; x: number; y: number }[] {
  const a = toScreen(v, { x: b.minX, y: b.minY });
  const c = toScreen(v, { x: b.maxX, y: b.maxY });
  return [
    { id: 'nw', x: a.x, y: a.y },
    { id: 'ne', x: c.x, y: a.y },
    { id: 'sw', x: a.x, y: c.y },
    { id: 'se', x: c.x, y: c.y },
    { id: 'rot', x: (a.x + c.x) / 2, y: a.y - 26 },
  ];
}

function drawHandles(ctx: CanvasRenderingContext2D, v: Viewport, b: Bounds, t?: ElementTransform) {
  if (t) return;
  const a = toScreen(v, { x: b.minX, y: b.minY });
  const c = toScreen(v, { x: b.maxX, y: b.maxY });
  ctx.save();
  ctx.strokeStyle = SEL;
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1;
  ctx.strokeRect(a.x, a.y, c.x - a.x, c.y - a.y);
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo((a.x + c.x) / 2, a.y);
  ctx.lineTo((a.x + c.x) / 2, a.y - 26);
  ctx.stroke();
  const tiny = c.x - a.x < HANDLE_SIZE * 3 || c.y - a.y < HANDLE_SIZE * 3;
  for (const h of handlePositions(v, b)) {
    if (tiny && h.id !== 'rot') continue;
    ctx.beginPath();
    if (h.id === 'rot') ctx.arc(h.x, h.y, HANDLE_SIZE / 2 + 1, 0, Math.PI * 2);
    else ctx.rect(h.x - HANDLE_SIZE / 2, h.y - HANDLE_SIZE / 2, HANDLE_SIZE, HANDLE_SIZE);
    ctx.fillStyle = 'white';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}

function drawPreview(ctx: CanvasRenderingContext2D, v: Viewport, d: DrawingPreview) {
  ctx.save();
  const pts = d.points.map((p) => toScreen(v, p));
  const color = d.color ?? '#333';
  ctx.strokeStyle = color;
  ctx.fillStyle = withAlpha(color, 0.35);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  switch (d.kind) {
    case 'stroke':
    case 'erase': {
      ctx.lineWidth = Math.max(1, (d.width ?? 1) * v.scale);
      ctx.strokeStyle = d.kind === 'erase' ? 'rgba(255,255,255,0.7)' : withAlpha(color, 0.75);
      ctx.beginPath();
      pts.forEach((s, i) => (i === 0 ? ctx.moveTo(s.x, s.y) : ctx.lineTo(s.x, s.y)));
      if (pts.length === 1) ctx.lineTo(pts[0].x + 0.01, pts[0].y);
      ctx.stroke();
      break;
    }
    case 'outline':
    case 'polygon': {
      ctx.lineWidth = 2;
      ctx.beginPath();
      pts.forEach((s, i) => (i === 0 ? ctx.moveTo(s.x, s.y) : ctx.lineTo(s.x, s.y)));
      if (d.cursor && d.kind === 'polygon') {
        const c = toScreen(v, d.cursor);
        ctx.lineTo(c.x, c.y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      for (const s of d.kind === 'polygon' ? pts : []) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = 'white';
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
    case 'path': {
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      pts.forEach((s, i) => (i === 0 ? ctx.moveTo(s.x, s.y) : ctx.lineTo(s.x, s.y)));
      if (d.cursor) {
        const c = toScreen(v, d.cursor);
        ctx.lineTo(c.x, c.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      for (const s of pts) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = 'white';
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
    case 'rect':
    case 'marquee': {
      if (pts.length < 2) break;
      const [a, b] = pts;
      ctx.lineWidth = d.kind === 'marquee' ? 1 : 2;
      if (d.kind === 'marquee') {
        ctx.strokeStyle = SEL;
        ctx.fillStyle = 'rgba(30,136,229,0.1)';
        ctx.setLineDash([4, 3]);
      }
      ctx.beginPath();
      ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'ellipse': {
      if (pts.length < 2) break;
      const [a, b] = pts;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'measure':
      break;
  }
  ctx.restore();
}

function drawMeasure(ctx: CanvasRenderingContext2D, v: Viewport, a: Vec2, b: Vec2) {
  const sa = toScreen(v, a);
  const sb = toScreen(v, b);
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  ctx.save();
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(sa.x, sa.y);
  ctx.lineTo(sb.x, sb.y);
  ctx.stroke();
  ctx.setLineDash([]);
  for (const s of [sa, sb]) {
    ctx.beginPath();
    ctx.arc(s.x, s.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = 'white';
    ctx.fill();
    ctx.stroke();
  }
  const label = `${d.toFixed(2)} m`;
  ctx.font = 'bold 13px system-ui';
  const w = ctx.measureText(label).width + 10;
  const mx = (sa.x + sb.x) / 2;
  const my = (sa.y + sb.y) / 2;
  ctx.fillStyle = 'rgba(17,17,17,0.85)';
  ctx.fillRect(mx - w / 2, my - 22, w, 18);
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  ctx.fillText(label, mx, my - 9);
  ctx.restore();
}

/** Values used by the inspector to show the selected entity's footprint. */
export function entityRadius(e: EntityInstance, project: EdenProject, registry: Registry = defaultRegistry): number {
  const vals = entityValues(e, project.templates, registry);
  const fp = vals.footprint;
  return typeof fp === 'number' ? fp : (registry.entityType(e.typeId)?.radius ?? 1) * e.scale;
}
