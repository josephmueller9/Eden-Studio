import { useEffect, useState } from 'react';
import { resolveConflict, type EdenProject, type GuidanceLevel, type MergeConflict } from '@eden/core';
import { createSnapshot, currentProject, documentForExport, replaceProject, saveNow, update, useProject, useProjectState } from '../lib/store';
import { db, type Snapshot, type SyncRecord } from '../lib/db';
import { buildPortableFile } from '../lib/projectFiles';
import { downloadText, safeFileName } from '../lib/download';
import {
  getSyncRecord,
  loadServerConfig,
  pushResolved,
  saveServerConfig,
  serverInfo,
  syncProject,
  type ServerConfig,
  type SyncOutcome,
} from '../lib/sync';
import { Help, Modal, TextInput, useConfirm } from '../components/common';

const LEVELS: { id: GuidanceLevel; label: string; text: string }[] = [
  { id: 'minimal', label: 'Minimal', text: 'Only the essentials and critical warnings. For experienced developers.' },
  { id: 'standard', label: 'Standard', text: 'Short explanations next to each decision. Recommended.' },
  { id: 'detailed', label: 'Detailed', text: 'Extra design reasoning, examples and trade-offs.' },
];

/** Parts of a project that can be restored from a snapshot on their own. */
const SECTIONS: { id: string; label: string; keys: (keyof EdenProject)[] }[] = [
  { id: 'maps', label: 'Maps (geometry, entities, paths, zones, symmetry)', keys: ['maps', 'categories'] },
  { id: 'rules', label: 'World rules', keys: ['rules'] },
  { id: 'data', label: 'Templates, items, loot, currencies, buffs, teams', keys: ['templates', 'items', 'lootTables', 'currencies', 'buffs', 'teams', 'modes'] },
  { id: 'art', label: 'Art direction', keys: ['visualProfiles', 'activeVisualProfileId'] },
  { id: 'design', label: 'Answers, systems and player experience', keys: ['answers', 'systems', 'playerExperience'] },
];

export function Settings() {
  const project = useProject()!;
  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <h1>Project settings</h1>
      <div className="card">
        <h2>Project</h2>
        <label className="field">
          <span className="lbl">Name</span>
          <TextInput value={project.name} onChange={(v) => update('Rename project', (d) => void (d.name = v || d.name))} testId="project-name" />
        </label>
        <div className="small muted mono">id {project.id}</div>
      </div>
      <div className="card" data-testid="guidance-settings">
        <h2>Guidance level</h2>
        <p className="small muted">How much Eden Studio explains. Critical warnings are always shown.</p>
        <div className="col">
          {LEVELS.map((l) => (
            <label key={l.id} className={`option ${project.settings.guidanceLevel === l.id ? 'selected' : ''}`} data-testid={`guidance-${l.id}`}>
              <input type="radio" checked={project.settings.guidanceLevel === l.id} onChange={() => update('Change guidance level', (d) => void (d.settings.guidanceLevel = l.id))} />
              <span>
                <strong>{l.label}</strong>
                <span className="small muted"> — {l.text}</span>
              </span>
            </label>
          ))}
        </div>
      </div>
      <SyncCard />
      <Snapshots />
      <div className="card">
        <h2>Your files</h2>
        <Help help="The project file contains everything (including imported map images) in an open, documented JSON format. Keep it as a backup or move it to another device." />
        <button className="btn" data-testid="export-project" onClick={async () => downloadText(await buildPortableFile(documentForExport()), `${safeFileName(project.name)}.eden.json`)}>
          Download project file (.eden.json)
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ snapshots

function Snapshots() {
  const project = useProject()!;
  const ps = useProjectState();
  const [list, setList] = useState<Snapshot[]>([]);
  const [label, setLabel] = useState('');
  const [restoring, setRestoring] = useState<Snapshot | null>(null);
  const refresh = () => db.listSnapshots(project.id).then(setList);
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, ps.savedRevision]);
  return (
    <div className="card" data-testid="snapshots">
      <h2>Snapshots and revision history</h2>
      <Help help="Eden Studio saves every change on this device and keeps automatic snapshots. Take a manual snapshot before a big change. Restoring is undoable and first stores a safety snapshot of the current state." />
      <div className="row">
        <input type="text" placeholder="Snapshot name (optional)" value={label} onChange={(e) => setLabel(e.target.value)} style={{ maxWidth: 280 }} data-testid="snapshot-label" />
        <button
          className="btn"
          data-testid="create-snapshot"
          onClick={async () => {
            await saveNow();
            await createSnapshot(label.trim() || 'Manual snapshot', 'manual');
            setLabel('');
            await refresh();
          }}
        >
          Take snapshot
        </button>
      </div>
      <table className="list" style={{ marginTop: 10 }}>
        <tbody>
          {list.map((s) => (
            <tr key={s.id} data-testid="snapshot-row">
              <td>
                <strong>{s.label}</strong>
                <div className="tiny muted">
                  {new Date(s.at).toLocaleString()} · revision {s.revision} · {s.kind}
                </div>
              </td>
              <td className="tiny muted">
                {s.project.maps.length} map(s), {s.project.maps.reduce((n, m) => n + m.entities.length + m.shapes.length, 0)} map elements, {s.project.rules.length} rules
              </td>
              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                <button className="btn small" onClick={() => setRestoring(s)} data-testid="restore-snapshot">
                  Restore…
                </button>{' '}
                <button
                  className="btn small ghost"
                  onClick={async () => {
                    await db.deleteSnapshot(s.id);
                    await refresh();
                  }}
                  title="Delete snapshot"
                >
                  ✕
                </button>
              </td>
            </tr>
          ))}
          {!list.length && (
            <tr>
              <td className="muted">No snapshots yet.</td>
            </tr>
          )}
        </tbody>
      </table>
      {restoring && <RestoreDialog snapshot={restoring} onClose={() => setRestoring(null)} onDone={() => void refresh()} />}
    </div>
  );
}

