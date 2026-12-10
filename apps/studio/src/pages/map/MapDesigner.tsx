import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  acceptGhost,
  afterModify,
  applyTransform,
  buildManifest,
  createPath,
  defaultRegistry,
  deleteElements,
  describeImpact,
  duplicateElements,
  elementSymmetry,
  elementsInRect,
  ellipsePolygon,
  enableSystem,
  eraseArea,
  eraseSymmetry,
  fillAt,
  findReferences,
  getElement,
  hitTest,
  NavGrid,
  paintArea,
  paintSymmetry,
  placeEntity,
  rectPolygon,
  selectionBounds,
  simplifyRing,
  snapPoint,
  strokeToGeometry,
  unionGeometry,
  distance,
  type DrawTarget,
  type EdenProject,
  type ElementRef,
  type ElementTransform,
  type GameMap,
  type PolygonGeom,
  type SymmetryGhost,
  type Vec2,
  type Bounds,
  type ObjectKind,
} from '@eden/core';
import { assetUrl, update, useProject, useProjectState } from '../../lib/store';
import { loadImageUrl } from '../../lib/image';
import { navigate, projectHref } from '../../lib/router';
import { useConfirm } from '../../components/common';
import { fitView, handlePositions, HANDLE_SIZE, navImage, render, toMap, toScreen, zoomAt, type DrawingPreview, type Viewport } from './render';
import { Inspector } from './Inspector';
import { LayersPanel, MapPanel, SymmetryPanel, ToolPanel } from './panels';
import { ImportWizard } from './ImportWizard';
import { Preview3D } from '../three/Preview3D';

export type Tool = 'select' | 'pan' | 'brush' | 'pencil' | 'eraser' | 'fill' | 'rect' | 'ellipse' | 'polygon' | 'entity' | 'path' | 'eyedropper' | 'measure';

export const TOOLS: { id: Tool; icon: string; label: string; key: string; help: string }[] = [
  { id: 'select', icon: '⬚', label: 'Select, move, resize, rotate', key: 'V', help: 'Click to select, drag to move. Drag the corner handles to resize and the round handle to rotate. Shift adds to the selection.' },
  { id: 'pan', icon: '✋', label: 'Pan', key: 'H', help: 'Drag to move the view. Mouse wheel or pinch zooms.' },
  { id: 'brush', icon: '🖌', label: 'Brush', key: 'B', help: 'Paint the selected category with an adjustable brush width.' },
  { id: 'pencil', icon: '✏', label: 'Pencil (outline)', key: 'P', help: 'Draw the outline of an area freehand; it closes and fills automatically.' },
  { id: 'eraser', icon: '⌫', label: 'Eraser', key: 'E', help: 'Erase painted areas under the stroke.' },
  { id: 'fill', icon: '◧', label: 'Fill', key: 'G', help: 'Click an empty enclosed region to fill it, or an existing area to change its category.' },
  { id: 'rect', icon: '▭', label: 'Rectangle', key: 'R', help: 'Drag to draw a rectangle.' },
  { id: 'ellipse', icon: '◯', label: 'Ellipse', key: 'O', help: 'Drag to draw an ellipse.' },
  { id: 'polygon', icon: '⬠', label: 'Polygon', key: 'L', help: 'Click to add corners. Double-click, press Enter or click the first point to finish.' },
  { id: 'entity', icon: '⚑', label: 'Place entity', key: 'N', help: 'Click to place the chosen entity type or template.' },
  { id: 'path', icon: '〰', label: 'Path / lane', key: 'A', help: 'Click to add points. Double-click or press Enter to finish.' },
  { id: 'eyedropper', icon: '💧', label: 'Eyedropper', key: 'I', help: 'Click an area, zone or entity to draw or place more of the same.' },
  { id: 'measure', icon: '📏', label: 'Measure', key: 'M', help: 'Drag to measure a distance in meters.' },
];

export interface EntityChoice {
  typeId: string;
  templateId?: string;
  team?: string;
}

export interface PathOptions {
  kind: 'lane' | 'patrol' | 'custom';
  team?: string;
  loop: boolean;
}

export interface DesignerSettings {
  target: DrawTarget;
  brushWidth: number;
  paintOver: boolean;
  eraseCategoryOnly: boolean;
  eraseZones: boolean;
  entity: EntityChoice;
  path: PathOptions;
  showGrid: boolean;
  showRanges: boolean;
  activeLayerId?: string;
}

type Gesture =
  | { kind: 'pan'; start: Vec2; view: Viewport }
  | { kind: 'pinch'; dist: number; mid: Vec2; view: Viewport }
  | { kind: 'move'; start: Vec2; moved: boolean }
  | { kind: 'scale'; handle: 'nw' | 'ne' | 'sw' | 'se'; box: Bounds }
  | { kind: 'rotate'; center: Vec2; startAngle: number }
  | { kind: 'pathPoint'; pathId: string; index: number; moved: boolean }
  | { kind: 'marquee'; start: Vec2 }
  | { kind: 'stroke'; points: Vec2[] }
  | { kind: 'drag-shape'; start: Vec2 }
  | { kind: 'measure'; start: Vec2 };

