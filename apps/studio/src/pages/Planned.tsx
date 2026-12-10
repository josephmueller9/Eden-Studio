import { stageById, type StageId } from '@eden/core';

/** Honest placeholder for journey stages that are on the roadmap but not implemented. */
export function Planned({ stageId }: { stageId: StageId }) {
  let st;
  try {
    st = stageById(stageId);
  } catch {
    st = undefined;
  }
  return (
    <div className="page">
      <div className="card" data-testid="planned-stage">
        <h1>
          {st ? `${st.number}. ${st.title}` : 'Planned feature'} <span className="badge">Planned</span>
        </h1>
        <p>{st?.summary}</p>
        <div className="notice info">
          This stage is part of the Eden Studio roadmap and is <strong>not implemented yet</strong>. Nothing on this page changes your project. See ROADMAP.md in the repository for
          the plan.
        </div>
      </div>
    </div>
  );
}
