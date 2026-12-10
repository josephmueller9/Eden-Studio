import { useEffect, useState, type ReactNode } from 'react';
import { STAGES, stageStatus, type StageId } from '@eden/core';
import { closeProject, openProject, projectState, redo, saveNow, undo, useProjectState, useStore, uiState } from './lib/store';
import { navigate, projectHref, useRoute } from './lib/router';
import { Home } from './pages/Home';
import { Overview } from './pages/Overview';
import { Questions } from './pages/Questions';
import { ArtDirection } from './pages/ArtDirection';
import { MapDesigner } from './pages/map/MapDesigner';
import { Rules } from './pages/Rules';
import { DataPage } from './pages/Data';
import { Playtest } from './pages/Playtest';
import { UnityPage } from './pages/Unity';
import { Settings } from './pages/Settings';
import { Issues } from './pages/Issues';
import { Planned } from './pages/Planned';

/** Which section of the app implements each journey stage. */
export const STAGE_SECTION: Record<StageId, string> = {
  define: 'define',
  player: 'player',
  art: 'art',
  map: 'map',
  population: 'map',
  rules: 'rules',
  combat: 'planned-combat',
  items: 'data',
  'art-production': 'planned-art-production',
  'ui-audio': 'planned-ui-audio',
  playtest: 'playtest',
};

export function App() {
  const route = useRoute();
  if (route.page === 'project' && route.projectId) return <ProjectShell projectId={route.projectId} section={route.section} rest={route.rest} />;
  return (
    <div className="app" style={{ gridTemplateRows: 'var(--header-h) 1fr' }}>
      <header className="header">
        <img className="logo" src="./icon.svg" alt="" />
        <div className="title">Eden Studio</div>
        <OnlineBadge />
      </header>
      <main className="main">
        <Home />
      </main>
    </div>
  );
}

function OnlineBadge() {
  const online = useStore(uiState, (s) => s.online);
  return (
    <span className="status" title={online ? 'Online' : 'Offline: everything keeps working and is saved on this device.'} data-testid="online-status">
      {online ? '● Online' : '○ Offline'}
    </span>
  );
}

function SaveBadge() {
  const s = useProjectState();
  const text = { saved: 'Saved', saving: 'Saving…', unsaved: 'Unsaved changes', error: 'Save failed' }[s.saveStatus];
  return (
    <span className="status hide-mobile" data-testid="save-status" title={s.saveError ?? `Revision ${s.savedRevision}`}>
      {text}
    </span>
  );
}