const plain = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export function MapDesigner({ mapId }: { mapId?: string }) {
  const project = useProject()!;
  const map = project.maps.find((m) => m.id === mapId) ?? project.maps[0];
  const [importOpen, setImportOpen] = useState(false);
  if (!map) {
    return (
      <div className="page">
        <div className="card" data-testid="no-map">
          <h1>Map designer</h1>
          <p>This project has no map yet. Create an empty map to draw on, or import an existing color-coded map image.</p>
          <div className="row">
            <button className="btn primary" onClick={() => update('Create map', (d) => enableSystem(d as never, 'map-designer'))} data-testid="create-map">
              Create an empty map
            </button>
            <button
              className="btn"
              onClick={() => {
                update('Create map', (d) => enableSystem(d as never, 'map-designer'));
                setImportOpen(true);
              }}
              data-testid="create-map-import"
            >
              Import a map image
            </button>
          </div>
        </div>
      </div>
    );
  }
  return <Designer key={map.id} project={project} map={map} initialImport={importOpen} />;
}

function Designer({ project, map, initialImport }: { project: EdenProject; map: GameMap; initialImport: boolean }) {
  const version = useProjectState().version;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  // the first fit waits for the real canvas size (a phone screen is far smaller than the default)
  const [measured, setMeasured] = useState(false);
  const [view, setView] = useState<Viewport | null>(null);
  const [tool, setToolState] = useState<Tool>('select');
  const [selection, setSelection] = useState<ElementRef[]>([]);
  const [hover, setHover] = useState<ElementRef | undefined>();
  const [ghosts, setGhosts] = useState<SymmetryGhost[]>([]);
  const [placing, setPlacing] = useState<SymmetryGhost | null>(null);
  const [transform, setTransform] = useState<ElementTransform | undefined>();
  const [drawing, setDrawing] = useState<DrawingPreview | undefined>();
  const [measure, setMeasure] = useState<{ a: Vec2; b: Vec2 } | null>(null);
  const [mode, setMode] = useState<'blueprint' | 'functional' | '3d'>('blueprint');
  const [tab, setTab] = useState<'tool' | 'inspect' | 'layers' | 'symmetry' | 'map'>('tool');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(initialImport);
  const [refImage, setRefImage] = useState<HTMLImageElement | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmNode, confirm] = useConfirm();
  const [settings, setSettings] = useState<DesignerSettings>(() => ({
    target: { kind: 'category', categoryId: project.categories.find((c) => c.id === 'cat_walkable')?.id ?? project.categories[0]?.id ?? '' },
    brushWidth: 4,
    paintOver: true,
    eraseCategoryOnly: false,
    eraseZones: false,
    entity: { typeId: 'player-spawn', team: project.teams[0]?.id },
    path: { kind: 'lane', team: project.teams[0]?.id, loop: false },
    showGrid: true,
    showRanges: true,
  }));
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, Vec2>());
  const polyPoints = useRef<Vec2[]>([]);
  const lastClick = useRef<{ t: number; p: Vec2 }>({ t: 0, p: { x: 0, y: 0 } });

  const setTool = useCallback((t: Tool) => {
    setToolState(t);
    polyPoints.current = [];
    setDrawing(undefined);
    if (t !== 'select') setTab('tool');
  }, []);

  // keep the selection valid after undo/redo/deletes
  useEffect(() => {
    setSelection((sel) => {
      const next = sel.filter((r) => getElement(map, r));
      return next.length === sel.length ? sel : next;
    });
    setGhosts((gs) => gs.filter((g) => g.kind === 'paint' || g.kind === 'erase' || getElement(map, { kind: g.kind === 'resync' ? g.sourceKind : g.element.kind, id: g.sourceId })));
  }, [map]);

  // canvas sizing
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize({ w: Math.max(50, Math.round(r.width)), h: Math.max(50, Math.round(r.height)) });
      if (r.width > 50 && r.height > 50) setMeasured(true);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode]);

  useEffect(() => {
    if (!view && measured) setView(fitView(map, size.w, size.h));
  }, [size, view, map, measured]);

  // exposed for automated end-to-end tests (map coordinates -> screen)
  useEffect(() => {
    (window as unknown as { __edenView?: Viewport | null }).__edenView = view;
  }, [view]);

  // reference image
  useEffect(() => {
    let cancelled = false;
    const id = map.reference?.assetId;
    if (!id) {
      setRefImage(null);
      return;
    }
    assetUrl(id)
      .then((url) => (url ? loadImageUrl(url) : null))
      .then((img) => !cancelled && setRefImage(img))
      .catch(() => !cancelled && setRefImage(null));
    return () => {
      cancelled = true;
    };
  }, [map.reference?.assetId]);

  // functional view data
  const functional = useMemo(() => {
    if (mode !== 'functional') return undefined;
    try {
      const manifest = buildManifest(project, map.id);
      const nav = NavGrid.fromManifest(manifest);
      return { manifest, navImage: navImage(nav), walkableCells: nav.walkableCount(), cell: nav.cell };
    } catch (e) {
      console.error(e);
      return undefined;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, version, map.id]);

  const selBox = useMemo(() => (selection.length ? selectionBounds(map, selection) : undefined), [map, selection]);
  const canTransform = tool === 'select' && selection.length > 0 && selection.every((r) => !(r.kind === 'path' && selection.length === 1));

  // draw
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !view || mode === '3d') return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== size.w * dpr || canvas.height !== size.h * dpr) {
      canvas.width = size.w * dpr;
      canvas.height = size.h * dpr;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render(ctx, {
      project,
      map,
      view,
      width: size.w,
      height: size.h,
      selection,
      hover,
      transform,
      ghosts,
      activeGhostId: ghosts[0]?.id,
      drawing,
      reference: refImage,
      showGrid: settings.showGrid,
      showRanges: settings.showRanges,
      mode: mode === 'functional' ? 'functional' : 'blueprint',
      functional: functional ? { manifest: functional.manifest, navImage: functional.navImage } : undefined,
      measure,
      handles: canTransform,
      selectionBox: selBox,
    });
  }, [project, map, view, size, selection, hover, transform, ghosts, drawing, refImage, settings.showGrid, settings.showRanges, mode, functional, measure, canTransform, selBox]);

  // ------------------------------------------------------------------ commits

  const commit = useCallback(
    (label: string, fn: (p: EdenProject, m: GameMap, newGhosts: SymmetryGhost[]) => ElementRef[] | void): ElementRef[] => {
      const newGhosts: SymmetryGhost[] = [];
      let out: ElementRef[] = [];
      update(label, (d) => {
        const p = d as unknown as EdenProject;
        const m = p.maps.find((x) => x.id === map.id)!;
        out = fn(p, m, newGhosts) ?? [];
      });
      if (newGhosts.length) setGhosts((g) => [...newGhosts, ...g]);
      return out;
    },
    [map.id],
  );

  /** Apply symmetry for a newly created element: automatic creates the counterpart, guided shows a ghost. */
  const symmetryForCreated = (p: EdenProject, m: GameMap, ref: ElementRef | undefined, ghostsOut: SymmetryGhost[]) => {
    if (!ref) return;
    const s = elementSymmetry(m, ref);
    if (!s.ghost) return;
    if (s.mode === 'automatic') acceptGhost(p, m, s.ghost, { paintOver: settings.paintOver });
    else ghostsOut.push(plain(s.ghost));
  };

  const symmetryForModified = (m: GameMap, refs: ElementRef[], ghostsOut: SymmetryGhost[]) => {
    const r = afterModify(m, refs);
    ghostsOut.push(...r.ghosts.map(plain));
  };

  const doPaint = (label: string, geometry: PolygonGeom[], opts: { merge: boolean }) => {
    const target = settings.target;
    commit(label, (p, m, g) => {
      const r = paintArea(p, m, geometry, target, { merge: opts.merge, paintOver: settings.paintOver, layerId: settings.activeLayerId });
      if (r.created && !opts.merge) {
        symmetryForCreated(p, m, r.created, g);
      } else {
        const s = paintSymmetry(p, m, geometry, target);
        if (s.ghost && s.mode === 'automatic') acceptGhost(p, m, s.ghost, { paintOver: settings.paintOver });
        else if (s.ghost) g.push(plain(s.ghost));
      }
      return r.created ? [r.created] : [];
    });
  };

  const doErase = (geometry: PolygonGeom[]) => {
    const opts = {
      categoryId: settings.eraseCategoryOnly && settings.target.kind === 'category' ? settings.target.categoryId : undefined,
      includeZones: settings.eraseZones,
    };
    commit('Erase', (_p, m, g) => {
      eraseArea(m, geometry, opts);
      const s = eraseSymmetry(m, geometry, opts);
      if (s.ghost && s.mode === 'automatic') eraseArea(m, (s.ghost as { geometry: PolygonGeom[] }).geometry, opts);
      else if (s.ghost) g.push(plain(s.ghost));
    });
  };

  const removeSelection = useCallback(() => {
    if (!selection.length) return;
    const refs: string[] = [];
    for (const s of selection) {
      if (s.kind === 'shape') continue;
      const kind = s.kind as ObjectKind;
      const found = findReferences(project, kind, s.id);
      if (found.length) refs.push(describeImpact(found));
    }
    const go = () => {
      commit(`Delete ${selection.length} element(s)`, (_p, m) => void deleteElements(m, selection));
      setSelection([]);
    };
    if (refs.length) {
      confirm({
        title: 'Delete selected elements?',
        message: 'Other parts of the project refer to what you are deleting. Those references will point to nothing until you fix them (you can undo this).',
        impact: refs,
        confirmLabel: 'Delete',
        danger: true,
        onConfirm: go,
      });
    } else go();
  }, [selection, project, commit, confirm]);

  const acceptActiveGhost = (g: SymmetryGhost, at?: Vec2) => {
    let created: ElementRef[] = [];
    commit(at ? 'Place counterpart' : 'Accept symmetric counterpart', (p, m) => {
      const r = acceptGhost(p, m, g, { at, paintOver: settings.paintOver });
      created = r ? [r] : [];
    });
    setGhosts((gs) => gs.filter((x) => x.id !== g.id));
    setPlacing(null);
    if (created.length) setSelection(created);
  };

  const acceptAllGhosts = () => {
    const all = ghosts;
    commit(`Accept ${all.length} symmetric counterpart(s)`, (p, m) => {
      for (const g of [...all].reverse()) acceptGhost(p, m, g, { paintOver: settings.paintOver });
    });
    setGhosts([]);
  };

  // ------------------------------------------------------------------ pointer handling

  const screenPoint = (e: { clientX: number; clientY: number }): Vec2 => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const mapPoint = (e: { clientX: number; clientY: number }) => toMap(view!, screenPoint(e));
  const snapped = (p: Vec2) => (map.snapToGrid ? snapPoint(p, map.gridSize) : p);
  const tolerance = () => 8 / (view?.scale ?? 1);

  const finishPolygon = () => {
    const pts = polyPoints.current;
    polyPoints.current = [];
    setDrawing(undefined);
    if (tool === 'polygon' && pts.length >= 3) {
      const geom = unionGeometry([{ outer: pts, holes: [] }]);
      const created = commit('Draw polygon', (p, m, g) => {
        const r = paintArea(p, m, geom, settings.target, { merge: false, paintOver: settings.paintOver, layerId: settings.activeLayerId });
        symmetryForCreated(p, m, r.created, g);
        return r.created ? [r.created] : [];
      });
      if (created.length) setSelection(created);
    } else if (tool === 'path' && pts.length >= 2) {
      const created = commit('Draw path', (p, m, g) => {
        const path = createPath(m, pts, { kind: settings.path.kind, team: settings.path.team, loop: settings.path.loop, layerId: settings.activeLayerId });
        symmetryForCreated(p, m, { kind: 'path', id: path.id }, g);
        return [{ kind: 'path', id: path.id }];
      });
      setSelection(created);
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!view) return;
    const canvas = canvasRef.current!;
    canvas.setPointerCapture(e.pointerId);
    const sp = screenPoint(e);
    pointers.current.set(e.pointerId, sp);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { kind: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view };
      setDrawing(undefined);
      setTransform(undefined);
      return;
    }
    if (pointers.current.size > 2) return;
    const p = toMap(view, sp);
    if (e.button === 1 || e.button === 2 || tool === 'pan') {
      gesture.current = { kind: 'pan', start: sp, view };
      return;
    }
    if (placing) {
      acceptActiveGhost(placing, snapped(p));
      return;
    }
    const now = performance.now();
    const dbl = now - lastClick.current.t < 350 && distance(sp, lastClick.current.p) < 8;
    lastClick.current = { t: now, p: sp };

    switch (tool) {
      case 'select': {
        if (canTransform && selBox) {
          // on tiny selections (e.g. one entity at low zoom) the corner handles would cover the
          // element itself, so only the rotate handle is offered there
          const tiny = (selBox.maxX - selBox.minX) * view.scale < HANDLE_SIZE * 3 || (selBox.maxY - selBox.minY) * view.scale < HANDLE_SIZE * 3;
          for (const h of handlePositions(view, selBox)) {
            if (tiny && h.id !== 'rot') continue;
            if (Math.abs(h.x - sp.x) <= HANDLE_SIZE && Math.abs(h.y - sp.y) <= HANDLE_SIZE) {
              if (h.id === 'rot') {
                const c = { x: (selBox.minX + selBox.maxX) / 2, y: (selBox.minY + selBox.maxY) / 2 };
                gesture.current = { kind: 'rotate', center: c, startAngle: Math.atan2(p.y - c.y, p.x - c.x) };
              } else gesture.current = { kind: 'scale', handle: h.id, box: selBox };
              return;
            }
          }
        }
        // path point editing
        if (selection.length === 1 && selection[0].kind === 'path') {
          const path = map.paths.find((x) => x.id === selection[0].id);
          if (path) {
            const idx = path.points.findIndex((pt) => distance(toScreen(view, pt), sp) <= 9);
            if (idx >= 0) {
              gesture.current = { kind: 'pathPoint', pathId: path.id, index: idx, moved: false };
              return;
            }
            if (dbl) {
              // insert a point on the clicked segment
              const segs = path.loop ? path.points.length : path.points.length - 1;
              for (let i = 0; i < segs; i++) {
                const a = path.points[i];
                const b = path.points[(i + 1) % path.points.length];
                const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1)));
                const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
                if (distance(q, p) <= tolerance()) {
                  commit('Add path point', (_p, m, g) => {
                    const mp = m.paths.find((x) => x.id === path.id)!;
                    mp.points.splice(i + 1, 0, snapped(p));
                    symmetryForModified(m, [{ kind: 'path', id: path.id }], g);
                  });
                  return;
                }
              }
            }
          }
        }
        const hit = hitTest(map, p, tolerance());
        if (hit) {
          if (e.shiftKey) {
            setSelection((s) => (s.some((x) => x.id === hit.id) ? s.filter((x) => x.id !== hit.id) : [...s, hit]));
          } else if (!selection.some((x) => x.id === hit.id)) {
            setSelection([hit]);
          }
          setTab('inspect');
          gesture.current = { kind: 'move', start: p, moved: false };
        } else {
          if (!e.shiftKey) setSelection([]);
          gesture.current = e.pointerType === 'touch' ? { kind: 'pan', start: sp, view } : { kind: 'marquee', start: p };
        }
        return;
      }
      case 'brush':
      case 'eraser':
      case 'pencil':
        gesture.current = { kind: 'stroke', points: [p] };
        setDrawing({
          kind: tool === 'eraser' ? 'erase' : tool === 'pencil' ? 'outline' : 'stroke',
          points: [p],
          width: settings.brushWidth,
          color: targetColor(project, settings.target),
        });
        return;
      case 'rect':
      case 'ellipse':
        gesture.current = { kind: 'drag-shape', start: snapped(p) };
        setDrawing({ kind: tool, points: [snapped(p), snapped(p)], color: targetColor(project, settings.target) });
        return;
      case 'measure':
        gesture.current = { kind: 'measure', start: snapped(p) };
        setMeasure({ a: snapped(p), b: snapped(p) });
        return;
      case 'polygon':
      case 'path': {
        const pts = polyPoints.current;
        const q = snapped(p);
        if (dbl && pts.length >= (tool === 'polygon' ? 3 : 2)) {
          finishPolygon();
          return;
        }
        if (tool === 'polygon' && pts.length >= 3 && distance(toScreen(view, pts[0]), sp) < 10) {
          finishPolygon();
          return;
        }
        if (pts.length && distance(pts[pts.length - 1], q) < 1e-6) return;
        polyPoints.current = [...pts, q];
        setDrawing({ kind: tool, points: polyPoints.current, cursor: q, color: tool === 'path' ? '#2b2b2b' : targetColor(project, settings.target) });
        return;
      }
      case 'fill': {
        const created = commit('Fill', (pp, m, g) => {
          const r = fillAt(pp, m, p, settings.target, { layerId: settings.activeLayerId });
          if (r.created) symmetryForCreated(pp, m, r.created, g);
          if (r.recategorized) symmetryForModified(m, [r.recategorized], g);
          return r.created ? [r.created] : [];
        });
        if (created.length === 0 && !hitTest(map, p, 0)) setMessage('Nothing to fill here: the point is outside the map.');
        return;
      }
      case 'entity': {
        const q = snapped(p);
        const created = commit(`Place ${defaultRegistry.entityType(settings.entity.typeId)?.label ?? 'entity'}`, (pp, m, g) => {
          const ent = placeEntity(pp, m, settings.entity.typeId, q, { templateId: settings.entity.templateId, team: settings.entity.team, layerId: settings.activeLayerId });
          symmetryForCreated(pp, m, { kind: 'entity', id: ent.id }, g);
          return [{ kind: 'entity', id: ent.id }];
        });
        setSelection(created);
        return;
      }
      case 'eyedropper': {
        const hit = hitTest(map, p, tolerance());
        if (!hit) return;
        const el = getElement(map, hit)!;
        if (hit.kind === 'shape') {
          setSettings((s) => ({ ...s, target: { kind: 'category', categoryId: (el as { categoryId: string }).categoryId } }));
          setTool('brush');
        } else if (hit.kind === 'zone') {
          const z = el as GameMap['zones'][number];
          const cat = typeof z.properties.categoryId === 'string' ? z.properties.categoryId : undefined;
          setSettings((s) => ({ ...s, target: cat ? { kind: 'category', categoryId: cat } : { kind: 'zone', zoneType: z.zoneType } }));
          setTool('rect');
        } else if (hit.kind === 'entity') {
          const en = el as GameMap['entities'][number];
          setSettings((s) => ({ ...s, entity: { typeId: en.typeId, templateId: en.templateId, team: en.team } }));
          setTool('entity');
        } else {
          const pa = el as GameMap['paths'][number];
          setSettings((s) => ({ ...s, path: { kind: pa.kind, team: pa.team, loop: pa.loop } }));
          setTool('path');
        }
        return;
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!view) return;
    const sp = screenPoint(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, sp);
    const g = gesture.current;
    const p = toMap(view, sp);
    if (!g) {
      if (tool === 'select' || tool === 'eyedropper') {
        const h = hitTest(map, p, tolerance());
        if (h?.id !== hover?.id) setHover(h);
      }
      if ((tool === 'polygon' || tool === 'path') && polyPoints.current.length) {
        setDrawing((d) => (d ? { ...d, cursor: snapped(p) } : d));
      }
      return;
    }
    switch (g.kind) {
      case 'pinch': {
        if (pointers.current.size < 2) return;
        const [a, b] = [...pointers.current.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        let v2 = zoomAt(g.view, g.mid, dist / Math.max(1, g.dist));
        v2 = { ...v2, ox: v2.ox + mid.x - g.mid.x, oy: v2.oy + mid.y - g.mid.y };
        setView(v2);
        return;
      }
      case 'pan':
        setView({ ...g.view, ox: g.view.ox + sp.x - g.start.x, oy: g.view.oy + sp.y - g.start.y });
        return;
      case 'move': {
        let dx = p.x - g.start.x;
        let dy = p.y - g.start.y;
        if (map.snapToGrid) {
          dx = Math.round(dx / map.gridSize) * map.gridSize;
          dy = Math.round(dy / map.gridSize) * map.gridSize;
        }
        if (!g.moved && Math.hypot(dx, dy) * view.scale < 3) return;
        g.moved = true;
        setTransform({ kind: 'translate', dx, dy });
        return;
      }
      case 'scale': {
        const b = g.box;
        const anchor = { x: g.handle.includes('w') ? b.maxX : b.minX, y: g.handle.includes('n') ? b.maxY : b.minY };
        const corner = { x: g.handle.includes('w') ? b.minX : b.maxX, y: g.handle.includes('n') ? b.minY : b.maxY };
        const q = snapped(p);
        let sx = (q.x - anchor.x) / (corner.x - anchor.x || 1);
        let sy = (q.y - anchor.y) / (corner.y - anchor.y || 1);
        if (e.shiftKey || selection.every((r) => r.kind === 'entity')) {
          const s = Math.max(Math.abs(sx), Math.abs(sy));
          sx = Math.sign(sx || 1) * s;
          sy = Math.sign(sy || 1) * s;
        }
        if (Math.abs(sx) < 0.02) sx = 0.02 * Math.sign(sx || 1);
        if (Math.abs(sy) < 0.02) sy = 0.02 * Math.sign(sy || 1);
        setTransform({ kind: 'scale', anchor, sx, sy });
        return;
      }
      case 'rotate': {
        let deg = ((Math.atan2(p.y - g.center.y, p.x - g.center.x) - g.startAngle) * 180) / Math.PI;
        if (e.shiftKey) deg = Math.round(deg / 15) * 15;
        setTransform({ kind: 'rotate', center: g.center, degrees: Math.round(deg * 10) / 10 });
        return;
      }
      case 'pathPoint': {
        g.moved = true;
        const q = snapped(p);
        setTransform(undefined);
        setDrawing({ kind: 'path', points: map.paths.find((x) => x.id === g.pathId)!.points.map((pt, i) => (i === g.index ? q : pt)), color: '#1e88e5' });
        return;
      }
      case 'marquee':
        setDrawing({ kind: 'marquee', points: [g.start, p] });
        return;
      case 'stroke': {
        const last = g.points[g.points.length - 1];
        const minStep = tool === 'pencil' ? 2 / view.scale : Math.max(settings.brushWidth / 5, 1.5 / view.scale);
        if (distance(last, p) >= minStep) {
          g.points.push(p);
          setDrawing((d) => (d ? { ...d, points: [...g.points] } : d));
        }
        return;
      }
      case 'drag-shape':
        setDrawing((d) => (d ? { ...d, points: [g.start, snapped(p)] } : d));
        return;
      case 'measure':
        setMeasure({ a: g.start, b: snapped(p) });
        return;
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g || !view) return;
    if (g.kind === 'pinch') {
      if (pointers.current.size === 0) gesture.current = null;
      return;
    }
    gesture.current = null;
    const p = mapPoint(e);
    switch (g.kind) {
      case 'move':
      case 'scale':
      case 'rotate': {
        const t = transform;
        setTransform(undefined);
        if (!t || (g.kind === 'move' && !g.moved)) return;
        const sel = selection;
        commit(g.kind === 'move' ? 'Move' : g.kind === 'scale' ? 'Resize' : 'Rotate', (_pp, m, gh) => {
          const done = applyTransform(m, sel, t);
          symmetryForModified(m, done, gh);
          if (done.length < sel.length) setMessage('Some elements are on locked layers and were not changed.');
        });
        return;
      }
      case 'pathPoint': {
        setDrawing(undefined);
        if (!g.moved) return;
        const q = snapped(p);
        commit('Move path point', (_pp, m, gh) => {
          const mp = m.paths.find((x) => x.id === g.pathId)!;
          mp.points[g.index] = q;
          symmetryForModified(m, [{ kind: 'path', id: mp.id }], gh);
        });
        return;
      }
      case 'marquee': {
        setDrawing(undefined);
        const rect = { minX: Math.min(g.start.x, p.x), minY: Math.min(g.start.y, p.y), maxX: Math.max(g.start.x, p.x), maxY: Math.max(g.start.y, p.y) };
        if ((rect.maxX - rect.minX) * view.scale < 4) return;
        const found = elementsInRect(map, rect);
        setSelection((s) => (e.shiftKey ? [...s, ...found.filter((f) => !s.some((x) => x.id === f.id))] : found));
        if (found.length) setTab('inspect');
        return;
      }
      case 'stroke': {
        setDrawing(undefined);
        const pts = g.points;
        if (tool === 'pencil') {
          if (pts.length < 3) return;
          const ring = simplifyRing(pts, 1 / view.scale);
          if (ring.length < 3) return;
          const geom = unionGeometry([{ outer: ring, holes: [] }]);
          const created = commit('Draw outline', (pp, m, gh) => {
            const r = paintArea(pp, m, geom, settings.target, { merge: false, paintOver: settings.paintOver, layerId: settings.activeLayerId });
            symmetryForCreated(pp, m, r.created, gh);
            return r.created ? [r.created] : [];
          });
          if (created.length) setSelection(created);
          return;
        }
        const geom = strokeToGeometry(pts, settings.brushWidth);
        if (tool === 'eraser') doErase(geom);
        else doPaint(`Paint ${targetName(project, settings.target)}`, geom, { merge: true });
        return;
      }
      case 'drag-shape': {
        setDrawing(undefined);
        const a = g.start;
        const b = snapped(p);
        const w = Math.abs(b.x - a.x);
        const h = Math.abs(b.y - a.y);
        if (w < 0.05 || h < 0.05) return;
        const geom =
          tool === 'ellipse' ? [ellipsePolygon((a.x + b.x) / 2, (a.y + b.y) / 2, w / 2, h / 2, 48)] : [rectPolygon(Math.min(a.x, b.x), Math.min(a.y, b.y), w, h)];
        const created = commit(tool === 'ellipse' ? 'Draw ellipse' : 'Draw rectangle', (pp, m, gh) => {
          const r = paintArea(pp, m, geom, settings.target, { merge: false, paintOver: settings.paintOver, layerId: settings.activeLayerId });
          symmetryForCreated(pp, m, r.created, gh);
          return r.created ? [r.created] : [];
        });
        if (created.length) setSelection(created);
        return;
      }
      case 'measure':
        return;
      case 'pan':
        return;
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    if (!view) return;
    const sp = screenPoint(e);
    setView(zoomAt(view, sp, Math.exp(-e.deltaY * 0.0015)));
  };

  // keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === 'd' && selection.length) {
          e.preventDefault();
          const off = map.gridSize || 1;
          const created = commit('Duplicate', (_p, m) => duplicateElements(m, selection, { x: off, y: off }));
          setSelection(created);
        }
        if (e.key.toLowerCase() === 'a' && tool === 'select') {
          e.preventDefault();
          setSelection(elementsInRect(map, { minX: -1e9, minY: -1e9, maxX: 1e9, maxY: 1e9 }));
        }
        return;
      }
      if (e.key === 'Escape') {
        if (placing) setPlacing(null);
        else if (polyPoints.current.length) {
          polyPoints.current = [];
          setDrawing(undefined);
        } else if (measure) setMeasure(null);
        else setSelection([]);
        return;
      }
      if (e.key === 'Enter') {
        finishPolygon();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if ((tool === 'polygon' || tool === 'path') && polyPoints.current.length) {
          polyPoints.current = polyPoints.current.slice(0, -1);
          setDrawing((d) => (d ? { ...d, points: polyPoints.current } : d));
        } else removeSelection();
        e.preventDefault();
        return;
      }
      if (e.key.startsWith('Arrow') && selection.length) {
        const step = (map.gridSize || 1) * (e.shiftKey ? 5 : 1);
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        e.preventDefault();
        commit('~Nudge', (_p, m, gh) => symmetryForModified(m, applyTransform(m, selection, { kind: 'translate', dx, dy }), gh));
        return;
      }
      const tl = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (tl) setTool(tl.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const activeGhost = ghosts[0];
  const zoomPct = view ? Math.round(view.scale * 10) / 10 : 0;

  return (
    <div className="designer" data-testid="map-designer">
      {confirmNode}
      <div className="toolbar" role="toolbar" aria-label="Map tools">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={`tool ${tool === t.id ? 'active' : ''}`}
            title={`${t.label} (${t.key})\n${t.help}`}
            aria-label={t.label}
            onClick={() => setTool(t.id)}
            data-testid={`tool-${t.id}`}
          >
            {t.icon}
            <span className="key">{t.key}</span>
          </button>
        ))}
      </div>
      {mode === '3d' ? (
        <div className="canvas-wrap" ref={wrapRef}>
          <Preview3D project={project} mapId={map.id} />
          <div className="canvas-hud">
            <ViewModes mode={mode} setMode={setMode} />
          </div>
        </div>
      ) : (
        <div className="canvas-wrap" ref={wrapRef}>
          <canvas
            ref={canvasRef}
            data-testid="map-canvas"
            style={{ cursor: tool === 'pan' ? 'grab' : tool === 'select' ? (hover ? 'pointer' : 'default') : 'crosshair' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onWheel={onWheel}
            onContextMenu={(e) => e.preventDefault()}
          />
          <div className="canvas-hud">
            <ViewModes mode={mode} setMode={setMode} />
            <div className="floating row" style={{ gap: 4 }}>
              <button className="btn small" onClick={() => view && setView(zoomAt(view, { x: size.w / 2, y: size.h / 2 }, 1.25))} aria-label="Zoom in">
                +
              </button>
              <button className="btn small" onClick={() => view && setView(zoomAt(view, { x: size.w / 2, y: size.h / 2 }, 0.8))} aria-label="Zoom out">
                −
              </button>
              <button className="btn small" onClick={() => setView(fitView(map, size.w, size.h))} data-testid="zoom-fit">
                Fit
              </button>
              <span className="small muted" title="Pixels per meter">
                {zoomPct} px/m
              </span>
            </div>
            <button className="btn small floating" onClick={() => setImportOpen(true)} data-testid="open-import">
              ⇪ Import map image
            </button>
          </div>
          <div className="canvas-bottom">
            {placing ? (
              <div className="floating ghost-bar row" data-testid="placing-bar">
                <span>Click where the counterpart should go. The exact suggestion stays visible as a guide.</span>
                <button className="btn small" onClick={() => setPlacing(null)}>
                  Cancel
                </button>
              </div>
            ) : activeGhost ? (
              <div className="floating ghost-bar row" data-testid="ghost-bar">
                <span>
                  <strong>Symmetry suggestion</strong>
                  {ghosts.length > 1 ? ` (1 of ${ghosts.length})` : ''}: {activeGhost.label}
                </span>
                <button className="btn small primary" onClick={() => acceptActiveGhost(activeGhost)} data-testid="ghost-accept">
                  Accept
                </button>
                {activeGhost.kind !== 'erase' && activeGhost.kind !== 'resync' && (
                  <button className="btn small" onClick={() => setPlacing(activeGhost)} data-testid="ghost-elsewhere">
                    Place elsewhere
                  </button>
                )}
                <button className="btn small" onClick={() => setGhosts((g) => g.slice(1))} data-testid="ghost-dismiss">
                  Dismiss
                </button>
                {ghosts.length > 1 && (
                  <>
                    <button className="btn small" onClick={acceptAllGhosts}>
                      Accept all
                    </button>
                    <button className="btn small" onClick={() => setGhosts([])}>
                      Dismiss all
                    </button>
                  </>
                )}
              </div>
            ) : null}
            {(tool === 'polygon' || tool === 'path') && drawing && (
              <div className="floating row">
                <span className="small">{polyPoints.current.length} point(s)</span>
                <button className="btn small primary" onClick={finishPolygon} data-testid="finish-shape">
                  Finish
                </button>
                <button
                  className="btn small"
                  onClick={() => {
                    polyPoints.current = [];
                    setDrawing(undefined);
                  }}
                >
                  Cancel
                </button>
              </div>
            )}
            {measure && (
              <div className="floating" data-testid="measure-result">
                Distance: <strong>{distance(measure.a, measure.b).toFixed(2)} m</strong>{' '}
                <button className="btn small ghost" onClick={() => setMeasure(null)}>
                  ✕
                </button>
              </div>
            )}
            {message && (
              <div className="floating" onClick={() => setMessage(null)}>
                {message} ✕
              </div>
            )}
            {mode === 'functional' && functional && (
              <div className="floating small" data-testid="functional-summary">
                Functional view: green = walkable for a {functional.manifest.agentRadius} m wide character ({((functional.walkableCells * functional.cell * functional.cell) | 0).toLocaleString()} m²),
                red = blocked. Dashed circles show ranges and blocking footprints.
                {functional.manifest.warnings.length > 0 && <div style={{ color: 'var(--warn)' }}>{functional.manifest.warnings.length} warning(s): see Issues.</div>}
              </div>
            )}
          </div>
        </div>
      )}
      <aside className={`sidepanel${sheetOpen ? ' open' : ''}`} data-testid="designer-panel">
        <button className="sheet-toggle" onClick={() => setSheetOpen((o) => !o)} data-testid="sheet-toggle">
          {sheetOpen ? 'Hide panel' : `${{ tool: 'Tool options', inspect: 'Inspector', layers: 'Layers', symmetry: 'Symmetry', map: 'Map settings' }[tab]} ▲`}
        </button>
        <div className="tabs">
          {(
            [
              ['tool', 'Tool'],
              ['inspect', `Inspect${selection.length ? ` (${selection.length})` : ''}`],
              ['layers', 'Layers'],
              ['symmetry', 'Symmetry'],
              ['map', 'Map'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)} data-testid={`panel-tab-${id}`}>
              {label}
            </button>
          ))}
        </div>
        <div className="content">
          {tab === 'tool' && <ToolPanel project={project} map={map} tool={tool} settings={settings} setSettings={setSettings} setTool={setTool} />}
          {tab === 'inspect' && (
            <Inspector
              project={project}
              map={map}
              selection={selection}
              setSelection={setSelection}
              commit={commit}
              onDelete={removeSelection}
              modify={(label, refs, fn) =>
                commit(label, (p, m, gh) => {
                  fn(p, m);
                  symmetryForModified(m, refs, gh);
                })
              }
            />
          )}
          {tab === 'layers' && <LayersPanel project={project} map={map} commit={commit} settings={settings} setSettings={setSettings} />}
          {tab === 'symmetry' && <SymmetryPanel project={project} map={map} commit={commit} select={(r) => (setSelection([r]), setTab('inspect'))} />}
          {tab === 'map' && (
            <MapPanel
              project={project}
              map={map}
              commit={commit}
              onImport={() => setImportOpen(true)}
              onSwitchMap={(id) => navigate(projectHref(project.id, 'map', id))}
            />
          )}
        </div>
      </aside>
      {importOpen && (
        <ImportWizard
          project={project}
          map={map}
          onClose={() => setImportOpen(false)}
          onDone={() => {
            setImportOpen(false);
            setView(fitView(map, size.w, size.h));
            setSelection([]);
          }}
        />
      )}
    </div>
  );
}

