import { describe, expect, it } from 'vitest';
import { createRule, describeRule, effectiveRules, RULE_RECIPES, validateRules } from '../src/index.js';
import { arenaProject, entity } from './helpers.js';

describe('rules', () => {
  it('describes rules in plain language', () => {
    const { project } = arenaProject();
    const r = RULE_RECIPES[0].build({ level: 'project' });
    expect(describeRule(r, project)).toBe(
      'WHEN a unit dies (what: a monster) IF the killer is a player THEN award currency (currency: Gold, amount: 40, who receives it: the killer), grant experience (amount: 60, who receives it: the killer)',
    );
  });

  it('reports impossible conditions, missing references and unsupported parts', () => {
    const { project } = arenaProject();
    project.rules.push(
      createRule({ level: 'project' }, {
        id: 'r1',
        trigger: { type: 'zone.entered', params: { zoneId: null, subjectType: 'player' } },
        conditions: [{ type: 'killer.isPlayer', params: {} }],
        actions: [{ type: 'loot.roll', params: { lootTableId: 'nope', recipient: 'killer' } }],
      }),
      createRule({ level: 'project' }, { id: 'r2', trigger: { type: 'boss.phase', params: { hpPercent: 50 } }, actions: [{ type: 'message.show', params: { text: 'x' } }] }),
    );
    const issues = validateRules(project);
    const r1 = issues.filter((i) => i.ruleId === 'r1').map((i) => i.message).join('\n');
    expect(r1).toMatch(/cannot be checked/);
    expect(r1).toMatch(/no longer exists/);
    expect(r1).toMatch(/Choose which zone/);
    expect(r1).toMatch(/has no killer/);
    expect(issues.some((i) => i.ruleId === 'r2' && i.severity === 'info' && /Not executable in Unity/.test(i.message))).toBe(true);
  });

  it('detects conflicting rules at the same scope', () => {
    const { project } = arenaProject();
    const base = { trigger: { type: 'entity.died', params: { subjectType: 'monster' } } };
    project.rules.push(
      createRule({ level: 'project' }, { ...base, id: 'a', name: 'A', actions: [{ type: 'respawn.schedule', params: { delay: 10 } }] }),
      createRule({ level: 'project' }, { ...base, id: 'b', name: 'B', actions: [{ type: 'respawn.schedule', params: { delay: 30 } }] }),
    );
    expect(validateRules(project).filter((i) => /Only one can win/.test(i.message))).toHaveLength(2);
  });

  it('explains rule origin and overrides across the hierarchy', () => {
    const { project, map } = arenaProject();
    const wolf = entity(map, 'monster', 5, 5, { name: 'Wolf' });
    const general = createRule({ level: 'project' }, { id: 'general', name: 'Bounty', actions: [{ type: 'xp.grant', params: { amount: 10, recipient: 'killer' } }] });
    const special = createRule({ level: 'entity', entityId: wolf.id }, { id: 'special', name: 'Wolf bounty', overrides: 'general', actions: [{ type: 'xp.grant', params: { amount: 99, recipient: 'killer' } }] });
    project.rules.push(general, special);
    const eff = effectiveRules(project, { kind: 'entity', mapId: map.id, entityId: wolf.id });
    expect(eff.map((e) => [e.rule.id, e.status, e.origin])).toEqual([
      ['general', 'overridden', 'Whole project'],
      ['special', 'active', 'Entity "Wolf"'],
    ]);
    const other = entity(map, 'monster', 30, 30, { name: 'Bear' });
    const eff2 = effectiveRules(project, { kind: 'entity', mapId: map.id, entityId: other.id });
    expect(eff2.map((e) => [e.rule.id, e.status])).toEqual([['general', 'active']]);
  });
});