function summarize(p: Pick<EdenProject, 'maps' | 'rules' | 'templates' | 'items' | 'visualProfiles'>, keys: (keyof EdenProject)[]): string {
  const parts: string[] = [];
  if (keys.includes('maps')) parts.push(`${p.maps.length} map(s), ${p.maps.reduce((n, m) => n + m.shapes.length, 0)} shapes, ${p.maps.reduce((n, m) => n + m.entities.length, 0)} entities`);
  if (keys.includes('rules')) parts.push(`${p.rules.length} rules`);
  if (keys.includes('templates')) parts.push(`${p.templates.length} templates, ${p.items.length} items`);
  if (keys.includes('visualProfiles')) parts.push(`${p.visualProfiles.length} visual profile(s)`);
  return parts.join('; ') || 'settings';
}

function RestoreDialog({ snapshot, onClose, onDone }: { snapshot: Snapshot; onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<'all' | 'sections'>('all');
  const [sections, setSections] = useState<string[]>(['maps']);
  const cur = currentProject();
  const keys = mode === 'all' ? SECTIONS.flatMap((s) => s.keys) : SECTIONS.filter((s) => sections.includes(s.id)).flatMap((s) => s.keys);
  const restore = async () => {
    await saveNow();
    await createSnapshot(`Before restoring "${snapshot.label}"`, 'safety');
    if (mode === 'all') {
      replaceProject(`Restore snapshot "${snapshot.label}"`, { ...snapshot.project, id: cur.id, name: cur.name, settings: cur.settings });
    } else {
      const next = structuredClone(cur) as unknown as Record<string, unknown>;
      for (const k of keys) next[k] = structuredClone((snapshot.project as unknown as Record<string, unknown>)[k]);
      replaceProject(`Restore ${sections.join(', ')} from "${snapshot.label}"`, next as unknown as EdenProject);
    }
    await saveNow();
    onDone();
    onClose();
  };
  return (
    <Modal
      title={`Restore "${snapshot.label}"`}
      onClose={onClose}
      testId="restore-dialog"
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => void restore()} disabled={mode === 'sections' && !sections.length} data-testid="restore-confirm">
            Restore
          </button>
        </>
      }
    >
      <div className="col">
        <label className="option">
          <input type="radio" checked={mode === 'all'} onChange={() => setMode('all')} /> Restore the whole project
        </label>
        <label className="option">
          <input type="radio" checked={mode === 'sections'} onChange={() => setMode('sections')} data-testid="restore-sections" /> Restore only some parts
        </label>
        {mode === 'sections' && (
          <div className="col" style={{ paddingLeft: 20 }}>
            {SECTIONS.map((s) => (
              <label key={s.id} className="row small">
                <input
                  type="checkbox"
                  checked={sections.includes(s.id)}
                  onChange={(e) => setSections(e.target.checked ? [...sections, s.id] : sections.filter((x) => x !== s.id))}
                  data-testid={`restore-section-${s.id}`}
                />
                {s.label}
              </label>
            ))}
          </div>
        )}
        <div className="notice warn small">
          <strong>What changes:</strong>
          <div>Now: {summarize(cur, keys)}</div>
          <div>After restoring: {summarize(snapshot.project, keys)}</div>
          <div className="muted">A safety snapshot of the current state is stored first, and you can undo the restore.</div>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ sync

function SyncCard() {
  const project = useProject()!;
  const [cfg, setCfg] = useState<ServerConfig>(() => loadServerConfig() ?? { url: typeof location !== 'undefined' && location.protocol.startsWith('http') ? location.origin : 'http://localhost:8787', token: '' });
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rec, setRec] = useState<SyncRecord | undefined>();
  const [conflict, setConflict] = useState<Extract<SyncOutcome, { kind: 'conflicts' }> | null>(null);
  useEffect(() => {
    void getSyncRecord(project.id).then(setRec);
  }, [project.id, status]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const apply = async (outcome: SyncOutcome) => {
    switch (outcome.kind) {
      case 'up-to-date':
        setStatus(`Already up to date (server revision ${outcome.revision}).`);
        break;
      case 'pushed':
        setStatus(`Sent your changes to the server (server revision ${outcome.revision}${outcome.assets ? `, ${outcome.assets} file(s) uploaded` : ''}).`);
        break;
      case 'pulled':
      case 'merged':
        await createSnapshot('Before sync', 'safety');
        replaceProject(outcome.kind === 'pulled' ? 'Sync: take server changes' : 'Sync: merge changes', outcome.project);
        await saveNow();
        setStatus(outcome.kind === 'pulled' ? `Took the newer version from the server (revision ${outcome.revision}).` : `Merged changes from both sides without conflicts (server revision ${outcome.revision}).`);
        break;
      case 'conflicts':
        setConflict(outcome);
        setStatus(`${outcome.conflicts.length} conflict(s) need your decision. Nothing has been changed yet.`);
        break;
    }
  };

  return (
    <div className="card" data-testid="sync-card">
      <h2>Sync and Unity connection</h2>
      <Help
        help="Optional. Run the Eden sync server on your computer (npm start) to sync this project between devices and to send it to Unity. Without it, everything still works on this device."
        detail="Each sync names the revision it started from. If another device saved in between, Eden Studio merges the changes; when the same value was changed on both sides it asks you which to keep. A safety snapshot is stored before your local copy is replaced."
      />
      <div className="grid2">
        <label className="field">
          <span className="lbl">Server address</span>
          <input type="text" value={cfg.url} onChange={(e) => setCfg({ ...cfg, url: e.target.value })} data-testid="sync-url" />
        </label>
        <label className="field">
          <span className="lbl">Access token</span>
          <input type="password" value={cfg.token} onChange={(e) => setCfg({ ...cfg, token: e.target.value })} data-testid="sync-token" autoComplete="off" />
        </label>
      </div>
      <div className="row">
        <button
          className="btn"
          disabled={busy}
          data-testid="sync-connect"
          onClick={() =>
            run(async () => {
              const info = await serverInfo(cfg);
              saveServerConfig(cfg);
              setStatus(`Connected to Eden sync server ${info.version}. Unity: ${info.unity?.connected ? `connected (${info.unity.unityVersion ?? 'unknown version'})` : 'not connected'}.`);
            })
          }
        >
          Test connection
        </button>
        <button
          className="btn primary"
          disabled={busy || !cfg.token}
          data-testid="sync-now"
          onClick={() =>
            run(async () => {
              saveServerConfig(cfg);
              await saveNow();
              await apply(await syncProject(cfg, documentForExport()));
            })
          }
        >
          {busy ? 'Working…' : 'Sync now'}
        </button>
        {rec?.lastSyncAt && (
          <span className="small muted">
            Last sync {new Date(rec.lastSyncAt).toLocaleString()} (server revision {rec.baseRevision})
          </span>
        )}
      </div>
      {status && (
        <div className="notice info" data-testid="sync-status">
          {status}
        </div>
      )}
      {error && (
        <div className="notice error" data-testid="sync-error">
          {error}
        </div>
      )}
      {conflict && (
        <ConflictDialog
          outcome={conflict}
          onCancel={() => {
            setConflict(null);
            setStatus('Sync cancelled. Your local project was not changed.');
          }}
          onResolve={(resolved) =>
            run(async () => {
              setConflict(null);
              const out = await pushResolved(cfg, resolved, conflict.remoteRevision);
              await apply(out);
              setStatus(`Applied your choices for ${conflict.conflicts.length} conflict(s) and merged everything else (server revision ${out.kind === 'merged' ? out.revision : '?'}). A safety snapshot of your previous version was stored.`);
            })
          }
        />
      )}
    </div>
  );
}

function short(v: unknown): string {
  if (v === undefined) return '(deleted)';
  const s = JSON.stringify(v);
  return s.length > 160 ? s.slice(0, 157) + '…' : s;
}

function ConflictDialog({ outcome, onCancel, onResolve }: { outcome: Extract<SyncOutcome, { kind: 'conflicts' }>; onCancel: () => void; onResolve: (p: EdenProject) => void }) {
  const [choices, setChoices] = useState<('mine' | 'theirs')[]>(() => outcome.conflicts.map(() => 'mine'));
  const finish = () => {
    let doc = outcome.merged;
    outcome.conflicts.forEach((c: MergeConflict, i) => (doc = resolveConflict(doc, c, choices[i])));
    onResolve(doc);
  };
  return (
    <Modal
      title="Both places changed the same things"
      onClose={onCancel}
      wide
      testId="conflict-dialog"
      footer={
        <>
          <button className="btn" onClick={onCancel}>
            Cancel (change nothing)
          </button>
          <button className="btn primary" onClick={finish} data-testid="conflict-apply">
            Apply my choices
          </button>
        </>
      }
    >
      <p className="small">All other changes were merged automatically. Choose which version to keep for each conflict:</p>
      <div className="row" style={{ marginBottom: 8 }}>
        <button className="btn small" onClick={() => setChoices(outcome.conflicts.map(() => 'mine'))}>
          Keep all of mine
        </button>
        <button className="btn small" onClick={() => setChoices(outcome.conflicts.map(() => 'theirs'))} data-testid="conflict-all-theirs">
          Take all from server
        </button>
      </div>
      {outcome.conflicts.map((c, i) => (
        <div key={i} className="card flat" data-testid="conflict-row">
          <div className="small" style={{ fontWeight: 600 }}>
            {c.description}
          </div>
          <label className="row small">
            <input type="radio" checked={choices[i] === 'mine'} onChange={() => setChoices(choices.map((x, j) => (j === i ? 'mine' : x)))} />
            This device: <span className="mono">{short(c.mine)}</span>
          </label>
          <label className="row small">
            <input type="radio" checked={choices[i] === 'theirs'} onChange={() => setChoices(choices.map((x, j) => (j === i ? 'theirs' : x)))} data-testid="conflict-theirs" />
            Server: <span className="mono">{short(c.theirs)}</span>
          </label>
          <div className="tiny muted">Before: {short(c.base)}</div>
        </div>
      ))}
    </Modal>
  );
}
