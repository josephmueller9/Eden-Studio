/** Shared UI building blocks. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { EdenProject, GuidanceLevel, PropertyDef, PropertyValue, RefKind, RuntimeSupport } from '@eden/core';
import { useProject } from '../lib/store';

export function useGuidance(): GuidanceLevel {
  return useProject()?.settings.guidanceLevel ?? 'standard';
}

/**
 * Educational text that respects the guidance level: hidden at Minimal, the short help at
 * Standard, help plus design detail at Detailed. Critical warnings never use this component.
 */
export function Help({ help, detail }: { help?: string; detail?: string }) {
  const level = useGuidance();
  if (level === 'minimal' || (!help && !detail)) return null;
  return (
    <>
      {help && <div className="help">{help}</div>}
      {level === 'detailed' && detail && <div className="help detail">{detail}</div>}
    </>
  );
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
  testId,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  testId?: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" data-testid={testId}>
        <header>
          <h2>{title}</h2>
          <button className="btn ghost small" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div className="body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

/** Confirmation dialog that lists what a disruptive change affects before it happens. */
export function ConfirmDialog({
  title,
  message,
  impact,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: ReactNode;
  impact?: string[];
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      testId="confirm-dialog"
      footer={
        <>
          <button className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button className={`btn ${danger ? 'danger' : 'primary'}`} onClick={onConfirm} data-testid="confirm-ok">
            {confirmLabel}
          </button>
        </>
      }
    >
      <div>{message}</div>
      {impact && impact.length > 0 && (
        <div className="notice warn">
          <strong>This affects:</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {impact.slice(0, 12).map((t, i) => (
              <li key={i}>{t}</li>
            ))}
            {impact.length > 12 && <li>…and {impact.length - 12} more</li>}
          </ul>
        </div>
      )}
    </Modal>
  );
}

/** Hook for showing one confirm dialog at a time. */
export function useConfirm(): [ReactNode, (opts: Omit<Parameters<typeof ConfirmDialog>[0], 'onCancel' | 'onConfirm'> & { onConfirm: () => void }) => void] {
  const [state, setState] = useState<null | (Omit<Parameters<typeof ConfirmDialog>[0], 'onCancel'>)>(null);
  const node = state ? (
    <ConfirmDialog
      {...state}
      onCancel={() => setState(null)}
      onConfirm={() => {
        setState(null);
        state.onConfirm();
      }}
    />
  ) : null;
  return [node, (opts) => setState(opts)];
}

export function RuntimeBadge({ runtime, compact }: { runtime?: RuntimeSupport; compact?: boolean }) {
  if (!runtime) return <span className="badge" title="Stored as design data; no runtime uses it yet.">Data only</span>;
  const sim = !!runtime.sim;
  const unity = !!runtime.unity;
  if (sim && unity) return compact ? null : <span className="badge ok" title="Executed by the browser playtest and the Unity prototype.">Runs in playtest + Unity</span>;
  if (!sim && !unity)
    return (
      <span className="badge danger" title="Saved and validated, but no runtime executes it yet.">
        Not executable yet
      </span>
    );
  return <span className="badge warn">{sim ? 'Browser playtest only' : 'Unity only'}</span>;
}

/** Options for a reference property (paths, loot tables, templates, ...). */
export function refOptions(project: EdenProject, kind: RefKind | undefined, mapId?: string): { value: string; label: string }[] {
  const map = project.maps.find((m) => m.id === mapId) ?? project.maps[0];
  switch (kind) {
    case 'path':
      return (map?.paths ?? []).map((p) => ({ value: p.id, label: p.name }));
    case 'zone':
      return (map?.zones ?? []).map((z) => ({ value: z.id, label: z.name }));
    case 'entity':
      return (map?.entities ?? []).map((e) => ({ value: e.id, label: e.name ?? e.typeId }));
    case 'lootTable':
      return project.lootTables.map((t) => ({ value: t.id, label: t.name }));
    case 'template':
      return project.templates.map((t) => ({ value: t.id, label: t.name }));
    case 'item':
      return project.items.map((t) => ({ value: t.id, label: t.name }));
    case 'currency':
      return project.currencies.map((t) => ({ value: t.id, label: t.name }));
    case 'buff':
      return project.buffs.map((t) => ({ value: t.id, label: t.name }));
    case 'team':
      return project.teams.map((t) => ({ value: t.id, label: t.name }));
    default:
      return [];
  }
}

/** Number input that commits on blur/enter so typing does not create one undo step per key. */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  step,
  testId,
  integer,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  testId?: string;
  integer?: boolean;
}) {
  const [text, setText] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(String(value));
  }, [value]);
  const commit = () => {
    let v = Number(text);
    if (!Number.isFinite(v)) {
      setText(String(value));
      return;
    }
    if (integer) v = Math.round(v);
    if (min !== undefined) v = Math.max(min, v);
    if (max !== undefined) v = Math.min(max, v);
    setText(String(v));
    if (v !== value) onChange(v);
  };
  return (
    <input
      type="number"
      inputMode="decimal"
      value={text}
      min={min}
      max={max}
      step={step ?? (integer ? 1 : 'any')}
      data-testid={testId}
      onFocus={() => (focused.current = true)}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        focused.current = false;
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

/** Text input that commits on blur/enter. */
export function TextInput({ value, onChange, placeholder, testId }: { value: string; onChange: (v: string) => void; placeholder?: string; testId?: string }) {
  const [text, setText] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value);
  }, [value]);
  return (
    <input
      type="text"
      value={text}
      placeholder={placeholder}
      data-testid={testId}
      onFocus={() => (focused.current = true)}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        focused.current = false;
        if (text !== value) onChange(text);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

/** Editor for one property defined by a module (entity, zone, rule parameter). */
export function PropertyInput({
  def,
  value,
  onChange,
  project,
  mapId,
  testId,
}: {
  def: Pick<PropertyDef, 'key' | 'type' | 'min' | 'max' | 'step' | 'options' | 'refKind' | 'default'>;
  value: PropertyValue;
  onChange: (v: PropertyValue) => void;
  project: EdenProject;
  mapId?: string;
  testId?: string;
}) {
  const tid = testId ?? `prop-${def.key}`;
  switch (def.type) {
    case 'number':
    case 'integer':
      return (
        <NumberInput
          value={typeof value === 'number' ? value : Number(def.default ?? 0)}
          min={def.min}
          max={def.max}
          step={def.step}
          integer={def.type === 'integer'}
          onChange={onChange}
          testId={tid}
        />
      );
    case 'boolean':
      return (
        <label className="row small">
          <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} data-testid={tid} /> {value ? 'Yes' : 'No'}
        </label>
      );
    case 'enum':
      return (
        <select value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} data-testid={tid}>
          {(def.options ?? []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case 'ref': {
      const opts = refOptions(project, def.refKind, mapId);
      return (
        <select value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value || null)} data-testid={tid}>
          <option value="">— none —</option>
          {opts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
          {typeof value === 'string' && value && !opts.some((o) => o.value === value) && <option value={value}>Missing: {value}</option>}
        </select>
      );
    }
    case 'color':
      return <input type="color" value={typeof value === 'string' ? value : '#888888'} onChange={(e) => onChange(e.target.value)} data-testid={tid} />;
    case 'list':
      return (
        <TextInput
          value={Array.isArray(value) ? value.join(', ') : ''}
          onChange={(t) =>
            onChange(
              t
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            )
          }
          placeholder="comma separated"
          testId={tid}
        />
      );
    default:
      return <TextInput value={typeof value === 'string' ? value : ''} onChange={onChange} testId={tid} />;
  }
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="muted small" style={{ padding: '8px 0' }}>{children}</div>;
}

export function formatMeters(v: number): string {
  return `${v >= 10 ? v.toFixed(1) : v.toFixed(2)} m`;
}
