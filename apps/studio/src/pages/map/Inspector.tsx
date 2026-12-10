import { useState } from 'react';
import {
  acceptGhost,
  counterpartsOf,
  createRule,
  defaultRegistry,
  describeImpact,
  effectiveRules,
  entityValues,
  findReferences,
  geometryArea,
  getElement,
  polylineLength,
  resolveEntityProperties,
  simplifyRing,
  smoothRing,
  templateFromInstance,
  unionGeometry,
  createId,
  type EdenProject,
  type ElementRef,
  type EntityInstance,
  type GameMap,
  type MapPath,
  type MapShape,
  type MapZone,
  type PropertyGroup,
  type SymmetryGhost,
  type SymmetryLink,
  type ObjectKind,
} from '@eden/core';
import { Help, NumberInput, PropertyInput, RuntimeBadge, TextInput, useGuidance } from '../../components/common';
import { navigate, projectHref } from '../../lib/router';
import { useStore, uiState } from '../../lib/store';

type Commit = (label: string, fn: (p: EdenProject, m: GameMap, g: SymmetryGhost[]) => ElementRef[] | void) => ElementRef[];
type Modify = (label: string, refs: ElementRef[], fn: (p: EdenProject, m: GameMap) => void) => void;

interface Props {
  project: EdenProject;
  map: GameMap;
  selection: ElementRef[];
  setSelection: (s: ElementRef[]) => void;
  commit: Commit;
  modify: Modify;
  onDelete: () => void;
}

const GROUP_LABELS: Record<PropertyGroup, string> = {
  identity: 'Identity',
  combat: 'Combat',
  behavior: 'Behavior',
  spawning: 'Spawning',
  rewards: 'Rewards',
  interaction: 'Interaction',
  appearance: 'Appearance',
  advanced: 'Advanced',
};

export function Inspector(props: Props) {
  const { selection, map } = props;
  if (selection.length === 0) {
    return (
      <div className="muted small" data-testid="inspector-empty">
        Nothing selected. Use the select tool (V) to pick an area, zone, path or entity. Shift-click or drag a box to select several.
      </div>
    );
  }
  if (selection.length > 1) {
    const counts: Record<string, number> = {};
    for (const s of selection) counts[s.kind] = (counts[s.kind] ?? 0) + 1;
    return (
      <div className="col" data-testid="inspector-multi">
        <h3>{selection.length} elements selected</h3>
        <div className="small muted">{Object.entries(counts).map(([k, n]) => `${n} ${k}${n > 1 ? 's' : ''}`).join(', ')}</div>
        <Help help="Drag to move them together, use the handles to resize or rotate them as a group, or press Ctrl+D to duplicate." />
        <button className="btn danger" onClick={props.onDelete}>
          Delete selected
        </button>
      </div>
    );
  }
  const ref = selection[0];
  const el = getElement(map, ref);
  if (!el) return null;
  switch (ref.kind) {
    case 'entity':
      return <EntityInspector {...props} entity={el as EntityInstance} />;
    case 'shape':
      return <ShapeInspector {...props} shape={el as MapShape} />;
    case 'zone':
      return <ZoneInspector {...props} zone={el as MapZone} />;
    case 'path':
      return <PathInspector {...props} path={el as MapPath} />;
  }
}

