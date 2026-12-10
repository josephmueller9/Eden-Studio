import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import {
  createProject,
  createMap,
  enableSystem,
  rectPolygon,
  type EdenProject,
  type EntityInstance,
  type GameMap,
  type RasterImage,
} from '../src/index.js';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export function loadPng(rel: string): RasterImage {
  const png = PNG.sync.read(readFileSync(join(ROOT, rel)));
  return { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) };
}

/** Synthetic raster from a painter callback returning RGB per pixel. */
export function raster(w: number, h: number, paint: (x: number, y: number) => [number, number, number]): RasterImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = paint(x, y);
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  return { width: w, height: h, data };
}

export function layer(map: GameMap, kind: string): string {
  return map.layers.find((l) => l.kind === kind)!.id;
}

/** A small arena: 40 x 40 m walkable floor with a wall in the middle. */
export function arenaProject(): { project: EdenProject; map: GameMap } {
  const project = createProject('Arena');
  enableSystem(project, 'map-designer');
  enableSystem(project, 'teams');
  enableSystem(project, 'progression');
  const map = project.maps[0];
  map.width = 40;
  map.height = 40;
  map.shapes.push({ id: 'shp_floor', layerId: layer(map, 'terrain'), categoryId: 'cat_walkable', geometry: [rectPolygon(0, 0, 40, 40)], source: 'drawn' });
  map.shapes.push({ id: 'shp_wall', layerId: layer(map, 'terrain'), categoryId: 'cat_wall', geometry: [rectPolygon(18, 5, 4, 30)], source: 'drawn' });
  return { project, map };
}

export function entity(map: GameMap, typeId: string, x: number, y: number, extra: Partial<EntityInstance> = {}): EntityInstance {
  const e: EntityInstance = {
    id: `ent_${typeId}_${map.entities.length}`,
    typeId,
    layerId: layer(map, 'entities'),
    position: { x, y },
    rotation: 0,
    scale: 1,
    overrides: {},
    source: 'placed',
    ...extra,
  };
  map.entities.push(e);
  return e;
}

export { createMap };
