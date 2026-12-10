/**
 * Entity property resolution with templates and instance overrides.
 *
 * Resolution order (later wins): entity type defaults -> template properties -> instance overrides.
 * Changing a template therefore updates every instance automatically, while explicit instance
 * overrides are preserved.
 */
import type { EdenProject, EntityInstance, EntityTemplate, PropertyBag, PropertyValue } from './schema.js';
import { defaultRegistry, type PropertyDef, type Registry } from './registry.js';
import { createId } from './ids.js';

export type ValueSource = 'type-default' | 'template' | 'override';

export interface ResolvedProperty {
  def: PropertyDef;
  value: PropertyValue;
  source: ValueSource;
  /** Value the property would have without the instance override. */
  inheritedValue: PropertyValue;
}

export function resolveEntityProperties(
  entity: Pick<EntityInstance, 'typeId' | 'templateId' | 'overrides' | 'team'>,
  templates: EntityTemplate[],
  registry: Registry = defaultRegistry,
): Record<string, ResolvedProperty> {
  const type = registry.entityType(entity.typeId);
  const template = entity.templateId ? templates.find((t) => t.id === entity.templateId) : undefined;
  const out: Record<string, ResolvedProperty> = {};
  for (const def of type?.properties ?? []) {
    let value: PropertyValue = def.default;
    let source: ValueSource = 'type-default';
    if (def.key === 'team' && template?.team !== undefined) {
      value = template.team;
      source = 'template';
    }
    if (template && def.key in template.properties) {
      value = template.properties[def.key];
      source = 'template';
    }
    const inheritedValue = value;
    if (def.key === 'team' && entity.team !== undefined) {
      value = entity.team;
      source = 'override';
    }
    if (def.key in entity.overrides) {
      value = entity.overrides[def.key];
      source = 'override';
    }
    out[def.key] = { def, value, source, inheritedValue };
  }
  // custom properties not declared by the type (custom entities, extensions)
  const extra: PropertyBag = { ...(template?.properties ?? {}), ...entity.overrides };
  for (const [k, v] of Object.entries(extra)) {
    if (out[k]) continue;
    out[k] = {
      def: { key: k, label: k, type: typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'boolean' : 'text', default: null, group: 'advanced', help: 'Custom property.' },
      value: v,
      source: k in entity.overrides ? 'override' : 'template',
      inheritedValue: template?.properties[k] ?? null,
    };
  }
  return out;
}

/** Flat key -> value view of resolved properties. */
export function entityValues(
  entity: Pick<EntityInstance, 'typeId' | 'templateId' | 'overrides' | 'team'>,
  templates: EntityTemplate[],
  registry: Registry = defaultRegistry,
): PropertyBag {
  const r = resolveEntityProperties(entity, templates, registry);
  const out: PropertyBag = {};
  for (const [k, v] of Object.entries(r)) out[k] = v.value;
  return out;
}

export function entityTeam(entity: EntityInstance, templates: EntityTemplate[]): string | null {
  if (entity.team) return entity.team;
  const t = entity.templateId ? templates.find((x) => x.id === entity.templateId) : undefined;
  if (t?.team) return t.team;
  const v = t?.properties.team;
  return typeof v === 'string' ? v : null;
}

/** Create a template from an existing instance (its current effective values). */
export function templateFromInstance(
  entity: EntityInstance,
  templates: EntityTemplate[],
  name: string,
  registry: Registry = defaultRegistry,
): EntityTemplate {
  const values = entityValues(entity, templates, registry);
  const type = registry.entityType(entity.typeId);
  const props: PropertyBag = {};
  for (const def of type?.properties ?? []) {
    if (def.key === 'team') continue;
    if (JSON.stringify(values[def.key]) !== JSON.stringify(def.default)) props[def.key] = values[def.key];
  }
  return { id: createId('tpl'), name, typeId: entity.typeId, team: entity.team, properties: props };
}

/** Instances that use the template, and how many of each property they override. */
export function templateUsage(project: EdenProject, templateId: string): { mapId: string; entity: EntityInstance }[] {
  const out: { mapId: string; entity: EntityInstance }[] = [];
  for (const m of project.maps) for (const e of m.entities) if (e.templateId === templateId) out.push({ mapId: m.id, entity: e });
  return out;
}

export function numberValue(v: PropertyValue | undefined, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function stringValue(v: PropertyValue | undefined, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}

export function boolValue(v: PropertyValue | undefined, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}