function SymmetryInfo({ project, map, refKind, item, commit, setSelection }: Props & { refKind: ElementRef['kind']; item: { id: string; symmetry?: SymmetryLink } }) {
  const link = item.symmetry;
  if (!link) {
    return map.symmetry.mode === 'off' ? null : <div className="small muted">No symmetric counterpart linked.</div>;
  }
  const partners = counterpartsOf(map, { kind: refKind, id: item.id });
  return (
    <div className="card flat" style={{ padding: 10, marginBottom: 0 }} data-testid="symmetry-info">
      <div className="small">
        <strong>Symmetry:</strong> {link.role === 'source' ? 'original' : 'counterpart'} ({link.transform})
        {link.deviated && <span className="badge warn" style={{ marginLeft: 6 }}>placed by hand</span>}
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        {partners.length > 0 && (
          <button className="btn small" onClick={() => setSelection([partners[0]])}>
            Select {link.role === 'source' ? 'counterpart' : 'original'}
          </button>
        )}
        {partners.length > 0 && (
          <button
            className="btn small"
            title="Move the counterpart to the exact mathematical mirror position"
            onClick={() => {
              const source = link.role === 'source' ? { kind: refKind, id: item.id } : partners[0];
              const preview = getElement(map, source);
              if (!preview) return;
              commit('Snap counterpart to exact symmetry', (p, m) => {
                acceptGhost(p, m, { id: createId('gst'), kind: 'resync', sourceId: source.id, sourceKind: source.kind, preview: { kind: source.kind, item: preview } as never, label: '' });
              });
            }}
          >
            Make exactly symmetric
          </button>
        )}
        <button
          className="btn small ghost"
          onClick={() =>
            commit('Unlink symmetry', (_p, m) => {
              const e = getElement(m, { kind: refKind, id: item.id }) as { symmetry?: SymmetryLink };
              delete e.symmetry;
            })
          }
        >
          Unlink
        </button>
      </div>
      {project.settings.guidanceLevel !== 'minimal' && (
        <div className="help" style={{ marginTop: 4 }}>
          {map.symmetry.mode === 'automatic'
            ? 'Automatic mode: changes to the original are copied to the counterpart unless it was placed by hand.'
            : 'Guided mode: changes to the original suggest an update for the counterpart; nothing changes until you accept.'}
        </div>
      )}
    </div>
  );
}

