import { useState } from 'react';
import {
  createId,
  defaultMatch,
  defaultRegistry,
  ITEM_PASSIVES,
  ITEM_STATS,
  tierLadder,
  describeImpact,
  findReferences,
  templateUsage,
  type BuffDef,
  type EdenProject,
  type EntityTemplate,
  type ItemDef,
  type ItemPassiveKind,
  type MatchConfig,
  type LootTable,
  type ObjectKind,
  type PropertyGroup,
} from '@eden/core';
import { update, useProject } from '../lib/store';
import { navigate, projectHref } from '../lib/router';
import { Help, NumberInput, PropertyInput, RuntimeBadge, TextInput, useConfirm } from '../components/common';

const TABS = [
  ['templates', 'Templates'],
  ['items', 'Items'],
  ['loot', 'Loot tables'],
  ['currencies', 'Currencies'],
  ['buffs', 'Buffs'],
  ['teams', 'Teams'],
  ['modes', 'Game modes'],
  ['match', 'Match rules'],
] as const;

export function DataPage({ tab = 'templates' }: { tab?: string }) {
  const project = useProject()!;
  const [confirmNode, confirm] = useConfirm();
  const remove = (kind: ObjectKind, id: string, name: string, apply: (p: EdenProject) => void) => {
    const refs = findReferences(project, kind, id);
    confirm({
      title: `Delete "${name}"?`,
      message: refs.length ? 'Other parts of the project use it. Those references will point to nothing (undo is available).' : 'Nothing uses it.',
      impact: refs.length ? [describeImpact(refs)] : undefined,
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: () => update(`Delete ${name}`, (d) => apply(d as unknown as EdenProject)),
    });
  };
  return (
    <div className="page" style={{ maxWidth: 1100 }}>
      {confirmNode}
      <h1>Templates and game data</h1>
      <div className="row" style={{ marginBottom: 12 }}>
        {TABS.map(([id, label]) => (
          <a key={id} className={`btn small ${tab === id ? 'active' : ''}`} href={projectHref(project.id, 'data', id)} data-testid={`data-tab-${id}`}>
            {label}
          </a>
        ))}
      </div>
      {tab === 'templates' && <Templates project={project} remove={remove} />}
      {tab === 'items' && <Items project={project} remove={remove} />}
      {tab === 'loot' && <Loot project={project} remove={remove} />}
      {tab === 'currencies' && <Currencies project={project} remove={remove} />}
      {tab === 'buffs' && <Buffs project={project} remove={remove} />}
      {tab === 'teams' && <Teams project={project} remove={remove} />}
      {tab === 'match' && <MatchSettings project={project} />}
      {tab === 'modes' && <Modes project={project} remove={remove} />}
    </div>
  );
}

type Remove = (kind: ObjectKind, id: string, name: string, apply: (p: EdenProject) => void) => void;

const GROUPS: PropertyGroup[] = ['identity', 'combat', 'behavior', 'spawning', 'rewards', 'interaction', 'appearance', 'advanced'];

