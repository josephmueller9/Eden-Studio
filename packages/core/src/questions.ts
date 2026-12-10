/**
 * Guided questions: one question at a time, adapting to previous answers.
 *
 * Questions never add gameplay mechanics by themselves. They record the developer's decisions
 * (answers) and drive *recommendations*; systems are only added when the developer approves them
 * (see `enableSystem`).
 */
import type { AnswerValue, EdenProject } from './schema.js';
import { createMap, defaultCurrencies, defaultTeams, defaultVisualProfile } from './defaults.js';
import { createId } from './ids.js';

export interface QuestionOption {
  value: string;
  label: string;
  description?: string;
}

export interface GuidedQuestion {
  id: string;
  stage: 'define' | 'player';
  prompt: string;
  /** Short explanation shown at the standard guidance level. */
  help: string;
  /** Extra context shown at the detailed guidance level. */
  detail?: string;
  type: 'single' | 'multi' | 'number' | 'text';
  options?: QuestionOption[];
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  allowCustom?: boolean;
  allowUndecided: boolean;
  advanced?: boolean;
  showIf?: (a: Record<string, AnswerValue>) => boolean;
  recommended?: (a: Record<string, AnswerValue>) => AnswerValue | undefined;
  /** Writes the answer into project configuration (Immer draft or plain object). */
  apply?: (project: EdenProject, value: AnswerValue) => void;
}

const is = (a: Record<string, AnswerValue>, key: string, ...values: string[]) => {
  const v = a[key];
  if (Array.isArray(v)) return v.some((x) => values.includes(x));
  return typeof v === 'string' && values.includes(v);
};

const genreHas = (a: Record<string, AnswerValue>, ...g: string[]) => is(a, 'genre', ...g);
const multiplayer = (a: Record<string, AnswerValue>) => is(a, 'players', 'multi');

