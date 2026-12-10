/**
 * Universal rule system: WHEN (trigger) -> IF (conditions) -> THEN (actions).
 *
 * Scope hierarchy (broad -> specific): project, game mode, map, zone, entity.
 * - A rule applies to everything inside its scope.
 * - A more specific rule may *override* a broader one by naming it in `overrides`; within the
 *   specific rule's scope the broader rule is then replaced. Outside that scope it still applies.
 * - Rules at the same scope never silently replace each other: potential contradictions are
 *   reported by `validateRules` as conflicts.
 */
import { createId } from './ids.js';
import { pointInGeometry } from './geometry.js';
import type { EdenProject, EntityInstance, GameMap, PropertyBag, PropertyValue, Rule, RuleScope } from './schema.js';
import { defaultRegistry, type Registry, type RuleParamDef, type RuntimeId } from './registry.js';

export const SCOPE_ORDER: RuleScope['level'][] = ['project', 'mode', 'map', 'zone', 'entity'];

export function scopeRank(scope: RuleScope): number {
  return SCOPE_ORDER.indexOf(scope.level);
}

export function scopeLabel(scope: RuleScope, project: EdenProject): string {
  switch (scope.level) {
    case 'project':
      return 'Whole project';
    case 'mode':
      return `Game mode "${project.modes.find((m) => m.id === scope.modeId)?.name ?? 'missing'}"`;
    case 'map':
      return `Map "${project.maps.find((m) => m.id === scope.mapId)?.name ?? 'missing'}"`;
    case 'zone': {
      for (const m of project.maps) {
        const z = m.zones.find((z) => z.id === scope.zoneId);
        if (z) return `Zone "${z.name}"`;
      }
      return 'Zone (missing)';
    }
    case 'entity': {
      if (scope.templateId) return `Every "${project.templates.find((t) => t.id === scope.templateId)?.name ?? 'missing'}"`;
      for (const m of project.maps) {
        const e = m.entities.find((e) => e.id === scope.entityId);
        if (e) return `Entity "${e.name ?? e.typeId}"`;
      }
      return 'Entity (missing)';
    }
  }
}

export function createRule(scope: RuleScope, partial: Partial<Rule> = {}): Rule {
  return {
    id: createId('rul'),
    name: 'New rule',
    enabled: true,
    scope,
    trigger: { type: 'entity.died', params: { subjectType: 'monster' } },
    conditionMode: 'all',
    conditions: [],
    actions: [],
    ...partial,
  };
}

/** Ready-made starting points shown in the rule editor. */
export const RULE_RECIPES: { id: string; label: string; build: (scope: RuleScope) => Rule }[] = [
  {
    id: 'monster-bounty',
    label: 'Reward players for killing monsters',
    build: (scope) =>
      createRule(scope, {
        name: 'Monster bounty',
        trigger: { type: 'entity.died', params: { subjectType: 'monster' } },
        conditions: [{ type: 'killer.isPlayer', params: {} }],
        actions: [
          { type: 'currency.award', params: { currencyId: 'gold', amount: 40, recipient: 'killer' } },
          { type: 'xp.grant', params: { amount: 60, recipient: 'killer' } },
        ],
      }),
  },
  {
    id: 'zone-welcome',
    label: 'Show a message when a player enters a zone',
    build: (scope) =>
      createRule(scope, {
        name: 'Zone message',
        trigger: { type: 'zone.entered', params: { zoneId: null, subjectType: 'player' } },
        actions: [{ type: 'message.show', params: { text: 'You entered the zone.' } }],
      }),
  },
  {
    id: 'base-destroyed',
    label: 'End the match when a base structure is destroyed',
    build: (scope) =>
      createRule(scope, {
        name: 'Victory',
        trigger: { type: 'entity.died', params: { subjectType: 'structure' } },
        actions: [{ type: 'match.end', params: { winner: 'other-team' } }],
      }),
  },
  {
    id: 'timed-announcement',
    label: 'Announce something at a match time',
    build: (scope) =>
      createRule(scope, {
        name: 'Announcement',
        trigger: { type: 'match.time', params: { seconds: 60, repeatEvery: 0 } },
        actions: [{ type: 'message.show', params: { text: 'One minute has passed.' } }],
      }),
  },
];

function paramText(def: RuleParamDef | undefined, value: PropertyValue, project: EdenProject): string {
  if (value === null || value === undefined || value === '') return '(not set)';
  if (!def) return String(value);
  if (def.type === 'enum') return def.options?.find((o) => o.value === value)?.label ?? String(value);
  if (def.type === 'ref') return refName(def.refKind, value, project);
  if (def.unit === 's') return `${value} s`;
  if (def.unit === '%') return `${value}%`;
  return String(value);
}

