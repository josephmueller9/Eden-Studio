import { describe, expect, it } from 'vitest';
import { ARENAS, buildManifest, createArena, NavGrid, Simulation, validateProject } from '../src/index.js';

describe('isolated test environments', () => {
  for (const a of ARENAS) {
    it(`${a.id} builds a valid, playable manifest`, () => {
      const p = createArena(a.id);
      const errors = validateProject(p).filter((i) => i.severity === 'error');
      expect(errors).toEqual([]);
      const m = buildManifest(p, p.maps[0].id);
      expect(m.meshes.some((x) => x.kind === 'ground')).toBe(true);
      const sim = new Simulation(m, { seed: 1 });
      expect(sim.player).toBeTruthy();
      sim.run(5);
      expect(NavGrid.fromManifest(m).walkableCount()).toBeGreaterThan(100);
      // deterministic: the same arena produces the same content hash
      expect(buildManifest(createArena(a.id), createArena(a.id).maps[0].id).contentHash).toBe(m.contentHash);
    });
  }

  it('navigation arena: the player walks through the gap instead of through the wall', () => {
    const p = createArena('navigation');
    const sim = new Simulation(buildManifest(p, p.maps[0].id), { seed: 1 });
    sim.issue({ type: 'move', x: 6, y: 34 });
    let crossedWall = false;
    for (let i = 0; i < 400; i++) {
      sim.step();
      const pos = sim.player!.pos;
      if (pos.y > 17.5 && pos.y < 20.5 && (pos.x < 17 || pos.x > 19)) crossedWall = true;
    }
    expect(crossedWall).toBe(false);
    expect(Math.hypot(sim.player!.pos.x - 6, sim.player!.pos.y - 34)).toBeLessThan(1);
  });

  it('minion arena: waves spawn and walk their lanes', () => {
    const p = createArena('minions');
    const sim = new Simulation(buildManifest(p, p.maps[0].id), { seed: 2 });
    sim.run(8);
    const minions = sim.units.filter((u) => u.kind === 'minion' && u.alive);
    expect(minions.length).toBeGreaterThanOrEqual(6);
    expect(minions.some((u) => u.team === 'blue' && u.pos.x > 12)).toBe(true);
  });
});