export const QUESTIONS: GuidedQuestion[] = [
  // ----------------------------------------------------------------- Define the game
  {
    id: 'genre',
    stage: 'define',
    prompt: 'What kind of game are you making?',
    help: 'The genre decides which systems Eden Studio recommends. You can change it later.',
    detail: 'Pick the closest match. Hybrid games (such as an MMORPG with a MOBA mode) can use several game modes that share characters and items.',
    type: 'single',
    allowCustom: true,
    allowUndecided: true,
    options: [
      { value: 'moba', label: 'MOBA', description: 'Two teams, lanes, minions, towers.' },
      { value: 'mmorpg', label: 'MMORPG', description: 'A large online world with quests and progression.' },
      { value: 'mmorpg-moba', label: 'MMORPG + MOBA', description: 'A persistent world plus competitive matches.' },
      { value: 'action-rpg', label: 'Action RPG', description: 'Real-time combat, loot and leveling.' },
      { value: 'arena', label: 'Arena / brawler', description: 'Short team fights in a small map.' },
      { value: 'strategy', label: 'Strategy', description: 'Control units and resources.' },
      { value: 'adventure', label: 'Adventure / exploration' },
    ],
  },
  {
    id: 'players',
    stage: 'define',
    prompt: 'Is it single-player or multiplayer?',
    help: 'Multiplayer needs networking later; you can design and test the map without it.',
    type: 'single',
    allowUndecided: true,
    options: [
      { value: 'single', label: 'Single-player' },
      { value: 'multi', label: 'Multiplayer' },
    ],
    recommended: (a) => (genreHas(a, 'moba', 'mmorpg', 'mmorpg-moba', 'arena') ? 'multi' : undefined),
  },
  {
    id: 'multiplayerType',
    stage: 'define',
    prompt: 'Is multiplayer local or online?',
    help: 'Online play needs servers; Eden Studio will guide you through hosting options and costs before anything is paid.',
    type: 'single',
    allowUndecided: true,
    showIf: multiplayer,
    options: [
      { value: 'local', label: 'Local (same device or network)' },
      { value: 'online', label: 'Online' },
      { value: 'both', label: 'Both' },
    ],
    recommended: (a) => (genreHas(a, 'moba', 'mmorpg', 'mmorpg-moba') ? 'online' : undefined),
  },
  {
    id: 'playerCount',
    stage: 'define',
    prompt: 'How many players take part in one match or world?',
    help: 'For a MOBA this is usually 10 (5 against 5).',
    type: 'number',
    min: 1,
    max: 10000,
    allowUndecided: true,
    showIf: multiplayer,
    recommended: (a) => (genreHas(a, 'moba', 'mmorpg-moba') ? 10 : genreHas(a, 'arena') ? 6 : undefined),
  },
  {
    id: 'teams',
    stage: 'define',
    prompt: 'Do players play in opposing teams?',
    help: 'Teams decide who attacks whom and which structures belong to which side.',
    type: 'single',
    allowUndecided: true,
    showIf: (a) => multiplayer(a) || genreHas(a, 'moba', 'mmorpg-moba', 'arena', 'strategy'),
    options: [
      { value: 'two', label: 'Yes, two teams' },
      { value: 'many', label: 'Yes, more than two' },
      { value: 'none', label: 'No teams' },
    ],
    recommended: (a) => (genreHas(a, 'moba', 'mmorpg-moba', 'arena') ? 'two' : undefined),
  },
  {
    id: 'perspective',
    stage: 'define',
    prompt: 'How does the player see the game?',
    help: 'This sets the default camera and movement recommendations.',
    type: 'single',
    allowUndecided: true,
    options: [
      { value: 'top-down', label: 'Top-down', description: 'Looking down at an angle, like most MOBAs.' },
      { value: 'isometric', label: 'Isometric', description: 'Fixed diagonal view.' },
      { value: 'third-person', label: 'Third-person', description: 'Behind the character.' },
      { value: 'first-person', label: 'First-person' },
      { value: 'side', label: 'Side view (2D)' },
    ],
    recommended: (a) => (genreHas(a, 'moba', 'mmorpg-moba', 'arena', 'strategy', 'action-rpg') ? 'top-down' : undefined),
  },
  {
    id: 'platforms',
    stage: 'define',
    prompt: 'Which platforms should the game run on?',
    help: 'Platforms affect recommended visual settings and controls.',
    type: 'multi',
    allowUndecided: true,
    options: [
      { value: 'windows', label: 'Windows' },
      { value: 'mac', label: 'macOS' },
      { value: 'linux', label: 'Linux' },
      { value: 'android', label: 'Android' },
      { value: 'ios', label: 'iOS' },
      { value: 'web', label: 'Web browser' },
      { value: 'console', label: 'Consoles' },
    ],
    recommended: () => ['windows'],
  },
  {
    id: 'modes',
    stage: 'define',
    prompt: 'Does the game have more than one game mode?',
    help: 'For example a persistent world and a competitive arena that share characters and items.',
    type: 'single',
    allowUndecided: true,
    options: [
      { value: 'one', label: 'One mode' },
      { value: 'multiple', label: 'Several modes' },
    ],
    recommended: (a) => (genreHas(a, 'mmorpg-moba') ? 'multiple' : 'one'),
  },
  {
    id: 'persistent',
    stage: 'define',
    prompt: 'Is the world persistent (it keeps existing when players log off)?',
    help: 'Persistent worlds need servers and databases. Eden Studio will explain the costs before anything is set up.',
    type: 'single',
    allowUndecided: true,
    showIf: (a) => genreHas(a, 'mmorpg', 'mmorpg-moba') || is(a, 'multiplayerType', 'online', 'both'),
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No, matches start fresh' },
    ],
    recommended: (a) => (genreHas(a, 'mmorpg', 'mmorpg-moba') ? 'yes' : genreHas(a, 'moba') ? 'no' : undefined),
  },
  {
    id: 'objective',
    stage: 'define',
    prompt: 'What is the main goal for players?',
    help: 'The objective guides rule recommendations (for example ending the match when a base falls).',
    type: 'single',
    allowCustom: true,
    allowUndecided: true,
    options: [
      { value: 'destroy-base', label: "Destroy the enemy's base" },
      { value: 'defeat-boss', label: 'Defeat bosses' },
      { value: 'explore', label: 'Explore and complete quests' },
      { value: 'score', label: 'Reach a score' },
      { value: 'survive', label: 'Survive' },
    ],
    recommended: (a) => (genreHas(a, 'moba') ? 'destroy-base' : undefined),
  },
  {
    id: 'symmetry',
    stage: 'define',
    prompt: 'Should both halves of the map be fair copies of each other?',
    help: 'Symmetric maps give both teams the same advantages. Eden Studio can mirror what you draw.',
    detail: 'Most MOBA maps use 180-degree rotation (point symmetry): each base sits in an opposite corner.',
    type: 'single',
    allowUndecided: true,
    showIf: (a) => is(a, 'teams', 'two'),
    options: [
      { value: 'rotate-180', label: 'Rotated 180 degrees (opposite corners)' },
      { value: 'mirror-x', label: 'Mirrored left / right' },
      { value: 'mirror-y', label: 'Mirrored top / bottom' },
      { value: 'none', label: 'No symmetry' },
    ],
    recommended: (a) => (genreHas(a, 'moba', 'mmorpg-moba') ? 'rotate-180' : undefined),
  },
  // ----------------------------------------------------------------- Player experience
  {
    id: 'movement',
    stage: 'player',
    prompt: 'How do players move their character?',
    help: 'Click-to-move is standard for top-down games; keyboard movement suits action games.',
    type: 'single',
    allowUndecided: true,
    options: [
      { value: 'click-to-move', label: 'Click where to go' },
      { value: 'keyboard', label: 'Keyboard (WASD)' },
    ],
    recommended: (a) => (is(a, 'perspective', 'top-down', 'isometric') ? 'click-to-move' : undefined),
    apply: (p, v) => {
      if (v === 'click-to-move' || v === 'keyboard') p.playerExperience.movement = v;
      p.playerExperience.configured = true;
    },
  },
  {
    id: 'moveButton',
    stage: 'player',
    prompt: 'Which mouse button moves the character?',
    help: 'MOBAs usually use the right button so the left button stays free for selecting.',
    type: 'single',
    allowUndecided: false,
    showIf: (a) => is(a, 'movement', 'click-to-move'),
    options: [
      { value: 'right', label: 'Right mouse button' },
      { value: 'left', label: 'Left mouse button' },
    ],
    recommended: () => 'right',
    apply: (p, v) => {
      if (v === 'left' || v === 'right') p.playerExperience.moveButton = v;
    },
  },
  {
    id: 'cameraStyle',
    stage: 'player',
    prompt: 'What camera should the game use?',
    help: 'You can fine-tune angle and distance afterwards and try it in the movement test.',
    type: 'single',
    allowUndecided: true,
    options: [
      { value: 'top-down', label: 'Top-down, following the character' },
      { value: 'isometric', label: 'Isometric (fixed diagonal)' },
      { value: 'third-person', label: 'Third-person (behind the character)' },
    ],
    recommended: (a) => (is(a, 'perspective', 'top-down', 'isometric', 'third-person') ? (a.perspective as string) : undefined),
    apply: (p, v) => {
      if (v === 'top-down' || v === 'isometric' || v === 'third-person') {
        p.playerExperience.camera.style = v;
        if (v === 'isometric') {
          p.playerExperience.camera.pitch = 35;
          p.playerExperience.camera.yaw = 45;
        } else if (v === 'third-person') {
          p.playerExperience.camera.pitch = 20;
          p.playerExperience.camera.distance = 8;
        }
      }
    },
  },
  {
    id: 'cameraPitch',
    stage: 'player',
    prompt: 'How steeply should the camera look down?',
    help: '90 degrees looks straight down; 50-60 degrees shows more of the horizon.',
    type: 'number',
    unit: 'degrees',
    min: 10,
    max: 90,
    step: 1,
    allowUndecided: false,
    advanced: true,
    showIf: (a) => !is(a, 'cameraStyle', 'third-person'),
    recommended: () => 56,
    apply: (p, v) => {
      if (typeof v === 'number') p.playerExperience.camera.pitch = v;
    },
  },
  {
    id: 'cameraDistance',
    stage: 'player',
    prompt: 'How far is the camera from the character?',
    help: 'Further away shows more of the map; closer feels more personal.',
    type: 'number',
    unit: 'meters',
    min: 3,
    max: 80,
    step: 1,
    allowUndecided: false,
    advanced: true,
    recommended: () => 22,
    apply: (p, v) => {
      if (typeof v === 'number') p.playerExperience.camera.distance = v;
    },
  },
  {
    id: 'moveSpeed',
    stage: 'player',
    prompt: 'How fast does the character walk?',
    help: 'Meters per second. 5 m/s is a brisk MOBA pace.',
    type: 'number',
    unit: 'm/s',
    min: 0.5,
    max: 30,
    step: 0.1,
    allowUndecided: false,
    recommended: () => 5,
    apply: (p, v) => {
      if (typeof v === 'number') p.playerExperience.character.moveSpeed = v;
    },
  },
  {
    id: 'attackStyle',
    stage: 'player',
    prompt: 'Does the starting character fight up close or from range?',
    help: 'This sets the basic attack range. Abilities come later.',
    type: 'single',
    allowUndecided: true,
    options: [
      { value: 'melee', label: 'Melee (close range)' },
      { value: 'ranged', label: 'Ranged' },
    ],
    recommended: () => 'melee',
    apply: (p, v) => {
      if (v === 'melee') p.playerExperience.character.attackRange = 2.2;
      if (v === 'ranged') p.playerExperience.character.attackRange = 7;
    },
  },
  {
    id: 'characterHeight',
    stage: 'player',
    prompt: 'How tall is the character?',
    help: 'Used for scale: doors, walls and camera all relate to character height.',
    type: 'number',
    unit: 'meters',
    min: 0.3,
    max: 10,
    step: 0.1,
    allowUndecided: false,
    advanced: true,
    recommended: () => 1.8,
    apply: (p, v) => {
      if (typeof v === 'number') p.playerExperience.character.height = v;
    },
  },
];

