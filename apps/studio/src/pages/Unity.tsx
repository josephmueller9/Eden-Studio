import { useEffect, useMemo, useState } from 'react';
import { buildManifest, type BuildManifest } from '@eden/core';
import { documentForExport, saveNow, useProject } from '../lib/store';
import { downloadBlob, downloadText } from '../lib/download';
import { projectHref } from '../lib/router';
import { exportUnityProject, mapFileName, UNITY_EDITOR_VERSION } from '../lib/unityExport';
import {
  listUnityCommands,
  loadServerConfig,
  sendUnityCommand,
  syncProject,
  unityStatus,
  type UnityCommand,
  type UnityStatus,
} from '../lib/sync';
import { Empty, Help } from '../components/common';

export function UnityPage() {
  const project = useProject()!;
  const [mapId, setMapId] = useState(project.maps[0]?.id ?? '');
  const map = project.maps.find((m) => m.id === mapId);
  const manifest = useMemo<BuildManifest | null>(() => (map ? buildManifest(project, map.id) : null), [project, map]);
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  if (!project.maps.length)
    return (
      <div className="page">
        <h1>Unity</h1>
        <Empty>
          Create or import a map first. <a href={projectHref(project.id, 'map')}>Open the Map Designer</a>
        </Empty>
      </div>
    );

  const unsupportedRules = manifest?.rules.filter((r) => !r.supported) ?? [];
  const unsupportedEntities = manifest?.entities.filter((e) => !e.runtimeSupported) ?? [];

  return (
    <div className="page" style={{ maxWidth: 1000 }}>
      <h1>Unity</h1>
      <Help
        help="Eden Studio turns your blueprint into a playable Unity scene: ground, walls with collision, a navigation mesh, spawns, monsters, minions, turrets, zones, your rules, the camera and the character controller."
        detail="Generation is repeatable. Every generated object carries the stable id of its blueprint element, so regenerating updates objects in place instead of duplicating them. Objects you add in Unity are never touched, and generated objects you moved keep your position."
      />
      <div className="card">
        <label className="field" style={{ maxWidth: 320 }}>
          <span className="lbl">Map</span>
          <select value={mapId} onChange={(e) => setMapId(e.target.value)} data-testid="unity-map">
            {project.maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        {manifest && (
          <div className="small" data-testid="unity-preflight">
            <div>
              {manifest.meshes.length} meshes · {manifest.entities.length} entities · {manifest.paths.length} paths · {manifest.zones.length} zones · {manifest.rules.length} rules · walkable{' '}
              {Math.round(manifest.walkableArea)} m²
            </div>
            <div className="muted mono tiny">content hash {manifest.contentHash}</div>
            {manifest.warnings.map((w, i) => (
              <div key={i} className="notice warn small">
                {w}
              </div>
            ))}
            {unsupportedRules.length > 0 && (
              <div className="notice warn small">
                Not executable in Unity yet (kept as data, shown as unavailable): {unsupportedRules.map((r) => r.name).join(', ')}
              </div>
            )}
            {unsupportedEntities.length > 0 && (
              <div className="notice warn small">Placed as markers only (no runtime behavior yet): {unsupportedEntities.map((e) => e.name).join(', ')}</div>
            )}
          </div>
        )}
      </div>

      <div className="card">
        <h2>Option A — Download a ready-to-open Unity project</h2>
        <Help help="Works offline and without the sync server. The zip contains a Unity project with the Eden bridge package and your data; scenes are generated automatically the first time Unity opens it." />
        <div className="row">
          <button
            className="btn primary"
            disabled={exporting}
            data-testid="export-unity-project"
            onClick={async () => {
              setExporting(true);
              setExportMsg(null);
              try {
                await saveNow();
                const r = await exportUnityProject(documentForExport());
                downloadBlob(new Blob([r.zip.slice().buffer as ArrayBuffer], { type: 'application/zip' }), r.fileName);
                setExportMsg(`Created ${r.fileName}: ${r.manifests.length} map(s), ${r.packageFiles} bridge package files. Open the unzipped folder in Unity Hub (Unity ${UNITY_EDITOR_VERSION} or newer).`);
              } catch (e) {
                setExportMsg(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
              } finally {
                setExporting(false);
              }
            }}
          >
            {exporting ? 'Building…' : 'Download Unity project (.zip)'}
          </button>
          {manifest && (
            <button className="btn" data-testid="download-manifest" onClick={() => downloadText(JSON.stringify(manifest, null, 1), `${mapFileName(project, manifest.mapId)}.eden-build.json`)}>
              Download build manifest only
            </button>
          )}
        </div>
        {exportMsg && (
          <div className="notice info small" data-testid="unity-export-result">
            {exportMsg}
          </div>
        )}
        <div className="small muted">
          Already have a Unity project? Copy <span className="mono">Packages/com.edenstudio.bridge</span> from the zip into its Packages folder, then use <em>Window › Eden Studio</em> › Load
          manifest file.
        </div>
      </div>

      <LiveUnity mapId={mapId} />
    </div>
  );
}

function ago(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : new Date(iso).toLocaleString();
}

function LiveUnity({ mapId }: { mapId: string }) {
  const project = useProject()!;
  const cfg = loadServerConfig();
  const [status, setStatus] = useState<UnityStatus | null>(null);
  const [commands, setCommands] = useState<UnityCommand[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (!cfg?.token) return;
    let stop = false;
    const tick = async () => {
      try {
        const [s, c] = await Promise.all([unityStatus(cfg), listUnityCommands(cfg)]);
        if (stop) return;
        setStatus(s);
        setCommands(c.filter((x) => x.projectId === project.id).slice(0, 8));
        setError(null);
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : String(e));
      }
    };
    void tick();
    const t = setInterval(tick, 2000);
    return () => {
      stop = true;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg?.url, cfg?.token, project.id]);

  const send = async (type: UnityCommand['type']) => {
    if (!cfg) return;
    setBusy(true);
    setInfo(null);
    try {
      if (type === 'generate' || type === 'play') {
        await saveNow();
        const out = await syncProject(cfg, documentForExport());
        if (out.kind === 'conflicts') {
          setInfo('The server copy has conflicting changes. Open Settings › Sync to decide which to keep, then generate again.');
          return;
        }
        if (out.kind === 'pulled' || out.kind === 'merged') {
          setInfo('The server had newer changes. Open Settings › Sync now to bring them here first, then generate again.');
          return;
        }
      }
      await sendUnityCommand(cfg, type, project.id, mapId);
      setInfo(type === 'generate' ? 'Sent to Unity. The scene updates in a few seconds.' : type === 'play' ? 'Asked Unity to generate and enter Play mode.' : 'Asked Unity to stop Play mode.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card" data-testid="unity-live">
      <h2>Option B — Live connection to the Unity editor</h2>
      <Help
        help="Run the Eden sync server (npm start), open your Unity project with the Eden bridge package, and connect it in Window › Eden Studio. Then generate and play from here. You can keep editing while Unity is closed; generate again when you reconnect."
        detail="Unity reads the newest synchronized revision from the sync server. Before sending a command, Eden Studio syncs your changes; if the server has changes made elsewhere, you are asked to merge them first so nothing is silently overwritten."
      />
      {!cfg?.token ? (
        <div className="notice info">
          Not connected to a sync server. Add its address and token in <a href={projectHref(project.id, 'settings')}>Settings › Sync</a>.
        </div>
      ) : (
        <>
          <div className="row" data-testid="unity-status">
            <span className={`badge ${status?.connected ? 'ok' : 'warn'}`}>{status?.connected ? 'Unity connected' : 'Unity not connected'}</span>
            <span className="small muted">
              server {cfg.url} · last heard from Unity {ago(status?.lastSeen)}
              {status?.unityVersion && ` · Unity ${status.unityVersion}`}
              {status?.projectPath && ` · ${status.projectPath}`}
              {status?.busy && ' · working…'}
            </span>
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn primary" disabled={busy} onClick={() => void send('generate')} data-testid="unity-generate">
              Generate / update scene in Unity
            </button>
            <button className="btn" disabled={busy} onClick={() => void send('play')} data-testid="unity-play">
              ▶ Generate and play in Unity
            </button>
            <button className="btn" disabled={busy} onClick={() => void send('stop')}>
              ■ Stop play
            </button>
          </div>
          {!status?.connected && (
            <div className="small muted">Commands wait on the server until Unity connects; you can keep working meanwhile.</div>
          )}
          {info && <div className="notice info small">{info}</div>}
          {status?.lastResult && (
            <div className={`notice ${status.lastResult.ok ? 'ok' : 'error'} small`} data-testid="unity-last-result">
              {status.lastResult.message}
              {status.lastResult.report && (
                <div className="tiny" data-testid="unity-report">
                  created {status.lastResult.report.created ?? 0} · updated {status.lastResult.report.updated ?? 0} · unchanged {status.lastResult.report.unchanged ?? 0} · removed{' '}
                  {status.lastResult.report.removed ?? 0}
                  {!!status.lastResult.report.keptManual && ` · ${status.lastResult.report.keptManual} kept where you moved them`}
                  {!!status.lastResult.report.orphaned && ` · ${status.lastResult.report.orphaned} kept because you added things to them`}
                  {!!status.lastResult.report.locked && ` · ${status.lastResult.report.locked} locked`}
                  {status.lastResult.report.userObjects !== undefined && ` · ${status.lastResult.report.userObjects} of your own objects left untouched`}
                  {status.lastResult.report.scenePath && <div className="mono">{status.lastResult.report.scenePath}</div>}
                </div>
              )}
            </div>
          )}
          {commands.length > 0 && (
            <table className="list small" style={{ marginTop: 8 }}>
              <tbody>
                {commands.map((c) => (
                  <tr key={c.id} data-testid="unity-command">
                    <td>{c.type}</td>
                    <td>{project.maps.find((m) => m.id === c.mapId)?.name ?? c.mapId}</td>
                    <td>{c.status}</td>
                    <td className="muted">{c.result?.message ?? ago(c.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      {error && <div className="notice error small">{error}</div>}
    </div>
  );
}
