import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildManifest, importPortable, Simulation, validateProject } from '../src/index.js';
import { ROOT } from './helpers.js';

/**
 * examples/projects/moba-example.eden.json (made by tools/generate-example-project.mjs from the
 * representative test map) must stay importable, valid and playable.
 */
describe('example project', () => {
  const { project, assets } = importPortable(readFileSync(join(ROOT, 'examples/projects/moba-example.eden.json'), 'utf8'));
  const map = project.maps[0];

  it('imports with its source image and validates without errors', () => {
    expect(project.name).toBe('MOBA example');
    expect(map.reference?.assetId && assets.get(map.reference.assetId)?.bytes.length).toBeGreaterThan(1000);
    expect(validateProject(project).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('builds a manifest with no warnings', () => {
    const m = buildManifest(project, map.id);
    expect(m.warnings).toEqual([]);
    expect(m.entities.filter((e) => e.typeId === 'turret')).toHaveLength(12);
    expect(m.rules.every((r) => r.supported)).toBe(true);
  });

  it('plays: minions walk the lane, the player crosses the map without entering walls', () => {
    const sim = new Simulation(buildManifest(project, map.id), { seed: 1 });
    const start = { ...sim.player!.pos };
    expect(sim.issue({ type: 'move', x: 60, y: 60 })).toBeNull();
    let maxMinions = 0;
    let minionMoved = 0;
    const first = new Map<string, { x: number; y: number }>();
    for (let i = 0; i < 20 * 40; i++) {
      sim.step();
      for (const u of sim.units) {
        if (!u.alive || !['player', 'minion', 'monster', 'boss'].includes(u.kind)) continue;
        expect(sim.nav.isWalkable(u.pos), `${u.name} at ${u.pos.x.toFixed(1)},${u.pos.y.toFixed(1)}`).toBe(true);
        if (u.kind === 'minion') {
          if (!first.has(u.id)) first.set(u.id, { ...u.pos });
          minionMoved = Math.max(minionMoved, Math.hypot(u.pos.x - first.get(u.id)!.x, u.pos.y - first.get(u.id)!.y));
        }
      }
      maxMinions = Math.max(maxMinions, sim.units.filter((u) => u.kind === 'minion' && u.alive).length);
    }
    expect(Math.hypot(sim.player!.pos.x - start.x, sim.player!.pos.y - start.y)).toBeGreaterThan(20);
    expect(maxMinions).toBeGreaterThanOrEqual(6);
    expect(minionMoved).toBeGreaterThan(15);
    expect(sim.messages.some((m) => m.text.includes('Minions have spawned'))).toBe(true);
  });

  it('every monster camp can be reached and fought (the jungle trails join the lanes)', () => {
    expect(validateProject(project).filter((i) => /cannot be reached/.test(i.message))).toEqual([]);
    const sim = new Simulation(buildManifest(project, map.id), { seed: 2 });
    const pl = sim.player!;
    const monsters = sim.units.filter((u) => u.kind === 'monster');
    expect(monsters).toHaveLength(4);
    for (const m of monsters) expect(sim.nav.findPath(pl.pos, m.pos), m.name).not.toBeNull();
    const nearest = monsters.reduce((a, b) => (Math.hypot(a.pos.x - pl.pos.x, a.pos.y - pl.pos.y) < Math.hypot(b.pos.x - pl.pos.x, b.pos.y - pl.pos.y) ? a : b));
    expect(sim.issue({ type: 'attack', targetId: nearest.id })).toBeNull();
    for (let i = 0; i < 80 * 20 && nearest.alive; i++) sim.step();
    expect(nearest.alive).toBe(false);
    expect(sim.log.some((e) => e.text === `${nearest.name} died (killed by Player).`)).toBe(true);
  });
});