export function questionById(id: string): GuidedQuestion | undefined {
  return QUESTIONS.find((q) => q.id === id);
}

export function visibleQuestions(project: EdenProject, stage: GuidedQuestion['stage'], includeAdvanced = false): GuidedQuestion[] {
  return QUESTIONS.filter((q) => q.stage === stage && (includeAdvanced || !q.advanced) && (!q.showIf || q.showIf(project.answers)));
}

/** The next unanswered question of a stage, or undefined when the stage questions are complete. */
export function nextQuestion(project: EdenProject, stage: GuidedQuestion['stage'], includeAdvanced = false): GuidedQuestion | undefined {
  return visibleQuestions(project, stage, includeAdvanced).find((q) => !(q.id in project.answers));
}

export function answerLabel(q: GuidedQuestion, v: AnswerValue | undefined): string {
  if (v === undefined) return 'Not answered';
  if (v === 'undecided') return 'Undecided';
  if (typeof v === 'object' && v !== null && !Array.isArray(v)) return `Custom: ${v.custom}`;
  if (Array.isArray(v)) return v.map((x) => q.options?.find((o) => o.value === x)?.label ?? x).join(', ');
  if (typeof v === 'number') return `${v}${q.unit ? ' ' + q.unit : ''}`;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return q.options?.find((o) => o.value === v)?.label ?? String(v);
}

