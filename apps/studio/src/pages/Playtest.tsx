import { useEffect, useMemo, useRef, useState } from 'react';
import { ARENAS, buildManifest, checkStage, createArena, type ArenaId, type BuildManifest, type SimEvent } from '@eden/core';
import { useProject } from '../lib/store';
import { projectHref } from '../lib/router';
import { Help } from '../components/common';
import { PlaytestRuntime, type PlaytestHud } from './three/playtest';
import { STAGE_SECTION } from '../App';

type Source = { kind: 'map'; mapId: string } | { kind: 'arena'; id: ArenaId };

export function Playtest() {
  const project = useProject()!;
  const [source, setSource] = useState<Source>(() => (project.maps[0] ? { kind: 'map', mapId: project.maps[0].id } : { kind: 'arena', id: 'navigation' }));
  const [running, setRunning] = useState(false);
  const [seed, setSeed] = useState(1);
  const deps = checkStage(project, 'playtest');
  const blocked = source.kind === 'map' && deps.missingRequired.length > 0;

  const manifest = useMemo<BuildManifest | null>(() => {
    if (!running) return null;
    if (source.kind === 'map') return buildManifest(project, source.mapId);
    const visual = project.visualProfiles.find((v) => v.id === project.activeVisualProfileId);
    const arena = createArena(source.id, { player: project.playerExperience, visual });
    return buildManifest(arena, arena.maps[0].id);
    // the playtest uses a snapshot of the project taken when it starts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, source, seed]);

  return (
    <div className="page" style={{ maxWidth: 1400 }}>
      <h1>11. Playtest</h1>
      <Help
        help="Play your map right here in the browser. It uses the same generated data as the Unity scene: ground, walls, navigation, spawns, monsters, minions, turrets, zones and your rules."
        detail="The browser playtest is a reference simulation with placeholder visuals. To play in Unity, open the Unity page and generate the scene."
      />
      <div className="card">
        <div className="row">
          <label className="field" style={{ minWidth: 240 }}>
            <span className="lbl">What to play</span>
            <select
              value={source.kind === 'map' ? `map:${source.mapId}` : `arena:${source.id}`}
              onChange={(e) => {
                const [k, id] = e.target.value.split(':');
                setRunning(false);
                setSource(k === 'map' ? { kind: 'map', mapId: id } : { kind: 'arena', id: id as ArenaId });
              }}
              data-testid="playtest-source"
            >
              {project.maps.map((m) => (
                <option key={m.id} value={`map:${m.id}`}>
                  Your map: {m.name}
                </option>
              ))}
              <optgroup label="Isolated test environments">
                {ARENAS.map((a) => (
                  <option key={a.id} value={`arena:${a.id}`}>
                    {a.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          {source.kind === 'arena' && <span className="small muted grow">{ARENAS.find((a) => a.id === source.id)?.description}</span>}
          <span className="spacer" />
          {!running ? (
            <button className="btn primary" disabled={blocked} onClick={() => setRunning(true)} data-testid="playtest-start">
              ▶ Start playtest
            </button>
          ) : (
            <>
              <button className="btn" onClick={() => setSeed((s) => s + 1)} data-testid="playtest-restart">
                ↻ Restart
              </button>
              <button className="btn" onClick={() => setRunning(false)} data-testid="playtest-stop">
                ■ Stop
              </button>
            </>
          )}
        </div>
        {blocked && (
          <div className="notice warn" data-testid="playtest-blocked">
            Before this map can be played:
            <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
              {deps.missingRequired.map((m) => (
                <li key={m.id}>
                  <a href={projectHref(project.id, STAGE_SECTION[m.resolveStage])}>{m.label}</a>: {m.why}
                </li>
              ))}
            </ul>
          </div>
        )}
        {!blocked && deps.missingRecommended.length > 0 && source.kind === 'map' && (
          <div className="small muted">
            Using defaults for: {deps.missingRecommended.map((m) => m.label.toLowerCase()).join(', ')}.
          </div>
        )}
      </div>
      {running && manifest && <PlaySession key={`${seed}-${manifest.contentHash}`} manifest={manifest} seed={seed} />}
    </div>
  );
}

function PlaySession({ manifest, seed }: { manifest: BuildManifest; seed: number }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rt = useRef<PlaytestRuntime | null>(null);
  const [hud, setHud] = useState<PlaytestHud | null>(null);
  const [log, setLog] = useState<SimEvent[]>([]);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [filter, setFilter] = useState<'all' | 'rules' | 'combat'>('all');
  const [explainId, setExplainId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      rt.current = new PlaytestRuntime(hostRef.current!, manifest, {
        seed,
        onHud: setHud,
        onEvents: (ev) => setLog((l) => [...l, ...ev].slice(-400)),
      });
      // expose for automated end-to-end tests
      (window as unknown as { __edenPlaytest?: PlaytestRuntime }).__edenPlaytest = rt.current;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    return () => {
      rt.current?.dispose();
      rt.current = null;
      delete (window as unknown as { __edenPlaytest?: PlaytestRuntime }).__edenPlaytest;
    };
  }, [manifest, seed]);

  useEffect(() => {
    if (rt.current) {
      rt.current.paused = paused;
      rt.current.speed = speed;
    }
  }, [paused, speed]);

  const shown = log.filter((e) => (filter === 'all' ? e.kind !== 'attack' : filter === 'rules' ? e.kind === 'rule' || e.kind === 'rule-skipped' : ['attack', 'death', 'aggro', 'leash', 'reset', 'respawn'].includes(e.kind)));
  const unsupported = manifest.rules.filter((r) => !r.supported);
  const moveHelp = manifest.player.movement === 'keyboard' ? 'WASD / arrow keys to move' : `${manifest.player.moveButton === 'left' ? 'Left' : 'Right'}-click (or tap) to move and attack`;

  return (
    <div className="grid2" style={{ gridTemplateColumns: 'minmax(0, 3fr) minmax(260px, 1fr)', alignItems: 'start' }}>
      <div>
        <div className="play" ref={hostRef} style={{ height: 'min(70vh, 640px)' }} data-testid="playtest-view">
          {error && <div className="notice danger" style={{ margin: 12 }}>The 3D view could not start: {error}</div>}
          {hud && (
            <>
              <div className="hud" data-testid="playtest-hud">
                <div>
                  {hud.alive ? 'HP' : 'Respawning…'} {Math.round(hud.hp)} / {hud.maxHp}
                </div>
                <div className="hpbar">
                  <div style={{ width: `${Math.max(0, (hud.hp / hud.maxHp) * 100)}%` }} />
                </div>
                <div style={{ marginTop: 4 }}>
                  Gold {hud.gold} · Level {hud.level} · XP {hud.xp} · {hud.time.toFixed(0)} s · {hud.fps} fps
                </div>
                {hud.shield > 0 && <div style={{ color: '#a5d8ff' }}>Shield {Math.round(hud.shield)}</div>}
                {hud.equipped.length > 0 && <div data-testid="playtest-equipped">Wearing: {hud.equipped.join(', ')}</div>}
                {hud.zones.length > 0 && <div>Zone: {hud.zones.join(', ')}</div>}
                {hud.target && (
                  <div data-testid="playtest-target">
                    Target: {hud.target.name} ({Math.round(hud.target.hp)}/{hud.target.maxHp})
                  </div>
                )}
                {hud.inventory.length > 0 && <div>Bag: {hud.inventory.join(', ')}</div>}
                {hud.usable.length > 0 && (
                  <div className="row" style={{ gap: 4, flexWrap: 'wrap', pointerEvents: 'auto' }}>
                    {hud.usable.map((u) => (
                      <button key={u.id} className="btn small" onClick={() => rt.current?.use(u.id)} data-testid={`use-${u.name}`}>
                        Use {u.name} ×{u.count}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="msgs">
                {hud.messages.map((m, i) => (
                  <div key={i}>{m}</div>
                ))}
                {hud.notice && <div style={{ color: '#ffc9c9' }}>{hud.notice}</div>}
                {hud.ended && <div style={{ fontSize: '1.6rem' }}>Match over: {hud.ended.winner} wins</div>}
              </div>
              {hud.vendor && (
                <div className="floating" style={{ position: 'absolute', right: 10, bottom: 10, maxWidth: 280, maxHeight: '60%', overflowY: 'auto' }} data-testid="vendor-panel">
                  <strong>{hud.vendor.name}</strong>
                  {hud.vendor.items.length === 0 && <div className="small muted">Sells nothing yet. Add items to its inventory.</div>}
                  {hud.vendor.items.map((it) => (
                    <div key={it.id} className="row small" style={{ marginTop: 4 }}>
                      <span className="grow">
                        {it.name}
                        {it.note && <span className="muted"> · {it.note}</span>}
                      </span>
                      <button className="btn small" onClick={() => rt.current?.buy(it.id)}>
                        Buy {it.price}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          <div className="controls">
            <button className="btn small" onClick={() => setPaused((p) => !p)} data-testid="playtest-pause">
              {paused ? '▶ Resume' : '❚❚ Pause'}
            </button>
            <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} style={{ width: 80, minHeight: 30, padding: 2 }}>
              <option value={0.5}>0.5×</option>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
              <option value={4}>4×</option>
            </select>
          </div>
        </div>
        <div className="small muted" style={{ marginTop: 6 }}>
          {moveHelp}. Left-click a unit to inspect it. Scroll or pinch to zoom, Space recenters the camera, H stops. Camera: {manifest.player.cameraStyle}, {manifest.player.cameraPitch}°,{' '}
          {manifest.player.cameraDistance} m.
        </div>
        {manifest.warnings.length > 0 && (
          <div className="notice warn small">
            {manifest.warnings.map((w, i) => (
              <div key={i}>{w}</div>
            ))}
          </div>
        )}
      </div>
      <div className="card" style={{ padding: 10 }}>
        <div className="row">
          <h3 className="grow" style={{ margin: 0 }}>
            What happened
          </h3>
          <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} style={{ width: 110, minHeight: 30, padding: 2 }}>
            <option value="all">Events</option>
            <option value="rules">Rules</option>
            <option value="combat">Combat</option>
          </select>
        </div>
        {unsupported.length > 0 && (
          <div className="notice warn small" data-testid="unsupported-rules">
            {unsupported.length} rule(s) cannot run yet and are skipped: {unsupported.map((r) => `${r.name} (${r.unsupportedReason})`).join('; ')}
          </div>
        )}
        <div className="logbox" data-testid="playtest-log">
          {shown.slice(-150).map((e, i) => (
            <div key={i} onClick={() => e.subjectId && setExplainId(e.subjectId)} style={{ cursor: e.subjectId ? 'pointer' : undefined }}>
              <span className="muted">{e.t.toFixed(1)}s</span> {e.text}
            </div>
          ))}
        </div>
        {explainId && rt.current && (
          <div style={{ marginTop: 8 }} data-testid="explain-panel">
            <div className="row">
              <strong className="grow small">Why? History of {rt.current.sim.unit(explainId)?.name ?? explainId}</strong>
              <button className="btn small ghost" onClick={() => setExplainId(null)}>
                ✕
              </button>
            </div>
            <div className="logbox" style={{ maxHeight: 180 }}>
              {rt.current
                .sim.explain(explainId)
                .slice(-40)
                .map((e, i) => (
                  <div key={i}>
                    <span className="muted">{e.t.toFixed(1)}s</span> {e.text}
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
