import { useMemo } from 'react';
import { validateProject, type ProjectIssue } from '@eden/core';
import { useProject } from '../lib/store';
import { projectHref } from '../lib/router';
import { Empty, Help } from '../components/common';

/** Every problem the project validator finds, with a link to where it can be fixed. */
export function Issues() {
  const project = useProject()!;
  const issues = useMemo(() => validateProject(project), [project]);
  const order = { error: 0, warning: 1, info: 2 } as const;
  const sorted = [...issues].sort((a, b) => order[a.severity] - order[b.severity]);
  const linkFor = (i: ProjectIssue): string => {
    if (i.area === 'rules') return projectHref(project.id, 'rules', i.targetId ?? '');
    if (i.area === 'player') return projectHref(project.id, 'player');
    if (i.area === 'data') return projectHref(project.id, 'data');
    if (i.mapId) return projectHref(project.id, 'map', i.mapId);
    return projectHref(project.id, 'overview');
  };
  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <h1>Project check</h1>
      <Help help="Eden Studio checks the whole project for broken references and design problems, such as a spawn point inside a wall or a rule that cannot run yet. Errors stop the playtest or Unity generation; warnings do not." />
      {sorted.length === 0 ? (
        <Empty>No problems found.</Empty>
      ) : (
        <div className="col" data-testid="issue-list">
          {sorted.map((i) => (
            <div key={i.id} className={`notice ${i.severity === 'error' ? 'error' : i.severity === 'warning' ? 'warn' : 'info'}`} data-testid="issue">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <strong>
                  {i.severity === 'error' ? 'Error' : i.severity === 'warning' ? 'Warning' : 'Note'} · {i.area}
                </strong>
                <a className="btn small" href={linkFor(i)}>
                  Go there
                </a>
              </div>
              <div>{i.message}</div>
              {i.fix && <div className="small muted">How to fix: {i.fix}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