/** Record an answer (and apply its configuration effects). Mutates the given project/draft. */
export function answerQuestion(project: EdenProject, questionId: string, value: AnswerValue): void {
  const q = questionById(questionId);
  project.answers[questionId] = value;
  if (q?.apply && value !== 'undecided') q.apply(project, value);
}

export interface SystemRecommendation {
  systemId: string;
  reason: string;
}

/** Systems worth considering given the answers so far. Nothing is added until approved. */
export function recommendSystems(project: EdenProject): SystemRecommendation[] {
  const a = project.answers;
  const out: SystemRecommendation[] = [];
  const add = (systemId: string, reason: string) => {
    if (!out.some((r) => r.systemId === systemId)) out.push({ systemId, reason });
  };
  add('map-designer', 'Every game with a world needs a map.');
  if (is(a, 'perspective', 'top-down', 'isometric')) {
    add('top-down-camera', 'You chose a top-down or isometric view.');
    add('click-to-move', 'Click-to-move is the usual control for top-down games.');
  }
  if (is(a, 'teams', 'two', 'many')) add('teams', 'Players play in opposing teams.');
  if (is(a, 'symmetry', 'rotate-180', 'mirror-x', 'mirror-y')) add('symmetry', 'You want both halves of the map to be fair.');
  if (genreHas(a, 'moba', 'mmorpg-moba')) {
    add('lanes-minions', 'MOBAs send minion waves down lanes.');
    add('turrets-structures', 'MOBAs defend lanes with turrets and a base.');
    add('monster-camps', 'Neutral monster camps give players something to fight between waves.');
  }
  if (genreHas(a, 'mmorpg', 'mmorpg-moba', 'action-rpg', 'adventure')) {
    add('monster-camps', 'Your world needs creatures to fight.');
    add('loot', 'RPGs reward players with items.');
    add('vendors', 'Players spend gold at shops.');
  }
  if (genreHas(a, 'moba', 'mmorpg', 'mmorpg-moba', 'action-rpg', 'arena')) {
    add('basic-combat', 'Your genre is built around fighting.');
    add('progression', 'Players earn experience and gold.');
    add('world-rules', 'Rules decide rewards, respawns and victory.');
  }
  if (is(a, 'modes', 'multiple')) add('game-modes', 'You plan several game modes.');
  if (is(a, 'persistent', 'yes')) add('persistent-world', 'Your world keeps existing between sessions.');
  if (is(a, 'multiplayerType', 'online', 'both')) add('online-multiplayer', 'Online play needs hosting and networking guidance.');
  add('art-direction', 'Decide the look early so placeholder art can match it.');
  return out;
}