export function refName(kind: RuleParamDef['refKind'], value: PropertyValue, project: EdenProject): string {
  const id = String(value);
  switch (kind) {
    case 'currency':
      return project.currencies.find((c) => c.id === id)?.name ?? `${id} (missing)`;
    case 'lootTable':
      return project.lootTables.find((c) => c.id === id)?.name ?? `${id} (missing)`;
    case 'buff':
      return project.buffs.find((c) => c.id === id)?.name ?? `${id} (missing)`;
    case 'template':
      return project.templates.find((c) => c.id === id)?.name ?? `${id} (missing)`;
    case 'team':
      return project.teams.find((c) => c.id === id)?.name ?? `${id} (missing)`;
    case 'item':
      return project.items.find((c) => c.id === id)?.name ?? `${id} (missing)`;
    case 'zone':
      for (const m of project.maps) {
        const z = m.zones.find((z) => z.id === id);
        if (z) return z.name;
      }
      return `${id} (missing)`;
    case 'path':
      for (const m of project.maps) {
        const p = m.paths.find((p) => p.id === id);
        if (p) return p.name;
      }
      return `${id} (missing)`;
    case 'entity':
      for (const m of project.maps) {
        const e = m.entities.find((e) => e.id === id);
        if (e) return e.name ?? e.typeId;
      }
      return `${id} (missing)`;
    default:
      return id;
  }
}

/** Plain-language description: "WHEN a unit dies (a monster) IF ... THEN ...". */
export function describeRule(rule: Rule, project: EdenProject, registry: Registry = defaultRegistry): string {
  const t = registry.trigger(rule.trigger.type);
  const trig = t
    ? `${t.label}${t.params.length ? ' (' + t.params.map((p) => `${p.label.toLowerCase()}: ${paramText(p, rule.trigger.params[p.key] ?? p.default, project)}`).join(', ') + ')' : ''}`
    : `unknown trigger "${rule.trigger.type}"`;
  const conds = rule.conditions.map((c) => {
    const d = registry.condition(c.type);
    const base = d ? d.label : `unknown condition "${c.type}"`;
    const params = d?.params.length ? ' (' + d.params.map((p) => paramText(p, c.params[p.key] ?? p.default, project)).join(', ') + ')' : '';
    return `${c.negate ? 'NOT ' : ''}${base}${params}`;
  });
  const acts = rule.actions.map((a) => {
    const d = registry.action(a.type);
    if (!d) return `unknown action "${a.type}"`;
    return `${d.label} (${d.params.map((p) => `${p.label.toLowerCase()}: ${paramText(p, a.params[p.key] ?? p.default, project)}`).join(', ')})`;
  });
  return `WHEN ${trig}${conds.length ? ` IF ${conds.join(rule.conditionMode === 'all' ? ' AND ' : ' OR ')}` : ''} THEN ${acts.length ? acts.join(', ') : 'nothing yet'}`;
}

export interface RuntimeSupportReport {
  supported: boolean;
  unsupported: string[];
}

export function ruleRuntimeSupport(rule: Rule, runtime: RuntimeId, registry: Registry = defaultRegistry): RuntimeSupportReport {
  const unsupported: string[] = [];
  const t = registry.trigger(rule.trigger.type);
  if (!t?.runtime[runtime]) unsupported.push(`trigger "${t?.label ?? rule.trigger.type}"`);
  for (const c of rule.conditions) {
    const d = registry.condition(c.type);
    if (!d?.runtime[runtime]) unsupported.push(`condition "${d?.label ?? c.type}"`);
  }
  for (const a of rule.actions) {
    const d = registry.action(a.type);
    if (!d?.runtime[runtime]) unsupported.push(`action "${d?.label ?? a.type}"`);
  }
  return { supported: unsupported.length === 0, unsupported };
}

export type RuleTarget =
  | { kind: 'map'; mapId: string }
  | { kind: 'zone'; mapId: string; zoneId: string }
  | { kind: 'entity'; mapId: string; entityId: string };

export interface EffectiveRule {
  rule: Rule;
  origin: string;
  status: 'active' | 'overridden' | 'disabled';
  overriddenBy?: string;
}