function ViewModes({ mode, setMode }: { mode: string; setMode: (m: 'blueprint' | 'functional' | '3d') => void }) {
  return (
    <div className="floating row" style={{ gap: 4 }} role="group" aria-label="View mode">
      {(
        [
          ['blueprint', 'Blueprint', 'Color-coded design data (editable).'],
          ['functional', 'Functional', 'What the game will use: walkable area, collisions, ranges.'],
          ['3d', '3D preview', 'Placeholder 3D view in the browser using your visual profile. The Unity scene is generated from the same data.'],
        ] as const
      ).map(([id, label, title]) => (
        <button key={id} className={`btn small ${mode === id ? 'active' : ''}`} title={title} onClick={() => setMode(id)} data-testid={`view-${id}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function targetColor(project: EdenProject, t: DrawTarget): string {
  if (t.kind === 'category') return project.categories.find((c) => c.id === t.categoryId)?.color ?? '#888';
  return defaultRegistry.zoneType(t.zoneType)?.color ?? '#888';
}

export function targetName(project: EdenProject, t: DrawTarget): string {
  if (t.kind === 'category') return project.categories.find((c) => c.id === t.categoryId)?.name ?? 'area';
  return defaultRegistry.zoneType(t.zoneType)?.label ?? 'zone';
}
