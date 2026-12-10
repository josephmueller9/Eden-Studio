import { describe, expect, it } from 'vitest';
import { buildManifest, rectPolygon, Simulation, validateProject } from '../src/index.js';
import { arenaProject, entity } from './helpers.js';

/** A map split in two by a wall: the monster stands on the side the character cannot get to. */
function splitArena(gap: boolean) {
  const { project, map } = arenaProject();
  const wall = map.shapes.find((s) => s.id === 'shp_wall')!;
  wall.geometry = gap ? [rectPolygon(18, 0, 4, 16), rectPolygon(18, 20, 4, 20)] : [rectPolygon(18, 0, 4, 40)];
  entity(map, 'player-spawn', 6, 20);
  const monster = entity(map, 'monster', 34, 30, { name: 'Wolf' });
  return { project, map, monster };
}

describe('reachability', () => {
  it('warns when something the character must walk to is cut off from every player spawn', () => {
    const { project, monster } = splitArena(false);
    const issues = validateProject(project).filter((i) => i.targetId === monster.id);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: 'warning', area: 'map' });
    expect(issues[0].message).toBe('"Wolf" cannot be reached on foot from any player spawn: the walkable ground around it is not connected to theirs.');
    expect(issues[0].fix).toMatch(/Connect its area/);
    // the warning reaches Unity's pre-check too
    expect(buildManifest(project, project.maps[0].id).warnings).toContain(issues[0].message);
  });

  it('a gap wider than the character is enough; one narrower is not', () => {
    expect(validateProject(splitArena(true).project).some((i) => /cannot be reached/.test(i.message))).toBe(false);
    const { project, map } = splitArena(true);
    map.shapes.find((s) => s.id === 'shp_wall')!.geometry = [rectPolygon(18, 0, 4, 18), rectPolygon(18, 18.6, 4, 21.4)]; // 0.6 m < 2 × 0.45 m
    expect(validateProject(project).some((i) => /cannot be reached/.test(i.message))).toBe(true);
  });

  it('attacking an unreachable unit says so instead of standing still', () => {
    const { project } = splitArena(false);
    const sim = new Simulation(buildManifest(project, project.maps[0].id), { seed: 1 });
    const wolf = sim.units.find((u) => u.kind === 'monster')!;
    expect(sim.issue({ type: 'attack', targetId: wolf.id })).toBe('Wolf cannot be reached from here: no walkable route.');
    expect(sim.player!.state).toBe('idle');
    expect(sim.log.some((e) => e.kind === 'path' && e.text === 'No walkable route to Wolf.')).toBe(true);
  });

  it('through the gap the character reaches the unit and fights it', () => {
    const { project } = splitArena(true);
    const sim = new Simulation(buildManifest(project, project.maps[0].id), { seed: 1 });
    const wolf = sim.units.find((u) => u.kind === 'monster')!;
    expect(sim.issue({ type: 'attack', targetId: wolf.id })).toBeNull();
    sim.run(30);
    expect(!wolf.alive || wolf.hp < wolf.maxHp).toBe(true);
  });
});
