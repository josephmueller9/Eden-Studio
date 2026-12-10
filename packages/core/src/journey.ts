/**
 * The recommended development journey. It is guidance, not a gate: every stage can be opened at
 * any time. Missing prerequisites are explained and offered as guided fixes; only operations that
 * genuinely cannot work (e.g. placing entities without any map) are prevented.
 */
import type { EdenProject } from './schema.js';
import { nextQuestion, visibleQuestions } from './questions.js';
import { geometryArea } from './geometry.js';
import { walkableSourceGeometry } from './validation.js';

export type StageId =
  | 'define'
  | 'player'
  | 'art'
  | 'map'
  | 'population'
  | 'rules'
  | 'combat'
  | 'items'
  | 'art-production'
  | 'ui-audio'
  | 'playtest';

export interface Prerequisite {
  id: string;
  label: string;
  why: string;
  /** Stage where the developer can resolve it. */
  resolveStage: StageId;
  /** Required for correctness (the operation cannot work without it) vs. recommended. */
  required: boolean;
  met: (p: EdenProject) => boolean;
}

export interface StageDef {
  id: StageId;
  number: number;
  title: string;
  summary: string;
  availability: 'available' | 'partial' | 'planned';
  prerequisites: Prerequisite[];
}

const hasAnswers = (p: EdenProject) => 'genre' in p.answers;
const hasMap = (p: EdenProject) => p.maps.length > 0;
const hasWalkable = (p: EdenProject) => p.maps.some((m) => geometryArea(walkableSourceGeometry(p, m)) > 0);
const hasEntities = (p: EdenProject) => p.maps.some((m) => m.entities.length > 0);
const hasSpawn = (p: EdenProject) => p.maps.some((m) => m.entities.some((e) => e.typeId === 'player-spawn'));

const P = {
  defined: { id: 'defined', label: 'Describe the game', why: 'Your answers decide which tools and defaults Eden Studio recommends.', resolveStage: 'define', required: false, met: hasAnswers } as Prerequisite,
  map: { id: 'map', label: 'Create a map', why: 'Entities, paths and zones are placed on a map.', resolveStage: 'map', required: true, met: hasMap } as Prerequisite,
  walkable: { id: 'walkable', label: 'Add walkable ground', why: 'Characters can only move where the ground is walkable.', resolveStage: 'map', required: true, met: hasWalkable } as Prerequisite,
  spawn: { id: 'spawn', label: 'Place a player spawn', why: 'The playtest needs to know where the player starts.', resolveStage: 'population', required: true, met: hasSpawn } as Prerequisite,
  entities: { id: 'entities', label: 'Place some entities', why: 'Most rules react to things that happen to entities.', resolveStage: 'population', required: false, met: hasEntities } as Prerequisite,
  player: { id: 'player', label: 'Choose movement and camera', why: 'The playtest uses your movement and camera settings (defaults are used otherwise).', resolveStage: 'player', required: false, met: (p) => p.playerExperience.configured } as Prerequisite,
  art: { id: 'art', label: 'Choose an art direction', why: 'Placeholder visuals follow your visual profile (a default look is used otherwise).', resolveStage: 'art', required: false, met: (p) => p.visualProfiles.length > 0 } as Prerequisite,
};

export const STAGES: StageDef[] = [
  { id: 'define', number: 1, title: 'Define the game', summary: 'Genre, players, perspective, platforms and goals.', availability: 'available', prerequisites: [] },
  { id: 'player', number: 2, title: 'Player experience', summary: 'Movement, camera, controls and character scale.', availability: 'available', prerequisites: [P.defined] },
  { id: 'art', number: 3, title: 'Early art direction', summary: 'Style, lighting, shading and palette.', availability: 'partial', prerequisites: [P.defined] },
  { id: 'map', number: 4, title: 'Map designer', summary: 'Import or draw the map, with symmetry guidance.', availability: 'available', prerequisites: [P.defined] },
  { id: 'population', number: 5, title: 'World population', summary: 'Spawns, monsters, minions, structures, vendors, paths and zones.', availability: 'available', prerequisites: [P.map, P.walkable] },
  { id: 'rules', number: 6, title: 'World rules', summary: 'WHEN-IF-THEN rules for rewards, zones and events.', availability: 'available', prerequisites: [P.entities] },
  { id: 'combat', number: 7, title: 'Combat and abilities', summary: 'Abilities, damage types and status effects.', availability: 'planned', prerequisites: [P.player] },
  { id: 'items', number: 8, title: 'Items and progression', summary: 'Currencies, items, loot tables and buffs.', availability: 'partial', prerequisites: [] },
  { id: 'art-production', number: 9, title: 'Art production', summary: 'Assign models, textures and materials.', availability: 'planned', prerequisites: [P.art] },
  { id: 'ui-audio', number: 10, title: 'User interface and audio', summary: 'HUD, menus, sounds and music.', availability: 'planned', prerequisites: [] },
  { id: 'playtest', number: 11, title: 'Playtesting and publishing', summary: 'Test in the browser simulation or generate and play the Unity scene.', availability: 'available', prerequisites: [P.map, P.walkable, P.spawn, P.player, P.art] },
];

export function stageById(id: StageId): StageDef {
  return STAGES.find((s) => s.id === id)!;
}

export interface DependencyReport {
  missingRequired: Prerequisite[];
  missingRecommended: Prerequisite[];
}

export function checkStage(project: EdenProject, id: StageId): DependencyReport {
  const st = stageById(id);
  const missing = st.prerequisites.filter((p) => !p.met(project));
  return { missingRequired: missing.filter((p) => p.required), missingRecommended: missing.filter((p) => !p.required) };
}

export type StageStatus = 'not-started' | 'in-progress' | 'done';

export function stageStatus(project: EdenProject, id: StageId): StageStatus {
  if (project.journey.completed.includes(id)) return 'done';
  switch (id) {
    case 'define': {
      if (!nextQuestion(project, 'define')) return 'done';
      return Object.keys(project.answers).some((k) => visibleQuestions(project, 'define', true).some((q) => q.id === k)) ? 'in-progress' : 'not-started';
    }
    case 'player':
      if (!nextQuestion(project, 'player') && project.playerExperience.configured) return 'done';
      return project.playerExperience.configured ? 'in-progress' : 'not-started';
    case 'art':
      return project.visualProfiles.length ? 'in-progress' : 'not-started';
    case 'map':
      return hasWalkable(project) ? 'in-progress' : hasMap(project) ? 'in-progress' : 'not-started';
    case 'population':
      return hasEntities(project) ? 'in-progress' : 'not-started';
    case 'rules':
      return project.rules.length ? 'in-progress' : 'not-started';
    case 'items':
      return project.items.length || project.lootTables.length || project.currencies.length ? 'in-progress' : 'not-started';
    default:
      return project.journey.visited.includes(id) ? 'in-progress' : 'not-started';
  }
}

/** The first stage that is not done, as a suggestion for what to do next. */
export function suggestedStage(project: EdenProject): StageId {
  for (const s of STAGES) {
    if (s.availability === 'planned') continue;
    if (stageStatus(project, s.id) !== 'done') return s.id;
  }
  return 'playtest';
}
