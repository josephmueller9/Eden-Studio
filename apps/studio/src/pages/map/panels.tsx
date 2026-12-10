import { useMemo, useState } from 'react';
import {
  createId,
  createMap,
  createMissingCounterpart,
  defaultRegistry,
  describeImpact,
  findReferences,
  getElement,
  acceptGhost,
  reviewSymmetry,
  type DrawTarget,
  type EdenProject,
  type ElementRef,
  type GameMap,
  type MapLayer,
  type SemanticCategory,
  type SymmetryGhost,
  type SymmetryMode,
  type SymmetryType,
} from '@eden/core';
import { Help, Modal, NumberInput, RuntimeBadge, TextInput, useConfirm } from '../../components/common';
import { db } from '../../lib/db';
import { downloadBlob } from '../../lib/download';
import type { DesignerSettings, Tool } from './MapDesigner';

type Commit = (label: string, fn: (p: EdenProject, m: GameMap, g: SymmetryGhost[]) => ElementRef[] | void) => ElementRef[];

// ------------------------------------------------------------------ tool options

export function ToolPanel({
  project,
  map,
  tool,
  settings,
  setSettings,
  setTool,
}: {
  project: EdenProject;
  map: GameMap;
  tool: Tool;
  settings: DesignerSettings;
  setSettings: (fn: (s: DesignerSettings) => DesignerSettings) => void;
  setTool: (t: Tool) => void;
}) {
  const [catEditor, setCatEditor] = useState(false);
  const set = (patch: Partial<DesignerSettings>) => setSettings((s) => ({ ...s, ...patch }));
  const drawing = ['brush', 'pencil', 'eraser', 'fill', 'rect', 'ellipse', 'polygon'].includes(tool);
  const isTarget = (t: DrawTarget) =>
    t.kind === settings.target.kind && (t.kind === 'category' ? t.categoryId === (settings.target as { categoryId: string }).categoryId : t.zoneType === (settings.target as { zoneType: string }).zoneType);
  const areaCats = project.categories.filter((c) => c.kind === 'area' && c.surface !== 'zone');
  const zoneCats = project.categories.filter((c) => c.kind === 'area' && c.surface === 'zone');

  return (
    <div className="col" data-testid="tool-panel">
      {tool === 'select' && <Help help="Click an element to select it. Drag to move. Use the corner handles to resize and the round handle to rotate. Arrow keys nudge, Delete removes, Ctrl+D duplicates." />}
      {tool === 'pan' && <Help help="Drag to move around. Scroll or pinch to zoom." />}
      {tool === 'measure' && <Help help="Drag between two points to measure the distance in meters." />}
      {tool === 'eyedropper' && <Help help="Click something on the map to pick its category, zone type, entity or path settings." />}
      {(tool === 'brush' || tool === 'eraser') && (
        <label className="field">
          <span className="lbl">
            {tool === 'brush' ? 'Brush' : 'Eraser'} width: {settings.brushWidth} m
          </span>
          <input type="range" min={0.5} max={30} step={0.5} value={settings.brushWidth} onChange={(e) => set({ brushWidth: Number(e.target.value) })} data-testid="brush-width" />
        </label>
      )}
      {tool === 'eraser' && (
        <>
          <label className="row small">
            <input type="checkbox" checked={settings.eraseCategoryOnly} onChange={(e) => set({ eraseCategoryOnly: e.target.checked })} /> Only erase the selected category
          </label>
          <label className="row small">
            <input type="checkbox" checked={settings.eraseZones} onChange={(e) => set({ eraseZones: e.target.checked })} /> Also erase zones
          </label>
        </>
      )}
      {drawing && tool !== 'eraser' && (
        <label className="row small" title="Painting replaces other area categories underneath (so each spot has one meaning).">
          <input type="checkbox" checked={settings.paintOver} onChange={(e) => set({ paintOver: e.target.checked })} /> Paint over other areas
        </label>
      )}
      {drawing && (
        <>
          <div className="row">
            <h3 className="grow" style={{ margin: 0 }}>
              Areas
            </h3>
            <button className="btn small" onClick={() => setCatEditor(true)} data-testid="manage-categories">
              Categories…
            </button>
          </div>
          {areaCats.map((c) => (
            <div
              key={c.id}
              className={`listrow ${isTarget({ kind: 'category', categoryId: c.id }) ? 'selected' : ''}`}
              onClick={() => set({ target: { kind: 'category', categoryId: c.id } })}
              data-testid={`target-${c.id}`}
            >
              <span className="swatch" style={{ background: c.color }} />
              <span className="grow">{c.name}</span>
              <span className="tiny muted">{c.surface}</span>
            </div>
          ))}
          <h3 style={{ marginTop: 6 }}>Zones</h3>
          {zoneCats.map((c) => (
            <div key={c.id} className={`listrow ${isTarget({ kind: 'category', categoryId: c.id }) ? 'selected' : ''}`} onClick={() => set({ target: { kind: 'category', categoryId: c.id } })}>
              <span className="swatch" style={{ background: c.color }} />
              <span className="grow">{c.name}</span>
              <span className="tiny muted">ground zone</span>
            </div>
          ))}
          {defaultRegistry.zoneTypes().map((z) => (
            <div
              key={z.id}
              className={`listrow ${isTarget({ kind: 'zone', zoneType: z.id }) ? 'selected' : ''}`}
              onClick={() => set({ target: { kind: 'zone', zoneType: z.id } })}
              data-testid={`target-zone-${z.id}`}
            >
              <span className="swatch" style={{ background: z.color, opacity: 0.6 }} />
              <span className="grow">{z.label}</span>
              <RuntimeBadge runtime={z.runtime} compact />
            </div>
          ))}
        </>
      )}
      {tool === 'entity' && <EntityPalette project={project} settings={settings} set={set} />}
      {tool === 'path' && (
        <>
          <label className="field">
            <span className="lbl">Path kind</span>
            <select value={settings.path.kind} onChange={(e) => set({ path: { ...settings.path, kind: e.target.value as DesignerSettings['path']['kind'] } })}>
              <option value="lane">Lane (minions follow it)</option>
              <option value="patrol">Patrol route</option>
              <option value="custom">Custom path</option>
            </select>
          </label>
          <label className="field">
            <span className="lbl">Team</span>
            <select value={settings.path.team ?? ''} onChange={(e) => set({ path: { ...settings.path, team: e.target.value || undefined } })}>
              <option value="">— any —</option>
              {project.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="row small">
            <input type="checkbox" checked={settings.path.loop} onChange={(e) => set({ path: { ...settings.path, loop: e.target.checked } })} /> Loop
          </label>
          <Help help="Click to add points along the route, then double-click or press Enter. Minion spawners use a lane through their Lane property." />
        </>
      )}
      <hr style={{ border: 'none', borderTop: '1px solid var(--line)', width: '100%' }} />
      <label className="row small">
        <input type="checkbox" checked={settings.showGrid} onChange={(e) => set({ showGrid: e.target.checked })} /> Show grid ({map.gridSize} m)
      </label>
      <label className="row small">
        <input type="checkbox" checked={settings.showRanges} onChange={(e) => set({ showRanges: e.target.checked })} /> Show ranges of the selected entity
      </label>
      {catEditor && <CategoryEditor project={project} map={map} onClose={() => setCatEditor(false)} onPick={(id) => (set({ target: { kind: 'category', categoryId: id } }), setTool(tool))} />}
    </div>
  );
}

function EntityPalette({ project, settings, set }: { project: EdenProject; settings: DesignerSettings; set: (p: Partial<DesignerSettings>) => void }) {
  const types = defaultRegistry.entityTypes();
  const groups = [...new Set(types.map((t) => t.group))];
  const type = defaultRegistry.entityType(settings.entity.typeId);
  return (
    <div className="col" data-testid="entity-palette">
      {project.templates.length > 0 && (
        <>
          <h3>Templates</h3>
          {project.templates.map((t) => {
            const tt = defaultRegistry.entityType(t.typeId);
            return (
              <div
                key={t.id}
                className={`listrow ${settings.entity.templateId === t.id ? 'selected' : ''}`}
                onClick={() => set({ entity: { typeId: t.typeId, templateId: t.id, team: t.team } })}
                data-testid={`palette-template-${t.id}`}
              >
                <span className="swatch" style={{ background: tt?.color, borderRadius: '50%' }} />
                <span className="grow">{t.name}</span>
                {t.team && <span className="badge">{project.teams.find((x) => x.id === t.team)?.name ?? t.team}</span>}
              </div>
            );
          })}
        </>
      )}
      {groups.map((g) => (
        <div key={g}>
          <h3 style={{ textTransform: 'capitalize', marginTop: 6 }}>{g}</h3>
          {types
            .filter((t) => t.group === g)
            .map((t) => (
              <div
                key={t.id}
                className={`listrow ${settings.entity.typeId === t.id && !settings.entity.templateId ? 'selected' : ''}`}
                onClick={() => set({ entity: { typeId: t.id, team: settings.entity.team } })}
                title={t.description}
                data-testid={`palette-${t.id}`}
              >
                <span className="swatch" style={{ background: t.color, borderRadius: '50%', color: 'white', fontSize: 11, display: 'grid', placeItems: 'center' }}>
                  {t.glyph}
                </span>
                <span className="grow">{t.label}</span>
                <RuntimeBadge runtime={t.runtime} compact />
              </div>
            ))}
        </div>
      ))}
      {type?.teamed && !settings.entity.templateId && (
        <label className="field">
          <span className="lbl">Team for new {type.label.toLowerCase()}s</span>
          <select value={settings.entity.team ?? ''} onChange={(e) => set({ entity: { ...settings.entity, team: e.target.value || undefined } })} data-testid="palette-team">
            <option value="">— neutral —</option>
            {project.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ categories

export function CategoryEditor({ project, map, onClose, onPick }: { project: EdenProject; map: GameMap; onClose: () => void; onPick?: (id: string) => void }) {
  const [confirmNode, confirm] = useConfirm();
  const [editing, setEditing] = useState<string | null>(null);
  const editCat = (id: string, label: string, fn: (c: SemanticCategory) => void) =>
    updateProject(label, (p) => {
      const c = p.categories.find((x) => x.id === id);
      if (c) fn(c);
    });
  return (
    <Modal title="Semantic categories" onClose={onClose} testId="category-editor" wide>
      {confirmNode}
      <Help help="A category gives a color its meaning. Area categories become ground, walls, water or decoration; entity categories turn imported regions into placed entities; ignored colors stay only in the reference image." />
      <table className="list">
        <thead>
          <tr>
            <th>Color</th>
            <th>Name</th>
            <th>Meaning</th>
            <th>Used</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {project.categories.map((c) => {
            const used = project.maps.reduce((n, m) => n + m.shapes.filter((s) => s.categoryId === c.id).length + m.zones.filter((z) => z.properties.categoryId === c.id).length, 0);
            return (
              <tr key={c.id}>
                <td>
                  <input type="color" value={c.color} onChange={(e) => editCat(c.id, '~Change category color', (x) => void (x.color = e.target.value))} />
                </td>
                <td>
                  <TextInput value={c.name} onChange={(v) => editCat(c.id, 'Rename category', (x) => void (x.name = v))} />
                </td>
                <td className="small">
                  {c.kind === 'area' ? `Area: ${c.surface}` : c.kind === 'entity' ? `Entity: ${defaultRegistry.entityType(c.entityTypeId ?? '')?.label ?? '?'}` : 'Ignored'}
                  {c.surface === 'zone' && ` (${defaultRegistry.zoneType(c.zoneType ?? '')?.label ?? c.zoneType})`}
                </td>
                <td className="small">{used}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button className="btn small" onClick={() => setEditing(editing === c.id ? null : c.id)}>
                    Edit
                  </button>{' '}
                  {onPick && c.kind === 'area' && (
                    <button className="btn small" onClick={() => (onPick(c.id), onClose())}>
                      Draw
                    </button>
                  )}{' '}
                  <button
                    className="btn small danger"
                    onClick={() =>
                      confirm({
                        title: `Delete category "${c.name}"?`,
                        message:
                          used > 0
                            ? `${used} area(s) use this category. They will be deleted with it. To keep them, first change their category (Fill tool or the inspector).`
                            : 'No areas use this category.',
                        impact: used > 0 ? [`${used} area(s) on the maps`] : undefined,
                        confirmLabel: 'Delete category',
                        danger: true,
                        onConfirm: () =>
                          updateProject('Delete category', (p) => {
                            p.categories = p.categories.filter((x) => x.id !== c.id);
                            for (const m of p.maps) {
                              m.shapes = m.shapes.filter((s) => s.categoryId !== c.id);
                              m.zones = m.zones.filter((z) => z.properties.categoryId !== c.id);
                            }
                          }),
                      })
                    }
                  >
                    ✕
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {editing && <CategoryForm cat={project.categories.find((c) => c.id === editing)!} onChange={(label, fn) => editCat(editing, label, fn)} />}
      <button
        className="btn"
        style={{ marginTop: 10 }}
        data-testid="add-category"
        onClick={() => {
          const id = createId('cat');
          updateProject('Add category', (p) => void p.categories.push({ id, name: 'New category', color: '#a0a0ff', kind: 'area', surface: 'walkable', properties: {} }));
          setEditing(id);
        }}
      >
        + Add custom category
      </button>
      <p className="small muted" style={{ marginTop: 8 }}>
        Map: {map.name}
      </p>
    </Modal>
  );
}

function CategoryForm({ cat, onChange }: { cat: SemanticCategory; onChange: (label: string, fn: (c: SemanticCategory) => void) => void }) {
  return (
    <div className="card flat" style={{ marginTop: 10 }} data-testid="category-form">
      <h3>{cat.name}</h3>
      <div className="grid2">
        <label className="field">
          <span className="lbl">Kind</span>
          <select value={cat.kind} onChange={(e) => onChange('Change category kind', (c) => void (c.kind = e.target.value as SemanticCategory['kind']))}>
            <option value="area">Area (geometry)</option>
            <option value="entity">Entity (each region becomes an entity)</option>
            <option value="ignore">Ignore (decorative / reference only)</option>
          </select>
        </label>
        {cat.kind === 'area' && (
          <label className="field">
            <span className="lbl">Surface</span>
            <select value={cat.surface ?? 'walkable'} onChange={(e) => onChange('Change category surface', (c) => void (c.surface = e.target.value as SemanticCategory['surface']))}>
              <option value="walkable">Walkable ground</option>
              <option value="blocking">Blocking (wall, cliff, trees)</option>
              <option value="water">Water (not walkable)</option>
              <option value="decorative">Decorative (no gameplay effect)</option>
              <option value="zone">Gameplay zone on walkable ground</option>
            </select>
          </label>
        )}
        {cat.kind === 'area' && cat.surface === 'zone' && (
          <label className="field">
            <span className="lbl">Zone type</span>
            <select value={cat.zoneType ?? 'custom'} onChange={(e) => onChange('Change category zone type', (c) => void (c.zoneType = e.target.value))}>
              {defaultRegistry.zoneTypes().map((z) => (
                <option key={z.id} value={z.id}>
                  {z.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {cat.kind === 'area' && cat.surface === 'blocking' && (
          <label className="field">
            <span className="lbl">Height (m)</span>
            <NumberInput value={Number(cat.properties.height ?? 3)} min={0.1} max={100} onChange={(v) => onChange('Change category height', (c) => void (c.properties = { ...c.properties, height: v }))} />
          </label>
        )}
        {cat.kind === 'entity' && (
          <label className="field">
            <span className="lbl">Becomes entity type</span>
            <select value={cat.entityTypeId ?? ''} onChange={(e) => onChange('Change category entity type', (c) => void (c.entityTypeId = e.target.value))}>
              <option value="">— choose —</option>
              {defaultRegistry.entityTypes().map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span className="lbl">Description</span>
          <TextInput value={cat.description ?? ''} onChange={(v) => onChange('Describe category', (c) => void (c.description = v))} />
        </label>
      </div>
    </div>
  );
}

// Categories/layers live on the project; the panels use the store's update directly.
import { update as storeUpdate } from '../../lib/store';
function updateProject(label: string, fn: (p: EdenProject) => void) {
  storeUpdate(label, (d) => fn(d as unknown as EdenProject));
}

// ------------------------------------------------------------------ layers

export function LayersPanel({ project, map, commit, settings, setSettings }: { project: EdenProject; map: GameMap; commit: Commit; settings: DesignerSettings; setSettings: (fn: (s: DesignerSettings) => DesignerSettings) => void }) {
  const [confirmNode, confirm] = useConfirm();
  const editLayer = (id: string, label: string, fn: (l: MapLayer) => void) => commit(label, (_p, m) => void fn(m.layers.find((l) => l.id === id)!));
  const count = (l: MapLayer) =>
    map.shapes.filter((s) => s.layerId === l.id).length + map.entities.filter((s) => s.layerId === l.id).length + map.zones.filter((s) => s.layerId === l.id).length + map.paths.filter((s) => s.layerId === l.id).length;
  const layers = [...map.layers].reverse();
  return (
    <div className="col" data-testid="layers-panel">
      {confirmNode}
      <Help help="Layers drawn last appear on top. Hide a layer to see underneath it, lock it to protect it from edits. The active layer receives new elements of its kind." />
      {layers.map((l) => {
        const idx = map.layers.indexOf(l);
        return (
          <div key={l.id} className={`card flat ${settings.activeLayerId === l.id ? 'selected' : ''}`} style={{ padding: 8, marginBottom: 0, borderColor: settings.activeLayerId === l.id ? 'var(--brand)' : undefined }} data-testid={`layer-${l.kind}`}>
            <div className="row">
              <input type="radio" name="active-layer" checked={settings.activeLayerId === l.id} onChange={() => setSettings((s) => ({ ...s, activeLayerId: l.id }))} title="Active layer" />
              <div className="grow">
                <TextInput value={l.name} onChange={(v) => editLayer(l.id, 'Rename layer', (x) => void (x.name = v))} />
              </div>
              <button className={`btn small ${l.visible ? '' : 'active'}`} onClick={() => editLayer(l.id, l.visible ? 'Hide layer' : 'Show layer', (x) => void (x.visible = !x.visible))} title={l.visible ? 'Hide' : 'Show'} data-testid={`layer-visible-${l.kind}`}>
                {l.visible ? '👁' : '—'}
              </button>
              <button className={`btn small ${l.locked ? 'active' : ''}`} onClick={() => editLayer(l.id, l.locked ? 'Unlock layer' : 'Lock layer', (x) => void (x.locked = !x.locked))} title={l.locked ? 'Unlock' : 'Lock'} data-testid={`layer-lock-${l.kind}`}>
                {l.locked ? '🔒' : '🔓'}
              </button>
            </div>
            <div className="row small" style={{ marginTop: 4 }}>
              <span className="muted">
                {l.kind} · {count(l)} item(s)
              </span>
              <input type="range" min={0.1} max={1} step={0.05} value={l.opacity} style={{ flex: 1 }} onChange={(e) => editLayer(l.id, '~Layer opacity', (x) => void (x.opacity = Number(e.target.value)))} title="Opacity" />
              <button className="btn small ghost" disabled={idx === map.layers.length - 1} onClick={() => commit('Move layer up', (_p, m) => void m.layers.splice(idx, 2, m.layers[idx + 1], m.layers[idx]))}>
                ▲
              </button>
              <button className="btn small ghost" disabled={idx === 0} onClick={() => commit('Move layer down', (_p, m) => void m.layers.splice(idx - 1, 2, m.layers[idx], m.layers[idx - 1]))}>
                ▼
              </button>
              {l.kind === 'custom' && (
                <button
                  className="btn small ghost"
                  onClick={() =>
                    confirm({
                      title: `Delete layer "${l.name}"?`,
                      message: count(l) ? `Its ${count(l)} item(s) are moved to the standard layer of their kind; nothing is deleted.` : 'The layer is empty.',
                      confirmLabel: 'Delete layer',
                      onConfirm: () =>
                        commit('Delete layer', (_p, m) => {
                          const fallback = (k: MapLayer['kind']) => m.layers.find((x) => x.kind === k)?.id ?? m.layers[0].id;
                          m.shapes.forEach((s) => s.layerId === l.id && (s.layerId = fallback('terrain')));
                          m.zones.forEach((s) => s.layerId === l.id && (s.layerId = fallback('zones')));
                          m.paths.forEach((s) => s.layerId === l.id && (s.layerId = fallback('paths')));
                          m.entities.forEach((s) => s.layerId === l.id && (s.layerId = fallback('entities')));
                          m.layers = m.layers.filter((x) => x.id !== l.id);
                        }),
                    })
                  }
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        );
      })}
      <button
        className="btn"
        data-testid="add-layer"
        onClick={() => {
          const id = createId('lyr');
          commit('Add layer', (_p, m) => void m.layers.push({ id, name: `Layer ${m.layers.length + 1}`, kind: 'custom', visible: true, locked: false, opacity: 1 }));
          setSettings((s) => ({ ...s, activeLayerId: id }));
        }}
      >
        + Add layer
      </button>
      <div className="small muted">Project: {project.name}</div>
    </div>
  );
}

// ------------------------------------------------------------------ symmetry

export function SymmetryPanel({ project, map, commit, select }: { project: EdenProject; map: GameMap; commit: Commit; select: (r: ElementRef) => void }) {
  const s = map.symmetry;
  const review = useMemo(() => reviewSymmetry(map), [map]);
  const set = (label: string, fn: (sym: GameMap['symmetry']) => void) => commit(label, (_p, m) => void fn(m.symmetry));
  const modes: [SymmetryMode, string, string][] = [
    ['off', 'Off', 'Edit freely; no counterparts are suggested.'],
    ['guided', 'Guided', 'Shows the mirrored counterpart as a ghost. Accept it, place it elsewhere, or dismiss it. Nothing changes until you decide.'],
    ['automatic', 'Automatic', 'Counterparts are created and kept in sync automatically.'],
  ];
  const overrideKeys: { key: string; label: string }[] = [
    { key: 'entity', label: 'All entities' },
    { key: 'path', label: 'Paths' },
    { key: 'zone', label: 'Zones' },
    { key: 'shape', label: 'All areas' },
    ...project.categories.filter((c) => c.kind === 'area').map((c) => ({ key: c.id, label: `Area: ${c.name}` })),
    ...defaultRegistry.entityTypes().map((t) => ({ key: `type:${t.id}`, label: `Entity: ${t.label}` })),
  ];
  return (
    <div className="col" data-testid="symmetry-panel">
      <label className="field">
        <span className="lbl">Symmetry</span>
        <select value={s.type} onChange={(e) => set('Change symmetry type', (x) => void (x.type = e.target.value as SymmetryType))} data-testid="symmetry-type">
          <option value="rotate-180">180° rotation (point symmetry)</option>
          <option value="mirror-x">Mirror left ↔ right</option>
          <option value="mirror-y">Mirror top ↔ bottom</option>
        </select>
      </label>
      <div className="col" role="radiogroup" aria-label="Symmetry mode">
        {modes.map(([m, label, help]) => (
          <label key={m} className={`listrow ${s.mode === m ? 'selected' : ''}`} data-testid={`symmetry-mode-${m}`}>
            <input type="radio" checked={s.mode === m} onChange={() => set(`Symmetry ${label.toLowerCase()}`, (x) => void (x.mode = m))} />
            <span>
              <strong>{label}</strong>
              <div className="tiny muted">{help}</div>
            </span>
          </label>
        ))}
      </div>
      <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <label className="field">
          <span className="lbl">Origin X (m)</span>
          <NumberInput value={s.origin.x} onChange={(v) => set('Move symmetry origin', (x) => void (x.origin = { x: v, y: x.origin.y }))} testId="symmetry-origin-x" />
        </label>
        <label className="field">
          <span className="lbl">Origin Y (m)</span>
          <NumberInput value={s.origin.y} onChange={(v) => set('Move symmetry origin', (x) => void (x.origin = { x: x.origin.x, y: v }))} />
        </label>
      </div>
      <div className="row">
        <button className="btn small" onClick={() => set('Center symmetry origin', (x) => void (x.origin = { x: map.width / 2, y: map.height / 2 }))}>
          Center on map
        </button>
        <label className="field" style={{ flex: 1 }}>
          <span className="lbl">Tolerance (m)</span>
          <NumberInput value={s.tolerance} min={0} max={10} onChange={(v) => set('Change symmetry tolerance', (x) => void (x.tolerance = v))} />
        </label>
      </div>
      <Help help="Symmetry is exact math: every point is transformed around the origin. It never guesses." detail="Use 180° rotation for two-team MOBA maps so both bases have the same lane lengths and the same angles of approach." />

      <h3>Counterpart teams</h3>
      {project.teams.length < 2 && <div className="small muted">Add at least two teams to map blue structures to red ones.</div>}
      {project.teams.map((t) => (
        <label key={t.id} className="row small">
          <span className="swatch" style={{ background: t.color }} /> {t.name} becomes
          <select value={s.teamMap[t.id] ?? ''} onChange={(e) => set('Change team mapping', (x) => void (e.target.value ? (x.teamMap = { ...x.teamMap, [t.id]: e.target.value }) : delete x.teamMap[t.id]))}>
            <option value="">same team</option>
            {project.teams.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
      ))}
      {project.templates.length > 0 && <h3>Counterpart templates</h3>}
      {project.templates.map((t) => (
        <label key={t.id} className="row small">
          {t.name} becomes
          <select
            value={s.templateMap[t.id] ?? ''}
            onChange={(e) => set('Change template mapping', (x) => void (e.target.value ? (x.templateMap = { ...x.templateMap, [t.id]: e.target.value }) : delete x.templateMap[t.id]))}
          >
            <option value="">same template</option>
            {project.templates
              .filter((o) => o.typeId === t.typeId)
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
          </select>
        </label>
      ))}

      <details>
        <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>
          Per-category and per-operation behavior
        </summary>
        {overrideKeys.map((o) => (
          <label key={o.key} className="row small" style={{ marginTop: 4 }}>
            <span className="grow">{o.label}</span>
            <select value={s.overrides[o.key] ?? ''} onChange={(e) => set('Change symmetry override', (x) => void (e.target.value ? (x.overrides = { ...x.overrides, [o.key]: e.target.value as SymmetryMode }) : delete x.overrides[o.key]))}>
              <option value="">default ({s.mode})</option>
              <option value="off">off</option>
              <option value="guided">guided</option>
              <option value="automatic">automatic</option>
            </select>
          </label>
        ))}
      </details>

      <h3 style={{ marginTop: 8 }}>Review</h3>
      <div data-testid="symmetry-review">
        {review.deviations.length === 0 && review.unpaired.length === 0 && <div className="notice ok small">Everything that should be symmetric is.</div>}
        {review.deviations.map((d) => (
          <div key={d.groupId} className="listrow" style={{ alignItems: 'flex-start' }}>
            <span className="grow small">{d.description}</span>
            <button className="btn small" onClick={() => select({ kind: d.kind, id: d.counterpartId })}>
              Show
            </button>
            <button
              className="btn small"
              onClick={() =>
                commit('Make exactly symmetric', (p, m) => {
                  const src = getElement(m, { kind: d.kind, id: d.sourceId });
                  if (src) acceptGhost(p, m, { id: createId('gst'), kind: 'resync', sourceId: d.sourceId, sourceKind: d.kind, preview: { kind: d.kind, item: src } as never, label: '' });
                })
              }
            >
              Fix
            </button>
          </div>
        ))}
        {review.unpaired.length > 0 && (
          <>
            <div className="small muted" style={{ marginTop: 6 }}>
              {review.unpaired.length} element(s) have no counterpart:
            </div>
            {review.unpaired.slice(0, 40).map((u) => (
              <div key={u.id} className="listrow">
                <span className="grow small">
                  {u.kind}: {u.name}
                </span>
                <button className="btn small" onClick={() => select({ kind: u.kind, id: u.id })}>
                  Show
                </button>
                <button className="btn small" onClick={() => commit('Create counterpart', (_p, m) => void createMissingCounterpart(m, { kind: u.kind, id: u.id }))}>
                  Create counterpart
                </button>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ map settings

export function MapPanel({ project, map, commit, onImport, onSwitchMap }: { project: EdenProject; map: GameMap; commit: Commit; onImport: () => void; onSwitchMap: (id: string) => void }) {
  const [confirmNode, confirm] = useConfirm();
  const [w, setW] = useState(map.width);
  const [h, setH] = useState(map.height);
  const set = (label: string, fn: (m: GameMap) => void) => commit(label, (_p, m) => void fn(m));
  const downloadAsset = async (assetId: string, fallbackName: string) => {
    const a = await db.getAsset(assetId);
    if (a) downloadBlob(new Blob([a.bytes], { type: a.mime }), a.name || fallbackName);
  };
  return (
    <div className="col" data-testid="map-panel">
      {confirmNode}
      {project.maps.length > 1 && (
        <label className="field">
          <span className="lbl">Map</span>
          <select value={map.id} onChange={(e) => onSwitchMap(e.target.value)}>
            {project.maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        <span className="lbl">Map name</span>
        <TextInput value={map.name} onChange={(v) => set('Rename map', (m) => void (m.name = v))} />
      </label>
      <button className="btn primary" onClick={onImport} data-testid="open-import-2">
        Import a map image…
      </button>
      <h3>Size and scale</h3>
      <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <label className="field">
          <span className="lbl">Width (m)</span>
          <NumberInput value={w} min={4} max={5000} onChange={setW} testId="map-width" />
        </label>
        <label className="field">
          <span className="lbl">Height (m)</span>
          <NumberInput value={h} min={4} max={5000} onChange={setH} testId="map-height" />
        </label>
      </div>
      {(w !== map.width || h !== map.height) && (
        <button
          className="btn"
          onClick={() =>
            confirm({
              title: 'Change map size?',
              message: 'The map bounds change; nothing on the map is moved or scaled. Content outside the new bounds stays but is not used by the game.',
              confirmLabel: 'Change size',
              onConfirm: () => set('Resize map', (m) => void ((m.width = w), (m.height = h))),
            })
          }
        >
          Apply size {w} × {h} m
        </button>
      )}
      <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <label className="field">
          <span className="lbl">Grid (m)</span>
          <NumberInput value={map.gridSize} min={0.1} max={50} onChange={(v) => set('Change grid size', (m) => void (m.gridSize = v))} />
        </label>
        <label className="field">
          <span className="lbl">Snap to grid</span>
          <input type="checkbox" checked={map.snapToGrid} onChange={(e) => set('Toggle grid snapping', (m) => void (m.snapToGrid = e.target.checked))} data-testid="snap-toggle" />
        </label>
      </div>
      <label className="field">
        <span className="lbl">Empty space means</span>
        <select value={map.baseSurface} onChange={(e) => set('Change base surface', (m) => void (m.baseSurface = e.target.value as GameMap['baseSurface']))}>
          <option value="void">Nothing (only painted ground is walkable)</option>
          <option value="walkable">Walkable ground everywhere</option>
        </select>
      </label>
      <Help help="A character 1.8 m tall is about the height of a door. Use Measure (M) to check distances, such as lane widths." />
      {map.reference && (
        <>
          <h3>Original image</h3>
          <label className="row small">
            <input type="checkbox" checked={map.reference.visible} onChange={(e) => set('Toggle reference image', (m) => void (m.reference!.visible = e.target.checked))} data-testid="reference-visible" /> Show
            original image overlay
          </label>
          <label className="field">
            <span className="lbl">Overlay opacity</span>
            <input type="range" min={0.05} max={1} step={0.05} value={map.reference.opacity} onChange={(e) => set('~Reference opacity', (m) => void (m.reference!.opacity = Number(e.target.value)))} />
          </label>
          <button className="btn small" onClick={() => downloadAsset(map.reference!.assetId, 'map-source.png')} data-testid="download-source">
            Download original image
          </button>
        </>
      )}
      {map.imports.length > 0 && (
        <>
          <h3>Imports</h3>
          {map.imports.map((r) => (
            <div key={r.id} className="small listrow">
              <span className="grow">
                {r.fileName} · {new Date(r.importedAt).toLocaleString()} · {r.createdShapeIds.length} areas, {r.createdEntityIds.length} entities
              </span>
              <button className="btn small" onClick={() => downloadAsset(r.assetId, r.fileName)}>
                Source
              </button>
            </div>
          ))}
        </>
      )}
      <h3>Maps in this project</h3>
      {project.maps.map((m) => (
        <div key={m.id} className={`listrow ${m.id === map.id ? 'selected' : ''}`} onClick={() => onSwitchMap(m.id)}>
          <span className="grow">{m.name}</span>
          <span className="tiny muted">
            {m.width}×{m.height} m
          </span>
        </div>
      ))}
      <div className="row">
        <button
          className="btn small"
          onClick={() => {
            const nm = createMap(`Map ${project.maps.length + 1}`);
            commit('Add map', (p) => void p.maps.push(nm));
            onSwitchMap(nm.id);
          }}
        >
          + New map
        </button>
        {project.maps.length > 1 && (
          <button
            className="btn small danger"
            onClick={() => {
              const refs = findReferences(project, 'map', map.id);
              confirm({
                title: `Delete map "${map.name}"?`,
                message: `Its ${map.shapes.length} areas, ${map.entities.length} entities, ${map.paths.length} paths and ${map.zones.length} zones are deleted (you can undo).`,
                impact: refs.length ? [describeImpact(refs)] : undefined,
                confirmLabel: 'Delete map',
                danger: true,
                onConfirm: () => {
                  const other = project.maps.find((m) => m.id !== map.id)!;
                  commit('Delete map', (p) => {
                    p.maps = p.maps.filter((m) => m.id !== map.id);
                    for (const mode of p.modes) if (mode.mapId === map.id) mode.mapId = other.id;
                  });
                  onSwitchMap(other.id);
                },
              });
            }}
          >
            Delete this map
          </button>
        )}
      </div>
    </div>
  );
}
