import { useEffect, useMemo, useState } from 'react';
import {
  createRule,
  defaultRegistry,
  describeRule,
  RULE_RECIPES,
  ruleRuntimeSupport,
  SCOPE_ORDER,
  scopeLabel,
  scopeRank,
  validateRules,
  type EdenProject,
  type Rule,
  type RuleAction,
  type RuleCondition,
  type RuleParamDef,
  type RuleScope,
  type PropertyBag,
  type PropertyValue,
} from '@eden/core';
import { update, useProject } from '../lib/store';
import { navigate, projectHref } from '../lib/router';
import { Help, PropertyInput, RuntimeBadge, TextInput, useConfirm } from '../components/common';

function defaults(params: RuleParamDef[]): PropertyBag {
  const out: PropertyBag = {};
  for (const p of params) out[p.key] = p.default;
  return out;
}

export function Rules({ focusRuleId }: { focusRuleId?: string }) {
  const project = useProject()!;
  const [confirmNode, confirm] = useConfirm();
  const [level, setLevel] = useState<'all' | RuleScope['level']>('all');
  const issues = useMemo(() => validateRules(project), [project]);

  // "new:<scope>" creates a rule for the scope that sent us here (for example an entity inspector)
  useEffect(() => {
    if (!focusRuleId?.startsWith('new:')) return;
    let scope: RuleScope = { level: 'project' };
    try {
      scope = JSON.parse(decodeURIComponent(focusRuleId.slice(4))) as RuleScope;
    } catch {
      /* keep project scope */
    }
    const rule = createRule(scope, { name: 'New rule', actions: [] });
    update('Add rule', (d) => void d.rules.push(rule));
    navigate(projectHref(project.id, 'rules', rule.id));
  }, [focusRuleId, project.id]);

  const selected = project.rules.find((r) => r.id === focusRuleId);
  const list = [...project.rules].filter((r) => level === 'all' || r.scope.level === level).sort((a, b) => scopeRank(a.scope) - scopeRank(b.scope));

  const add = (rule: Rule) => {
    update(`Add rule: ${rule.name}`, (d) => void d.rules.push(rule));
    navigate(projectHref(project.id, 'rules', rule.id));
  };

  return (
    <div className="page" style={{ maxWidth: 1200 }}>
      {confirmNode}
      <h1>6. World rules</h1>
      <Help
        help="Rules say what happens: WHEN something happens, IF conditions hold, THEN do actions. Rules are data, not code. A rule for a zone or entity can replace a broader rule."
        detail="Rules apply from broad to specific: project → game mode → map → zone → entity. A more specific rule can override a broader one, so a boss can give a different reward than ordinary monsters."
      />
      <div className="grid2" style={{ gridTemplateColumns: 'minmax(260px, 1fr) minmax(0, 2fr)', alignItems: 'start' }}>
        <div className="card" style={{ padding: 10 }}>
          <div className="row">
            <select value={level} onChange={(e) => setLevel(e.target.value as typeof level)} style={{ flex: 1 }}>
              <option value="all">All scopes</option>
              {SCOPE_ORDER.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <div className="col" style={{ marginTop: 8 }} data-testid="rule-list">
            {list.length === 0 && <div className="small muted">No rules yet. Start from a recipe below.</div>}
            {list.map((r) => {
              const ri = issues.filter((i) => i.ruleId === r.id);
              const sim = ruleRuntimeSupport(r, 'sim');
              return (
                <div key={r.id} className={`listrow ${r.id === focusRuleId ? 'selected' : ''}`} onClick={() => navigate(projectHref(project.id, 'rules', r.id))} data-testid="rule-row">
                  <span className="grow">
                    <span style={{ opacity: r.enabled ? 1 : 0.5 }}>{r.name}</span>
                    <div className="tiny muted">{scopeLabel(r.scope, project)}</div>
                  </span>
                  {!sim.supported && <span className="badge danger">not executable</span>}
                  {ri.some((i) => i.severity === 'error') && <span className="badge danger">!</span>}
                  {!r.enabled && <span className="badge">off</span>}
                </div>
              );
            })}
          </div>
          <h3 style={{ marginTop: 12 }}>Start from a recipe</h3>
          {RULE_RECIPES.map((rc) => (
            <button key={rc.id} className="btn small" style={{ width: '100%', marginBottom: 4, justifyContent: 'flex-start' }} onClick={() => add(rc.build({ level: 'project' }))} data-testid={`recipe-${rc.id}`}>
              + {rc.label}
            </button>
          ))}
          <button className="btn small" style={{ width: '100%' }} onClick={() => add(createRule({ level: 'project' }, { name: 'New rule' }))} data-testid="add-empty-rule">
            + Empty rule
          </button>
        </div>
        <div>
          {selected ? (
            <RuleEditor
              key={selected.id}
              project={project}
              rule={selected}
              issues={issues.filter((i) => i.ruleId === selected.id)}
              onDelete={() => {
                const dependents = project.rules.filter((r) => r.overrides === selected.id);
                confirm({
                  title: `Delete rule "${selected.name}"?`,
                  message: 'The rule stops applying everywhere.',
                  impact: dependents.map((d) => `"${d.name}" overrides this rule and will no longer replace anything`),
                  confirmLabel: 'Delete rule',
                  danger: true,
                  onConfirm: () => {
                    update('Delete rule', (d) => {
                      d.rules = d.rules.filter((r) => r.id !== selected.id);
                      for (const r of d.rules) if (r.overrides === selected.id) delete r.overrides;
                    });
                    navigate(projectHref(project.id, 'rules'));
                  },
                });
              }}
            />
          ) : (
            <div className="card flat muted">Select a rule to edit it, or create one.</div>
          )}
          {issues.filter((i) => !project.rules.some((r) => r.id === i.ruleId)).length > 0 && <div className="notice warn">Some rule issues refer to rules that no longer exist.</div>}
        </div>
      </div>
    </div>
  );
}

function RuleEditor({ project, rule, issues, onDelete }: { project: EdenProject; rule: Rule; issues: ReturnType<typeof validateRules>; onDelete: () => void }) {
  const reg = defaultRegistry;
  const edit = (label: string, fn: (r: Rule) => void) =>
    update(label, (d) => {
      const r = d.rules.find((x) => x.id === rule.id);
      if (r) fn(r as Rule);
    });
  const trigger = reg.trigger(rule.trigger.type);
  const sim = ruleRuntimeSupport(rule, 'sim');
  const unity = ruleRuntimeSupport(rule, 'unity');
  const mapId = rule.scope.level === 'map' ? rule.scope.mapId : project.maps[0]?.id;
  const broader = project.rules.filter((r) => r.id !== rule.id && scopeRank(r.scope) < scopeRank(rule.scope));

  return (
    <div className="card" data-testid="rule-editor">
      <div className="row">
        <div className="grow">
          <TextInput value={rule.name} onChange={(v) => edit('Rename rule', (r) => void (r.name = v))} testId="rule-name" />
        </div>
        <label className="row small">
          <input type="checkbox" checked={rule.enabled} onChange={(e) => edit(e.target.checked ? 'Enable rule' : 'Disable rule', (r) => void (r.enabled = e.target.checked))} /> Enabled
        </label>
      </div>
      <div className="rule-sentence" style={{ marginTop: 10 }} data-testid="rule-sentence">
        {describeRule(rule, project)}
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        <span className={`badge ${sim.supported ? 'ok' : 'danger'}`} title={sim.unsupported.join(', ')}>
          Browser playtest: {sim.supported ? 'runs' : 'not executable yet'}
        </span>
        <span className={`badge ${unity.supported ? 'ok' : 'danger'}`} title={unity.unsupported.join(', ')}>
          Unity: {unity.supported ? 'runs' : 'not executable yet'}
        </span>
      </div>
      {!sim.supported && <div className="notice warn small">Not executable yet: {sim.unsupported.join(', ')}. The rule is saved and validated, and playtests show it as skipped.</div>}
      {issues.map((i, k) => (
        <div key={k} className={`notice ${i.severity === 'error' ? 'danger' : i.severity === 'warning' ? 'warn' : 'info'} small`}>
          {i.message}
        </div>
      ))}

      <ScopeEditor project={project} rule={rule} edit={edit} />
      {broader.length > 0 && (
        <label className="field" style={{ marginTop: 8 }}>
          <span className="lbl">Replaces a broader rule here</span>
          <select value={rule.overrides ?? ''} onChange={(e) => edit('Change override', (r) => (e.target.value ? (r.overrides = e.target.value) : delete r.overrides))} data-testid="rule-overrides">
            <option value="">— no, it adds to them —</option>
            {broader.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({scopeLabel(b.scope, project)})
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="clause">
        <div className="kw">WHEN</div>
        <div className="row">
          <select
            value={rule.trigger.type}
            onChange={(e) => {
              const t = reg.trigger(e.target.value);
              edit('Change trigger', (r) => void (r.trigger = { type: e.target.value, params: defaults(t?.params ?? []) }));
            }}
            style={{ flex: 1 }}
            data-testid="rule-trigger"
          >
            {reg.triggers().map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
                {!t.runtime.sim && !t.runtime.unity ? ' (not executable yet)' : ''}
              </option>
            ))}
          </select>
          <RuntimeBadge runtime={trigger?.runtime} compact />
        </div>
        <Help help={trigger?.help} />
        <Params params={trigger?.params ?? []} values={rule.trigger.params} project={project} mapId={mapId} onChange={(k, v) => edit('Change trigger', (r) => void (r.trigger.params = { ...r.trigger.params, [k]: v as PropertyValue }))} />
      </div>

      <div className="clause">
        <div className="row">
          <div className="kw grow">IF</div>
          {rule.conditions.length > 1 && (
            <select value={rule.conditionMode} onChange={(e) => edit('Change condition mode', (r) => void (r.conditionMode = e.target.value as Rule['conditionMode']))} style={{ width: 180 }}>
              <option value="all">all of these are true</option>
              <option value="any">any of these is true</option>
            </select>
          )}
        </div>
        {rule.conditions.length === 0 && <div className="small muted">Always (no conditions).</div>}
        {rule.conditions.map((c, i) => (
          <ClauseRow
            key={i}
            kind="condition"
            item={c}
            project={project}
            mapId={mapId}
            onType={(t) => edit('Change condition', (r) => void (r.conditions[i] = { type: t, params: defaults(reg.condition(t)?.params ?? []) }))}
            onParam={(k, v) => edit('Change condition', (r) => void (r.conditions[i].params = { ...r.conditions[i].params, [k]: v as PropertyValue }))}
            onNegate={(n) => edit('Change condition', (r) => void ((r.conditions[i] as RuleCondition).negate = n))}
            onRemove={() => edit('Remove condition', (r) => void r.conditions.splice(i, 1))}
          />
        ))}
        <button
          className="btn small"
          onClick={() => {
            const c = reg.conditions()[0];
            edit('Add condition', (r) => void r.conditions.push({ type: c.id, params: defaults(c.params) }));
          }}
          data-testid="add-condition"
        >
          + Condition
        </button>
      </div>

      <div className="clause">
        <div className="kw">THEN</div>
        {rule.actions.length === 0 && <div className="small" style={{ color: 'var(--warn)' }}>Add at least one action.</div>}
        {rule.actions.map((a, i) => (
          <ClauseRow
            key={i}
            kind="action"
            item={a}
            project={project}
            mapId={mapId}
            onType={(t) => edit('Change action', (r) => void (r.actions[i] = { type: t, params: defaults(reg.action(t)?.params ?? []) }))}
            onParam={(k, v) => edit('Change action', (r) => void (r.actions[i].params = { ...r.actions[i].params, [k]: v as PropertyValue }))}
            onRemove={() => edit('Remove action', (r) => void r.actions.splice(i, 1))}
            onMove={(dir) =>
              edit('Reorder actions', (r) => {
                const j = i + dir;
                if (j < 0 || j >= r.actions.length) return;
                [r.actions[i], r.actions[j]] = [r.actions[j], r.actions[i]];
              })
            }
          />
        ))}
        <button
          className="btn small"
          onClick={() => {
            const a = reg.actions()[0];
            edit('Add action', (r) => void r.actions.push({ type: a.id, params: defaults(a.params) }));
          }}
          data-testid="add-action"
        >
          + Action
        </button>
      </div>
      <label className="field">
        <span className="lbl">Notes</span>
        <TextInput value={rule.notes ?? ''} onChange={(v) => edit('Edit rule notes', (r) => void (r.notes = v))} placeholder="Why this rule exists" />
      </label>
      <div className="row" style={{ marginTop: 10 }}>
        <button
          className="btn small"
          onClick={() => {
            const copy = { ...JSON.parse(JSON.stringify(rule)), id: createRule(rule.scope).id, name: `${rule.name} copy` };
            update('Duplicate rule', (d) => void d.rules.push(copy));
            navigate(projectHref(project.id, 'rules', copy.id));
          }}
        >
          Duplicate
        </button>
        <span className="spacer" />
        <button className="btn small danger" onClick={onDelete} data-testid="delete-rule">
          Delete rule
        </button>
      </div>
    </div>
  );
}

function ScopeEditor({ project, rule, edit }: { project: EdenProject; rule: Rule; edit: (label: string, fn: (r: Rule) => void) => void }) {
  const s = rule.scope;
  const allZones = project.maps.flatMap((m) => m.zones.map((z) => ({ id: z.id, name: `${z.name} (${m.name})` })));
  const allEntities = project.maps.flatMap((m) => m.entities.map((e) => ({ id: e.id, name: `${e.name ?? e.typeId} (${m.name})` })));
  const setScope = (scope: RuleScope) => edit('Change rule scope', (r) => void (r.scope = scope));
  return (
    <div className="row" style={{ marginTop: 10 }} data-testid="rule-scope">
      <span className="small" style={{ fontWeight: 600 }}>
        Applies to
      </span>
      <select
        value={s.level}
        onChange={(e) => {
          const l = e.target.value as RuleScope['level'];
          if (l === 'project') setScope({ level: 'project' });
          if (l === 'mode') setScope({ level: 'mode', modeId: project.modes[0]?.id ?? '' });
          if (l === 'map') setScope({ level: 'map', mapId: project.maps[0]?.id ?? '' });
          if (l === 'zone') setScope({ level: 'zone', zoneId: allZones[0]?.id ?? '' });
          if (l === 'entity') setScope({ level: 'entity', templateId: project.templates[0]?.id, entityId: project.templates[0] ? undefined : allEntities[0]?.id });
        }}
        style={{ width: 160 }}
      >
        <option value="project">the whole project</option>
        <option value="mode">a game mode</option>
        <option value="map">a map</option>
        <option value="zone">a zone</option>
        <option value="entity">an entity or template</option>
      </select>
      {s.level === 'mode' && (
        <select value={s.modeId} onChange={(e) => setScope({ level: 'mode', modeId: e.target.value })} style={{ flex: 1 }}>
          {project.modes.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      )}
      {s.level === 'map' && (
        <select value={s.mapId} onChange={(e) => setScope({ level: 'map', mapId: e.target.value })} style={{ flex: 1 }}>
          {project.maps.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      )}
      {s.level === 'zone' && (
        <select value={s.zoneId} onChange={(e) => setScope({ level: 'zone', zoneId: e.target.value })} style={{ flex: 1 }}>
          {allZones.length === 0 && <option value="">No zones yet</option>}
          {allZones.map((z) => (
            <option key={z.id} value={z.id}>
              {z.name}
            </option>
          ))}
        </select>
      )}
      {s.level === 'entity' && (
        <select
          value={s.templateId ? `t:${s.templateId}` : `e:${s.entityId ?? ''}`}
          onChange={(e) => {
            const [k, id] = e.target.value.split(':');
            setScope(k === 't' ? { level: 'entity', templateId: id } : { level: 'entity', entityId: id });
          }}
          style={{ flex: 1 }}
        >
          <optgroup label="Every instance of a template">
            {project.templates.map((t) => (
              <option key={t.id} value={`t:${t.id}`}>
                {t.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="One placed entity">
            {allEntities.map((en) => (
              <option key={en.id} value={`e:${en.id}`}>
                {en.name}
              </option>
            ))}
          </optgroup>
        </select>
      )}
    </div>
  );
}

function ClauseRow({
  kind,
  item,
  project,
  mapId,
  onType,
  onParam,
  onNegate,
  onRemove,
  onMove,
}: {
  kind: 'condition' | 'action';
  item: RuleCondition | RuleAction;
  project: EdenProject;
  mapId?: string;
  onType: (t: string) => void;
  onParam: (k: string, v: unknown) => void;
  onNegate?: (n: boolean) => void;
  onRemove: () => void;
  onMove?: (dir: -1 | 1) => void;
}) {
  const reg = defaultRegistry;
  const def = kind === 'condition' ? reg.condition(item.type) : reg.action(item.type);
  const all = kind === 'condition' ? reg.conditions() : reg.actions();
  return (
    <div style={{ borderTop: '1px dashed var(--line)', padding: '6px 0' }} data-testid={`${kind}-row`}>
      <div className="row">
        {onNegate && (
          <select value={(item as RuleCondition).negate ? 'not' : 'is'} onChange={(e) => onNegate(e.target.value === 'not')} style={{ width: 80 }}>
            <option value="is">if</option>
            <option value="not">if not</option>
          </select>
        )}
        <select value={item.type} onChange={(e) => onType(e.target.value)} style={{ flex: 1 }} data-testid={`${kind}-type`}>
          {all.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
              {!d.runtime.sim && !d.runtime.unity ? ' (not executable yet)' : ''}
            </option>
          ))}
          {!def && <option value={item.type}>Unknown: {item.type}</option>}
        </select>
        <RuntimeBadge runtime={def?.runtime} compact />
        {onMove && (
          <>
            <button className="btn small ghost" onClick={() => onMove(-1)} aria-label="Move up">
              ▲
            </button>
            <button className="btn small ghost" onClick={() => onMove(1)} aria-label="Move down">
              ▼
            </button>
          </>
        )}
        <button className="btn small ghost" onClick={onRemove} aria-label="Remove">
          ✕
        </button>
      </div>
      <Help help={def?.help} />
      <Params params={def?.params ?? []} values={item.params} project={project} mapId={mapId} onChange={onParam} />
    </div>
  );
}

function Params({ params, values, project, mapId, onChange }: { params: RuleParamDef[]; values: PropertyBag; project: EdenProject; mapId?: string; onChange: (k: string, v: never) => void }) {
  if (!params.length) return null;
  return (
    <div className="grid2" style={{ marginTop: 6 }}>
      {params.map((p) => (
        <label key={p.key} className="field">
          <span className="lbl">
            {p.label} {p.unit && <span className="muted">({p.unit})</span>}
          </span>
          <PropertyInput def={p} value={values[p.key] ?? p.default} project={project} mapId={mapId} onChange={(v) => onChange(p.key, v as never)} testId={`param-${p.key}`} />
        </label>
      ))}
    </div>
  );
}