function ProjectShell({ projectId, section, rest }: { projectId: string; section: string; rest: string[] }) {
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading');
  const ps = useProjectState();
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (ps.project?.id === projectId) {
      setState('ready');
      return;
    }
    setState('loading');
    openProject(projectId).then((ok) => !cancelled && setState(ok ? 'ready' : 'missing'));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => setNavOpen(false), [section]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveNow();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (state === 'missing')
    return (
      <div className="page">
        <div className="card">
          <h2>Project not found</h2>
          <p>This project is not stored in this browser. It may have been deleted, or it lives on another device (use export/import or sync).</p>
          <a className="btn" href="#/">
            Back to projects
          </a>
        </div>
      </div>
    );
  const project = ps.project;
  if (state === 'loading' || !project || project.id !== projectId) return <div className="page muted">Loading project…</div>;

  const href = (s: string) => projectHref(projectId, s);
  const isMap = section === 'map';
  let content: ReactNode;
  switch (section) {
    case 'overview':
      content = <Overview />;
      break;
    case 'define':
      content = <Questions stage="define" />;
      break;
    case 'player':
      content = <Questions stage="player" />;
      break;
    case 'art':
      content = <ArtDirection />;
      break;
    case 'map':
      content = <MapDesigner mapId={rest[0]} />;
      break;
    case 'rules':
      content = <Rules focusRuleId={rest[0]} />;
      break;
    case 'data':
      content = <DataPage tab={rest[0]} />;
      break;
    case 'playtest':
      content = <Playtest />;
      break;
    case 'unity':
      content = <UnityPage />;
      break;
    case 'settings':
      content = <Settings />;
      break;
    case 'issues':
      content = <Issues />;
      break;
    default:
      content = section.startsWith('planned-') ? <Planned stageId={section.slice(8) as StageId} /> : <Overview />;
  }

  return (
    <div className="app">
      <header className="header">
        <button
          className="hide-desktop-only"
          onClick={() => {
            closeProject();
            navigate('#/');
          }}
          title="All projects"
          aria-label="All projects"
        >
          ⌂
        </button>
        <div className="title" data-testid="project-title">
          {project.name}
          <small className="hide-mobile">rev {ps.savedRevision}</small>
        </div>
        <SaveBadge />
        <OnlineBadge />
        <button onClick={undo} disabled={!ps.canUndo} title={ps.undoLabel ? `Undo: ${ps.undoLabel} (Ctrl+Z)` : 'Nothing to undo'} data-testid="undo">
          ↶<span className="hide-mobile"> Undo</span>
        </button>
        <button onClick={redo} disabled={!ps.canRedo} title={ps.redoLabel ? `Redo: ${ps.redoLabel} (Ctrl+Shift+Z)` : 'Nothing to redo'} data-testid="redo">
          ↷<span className="hide-mobile"> Redo</span>
        </button>
      </header>
      <div className="workspace">
        <nav className={`sidenav${navOpen ? ' open' : ''}`} data-testid="sidenav">
          <a href={href('overview')} className={section === 'overview' ? 'active' : ''}>
            <span className="num">★</span> Overview
          </a>
          <div className="section">Development journey</div>
          {STAGES.map((st) => {
            const sec = STAGE_SECTION[st.id];
            const status = stageStatus(project, st.id);
            const active = section === sec && (st.id !== 'population' || false);
            return (
              <a key={st.id} href={href(sec)} className={`${active ? 'active' : ''} ${st.availability === 'planned' ? 'planned' : ''}`} data-testid={`nav-${st.id}`}>
                <span className={`num ${status}`}>{status === 'done' ? '✓' : st.number}</span>
                <span className="grow">{st.title}</span>
                {st.availability === 'planned' && <span className="badge tiny">planned</span>}
              </a>
            );
          })}
          <div className="section">Project</div>
          <a href={href('data')} className={section === 'data' ? 'active' : ''}>
            <span className="num">≡</span> Templates & data
          </a>
          <a href={href('unity')} className={section === 'unity' ? 'active' : ''} data-testid="nav-unity">
            <span className="num">U</span> Unity
          </a>
          <a href={href('issues')} className={section === 'issues' ? 'active' : ''}>
            <span className="num">!</span> Issues
          </a>
          <a href={href('settings')} className={section === 'settings' ? 'active' : ''} data-testid="nav-settings">
            <span className="num">⚙</span> Settings & backups
          </a>
          <a
            href="#/"
            onClick={() => {
              closeProject();
            }}
          >
            <span className="num">⌂</span> All projects
          </a>
        </nav>
        <main className="main" style={isMap ? { overflow: 'hidden' } : undefined}>
          {content}
        </main>
      </div>
      <nav className="bottomnav" data-testid="bottomnav">
        <a href={href('overview')} className={section === 'overview' ? 'active' : ''}>
          <span className="ico">★</span>Journey
        </a>
        <a href={href('map')} className={section === 'map' ? 'active' : ''}>
          <span className="ico">▦</span>Map
        </a>
        <a href={href('rules')} className={section === 'rules' ? 'active' : ''}>
          <span className="ico">⚑</span>Rules
        </a>
        <a href={href('playtest')} className={section === 'playtest' ? 'active' : ''}>
          <span className="ico">▶</span>Play
        </a>
        <button onClick={() => setNavOpen((o) => !o)} data-testid="more-nav">
          <span className="ico">☰</span>More
        </button>
      </nav>
    </div>
  );
}

// Re-exported for pages that need to know about the shell state.
export { projectState };