function ruleAppliesTo(rule: Rule, target: RuleTarget, project: EdenProject, map: GameMap, entity?: EntityInstance): boolean {
  const s = rule.scope;
  switch (s.level) {
    case 'project':
      return true;
    case 'mode':
      return project.modes.some((m) => m.id === s.modeId && m.mapId === map.id);
    case 'map':
      return s.mapId === map.id;
    case 'zone': {
      if (target.kind === 'map') return false;
      if (target.kind === 'zone') return target.zoneId === s.zoneId;
      const z = map.zones.find((z) => z.id === s.zoneId);
      return !!(z && entity && pointInGeometry(entity.position, z.geometry));
    }
    case 'entity':
      if (target.kind !== 'entity' || !entity) return false;
      return (s.entityId && s.entityId === entity.id) || (!!s.templateId && s.templateId === entity.templateId);
  }
}

/**
 * The rules that apply to a map, zone or entity, with where they come from and whether a more
 * specific rule replaces them. This powers the "where does this rule come from?" explanations.
 */
export function effectiveRules(project: EdenProject, target: RuleTarget): EffectiveRule[] {
  const map = project.maps.find((m) => m.id === target.mapId);
  if (!map) return [];
  const entity = target.kind === 'entity' ? map.entities.find((e) => e.id === target.entityId) : undefined;
  const applicable = project.rules.filter((r) => ruleAppliesTo(r, target, project, map, entity));
  applicable.sort((a, b) => scopeRank(a.scope) - scopeRank(b.scope));
  const overriddenBy = new Map<string, string>();
  for (const r of applicable) {
    if (!r.enabled || !r.overrides) continue;
    const base = applicable.find((x) => x.id === r.overrides);
    if (base && scopeRank(base.scope) < scopeRank(r.scope)) overriddenBy.set(base.id, r.id);
  }
  return applicable.map((rule) => ({
    rule,
    origin: scopeLabel(rule.scope, project),
    status: !rule.enabled ? 'disabled' : overriddenBy.has(rule.id) ? 'overridden' : 'active',
    overriddenBy: overriddenBy.get(rule.id),
  }));
}