function Templates({ project, remove }: { project: EdenProject; remove: Remove }) {
  const [sel, setSel] = useState<string | null>(project.templates[0]?.id ?? null);
  const [newType, setNewType] = useState('monster');
  const t = project.templates.find((x) => x.id === sel);
  const edit = (label: string, fn: (t: EntityTemplate) => void) =>
    update(label, (d) => {
      const x = d.templates.find((y) => y.id === sel);
      if (x) fn(x as EntityTemplate);
    });
  return (
    <div className="grid2" style={{ gridTemplateColumns: 'minmax(220px, 1fr) minmax(0, 2fr)', alignItems: 'start' }}>
      <div className="card" style={{ padding: 10 }}>
        <Help help="A template is a reusable entity definition, such as 'Forest wolf' or 'Blue outer turret'. Instances follow the template except for values you override on the instance." />
        {project.templates.map((x) => (
          <div key={x.id} className={`listrow ${x.id === sel ? 'selected' : ''}`} onClick={() => setSel(x.id)} data-testid="template-row">
            <span className="grow">{x.name}</span>
            <span className="tiny muted">{defaultRegistry.entityType(x.typeId)?.label}</span>
          </div>
        ))}
        <div className="row" style={{ marginTop: 8 }}>
          <select value={newType} onChange={(e) => setNewType(e.target.value)} style={{ flex: 1 }}>
            {defaultRegistry.entityTypes().map((et) => (
              <option key={et.id} value={et.id}>
                {et.label}
              </option>
            ))}
          </select>
          <button
            className="btn small"
            data-testid="add-template"
            onClick={() => {
              const id = createId('tpl');
              update('Add template', (d) => void d.templates.push({ id, name: `New ${defaultRegistry.entityType(newType)?.label.toLowerCase() ?? 'template'}`, typeId: newType, properties: {} }));
              setSel(id);
            }}
          >
            + Template
          </button>
        </div>
      </div>
      {t ? (
        <div className="card" data-testid="template-editor">
          <div className="row">
            <div className="grow">
              <TextInput value={t.name} onChange={(v) => edit('Rename template', (x) => void (x.name = v))} testId="template-name" />
            </div>
            <RuntimeBadge runtime={defaultRegistry.entityType(t.typeId)?.runtime} />
          </div>
          <TemplateUsage project={project} template={t} />
          {defaultRegistry.entityType(t.typeId)?.teamed && (
            <label className="field">
              <span className="lbl">Team</span>
              <select value={t.team ?? ''} onChange={(e) => edit('Change template team', (x) => (e.target.value ? (x.team = e.target.value) : delete x.team))}>
                <option value="">— neutral —</option>
                {project.teams.map((tm) => (
                  <option key={tm.id} value={tm.id}>
                    {tm.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {GROUPS.map((g) => {
            const defs = (defaultRegistry.entityType(t.typeId)?.properties ?? []).filter((p) => p.group === g && p.key !== 'team');
            if (!defs.length) return null;
            return (
              <div key={g}>
                <h3 style={{ marginTop: 10, textTransform: 'capitalize' }}>{g}</h3>
                {defs.map((p) => {
                  const has = p.key in t.properties;
                  return (
                    <div className="prop" key={p.key} data-testid={`template-prop-${p.key}`}>
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <span className="small" style={{ fontWeight: 600 }}>
                          {p.label} {p.unit && <span className="muted">({p.unit})</span>}
                        </span>
                        <span className="row" style={{ gap: 4 }}>
                          <RuntimeBadge runtime={p.runtime} compact />
                          <span className={`badge ${has ? 'info' : ''}`}>{has ? 'Template' : 'Default'}</span>
                        </span>
                      </div>
                      <PropertyInput def={p} value={has ? t.properties[p.key] : p.default} project={project} onChange={(v) => edit(`Change ${p.label}`, (x) => void (x.properties = { ...x.properties, [p.key]: v }))} />
                      {has && (
                        <button
                          className="btn small ghost"
                          style={{ alignSelf: 'flex-start' }}
                          onClick={() =>
                            edit(`Reset ${p.label}`, (x) => {
                              const o = { ...x.properties };
                              delete o[p.key];
                              x.properties = o;
                            })
                          }
                        >
                          ↺ Default ({JSON.stringify(p.default)})
                        </button>
                      )}
                      <Help help={p.help} detail={p.detail} />
                    </div>
                  );
                })}
              </div>
            );
          })}
          <button
            className="btn danger small"
            style={{ marginTop: 10 }}
            onClick={() =>
              remove('template', t.id, t.name, (p) => {
                // keep instances behaving the same: copy the template values into them
                for (const m of p.maps)
                  for (const e of m.entities)
                    if (e.templateId === t.id) {
                      e.overrides = { ...t.properties, ...e.overrides };
                      if (t.team && !e.team) e.team = t.team;
                      delete e.templateId;
                    }
                p.templates = p.templates.filter((x) => x.id !== t.id);
              })
            }
          >
            Delete template (instances keep their values)
          </button>
        </div>
      ) : (
        <div className="card flat muted">No template selected.</div>
      )}
    </div>
  );
}

function TemplateUsage({ project, template }: { project: EdenProject; template: EntityTemplate }) {
  const usage = templateUsage(project, template.id);
  if (!usage.length) return <div className="small muted">Not used on any map yet. Place it with the entity tool.</div>;
  const overrides = new Map<string, number>();
  for (const u of usage) for (const k of Object.keys(u.entity.overrides)) overrides.set(k, (overrides.get(k) ?? 0) + 1);
  return (
    <div className="notice info small" data-testid="template-usage">
      Changes here affect <strong>{usage.length}</strong> placed instance(s)
      {overrides.size > 0 && <> — except: {[...overrides.entries()].map(([k, n]) => `${k} (overridden on ${n})`).join(', ')}</>}.{' '}
      <a href={projectHref(project.id, 'map', usage[0].mapId)} onClick={() => navigate(projectHref(project.id, 'map', usage[0].mapId))}>
        Show on map
      </a>
    </div>
  );
}

function Items({ project, remove }: { project: EdenProject; remove: Remove }) {
  const edit = (id: string, label: string, fn: (i: ItemDef) => void) => update(label, (d) => void fn(d.items.find((x) => x.id === id) as ItemDef));
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="col">
      <div className="card">
        <Help help="Items are sold by vendors and dropped by loot tables. Equipment (an item with a slot) is worn: one item per slot, buying another replaces it, and its stats count in combat. Consumables (potions) go to the bag and are used from the playtest." />
        <div className="col" data-testid="item-list">
          {project.items.map((i) => (
            <div key={i.id} className="card" style={{ padding: 8 }}>
              <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                <TextInput value={i.name} onChange={(v) => edit(i.id, 'Rename item', (x) => void (x.name = v))} />
                <span className="small muted">
                  {i.slot ? `${i.slot}${i.tier ? ` · tier ${i.tier}` : ''}` : i.consumable ? 'consumable' : 'item'} · {i.price ?? 0} gold
                  {i.requiredLevel ? ` · level ${i.requiredLevel}` : ''}
                </span>
                <span style={{ flex: 1 }} />
                <button className="btn small" onClick={() => setOpen(open === i.id ? null : i.id)} data-testid={`item-edit-${i.name}`}>
                  {open === i.id ? 'Close' : 'Edit'}
                </button>
                <button className="btn small ghost" onClick={() => remove('item', i.id, i.name, (p) => void (p.items = p.items.filter((x) => x.id !== i.id)))}>
                  ✕
                </button>
              </div>
              {open === i.id && <ItemDetail item={i} edit={(label, fn) => edit(i.id, label, fn)} />}
            </div>
          ))}
        </div>
        <button className="btn small" style={{ marginTop: 8 }} onClick={() => update('Add item', (d) => void d.items.push({ id: createId('itm'), name: 'New item', rarity: 'common', stats: {}, price: 50 }))} data-testid="add-item">
          + Item
        </button>
      </div>
      <TierSetMaker />
    </div>
  );
}

function ItemDetail({ item: i, edit }: { item: ItemDef; edit: (label: string, fn: (i: ItemDef) => void) => void }) {
  const num = (label: string, value: number, set: (x: ItemDef, v: number) => void, testId?: string, min = 0) => (
    <label className="field" style={{ minWidth: 120 }}>
      <span className="small">{label}</span>
      <NumberInput value={value} min={min} testId={testId} onChange={(v) => edit(`Change ${label.toLowerCase()}`, (x) => set(x, v))} />
    </label>
  );
  return (
    <div className="col" style={{ marginTop: 8 }}>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <label className="field">
          <span className="small">Rarity</span>
          <select value={i.rarity} onChange={(e) => edit('Change rarity', (x) => void (x.rarity = e.target.value as ItemDef['rarity']))}>
            {['common', 'uncommon', 'rare', 'epic', 'legendary'].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        {num('Price', i.price ?? 0, (x, v) => void (x.price = v))}
        <label className="field">
          <span className="small">Slot (empty = not worn)</span>
          <TextInput value={i.slot ?? ''} onChange={(v) => edit('Change slot', (x) => void (x.slot = v.trim() || undefined))} />
        </label>
        {num('Tier', i.tier ?? 0, (x, v) => void (x.tier = v || undefined))}
        {num('Required level', i.requiredLevel ?? 0, (x, v) => void (x.requiredLevel = v || undefined))}
      </div>
      <label className="field">
        <span className="small">Description</span>
        <TextInput value={i.description ?? ''} onChange={(v) => edit('Describe item', (x) => void (x.description = v))} />
      </label>
      <div className="small" style={{ fontWeight: 600 }}>Stats while worn</div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        {ITEM_STATS.map((s) => (
          <label key={s.key} className="field" style={{ minWidth: 140 }} title={s.help}>
            <span className="small">
              {s.label} {!s.simulated && <span className="badge warn" title={s.help}>not in test play yet</span>}
            </span>
            <NumberInput
              value={typeof i.stats[s.key] === 'number' ? (i.stats[s.key] as number) : 0}
              onChange={(v) => edit(`Change ${s.label}`, (x) => void (v ? (x.stats[s.key] = v) : delete x.stats[s.key]))}
            />
          </label>
        ))}
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <label className="row small">
          <input type="checkbox" checked={!!i.consumable} onChange={(e) => edit('Toggle consumable', (x) => void (x.consumable = e.target.checked ? { heal: 150, duration: 10 } : undefined))} />
          Consumable (heals when used)
        </label>
        {i.consumable && num('HP healed', i.consumable.heal, (x, v) => void (x.consumable!.heal = v))}
        {i.consumable && num('Over seconds', i.consumable.duration, (x, v) => void (x.consumable!.duration = v))}
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <label className="field">
          <span className="small">Unique passive</span>
          <select
            value={i.passive?.kind ?? ''}
            onChange={(e) => edit('Change passive', (x) => void (x.passive = e.target.value ? { kind: e.target.value as ItemPassiveKind, amount: x.passive?.amount ?? 10, threshold: 30, cooldown: 60 } : undefined))}
          >
            <option value="">None</option>
            {ITEM_PASSIVES.map((p) => (
              <option key={p.kind} value={p.kind}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        {i.passive && num(ITEM_PASSIVES.find((p) => p.kind === i.passive!.kind)?.amountLabel ?? 'Amount', i.passive.amount, (x, v) => void (x.passive!.amount = v))}
        {i.passive?.kind === 'low-hp-shield' && num('Below HP %', i.passive.threshold ?? 30, (x, v) => void (x.passive!.threshold = v))}
        {i.passive?.kind === 'low-hp-shield' && num('Cooldown s', i.passive.cooldown ?? 60, (x, v) => void (x.passive!.cooldown = v))}
      </div>
    </div>
  );
}

/** Builds tier 1..N of one slot from tier-1 stats and how much stronger each tier is. */
function TierSetMaker() {
  const [slot, setSlot] = useState('weapon');
  const [name, setName] = useState('Weapon');
  const [tiers, setTiers] = useState(10);
  const [price, setPrice] = useState(300);
  const [levelPerTier, setLevelPerTier] = useState(2);
  const [growth, setGrowth] = useState('35');
  const [stats, setStats] = useState<Record<string, number>>({ damage: 10 });
  const [fixed, setFixed] = useState<string[]>([]);
  const [perTier, setPerTier] = useState<Record<string, number>>({ moveSpeedPercent: 2 });
  const make = () => {
    const g = growth.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n));
    const items = tierLadder({ slot: slot.trim() || 'gear', name: name.trim() || 'Item', tiers: Math.max(1, Math.round(tiers)), price, levelPerTier, baseStats: stats, growth: g, fixedStats: fixed, perTierAdd: perTier });
    update(`Make ${items.length} tiers of ${name}`, (d) => void d.items.push(...items));
  };
  return (
    <div className="card" data-testid="tier-maker">
      <h3 style={{ marginTop: 0 }}>Make a tier set</h3>
      <Help help="Creates tier 1 to N of one equipment slot. Each tier is the given percent stronger than the one before (130 means tier 2 = tier 1 × 2.3). Stats you tick as 'same every tier' do not grow; a '+ per tier' amount adds that much each tier instead of the %. Every item can be edited afterwards." />
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <label className="field">
          <span className="small">Slot</span>
          <TextInput value={slot} onChange={setSlot} />
        </label>
        <label className="field">
          <span className="small">Name</span>
          <TextInput value={name} onChange={setName} />
        </label>
        <label className="field" style={{ minWidth: 90 }}>
          <span className="small">Tiers</span>
          <NumberInput value={tiers} min={1} max={50} integer onChange={setTiers} />
        </label>
        <label className="field" style={{ minWidth: 90 }}>
          <span className="small">Price each</span>
          <NumberInput value={price} min={0} onChange={setPrice} />
        </label>
        <label className="field" style={{ minWidth: 90 }}>
          <span className="small">Level per tier</span>
          <NumberInput value={levelPerTier} min={0} onChange={setLevelPerTier} />
        </label>
      </div>
      <label className="field">
        <span className="small">% stronger than the tier before (one number for every tier, or a list: tier 2, tier 3, …)</span>
        <TextInput value={growth} onChange={setGrowth} />
      </label>
      <div className="small" style={{ fontWeight: 600 }}>Tier 1 stats</div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        {ITEM_STATS.map((s) => (
          <label key={s.key} className="field" style={{ minWidth: 140 }}>
            <span className="small">{s.label}</span>
            <NumberInput value={stats[s.key] ?? 0} onChange={(v) => setStats((o) => { const n = { ...o }; if (v) n[s.key] = v; else delete n[s.key]; return n; })} />
            <label className="row small">
              <input type="checkbox" checked={fixed.includes(s.key)} onChange={(e) => setFixed((f) => (e.target.checked ? [...f, s.key] : f.filter((k) => k !== s.key)))} />
              same every tier
            </label>
            <span className="small muted">or + per tier (ignores the %):</span>
            <NumberInput value={perTier[s.key] ?? 0} onChange={(v) => setPerTier((o) => { const n = { ...o }; if (v) n[s.key] = v; else delete n[s.key]; return n; })} />
          </label>
        ))}
      </div>
      <button className="btn primary" onClick={make} data-testid="tier-make">
        Create {Math.max(1, Math.round(tiers))} items
      </button>
    </div>
  );
}

function MatchSettings({ project }: { project: EdenProject }) {
  const m = { ...defaultMatch(), ...(project.match ?? {}) };
  if (!m.loadout) m.loadout = { tiers: {}, startingItemId: '' };
  const slots = [...new Set(project.items.filter((i) => i.slot && (i.tier ?? 0) > 0 && !i.consumable).map((i) => i.slot!))];
  const set = (label: string, fn: (x: MatchConfig) => void) =>
    update(label, (d) => {
      d.match = { ...defaultMatch(), ...(d.match ?? {}) };
      fn(d.match as MatchConfig);
    });
  const n = (key: keyof MatchConfig, label: string, help: string, o: { min?: number; max?: number; integer?: boolean } = {}) => (
    <label className="field" style={{ minWidth: 170 }} title={help}>
      <span className="small">{label}</span>
      <NumberInput value={m[key] as number} min={o.min ?? 0} max={o.max} integer={o.integer} testId={`match-${key}`} onChange={(v) => set(`Change ${label.toLowerCase()}`, (x) => void ((x as unknown as Record<string, number>)[key] = v))} />
      <span className="small muted">{help}</span>
    </label>
  );
  const b = (key: keyof MatchConfig, label: string, help: string) => (
    <label className="row small" title={help}>
      <input type="checkbox" checked={!!m[key]} data-testid={`match-${key}`} onChange={(e) => set(`Change ${label.toLowerCase()}`, (x) => void ((x as unknown as Record<string, boolean>)[key] = e.target.checked))} />
      <span>
        {label} <span className="muted">— {help}</span>
      </span>
    </label>
  );
  return (
    <div className="col">
      <div className="card">
        <Help help="Rules for a whole team match. They work in the browser playtest and in Unity. Players cannot change them: only you, in Eden Studio." />
        <h3>Teams and heroes</h3>
        <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
          {n('teamSize', 'Heroes per team', 'You control one; bots play the others.', { min: 1, max: 10, integer: true })}
          {n('startingGold', 'Starting gold', 'Gold each hero starts with.')}
          {n('xpPerLevel', 'Experience per level', '0 = no hero levels.')}
          {n('maxLevel', 'Highest level', '')}
          {n('respawnAtLevel1', 'Respawn at level 1 (s)', '')}
          {n('respawnAtMaxLevel', 'Respawn at highest level (s)', '0 = use the player respawn time.')}
        </div>
        <h3>Hero kills</h3>
        <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
          {n('heroKillGold', 'Gold for a hero kill', '')}
          {n('heroKillGoldPercent', '+ % of their unspent gold', '')}
          {n('killCreditWindow', 'Kill credit window (s)', 'A hero hit this recently still gets the kill.')}
        </div>
        <h3>Movement and vision</h3>
        <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
          {n('awayFromBaseSpeedPercent', 'Speed bonus away from base %', '')}
          {n('awayFromBaseArc', 'Bonus arc (degrees)', 'Centred on the direction from the base to the map middle.', { max: 360 })}
          {n('unitVisionRadius', 'Vision radius (m)', '')}
        </div>
        {b('visionEnabled', 'Fog of war', 'each team only sees what its units and lanterns see')}
        <h3>Shop</h3>
        {b('tierRequiresFullSet', 'Full set before the next tier', 'tier X of any gear needs every gear slot at tier X−1 or higher')}
        <label className="field" style={{ maxWidth: 420 }}>
          <span className="small">Gear the shop sells</span>
          <select value={m.shopGearLimit} data-testid="match-shopGearLimit" onChange={(e) => set('Change shop gear limit', (x) => void (x.shopGearLimit = e.target.value as MatchConfig['shopGearLimit']))}>
            <option value="all-owned">Every tier (testing: as if the character owns all gear)</option>
            <option value="loadout">Only up to the tiers the character owns</option>
          </select>
        </label>
        {m.shopGearLimit === 'loadout' && (
          <div className="col" data-testid="test-loadout">
            <div className="small muted">
              Test character: the tiers it owns in each slot and what it wears at the start. Your game will pass each real character’s loadout in instead (for example from the RPG save).
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
              {slots.map((slot) => (
                <label key={slot} className="field" style={{ minWidth: 120 }}>
                  <span className="small">{slot}: owned up to tier</span>
                  <NumberInput value={m.loadout.tiers[slot] ?? 0} min={0} integer onChange={(v) => set(`Change owned ${slot} tier`, (x) => void (x.loadout = { ...x.loadout, tiers: { ...x.loadout.tiers, [slot]: v } }))} />
                </label>
              ))}
              {slots.length === 0 && <span className="small muted">No tiered gear yet (Items tab).</span>}
            </div>
            <label className="field" style={{ maxWidth: 320 }}>
              <span className="small">Wears at the start</span>
              <select value={m.loadout.startingItemId} onChange={(e) => set('Change starting item', (x) => void (x.loadout = { ...x.loadout, startingItemId: e.target.value }))}>
                <option value="">Nothing</option>
                {project.items
                  .filter((i) => i.slot)
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
              </select>
            </label>
          </div>
        )}
      </div>
    </div>
  );
}

function Loot({ project, remove }: { project: EdenProject; remove: Remove }) {
  const edit = (id: string, label: string, fn: (t: LootTable) => void) => update(label, (d) => void fn(d.lootTables.find((x) => x.id === id) as LootTable));
  return (
    <div className="col">
      <Help help="A loot table lists what may drop. Each entry rolls separately with its chance. Assign a loot table to a monster or chest in the inspector." />
      {project.lootTables.map((t) => (
        <div className="card" key={t.id} data-testid="loot-table">
          <div className="row">
            <div className="grow">
              <TextInput value={t.name} onChange={(v) => edit(t.id, 'Rename loot table', (x) => void (x.name = v))} />
            </div>
            <select value={t.ownership} onChange={(e) => edit(t.id, 'Change loot ownership', (x) => void (x.ownership = e.target.value as LootTable['ownership']))} style={{ width: 170 }}>
              <option value="killer">Goes to the killer</option>
              <option value="team">Shared with the team</option>
              <option value="free-for-all">Free for all</option>
            </select>
            <button className="btn small ghost" onClick={() => remove('lootTable', t.id, t.name, (p) => void (p.lootTables = p.lootTables.filter((x) => x.id !== t.id)))}>
              ✕
            </button>
          </div>
          <table className="list" style={{ marginTop: 8 }}>
            <thead>
              <tr>
                <th>Drops</th>
                <th>Chance</th>
                <th>Min</th>
                <th>Max</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {t.entries.map((en, i) => (
                <tr key={en.id}>
                  <td>
                    <select
                      value={`${en.kind}:${en.refId}`}
                      onChange={(e) => {
                        const [kind, refId] = e.target.value.split(':');
                        edit(t.id, 'Change loot entry', (x) => void Object.assign(x.entries[i], { kind, refId }));
                      }}
                    >
                      {project.currencies.map((c) => (
                        <option key={c.id} value={`currency:${c.id}`}>
                          {c.name}
                        </option>
                      ))}
                      {project.items.map((it) => (
                        <option key={it.id} value={`item:${it.id}`}>
                          {it.name}
                        </option>
                      ))}
                      {!en.refId && <option value={`${en.kind}:`}>— choose —</option>}
                    </select>
                  </td>
                  <td style={{ width: 90 }}>
                    <NumberInput value={en.chance} min={0} max={1} step={0.05} onChange={(v) => edit(t.id, 'Change drop chance', (x) => void (x.entries[i].chance = v))} />
                  </td>
                  <td style={{ width: 80 }}>
                    <NumberInput value={en.min} min={0} integer onChange={(v) => edit(t.id, 'Change drop amount', (x) => void (x.entries[i].min = v))} />
                  </td>
                  <td style={{ width: 80 }}>
                    <NumberInput value={en.max} min={0} integer onChange={(v) => edit(t.id, 'Change drop amount', (x) => void (x.entries[i].max = v))} />
                  </td>
                  <td>
                    <button className="btn small ghost" onClick={() => edit(t.id, 'Remove loot entry', (x) => void x.entries.splice(i, 1))}>
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button
            className="btn small"
            onClick={() =>
              edit(t.id, 'Add loot entry', (x) =>
                void x.entries.push({
                  id: createId('lte'),
                  kind: project.items[0] ? 'item' : 'currency',
                  refId: project.items[0]?.id ?? project.currencies[0]?.id ?? '',
                  chance: 0.5,
                  min: 1,
                  max: 1,
                }),
              )
            }
          >
            + Entry
          </button>
        </div>
      ))}
      <button className="btn small" onClick={() => update('Add loot table', (d) => void d.lootTables.push({ id: createId('lot'), name: 'New loot table', entries: [], ownership: 'killer' }))} data-testid="add-loot">
        + Loot table
      </button>
    </div>
  );
}

function Currencies({ project, remove }: { project: EdenProject; remove: Remove }) {
  return (
    <div className="card">
      <Help help="Currencies are earned from rewards and rules and spent at vendors. Gold is used by the built-in vendor purchases." />
      {project.currencies.map((c) => (
        <div key={c.id} className="row" style={{ marginBottom: 6 }}>
          <span className="tiny muted mono" style={{ width: 90 }}>
            {c.id}
          </span>
          <div className="grow">
            <TextInput value={c.name} onChange={(v) => update('Rename currency', (d) => void (d.currencies.find((x) => x.id === c.id)!.name = v))} />
          </div>
          <button className="btn small ghost" onClick={() => remove('currency', c.id, c.name, (p) => void (p.currencies = p.currencies.filter((x) => x.id !== c.id)))}>
            ✕
          </button>
        </div>
      ))}
      <button className="btn small" onClick={() => update('Add currency', (d) => void d.currencies.push({ id: createId('cur'), name: 'New currency' }))}>
        + Currency
      </button>
    </div>
  );
}

function Buffs({ project, remove }: { project: EdenProject; remove: Remove }) {
  const edit = (id: string, label: string, fn: (b: BuffDef) => void) => update(label, (d) => void fn(d.buffs.find((x) => x.id === id) as BuffDef));
  return (
    <div className="card">
      <Help help="Buffs and debuffs change a stat for a while. Rules apply them with the 'apply a buff' action; movement speed, damage, armor, attack speed and HP regeneration buffs work in the playtest." />
      <table className="list">
        <thead>
          <tr>
            <th>Name</th>
            <th>Stat</th>
            <th>Amount</th>
            <th>Mode</th>
            <th>Seconds</th>
            <th>Kind</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {project.buffs.map((b) => (
            <tr key={b.id}>
              <td>
                <TextInput value={b.name} onChange={(v) => edit(b.id, 'Rename buff', (x) => void (x.name = v))} />
              </td>
              <td>
                <select value={b.stat} onChange={(e) => edit(b.id, 'Change buff stat', (x) => void (x.stat = e.target.value as BuffDef['stat']))}>
                  {['moveSpeed', 'damage', 'armor', 'attackSpeed', 'maxHp', 'hpRegen', 'shopPrice'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </td>
              <td style={{ width: 90 }}>
                <NumberInput value={b.amount} step={0.05} onChange={(v) => edit(b.id, 'Change buff amount', (x) => void (x.amount = v))} />
              </td>
              <td>
                <select value={b.mode} onChange={(e) => edit(b.id, 'Change buff mode', (x) => void (x.mode = e.target.value as BuffDef['mode']))}>
                  <option value="percent">percent</option>
                  <option value="flat">flat</option>
                </select>
              </td>
              <td style={{ width: 90 }}>
                <NumberInput value={b.duration} min={0} onChange={(v) => edit(b.id, 'Change buff duration', (x) => void (x.duration = v))} />
                <div className="small muted">0 = until the match ends</div>
                <select value={b.stacking ?? 'refresh'} onChange={(e) => edit(b.id, 'Change buff stacking', (x) => void (x.stacking = e.target.value as BuffDef['stacking']))} title="What happens when it is applied again">
                  <option value="refresh">applied again: restarts</option>
                  <option value="add">applied again: stacks (adds up)</option>
                </select>
              </td>
              <td>
                <select value={b.kind} onChange={(e) => edit(b.id, 'Change buff kind', (x) => void (x.kind = e.target.value as BuffDef['kind']))}>
                  <option value="buff">buff</option>
                  <option value="debuff">debuff</option>
                </select>
              </td>
              <td>
                <button className="btn small ghost" onClick={() => remove('buff', b.id, b.name, (p) => void (p.buffs = p.buffs.filter((x) => x.id !== b.id)))}>
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button
        className="btn small"
        style={{ marginTop: 8 }}
        onClick={() => update('Add buff', (d) => void d.buffs.push({ id: createId('buf'), name: 'Haste', stat: 'moveSpeed', amount: 0.2, mode: 'percent', duration: 10, kind: 'buff' }))}
        data-testid="add-buff"
      >
        + Buff
      </button>
    </div>
  );
}

function Teams({ project, remove }: { project: EdenProject; remove: Remove }) {
  return (
    <div className="card">
      <Help help="Units attack members of other teams. Symmetry can turn a blue structure into a red one." />
      {project.teams.map((t) => (
        <div key={t.id} className="row" style={{ marginBottom: 6 }}>
          <input type="color" value={t.color} onChange={(e) => update('~Change team color', (d) => void (d.teams.find((x) => x.id === t.id)!.color = e.target.value))} />
          <span className="tiny muted mono" style={{ width: 70 }}>
            {t.id}
          </span>
          <div className="grow">
            <TextInput value={t.name} onChange={(v) => update('Rename team', (d) => void (d.teams.find((x) => x.id === t.id)!.name = v))} />
          </div>
          <button className="btn small ghost" onClick={() => remove('team', t.id, t.name, (p) => void (p.teams = p.teams.filter((x) => x.id !== t.id)))}>
            ✕
          </button>
        </div>
      ))}
      <button className="btn small" onClick={() => update('Add team', (d) => void d.teams.push({ id: createId('team'), name: `Team ${d.teams.length + 1}`, color: '#22c55e' }))}>
        + Team
      </button>
    </div>
  );
}

function Modes({ project, remove }: { project: EdenProject; remove: Remove }) {
  return (
    <div className="card">
      <Help help="Game modes share systems and data but can use different maps and rules (rules can be scoped to a mode)." />
      {project.modes.map((m) => (
        <div key={m.id} className="row" style={{ marginBottom: 6 }}>
          <div className="grow">
            <TextInput value={m.name} onChange={(v) => update('Rename mode', (d) => void (d.modes.find((x) => x.id === m.id)!.name = v))} />
          </div>
          <select value={m.mapId ?? ''} onChange={(e) => update('Change mode map', (d) => void (d.modes.find((x) => x.id === m.id)!.mapId = e.target.value || null))} style={{ width: 200 }}>
            <option value="">— no map —</option>
            {project.maps.map((mp) => (
              <option key={mp.id} value={mp.id}>
                {mp.name}
              </option>
            ))}
          </select>
          <button className="btn small ghost" onClick={() => remove('mode', m.id, m.name, (p) => void (p.modes = p.modes.filter((x) => x.id !== m.id)))}>
            ✕
          </button>
        </div>
      ))}
      <button className="btn small" onClick={() => update('Add game mode', (d) => void d.modes.push({ id: createId('mod'), name: 'New mode', mapId: d.maps[0]?.id ?? null, settings: {} }))}>
        + Game mode
      </button>
    </div>
  );
}
