import { describe, expect, it } from 'vitest';
import {
  answerQuestion,
  checkStage,
  createProject,
  declineSystem,
  enableSystem,
  exportPortable,
  findReferences,
  History,
  importPortable,
  mergeThreeWay,
  migrateProject,
  nextQuestion,
  recommendSystems,
  resolveConflict,
  ProjectFormatError,
  PROJECT_SCHEMA_VERSION,
  type EdenProject,
} from '../src/index.js';
import { arenaProject, entity } from './helpers.js';

describe('guided construction', () => {
  it('starts projects empty', () => {
    const p = createProject('Heroes of Eden');
    expect(p.maps).toEqual([]);
    expect(p.templates).toEqual([]);
    expect(p.rules).toEqual([]);
    expect(p.teams).toEqual([]);
    expect(p.currencies).toEqual([]);
    expect(p.systems).toEqual({});
  });

  it('asks one adaptive question at a time and only recommends systems', () => {
    const p = createProject('Heroes of Eden');
    expect(nextQuestion(p, 'define')?.id).toBe('genre');
    answerQuestion(p, 'genre', 'mmorpg-moba');
    expect(nextQuestion(p, 'define')?.id).toBe('players');
    answerQuestion(p, 'players', 'single');
    // multiplayer-only questions are skipped
    expect(nextQuestion(p, 'define')?.id).toBe('teams');
    answerQuestion(p, 'players', 'multi');
    expect(nextQuestion(p, 'define')?.id).toBe('multiplayerType');
    const rec = recommendSystems(p).map((r) => r.systemId);
    expect(rec).toContain('lanes-minions');
    expect(rec).toContain('loot');
    // recommendations add nothing by themselves
    expect(p.maps).toHaveLength(0);
    expect(p.teams).toHaveLength(0);
  });

  it('approving a system adds only its foundation; declining records the decision', () => {
    const p = createProject('x');
    answerQuestion(p, 'symmetry', 'rotate-180');
    enableSystem(p, 'map-designer');
    expect(p.maps).toHaveLength(1);
    expect(p.maps[0].entities).toHaveLength(0);
    enableSystem(p, 'teams');
    expect(p.teams.map((t) => t.id)).toEqual(['blue', 'red']);
    enableSystem(p, 'symmetry');
    expect(p.maps[0].symmetry).toMatchObject({ type: 'rotate-180', mode: 'guided', teamMap: { blue: 'red', red: 'blue' } });
    declineSystem(p, 'loot');
    expect(p.systems.loot.status).toBe('declined');
    expect(p.lootTables).toHaveLength(0);
  });

  it('applies player-experience answers', () => {
    const p = createProject('x');
    answerQuestion(p, 'movement', 'click-to-move');
    answerQuestion(p, 'moveSpeed', 6.5);
    expect(p.playerExperience.movement).toBe('click-to-move');
    expect(p.playerExperience.character.moveSpeed).toBe(6.5);
    expect(p.playerExperience.configured).toBe(true);
  });
});

describe('dependency-aware journey', () => {
  it('explains missing prerequisites without blocking unrelated work', () => {
    const p = createProject('x');
    const pop = checkStage(p, 'population');
    expect(pop.missingRequired.map((x) => x.id)).toEqual(['map', 'walkable']);
    const play = checkStage(p, 'playtest');
    expect(play.missingRequired.map((x) => x.id)).toContain('spawn');
    expect(checkStage(p, 'define').missingRequired).toHaveLength(0);
  });
});

describe('impact analysis', () => {
  it('lists dependents before deleting a template', () => {
    const { project, map } = arenaProject();
    project.templates.push({ id: 'tpl_wolf', name: 'Wolf', typeId: 'monster', properties: { maxHp: 300 } });
    entity(map, 'monster', 5, 5, { templateId: 'tpl_wolf', name: 'Wolf A' });
    entity(map, 'monster', 9, 5, { templateId: 'tpl_wolf', name: 'Wolf B' });
    project.rules.push({ id: 'r', name: 'Wolf rule', enabled: true, scope: { level: 'entity', templateId: 'tpl_wolf' }, trigger: { type: 'entity.died', params: {} }, conditionMode: 'all', conditions: [], actions: [] });
    const refs = findReferences(project, 'template', 'tpl_wolf');
    expect(refs.map((r) => r.name)).toEqual(['Wolf A', 'Wolf B', 'Wolf rule']);
  });
});