export interface RuleIssue {
  ruleId: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

function checkRef(kind: RuleParamDef['refKind'], value: PropertyValue, project: EdenProject): boolean {
  if (value === null || value === undefined || value === '') return true; // empty handled separately
  const id = String(value);
  switch (kind) {
    case 'currency':
      return project.currencies.some((c) => c.id === id);
    case 'lootTable':
      return project.lootTables.some((c) => c.id === id);
    case 'buff':
      return project.buffs.some((c) => c.id === id);
    case 'template':
      return project.templates.some((c) => c.id === id);
    case 'team':
      return project.teams.some((c) => c.id === id);
    case 'item':
      return project.items.some((c) => c.id === id);
    case 'zone':
      return project.maps.some((m) => m.zones.some((z) => z.id === id));
    case 'path':
      return project.maps.some((m) => m.paths.some((p) => p.id === id));
    case 'entity':
      return project.maps.some((m) => m.entities.some((e) => e.id === id));
    default:
      return true;
  }
}

const REQUIRED_REFS = new Set(['currencyId', 'lootTableId', 'buffId', 'templateId']);

function scopeTargetExists(scope: RuleScope, project: EdenProject): boolean {
  switch (scope.level) {
    case 'project':
      return true;
    case 'mode':
      return project.modes.some((m) => m.id === scope.modeId);
    case 'map':
      return project.maps.some((m) => m.id === scope.mapId);
    case 'zone':
      return project.maps.some((m) => m.zones.some((z) => z.id === scope.zoneId));
    case 'entity':
      return scope.templateId
        ? project.templates.some((t) => t.id === scope.templateId)
        : project.maps.some((m) => m.entities.some((e) => e.id === scope.entityId));
  }
}

function sameScope(a: RuleScope, b: RuleScope): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

const EXCLUSIVE_ACTIONS = new Set(['respawn.schedule', 'match.end']);

/** Validate every rule: unknown vocabulary, missing references, impossible conditions, conflicts. */
export function validateRules(project: EdenProject, registry: Registry = defaultRegistry): RuleIssue[] {
  const issues: RuleIssue[] = [];
  for (const rule of project.rules) {
    const push = (severity: RuleIssue['severity'], message: string) => issues.push({ ruleId: rule.id, severity, message });
    if (!scopeTargetExists(rule.scope, project)) push('error', `The ${rule.scope.level} this rule belongs to no longer exists.`);
    const t = registry.trigger(rule.trigger.type);
    if (!t) {
      push('error', `Unknown trigger "${rule.trigger.type}".`);
      continue;
    }
    const provided = new Set(t.provides);
    const checkParams = (defs: RuleParamDef[], params: PropertyBag, what: string) => {
      for (const d of defs) {
        const v = params[d.key];
        if (d.type === 'ref' && !checkRef(d.refKind, v ?? null, project)) push('error', `${what}: ${d.label} refers to something that no longer exists.`);
        if (d.type === 'ref' && REQUIRED_REFS.has(d.key) && (v === null || v === undefined || v === '')) push('error', `${what}: choose a ${d.label.toLowerCase()}.`);
        if (typeof v === 'number' && ((d.min !== undefined && v < d.min) || (d.max !== undefined && v > d.max))) {
          push('warning', `${what}: ${d.label} is outside the usual range.`);
        }
      }
    };
    checkParams(t.params, rule.trigger.params, `When "${t.label}"`);
    if (rule.trigger.type.startsWith('zone.') && !rule.trigger.params.zoneId && rule.scope.level !== 'zone') {
      push('error', 'Choose which zone this rule watches, or attach the rule to a zone.');
    }
    for (const c of rule.conditions) {
      const d = registry.condition(c.type);
      if (!d) {
        push('error', `Unknown condition "${c.type}".`);
        continue;
      }
      for (const req of d.requires) {
        if (!provided.has(req)) push('error', `"${d.label}" cannot be checked when ${t.label}: there is no ${req}.`);
      }
      checkParams(d.params, c.params, `If "${d.label}"`);
    }
    if (rule.actions.length === 0) push('warning', 'This rule does nothing yet. Add at least one action.');
    for (const a of rule.actions) {
      const d = registry.action(a.type);
      if (!d) {
        push('error', `Unknown action "${a.type}".`);
        continue;
      }
      for (const req of d.requires) if (!provided.has(req)) push('error', `"${d.label}" needs a ${req}, which ${t.label} does not provide.`);
      const recipient = a.params.recipient ?? a.params.target;
      if ((recipient === 'killer' || recipient === 'killer-team') && !provided.has('killer')) {
        push('error', `"${d.label}" goes to the killer, but ${t.label} has no killer.`);
      }
      if (recipient === 'player' && !provided.has('player')) push('error', `"${d.label}" targets the player, but ${t.label} has no player.`);
      checkParams(d.params, a.params, `Then "${d.label}"`);
    }
    for (const rt of ['unity'] as RuntimeId[]) {
      const rep = ruleRuntimeSupport(rule, rt, registry);
      if (!rep.supported) push('info', `Not executable in ${rt === 'unity' ? 'Unity' : 'the simulation'} yet: ${rep.unsupported.join(', ')}. It is kept as data and shown as unavailable at runtime.`);
    }
    if (rule.overrides) {
      const base = project.rules.find((r) => r.id === rule.overrides);
      if (!base) push('error', 'This rule replaces a rule that no longer exists.');
      else if (scopeRank(base.scope) >= scopeRank(rule.scope)) push('error', `It can only replace a rule from a broader scope ("${base.name}" is not broader).`);
    }
  }
  // conflicts between enabled rules at the same scope with the same trigger
  const enabled = project.rules.filter((r) => r.enabled);
  for (let i = 0; i < enabled.length; i++) {
    for (let j = i + 1; j < enabled.length; j++) {
      const a = enabled[i];
      const b = enabled[j];
      if (!sameScope(a.scope, b.scope)) continue;
      if (a.trigger.type !== b.trigger.type || JSON.stringify(a.trigger.params) !== JSON.stringify(b.trigger.params)) continue;
      if (a.conditions.length || b.conditions.length) {
        if (JSON.stringify(a.conditions) !== JSON.stringify(b.conditions)) continue;
      }
      for (const aa of a.actions) {
        if (!EXCLUSIVE_ACTIONS.has(aa.type)) continue;
        const bb = b.actions.find((x) => x.type === aa.type);
        if (bb && JSON.stringify(aa.params) !== JSON.stringify(bb.params)) {
          const msg = `"${a.name}" and "${b.name}" both ${registry.action(aa.type)?.label ?? aa.type} on the same event with different settings. Only one can win; make one of them more specific or merge them.`;
          issues.push({ ruleId: a.id, severity: 'warning', message: msg });
          issues.push({ ruleId: b.id, severity: 'warning', message: msg });
        }
      }
      if (JSON.stringify(a.actions) === JSON.stringify(b.actions) && JSON.stringify(a.conditions) === JSON.stringify(b.conditions)) {
        issues.push({ ruleId: b.id, severity: 'warning', message: `"${b.name}" duplicates "${a.name}"; its actions would run twice.` });
      }
    }
  }
  return issues;
}