function EntityInspector(props: Props & { entity: EntityInstance }) {
  const { project, map, entity, modify, commit } = props;
  const type = defaultRegistry.entityType(entity.typeId);
  const showAdvanced = useStore(uiState, (s) => s.showAdvanced);
  const level = useGuidance();
  const ref: ElementRef = { kind: 'entity', id: entity.id };
  const resolved = resolveEntityProperties(entity, project.templates);
  const template = project.templates.find((t) => t.id === entity.templateId);
  const rules = effectiveRules(project, { kind: 'entity', mapId: map.id, entityId: entity.id });
  const refs = findReferences(project, 'entity', entity.id);
  const [newTemplateName, setNewTemplateName] = useState('');
  const edit = (label: string, fn: (e: EntityInstance) => void) =>
    modify(label, [ref], (_p, m) => {
      const e = m.entities.find((x) => x.id === entity.id)!;
      fn(e);
    });

  const groups = new Map<PropertyGroup, typeof resolved[string][]>();
  for (const r of Object.values(resolved)) {
    if (r.def.key === 'team') continue;
    if (r.def.advanced && !showAdvanced) continue;
    const list = groups.get(r.def.group) ?? [];
    list.push(r);
    groups.set(r.def.group, list);
  }
  const hiddenAdvanced = Object.values(resolved).filter((r) => r.def.advanced).length;

  return (
    <div className="col" data-testid="inspector-entity">
      <div className="row">
        <span className="swatch" style={{ background: type?.color, borderRadius: '50%', display: 'grid', placeItems: 'center', color: 'white', width: 26, height: 26, fontWeight: 700 }}>
          {type?.glyph}
        </span>
        <div className="grow">
          <div className="small muted">{type?.label ?? entity.typeId}</div>
          <TextInput value={entity.name ?? ''} onChange={(v) => edit('Rename entity', (e) => void (e.name = v))} testId="entity-name" />
        </div>
      </div>
      <RuntimeBadge runtime={type?.runtime} />
      <Help help={type?.description} />
      <label className="field">
        <span className="lbl">Template</span>
        <select
          value={entity.templateId ?? ''}
          data-testid="entity-template"
          onChange={(e) =>
            edit('Change template', (x) => {
              if (e.target.value) x.templateId = e.target.value;
              else delete x.templateId;
              const t = project.templates.find((tt) => tt.id === e.target.value);
              if (t?.team) x.team = t.team;
            })
          }
        >
          <option value="">— no template (custom values) —</option>
          {project.templates
            .filter((t) => t.typeId === entity.typeId)
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
        </select>
        <Help
          help="A template holds shared values. Changing the template updates every instance that uses it, except values overridden here."
          detail="Use one template per kind of thing (for example 'Blue outer turret') and only override what is special about a particular instance."
        />
      </label>
      <div className="row">
        {template ? (
          <>
            <button className="btn small" onClick={() => navigate(projectHref(project.id, 'data', 'templates'))}>
              Edit template
            </button>
            <button
              className="btn small"
              title="Copy the template values into this instance and stop following the template"
              onClick={() =>
                edit('Detach from template', (x) => {
                  x.overrides = { ...template.properties, ...x.overrides };
                  if (template.team && !x.team) x.team = template.team;
                  delete x.templateId;
                })
              }
            >
              Detach
            </button>
          </>
        ) : (
          <>
            <input type="text" placeholder="New template name" value={newTemplateName} onChange={(e) => setNewTemplateName(e.target.value)} style={{ flex: 1, minWidth: 120 }} />
            <button
              className="btn small"
              disabled={!newTemplateName.trim()}
              data-testid="save-template"
              onClick={() => {
                const tpl = templateFromInstance(entity, project.templates, newTemplateName.trim());
                commit('Create template from instance', (p, m) => {
                  p.templates.push(tpl);
                  const e = m.entities.find((x) => x.id === entity.id)!;
                  e.templateId = tpl.id;
                  e.overrides = {};
                });
                setNewTemplateName('');
              }}
            >
              Save as template
            </button>
          </>
        )}
      </div>
      {type?.teamed && (
        <label className="field">
          <span className="lbl">Team</span>
          <select value={entity.team ?? ''} onChange={(e) => edit('Change team', (x) => (e.target.value ? (x.team = e.target.value) : delete x.team))} data-testid="entity-team">
            <option value="">— neutral —</option>
            {project.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          {project.teams.length === 0 && <span className="help">No teams yet: add the Teams system on the Overview page.</span>}
        </label>
      )}
      <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <label className="field">
          <span className="lbl">X (m)</span>
          <NumberInput value={round(entity.position.x)} onChange={(v) => edit('Move entity', (x) => void (x.position = { x: v, y: x.position.y }))} testId="entity-x" />
        </label>
        <label className="field">
          <span className="lbl">Y (m)</span>
          <NumberInput value={round(entity.position.y)} onChange={(v) => edit('Move entity', (x) => void (x.position = { x: x.position.x, y: v }))} testId="entity-y" />
        </label>
        <label className="field">
          <span className="lbl">Facing (°)</span>
          <NumberInput value={round(entity.rotation)} onChange={(v) => edit('Rotate entity', (x) => void (x.rotation = ((v % 360) + 360) % 360))} testId="entity-rotation" />
        </label>
        <label className="field">
          <span className="lbl">Scale</span>
          <NumberInput value={entity.scale} min={0.05} max={50} onChange={(v) => edit('Scale entity', (x) => void (x.scale = v))} />
        </label>
      </div>
      <SymmetryInfo {...props} refKind="entity" item={entity} />
      {[...groups.entries()].map(([group, list]) => (
        <div key={group}>
          <h3 style={{ marginTop: 10 }}>{GROUP_LABELS[group]}</h3>
          {list.map((r) => (
            <div className="prop" key={r.def.key} data-testid={`property-${r.def.key}`}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="small" style={{ fontWeight: 600 }}>
                  {r.def.label} {r.def.unit && <span className="muted">({r.def.unit})</span>}
                </span>
                <span className="row" style={{ gap: 4 }}>
                  <RuntimeBadge runtime={r.def.runtime} compact />
                  <span
                    className={`badge src ${r.source === 'override' ? 'warn' : r.source === 'template' ? 'info' : ''}`}
                    title={r.source === 'override' ? `Overrides ${JSON.stringify(r.inheritedValue)}` : undefined}
                  >
                    {r.source === 'override' ? 'Instance' : r.source === 'template' ? 'Template' : 'Default'}
                  </span>
                </span>
              </div>
              <PropertyInput
                def={r.def}
                value={r.value}
                project={project}
                mapId={map.id}
                onChange={(v) => edit(`Change ${r.def.label}`, (x) => void (x.overrides = { ...x.overrides, [r.def.key]: v }))}
              />
              {(r.def.min !== undefined || r.def.max !== undefined) && level === 'detailed' && (
                <span className="tiny muted">
                  Range: {r.def.min ?? '−∞'} … {r.def.max ?? '∞'}
                </span>
              )}
              {r.source === 'override' && (
                <button
                  className="btn small ghost"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() =>
                    edit(`Reset ${r.def.label}`, (x) => {
                      const o = { ...x.overrides };
                      delete o[r.def.key];
                      x.overrides = o;
                    })
                  }
                >
                  ↺ Use {template ? 'template' : 'default'} value ({JSON.stringify(r.inheritedValue ?? r.def.default)})
                </button>
              )}
              <Help help={r.def.help} detail={r.def.detail} />
            </div>
          ))}
        </div>
      ))}
      {hiddenAdvanced > 0 && (
        <button className="btn small ghost" onClick={() => uiState.set((s) => ({ ...s, showAdvanced: !s.showAdvanced }))} data-testid="toggle-advanced">
          {showAdvanced ? 'Hide advanced options' : `Show ${hiddenAdvanced} advanced option(s)`}
        </button>
      )}
      <EffectiveRules project={project} rules={rules} onAdd={() => addRuleFor(project, { level: 'entity', entityId: entity.id })} />
      {refs.length > 0 && <div className="small muted">Referenced by: {describeImpact(refs)}</div>}
      <button className="btn danger" onClick={props.onDelete} data-testid="delete-selection">
        Delete entity
      </button>
    </div>
  );
}

function addRuleFor(project: EdenProject, scope: Parameters<typeof createRule>[0]) {
  const rule = createRule(scope, { name: 'New rule' });
  // created on the rules page so the developer sees the full editor
  navigate(projectHref(project.id, 'rules', `new:${encodeURIComponent(JSON.stringify(rule.scope))}`));
}

function EffectiveRules({ project, rules, onAdd }: { project: EdenProject; rules: ReturnType<typeof effectiveRules>; onAdd: () => void }) {
  return (
    <div data-testid="effective-rules">
      <h3 style={{ marginTop: 10 }}>Rules that apply here</h3>
      {rules.length === 0 && <div className="small muted">No rules apply.</div>}
      {rules.map((r) => (
        <div key={r.rule.id} className="listrow" onClick={() => navigate(projectHref(project.id, 'rules', r.rule.id))}>
          <span className="grow">
            {r.rule.name}
            <div className="tiny muted">from {r.origin}</div>
          </span>
          <span className={`badge ${r.status === 'active' ? 'ok' : r.status === 'overridden' ? 'warn' : ''}`}>{r.status}</span>
        </div>
      ))}
      <button className="btn small" onClick={onAdd} style={{ marginTop: 6 }}>
        + Add a rule here
      </button>
    </div>
  );
}

function ShapeInspector(props: Props & { shape: MapShape }) {
  const { project, map, shape, modify } = props;
  const cat = project.categories.find((c) => c.id === shape.categoryId);
  const ref: ElementRef = { kind: 'shape', id: shape.id };
  const edit = (label: string, fn: (s: MapShape) => void) =>
    modify(label, [ref], (_p, m) => {
      fn(m.shapes.find((x) => x.id === shape.id)!);
    });
  const area = geometryArea(shape.geometry);
  const verts = shape.geometry.reduce((n, g) => n + g.outer.length + g.holes.reduce((k, h) => k + h.length, 0), 0);
  return (
    <div className="col" data-testid="inspector-shape">
      <h3>Area</h3>
      <label className="field">
        <span className="lbl">Name</span>
        <TextInput value={shape.name ?? ''} onChange={(v) => edit('Rename area', (s) => void (s.name = v))} />
      </label>
      <label className="field">
        <span className="lbl">Category</span>
        <select value={shape.categoryId} onChange={(e) => edit('Change category', (s) => void (s.categoryId = e.target.value))} data-testid="shape-category">
          {project.categories
            .filter((c) => c.kind === 'area' && c.surface !== 'zone')
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>
        <Help help={cat?.description} />
      </label>
      <div className="small">
        Area: <strong>{area.toFixed(1)} m²</strong> · {shape.geometry.length} part(s) · {verts} points · source: {shape.source}
      </div>
      {cat?.surface === 'blocking' && (
        <label className="field">
          <span className="lbl">
            Height (m) <span className="badge src">{shape.properties?.height !== undefined ? 'This area' : 'Category'}</span>
          </span>
          <NumberInput
            value={Number(shape.properties?.height ?? cat.properties.height ?? 3)}
            min={0.1}
            max={100}
            onChange={(v) => edit('Change wall height', (s) => void (s.properties = { ...(s.properties ?? {}), height: v }))}
          />
        </label>
      )}
      <SymmetryInfo {...props} refKind="shape" item={shape} />
      <div className="row">
        <button
          className="btn small"
          title="Round the corners of the outline (optional smoothing)"
          onClick={() => edit('Smooth outline', (s) => void (s.geometry = unionGeometry(s.geometry.map((g) => ({ outer: smoothRing(g.outer, 1), holes: g.holes.map((h) => smoothRing(h, 1)) })))))}
        >
          Smooth outline
        </button>
        <button
          className="btn small"
          title="Remove unnecessary points (within 20 cm)"
          onClick={() => edit('Simplify outline', (s) => void (s.geometry = unionGeometry(s.geometry.map((g) => ({ outer: simplifyRing(g.outer, 0.2), holes: g.holes.map((h) => simplifyRing(h, 0.2)) })))))}
        >
          Simplify
        </button>
      </div>
      <button className="btn danger" onClick={props.onDelete} data-testid="delete-selection">
        Delete area
      </button>
    </div>
  );
}

function ZoneInspector(props: Props & { zone: MapZone }) {
  const { project, map, zone, modify } = props;
  const zt = defaultRegistry.zoneType(zone.zoneType);
  const ref: ElementRef = { kind: 'zone', id: zone.id };
  const edit = (label: string, fn: (z: MapZone) => void) =>
    modify(label, [ref], (_p, m) => {
      fn(m.zones.find((x) => x.id === zone.id)!);
    });
  const rules = effectiveRules(project, { kind: 'zone', mapId: map.id, zoneId: zone.id });
  return (
    <div className="col" data-testid="inspector-zone">
      <h3>Zone</h3>
      <label className="field">
        <span className="lbl">Name</span>
        <TextInput value={zone.name} onChange={(v) => edit('Rename zone', (z) => void (z.name = v))} testId="zone-name" />
      </label>
      <label className="field">
        <span className="lbl">Zone type</span>
        <select value={zone.zoneType} onChange={(e) => edit('Change zone type', (z) => void (z.zoneType = e.target.value))} data-testid="zone-type">
          {defaultRegistry.zoneTypes().map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <RuntimeBadge runtime={zt?.runtime} />
      <Help help={zt?.help} />
      {zt?.properties.map((d) => (
        <div className="prop" key={d.key}>
          <span className="small" style={{ fontWeight: 600 }}>
            {d.label} {d.unit && <span className="muted">({d.unit})</span>}
          </span>
          <PropertyInput def={d} value={zone.properties[d.key] ?? d.default} project={project} mapId={map.id} onChange={(v) => edit(`Change ${d.label}`, (z) => void (z.properties = { ...z.properties, [d.key]: v }))} />
          <Help help={d.help} />
        </div>
      ))}
      <label className="row small">
        <input
          type="checkbox"
          checked={zone.properties.providesGround === true}
          onChange={(e) => edit('Toggle zone ground', (z) => void (z.properties = { ...z.properties, providesGround: e.target.checked }))}
        />
        The zone itself is walkable ground
      </label>
      <div className="small">Area: {geometryArea(zone.geometry).toFixed(1)} m²</div>
      <SymmetryInfo {...props} refKind="zone" item={zone} />
      <EffectiveRules project={project} rules={rules} onAdd={() => addRuleFor(project, { level: 'zone', zoneId: zone.id })} />
      <button className="btn danger" onClick={props.onDelete} data-testid="delete-selection">
        Delete zone
      </button>
    </div>
  );
}

function PathInspector(props: Props & { path: MapPath }) {
  const { project, map, path, modify } = props;
  const ref: ElementRef = { kind: 'path', id: path.id };
  const edit = (label: string, fn: (z: MapPath) => void) =>
    modify(label, [ref], (_p, m) => {
      fn(m.paths.find((x) => x.id === path.id)!);
    });
  const refs = findReferences(project, 'path' as ObjectKind, path.id);
  return (
    <div className="col" data-testid="inspector-path">
      <h3>Path</h3>
      <label className="field">
        <span className="lbl">Name</span>
        <TextInput value={path.name} onChange={(v) => edit('Rename path', (z) => void (z.name = v))} testId="path-name" />
      </label>
      <label className="field">
        <span className="lbl">Kind</span>
        <select value={path.kind} onChange={(e) => edit('Change path kind', (z) => void (z.kind = e.target.value as MapPath['kind']))}>
          <option value="lane">Lane (minions walk it)</option>
          <option value="patrol">Patrol route</option>
          <option value="custom">Custom</option>
        </select>
      </label>
      <label className="field">
        <span className="lbl">Team</span>
        <select value={path.team ?? ''} onChange={(e) => edit('Change path team', (z) => (e.target.value ? (z.team = e.target.value) : delete z.team))}>
          <option value="">— any —</option>
          {project.teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <label className="row small">
        <input type="checkbox" checked={path.loop} onChange={(e) => edit('Toggle loop', (z) => void (z.loop = e.target.checked))} /> Loop back to the start
      </label>
      <div className="small">
        Length: <strong>{polylineLength(path.loop ? [...path.points, path.points[0]] : path.points).toFixed(1)} m</strong> · {path.points.length} points
      </div>
      <Help help="Drag points with the select tool to move them. Double-click on the line to add a point. The green point is the start." />
      <table className="list">
        <tbody>
          {path.points.map((pt, i) => (
            <tr key={i}>
              <td className="tiny muted">{i + 1}</td>
              <td>
                <NumberInput value={round(pt.x)} onChange={(v) => edit('Move path point', (z) => void (z.points[i] = { x: v, y: z.points[i].y }))} />
              </td>
              <td>
                <NumberInput value={round(pt.y)} onChange={(v) => edit('Move path point', (z) => void (z.points[i] = { x: z.points[i].x, y: v }))} />
              </td>
              <td>
                <button className="btn small ghost" disabled={path.points.length <= 2} onClick={() => edit('Remove path point', (z) => void z.points.splice(i, 1))} aria-label="Remove point">
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn small" onClick={() => edit('Reverse path', (z) => void z.points.reverse())}>
        Reverse direction
      </button>
      <SymmetryInfo {...props} refKind="path" item={path} />
      {refs.length > 0 && <div className="small muted">Used by: {describeImpact(refs)}</div>}
      <button className="btn danger" onClick={props.onDelete} data-testid="delete-selection">
        Delete path
      </button>
    </div>
  );
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export { entityValues };
