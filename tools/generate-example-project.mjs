#!/usr/bin/env node
/**
 * Builds examples/projects/moba-example.eden.json: a complete example project made from the
 * representative MOBA test map (examples/maps/moba-clean.png) with the same core functions the
 * studio uses (guided answers, Smart Map Import, templates, lanes, spawners, rules, visual profile).
 *
 * It is NOT the Heroes of Eden map; it is a representative test map. Import the file in Eden Studio
 * (Home > Import project file) to explore a finished setup, play it in the browser playtest, or
 * export it to Unity.
 *
 *   npm run build -w @eden/core && node tools/generate-example-project.mjs
 *
 * The output is deterministic (fixed ids and timestamps), so regenerating it gives the same file.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const core = await import(join(ROOT, 'packages/core/dist/index.js'));
const NOW = new Date('2026-01-01T00:00:00Z');
const MAP_FILE = 'moba-clean.png';

const pngBytes = readFileSync(join(ROOT, 'examples/maps', MAP_FILE));
const png = PNG.sync.read(pngBytes);
const raster = { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) };

// The colors the test map was drawn with, and what the developer said each one means.
const MEANING = [
  [[255, 255, 255], 'ignore'],
  [[127, 201, 127], 'cat_walkable'],
  [[60, 60, 60], 'cat_wall'],
  [[74, 144, 217], 'cat_water'],
  [[31, 79, 216], 'cat_turret_blue'],
  [[216, 31, 31], 'cat_turret_red'],
  [[255, 140, 0], 'cat_camp'],
  [[255, 205, 0], 'cat_spawn'],
];

function build() {
  const p = core.createProject('MOBA example', NOW);
  p.description = 'Example project made from the representative MOBA test map (not the Heroes of Eden map).';

  // 1. guided setup: the answers a developer would give, one question at a time in the studio
  const answers = {
    genre: 'moba',
    players: 'multi',
    multiplayerType: 'online',
    teams: 'two',
    perspective: 'isometric',
    platforms: ['windows', 'android'],
    modes: 'one',
    objective: 'destroy-base',
    symmetry: 'rotate-180',
    movement: 'click-to-move',
    cameraStyle: 'isometric',
    attackStyle: 'ranged',
  };
  for (const [q, v] of Object.entries(answers)) core.answerQuestion(p, q, v);
  // the developer accepted every recommended system (nothing is added without being asked for)
  for (const r of core.recommendSystems(p)) core.enableSystem(p, r.systemId, NOW);
  p.playerExperience.configured = true;

  // 2. Smart Map Import of the color-coded map
  const map = p.maps[0];
  map.name = 'Twin lanes';
  for (const team of ['blue', 'red']) {
    const name = p.teams.find((t) => t.id === team).name;
    p.categories.push({
      id: `cat_turret_${team}`,
      name: `Turret (${name})`,
      color: team === 'blue' ? '#1f4fd8' : '#d81f1f',
      kind: 'entity',
      entityTypeId: 'turret',
      properties: { team, baseCategory: 'cat_turret' },
      description: `Turret of team ${name}, created during map import.`,
    });
  }
  const analysis = core.analyzeImage(raster, { mapWidth: 120, mapHeight: 120 });
  const assignments = { colors: {}, regions: {} };
  for (const c of analysis.clusters) {
    let best = 'ignore';
    let bestD = Infinity;
    for (const [rgb, cat] of MEANING) {
      const d = core.deltaE(c.lab, core.rgbToLab(rgb));
      if (d < bestD) [best, bestD] = [cat, d];
    }
    assignments.colors[c.id] = best;
  }
  // tiny anti-aliasing specks: merged into their surroundings, as the developer confirms in the wizard
  for (const a of core.listAmbiguities(analysis, assignments, p.categories, { unmatched: true, blends: true })) {
    if (a.kind === 'small-region') assignments.regions[a.regionId] = 'merge';
  }
  const assetId = core.createId('ast');
  const result = core.convertImport({ analysis, assignments, categories: p.categories, map, assetId, fileName: MAP_FILE, now: NOW });
  p.assets.push({ id: assetId, name: MAP_FILE, mime: 'image/png', size: pngBytes.byteLength, kind: 'image', source: 'import-source', createdAt: NOW.toISOString() });
  map.width = 120;
  map.height = 120;
  map.symmetry.origin = { x: 60, y: 60 };
  map.shapes.push(...result.shapes);
  map.zones.push(...result.zones);
  map.entities.push(...result.entities);
  map.imports.push(result.record);
  map.reference = { assetId, visible: true, opacity: 0.35, x: 0, y: 0, width: 120, height: 120 };

  // 3. editing the imported map: the drawn map left both jungles cut off from the lanes (Eden Studio
  //    warns: "cannot be reached on foot from any player spawn"), so the developer paints two walkable
  //    trails from each jungle to the nearest lanes. With 180° guided symmetry each trail is painted
  //    once and its mirrored ghost accepted for the other side.
  const walkable = { kind: 'category', categoryId: 'cat_walkable' };
  for (const trail of [
    [{ x: 59.5, y: 37 }, { x: 60, y: 12 }], // north branch of the upper-left jungle → top lane
    [{ x: 30, y: 60 }, { x: 11, y: 60 }], // west branch → left lane
  ]) {
    const geometry = core.strokeToGeometry(trail, 4);
    core.paintArea(p, map, geometry, walkable, { merge: true, paintOver: true, name: 'Jungle trail' });
    const { ghost } = core.paintSymmetry(p, map, geometry, walkable);
    if (ghost) core.acceptGhost(p, map, ghost, { paintOver: true });
  }

  // 4. configuration
  const spawns = map.entities.filter((e) => e.typeId === 'player-spawn');
  const blueSpawn = spawns.reduce((a, b) => (a.position.x < b.position.x ? a : b));
  const redSpawn = spawns.find((s) => s !== blueSpawn);
  blueSpawn.team = 'blue';
  redSpawn.team = 'red';
  blueSpawn.name = 'Blue base spawn';
  redSpawn.name = 'Red base spawn';

  // monsters: one strong camp, a reusable template for the others
  const camps = map.entities.filter((e) => e.typeId === 'monster').sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
  const wolf = core.templateFromInstance({ ...camps[0], overrides: { maxHp: 400, damage: 14, aggroRange: 8, leashRange: 14, respawnTime: 45 } }, p.templates, 'Jungle wolf');
  p.templates.push(wolf);
  for (const c of camps) {
    c.templateId = wolf.id;
    c.overrides = {};
  }
  camps[0].name = 'Elder wolf';
  camps[0].overrides = { maxHp: 900, damage: 25 };

  // lanes along the middle, one per team, and the minion spawners that use them
  const b = blueSpawn.position;
  const r = redSpawn.position;
  const mid = { x: 60, y: 60 };
  const blueLane = core.createPath(map, [{ x: b.x + 6, y: b.y - 6 }, mid, { x: r.x - 6, y: r.y + 6 }], { team: 'blue', kind: 'lane', name: 'Mid lane (blue)' });
  const redLane = core.createPath(map, [{ x: r.x - 6, y: r.y + 6 }, mid, { x: b.x + 6, y: b.y - 6 }], { team: 'red', kind: 'lane', name: 'Mid lane (red)' });
  core.placeEntity(p, map, 'minion-spawner', { x: b.x + 4, y: b.y - 8 }, { team: 'blue' }).overrides = { pathId: blueLane.id, firstWaveTime: 5, waveInterval: 30, minionsPerWave: 3 };
  core.placeEntity(p, map, 'minion-spawner', { x: r.x - 4, y: r.y + 8 }, { team: 'red' }).overrides = { pathId: redLane.id, firstWaveTime: 5, waveInterval: 30, minionsPerWave: 3 };
  core.placeEntity(p, map, 'vendor', { x: b.x + 3, y: b.y + 3 });

  // items, loot and world rules
  p.items.push({ id: core.createId('itm'), name: 'Health potion', rarity: 'common', stats: {}, price: 25 });
  const loot = { id: core.createId('lt'), name: 'Wolf loot', ownership: 'killer', entries: [{ id: core.createId('le'), kind: 'currency', refId: 'gold', chance: 1, min: 5, max: 15 }, { id: core.createId('le'), kind: 'item', refId: p.items[0].id, chance: 0.3, min: 1, max: 1 }] };
  p.lootTables.push(loot);
  const scope = { level: 'project' };
  p.rules.push(core.RULE_RECIPES.find((x) => x.id === 'monster-bounty').build(scope));
  p.rules.push(core.createRule(scope, {
    name: 'Wolf loot',
    trigger: { type: 'entity.died', params: { subjectType: 'monster' } },
    conditions: [{ type: 'killer.isPlayer', params: {} }],
    actions: [{ type: 'loot.roll', params: { lootTableId: loot.id, recipient: 'killer' } }],
  }));
  p.rules.push(core.RULE_RECIPES.find((x) => x.id === 'base-destroyed').build(scope));
  p.rules.push(core.createRule(scope, {
    name: 'Minions incoming',
    trigger: { type: 'match.time', params: { seconds: 5, repeatEvery: 0 } },
    actions: [{ type: 'message.show', params: { text: 'Minions have spawned. Push the mid lane!' } }],
  }));

  // a cel-shaded look suited to mobile
  const v = p.visualProfiles[0];
  v.name = 'Bright cel';
  v.style = 'cel';
  v.outline.enabled = true;
  return p;
}

const project = core.withDeterministicIds(0xe1de0001, build);
const issues = core.validateProject(project).filter((i) => i.severity === 'error');
if (issues.length) {
  console.error('The example project has errors:\n' + issues.map((i) => `  ${i.message}`).join('\n'));
  process.exit(1);
}
const manifest = core.buildManifest(project, project.maps[0].id);
const file = core.exportPortable(project, new Map([[project.assets[0].id, new Uint8Array(pngBytes)]]), NOW);
mkdirSync(join(ROOT, 'examples/projects'), { recursive: true });
const out = join(ROOT, 'examples/projects/moba-example.eden.json');
writeFileSync(out, JSON.stringify(file, null, 1) + '\n');
const count = (t) => project.maps[0].entities.filter((e) => e.typeId === t).length;
console.log(`Wrote ${out}`);
console.log(`  ${project.maps[0].shapes.length} shapes, ${project.maps[0].entities.length} entities (turrets ${count('turret')}, monsters ${count('monster')}, spawns ${count('player-spawn')}, minion spawners ${count('minion-spawner')}), ${project.maps[0].paths.length} lanes, ${project.rules.length} rules`);
console.log(`  build manifest: ${manifest.meshes.length} meshes, walkable ${Math.round(manifest.walkableArea)} m², ${manifest.warnings.length} warning(s)${manifest.warnings.length ? ':\n    ' + manifest.warnings.join('\n    ') : ''}`);
