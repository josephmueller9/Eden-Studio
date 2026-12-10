import { useEffect, useRef, useState } from 'react';
import { createProject } from '@eden/core';
import { db, type StoredProject } from '../lib/db';
import { saveProjectDocument } from '../lib/store';
import { navigate, projectHref } from '../lib/router';
import { buildPortableFile, importProjectFile } from '../lib/projectFiles';
import { downloadText, safeFileName } from '../lib/download';
import { useConfirm } from '../components/common';
import { cloneRemote, listRemoteProjects, loadServerConfig, type RemoteProjectInfo } from '../lib/sync';

export function Home() {
  const [projects, setProjects] = useState<StoredProject[] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirmNode, confirm] = useConfirm();

  const refresh = () => db.listProjects().then((list) => setProjects(list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))));
  useEffect(() => {
    void refresh();
  }, []);

  const create = async () => {
    const p = createProject(name.trim() || 'Untitled game');
    await saveProjectDocument(p);
    navigate(projectHref(p.id, 'define'));
  };

  const onImport = async (file: File) => {
    setError(null);
    try {
      const { project, renamed } = await importProjectFile(await file.text());
      setInfo(renamed ? `A project with the same id already exists, so "${project.name}" was imported as a separate copy.` : `Imported "${project.name}".`);
      await refresh();
    } catch (e) {
      setError(`Could not import ${file.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div className="page">
      {confirmNode}
      <div className="card hero">
        <h1>Your projects</h1>
        <p className="muted">
          Eden Studio guides you step by step. Every project starts empty: nothing is added to your game until you choose it. Projects are saved on this device and work
          offline.
        </p>
        <div className="row">
          <input
            type="text"
            placeholder="Name of your game"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void create()}
            style={{ maxWidth: 320 }}
            data-testid="new-project-name"
          />
          <button className="btn primary" onClick={() => void create()} data-testid="create-project">
            Create project
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()} data-testid="import-project">
            Import project file
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,.eden.json,application/json"
            className="hidden"
            data-testid="import-project-input"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void onImport(f);
            }}
          />
        </div>
        {error && <div className="notice danger">{error}</div>}
        {info && <div className="notice ok">{info}</div>}
      </div>
      {projects === null ? (
        <div className="muted">Loading…</div>
      ) : projects.length === 0 ? (
        <div className="card flat muted">No projects yet. Create one above, or import a .eden.json file (for example examples/projects/moba-example.eden.json from the repository).</div>
      ) : (
        <div className="grid2" data-testid="project-list">
          {projects.map((p) => (
            <div className="card" key={p.id} data-testid="project-card">
              <h3>{p.name}</h3>
              <div className="small muted">
                Revision {p.revision} · {new Date(p.updatedAt).toLocaleString()}
              </div>
              <div className="small muted">
                {p.project.maps.length} map(s) · {p.project.maps.reduce((n, m) => n + m.entities.length, 0)} entities · {p.project.rules.length} rules
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <a className="btn primary small" href={projectHref(p.id, 'overview')} data-testid="open-project">
                  Open
                </a>
                <button
                  className="btn small"
                  onClick={async () => {
                    downloadText(await buildPortableFile(p.project), `${safeFileName(p.name)}.eden.json`);
                  }}
                >
                  Export
                </button>
                <button
                  className="btn small danger"
                  onClick={() =>
                    confirm({
                      title: `Delete "${p.name}"?`,
                      message: 'The project, its imported images and its snapshots are removed from this device. Export it first if you may want it back.',
                      confirmLabel: 'Delete project',
                      danger: true,
                      onConfirm: async () => {
                        await db.deleteProject(p.id);
                        await refresh();
                      },
                    })
                  }
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <RemoteProjects onCloned={() => void refresh()} />
      <div className="card flat small muted">
        <strong>Install on your phone or desktop:</strong> open this page in your browser and choose “Add to Home Screen” / “Install app”. After the first visit Eden Studio works
        without an internet connection.
      </div>
    </div>
  );
}

/** Projects stored on the connected sync server that are not on this device yet. */
function RemoteProjects({ onCloned }: { onCloned: () => void }) {
  const cfg = loadServerConfig();
  const [list, setList] = useState<RemoteProjectInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [local, setLocal] = useState<Set<string>>(new Set());
  const load = async () => {
    if (!cfg?.token) return;
    try {
      setList(await listRemoteProjects(cfg));
      setLocal(new Set((await db.listProjects()).map((p) => p.id)));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!cfg?.token) return null;
  const missing = (list ?? []).filter((p) => !local.has(p.id));
  return (
    <div className="card" data-testid="remote-projects">
      <h2>On your sync server</h2>
      <div className="small muted">{cfg.url}</div>
      {error && <div className="notice error small">{error}</div>}
      {list && missing.length === 0 && <div className="small muted">Every project on the server is already on this device.</div>}
      {missing.map((p) => (
        <div key={p.id} className="row" style={{ marginTop: 6 }}>
          <span className="grow">
            {p.name} <span className="tiny muted">server revision {p.revision}</span>
          </span>
          <button
            className="btn small"
            data-testid="clone-remote"
            onClick={async () => {
              try {
                await cloneRemote(cfg, p.id);
                await load();
                onCloned();
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              }
            }}
          >
            Copy to this device
          </button>
        </div>
      ))}
    </div>
  );
}