describe('undo / redo', () => {
  it('undoes and redoes labelled steps', () => {
    const h = new History<EdenProject>(createProject('x'));
    h.apply('Rename', (d) => {
      d.name = 'y';
    });
    h.apply('Enable map', (d) => enableSystem(d as EdenProject, 'map-designer'));
    expect(h.state.maps).toHaveLength(1);
    expect(h.undoLabel).toBe('Enable map');
    h.undo();
    expect(h.state.maps).toHaveLength(0);
    expect(h.state.name).toBe('y');
    h.undo();
    expect(h.state.name).toBe('x');
    h.redo();
    h.redo();
    expect(h.state.maps).toHaveLength(1);
    expect(h.canRedo).toBe(false);
  });
});

describe('portable files and migrations', () => {
  it('round-trips a project with binary assets', () => {
    const p = createProject('x');
    p.assets.push({ id: 'ast_1', name: 'map.png', mime: 'image/png', size: 4, kind: 'image', source: 'import-source', createdAt: '' });
    const bytes = new Uint8Array([0, 1, 254, 255, 7]);
    const file = JSON.stringify(exportPortable(p, new Map([['ast_1', bytes]])));
    const back = importPortable(file);
    expect(back.project).toEqual(p);
    expect([...back.assets.get('ast_1')!.bytes]).toEqual([...bytes]);
  });

  it('refuses newer schema versions without touching the data', () => {
    const p = { ...createProject('x'), schemaVersion: PROJECT_SCHEMA_VERSION + 1 };
    expect(() => migrateProject(p)).toThrow(ProjectFormatError);
    expect(() => migrateProject({ hello: 1 })).toThrow(/does not contain/);
  });
});

describe('three-way merge', () => {
  it('merges independent changes and reports true conflicts', () => {
    const { project: base, map } = arenaProject();
    entity(map, 'monster', 5, 5, { id: 'ent_m' });
    const mine = structuredClone(base);
    const theirs = structuredClone(base);
    mine.maps[0].entities[0].position = { x: 6, y: 5 }; // moved here
    theirs.maps[0].entities.push({ ...theirs.maps[0].entities[0], id: 'ent_new' }); // added elsewhere
    theirs.name = 'Renamed elsewhere';
    let r = mergeThreeWay(base, mine, theirs);
    expect(r.conflicts).toHaveLength(0);
    expect(r.merged.name).toBe('Renamed elsewhere');
    expect(r.merged.maps[0].entities.map((e) => e.id)).toEqual(['ent_m', 'ent_new']);
    expect(r.merged.maps[0].entities[0].position).toEqual({ x: 6, y: 5 });

    theirs.maps[0].entities[0].position = { x: 1, y: 1 }; // same object changed differently
    r = mergeThreeWay(base, mine, theirs);
    expect(r.conflicts).toHaveLength(1);
    expect(r.merged.maps[0].entities[0].position).toEqual({ x: 6, y: 5 }); // keeps mine until chosen
    const resolved = resolveConflict(r.merged, r.conflicts[0], 'theirs');
    expect(resolved.maps[0].entities[0].position).toEqual({ x: 1, y: 1 });
  });

  it('treats delete-versus-edit as a conflict', () => {
    const { project: base, map } = arenaProject();
    entity(map, 'monster', 5, 5, { id: 'ent_m' });
    const mine = structuredClone(base);
    const theirs = structuredClone(base);
    mine.maps[0].entities = [];
    theirs.maps[0].entities[0].name = 'Edited';
    const r = mergeThreeWay(base, mine, theirs);
    expect(r.conflicts).toHaveLength(1);
    expect(r.conflicts[0].description).toMatch(/deleted here but changed elsewhere/);
  });
});
