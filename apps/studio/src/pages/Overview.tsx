import { useMemo } from 'react';
import { checkStage, defaultRegistry, declineSystem, enableSystem, recommendSystems, STAGES, stageStatus, suggestedStage, validateProject } from '@eden/core';
import { update, useProject } from '../lib/store';
import { projectHref } from '../lib/router';
import { Help } from '../components/common';
import { STAGE_SECTION } from '../App';

export function Overview() {
  const project = useProject()!;
  const next = suggestedStage(project);
  const issues = useMemo(() => validateProject(project), [project]);
  const errors = issues.filter((i) => i.severity === 'error');
  return (
    <div className="page">
      <h1>{project.name}</h1>
      <Help
        help="Work through the stages in any order. Eden Studio tells you when something an action needs is missing, and where to add it."
        detail="Stages marked planned are part of the roadmap and are not implemented yet. Everything shown as available works without Unity and without an internet connection."
      />
      {errors.length > 0 && (
        <div className="notice danger" data-testid="critical-issues">
          <strong>{errors.length} problem(s) need attention.</strong> <a href={projectHref(project.id, 'issues')}>Review issues</a>
        </div>
      )}
      <div className="card">
        <div className="row">
          <h2 className="grow" style={{ margin: 0 }}>
            Development journey
          </h2>
          <a className="btn primary" href={projectHref(project.id, STAGE_SECTION[next])} data-testid="continue-journey">
            Continue: {STAGES.find((s) => s.id === next)?.title}
          </a>
        </div>
        <table className="list" style={{ marginTop: 10 }}>
          <tbody>
            {STAGES.map((st) => {
              const status = stageStatus(project, st.id);
              const deps = checkStage(project, st.id);
              return (
                <tr key={st.id} data-testid={`stage-${st.id}`}>
                  <td style={{ width: 28 }}>
                    <span className={`badge ${status === 'done' ? 'ok' : status === 'in-progress' ? 'warn' : ''}`}>{st.number}</span>
                  </td>
                  <td>
                    <a href={projectHref(project.id, STAGE_SECTION[st.id])}>
                      <strong>{st.title}</strong>
                    </a>
                    <div className="small muted">{st.summary}</div>
                    {deps.missingRequired.map((m) => (
                      <div key={m.id} className="small" style={{ color: 'var(--danger)' }}>
                        Needs first: <a href={projectHref(project.id, STAGE_SECTION[m.resolveStage])}>{m.label}</a> · {m.why}
                      </div>
                    ))}
                    {deps.missingRecommended.map((m) => (
                      <div key={m.id} className="small muted">
                        Recommended first: <a href={projectHref(project.id, STAGE_SECTION[m.resolveStage])}>{m.label}</a>
                      </div>
                    ))}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {st.availability === 'planned' ? (
                      <span className="badge">Planned</span>
                    ) : st.availability === 'partial' ? (
                      <span className="badge info">Partly available</span>
                    ) : (
                      <span className={`badge ${status === 'done' ? 'ok' : ''}`}>{status.replace('-', ' ')}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <SystemRecommendations />
    </div>
  );
}

/** Recommended systems: nothing is added until the developer approves it. */
export function SystemRecommendations() {
  const project = useProject()!;
  const recs = recommendSystems(project);
  if (!('genre' in project.answers)) {
    return (
      <div className="card flat">
        <h2>Recommended systems</h2>
        <p className="muted">
          Answer a few questions in <a href={projectHref(project.id, 'define')}>Define the game</a> and Eden Studio will recommend systems. Nothing is added without your approval.
        </p>
      </div>
    );
  }
  return (
    <div className="card" data-testid="system-recommendations">
      <h2>Recommended systems</h2>
      <Help help="These are suggestions based on your answers. Approving a system only adds its minimal foundation (for example an empty map or two teams), never finished gameplay." />
      <table className="list">
        <tbody>
          {recs.map((r) => {
            const sys = defaultRegistry.system(r.systemId);
            const decision = project.systems[r.systemId]?.status;
            return (
              <tr key={r.systemId} data-testid={`system-${r.systemId}`}>
                <td>
                  <strong>{sys?.label ?? r.systemId}</strong>{' '}
                  {sys?.availability === 'planned' && <span className="badge">Planned: guidance only</span>}
                  {sys?.availability === 'configuration-only' && <span className="badge warn">Configuration data only</span>}
                  <div className="small muted">{r.reason}</div>
                  {sys && <Help help={sys.description} />}
                </td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  {decision === 'enabled' ? (
                    <span className="badge ok">Added</span>
                  ) : (
                    <>
                      <button className="btn small primary" onClick={() => update(`Add system: ${sys?.label ?? r.systemId}`, (d) => enableSystem(d as never, r.systemId))} data-testid={`enable-${r.systemId}`}>
                        Add
                      </button>{' '}
                      {decision === 'declined' ? (
                        <span className="badge">Not now</span>
                      ) : (
                        <button className="btn small" onClick={() => update(`Decline system: ${sys?.label ?? r.systemId}`, (d) => declineSystem(d as never, r.systemId))}>
                          Not now
                        </button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