/**
 * Approve a system. Adds only the minimal foundation the system needs (for example the first
 * map, two teams, or a gold currency). Mutates the project/draft.
 */
export function enableSystem(project: EdenProject, systemId: string, now = new Date()): void {
  project.systems[systemId] = { status: 'enabled', decidedAt: now.toISOString() };
  switch (systemId) {
    case 'map-designer':
      if (project.maps.length === 0) {
        const map = createMap('Main map');
        project.maps.push(map);
        if (project.modes.length === 0) project.modes.push({ id: createId('mod'), name: 'Main mode', mapId: map.id, settings: {} });
        applySymmetryAnswer(project);
      }
      break;
    case 'teams':
      if (project.teams.length === 0) project.teams.push(...defaultTeams());
      for (const m of project.maps) {
        if (Object.keys(m.symmetry.teamMap).length === 0 && project.teams.length >= 2) {
          m.symmetry.teamMap = { [project.teams[0].id]: project.teams[1].id, [project.teams[1].id]: project.teams[0].id };
        }
      }
      break;
    case 'progression':
      if (project.currencies.length === 0) project.currencies.push(...defaultCurrencies());
      break;
    case 'symmetry':
      applySymmetryAnswer(project, true);
      break;
    case 'click-to-move':
      if (project.playerExperience.movement === 'undecided') project.playerExperience.movement = 'click-to-move';
      break;
    case 'top-down-camera':
      project.playerExperience.camera.style = project.playerExperience.camera.style ?? 'top-down';
      break;
    case 'art-direction':
      if (project.visualProfiles.length === 0) {
        const v = defaultVisualProfile();
        project.visualProfiles.push(v);
        project.activeVisualProfileId = v.id;
      }
      break;
    case 'game-modes':
      break;
  }
}

function applySymmetryAnswer(project: EdenProject, force = false): void {
  const s = project.answers.symmetry;
  const enabled = project.systems.symmetry?.status === 'enabled';
  if (!force && !enabled) return;
  for (const m of project.maps) {
    if (s === 'rotate-180' || s === 'mirror-x' || s === 'mirror-y') {
      m.symmetry.type = s;
      if (m.symmetry.mode === 'off') m.symmetry.mode = 'guided';
    } else if (force && m.symmetry.mode === 'off') m.symmetry.mode = 'guided';
    if (Object.keys(m.symmetry.teamMap).length === 0 && project.teams.length >= 2) {
      m.symmetry.teamMap = { [project.teams[0].id]: project.teams[1].id, [project.teams[1].id]: project.teams[0].id };
    }
  }
}

export function declineSystem(project: EdenProject, systemId: string, now = new Date()): void {
  project.systems[systemId] = { status: 'declined', decidedAt: now.toISOString() };
}
