import { useState } from 'react';
import {
  answerLabel,
  answerQuestion,
  nextQuestion,
  questionById,
  visibleQuestions,
  type AnswerValue,
  type GuidedQuestion,
} from '@eden/core';
import { update, useProject } from '../lib/store';
import { projectHref } from '../lib/router';
import { Help, NumberInput, useGuidance } from '../components/common';
import { PlayerSettings } from './PlayerSettings';
import { SystemRecommendations } from './Overview';

/**
 * Guided questions, one at a time. The next question depends on earlier answers (adaptive);
 * every question can be skipped as "not sure yet" and changed later.
 */
export function Questions({ stage }: { stage: 'define' | 'player' }) {
  const project = useProject()!;
  const level = useGuidance();
  const [advanced, setAdvanced] = useState(level === 'detailed');
  const [editing, setEditing] = useState<string | null>(null);
  const all = visibleQuestions(project, stage, advanced);
  const pending = nextQuestion(project, stage, advanced);
  const current = editing ? questionById(editing) : pending;
  const answered = all.filter((q) => q.id in project.answers);
  const progress = all.length ? Math.round((answered.length / all.length) * 100) : 100;

  const answer = (q: GuidedQuestion, v: AnswerValue) => {
    update(`Answer: ${q.prompt}`, (d) => answerQuestion(d as never, q.id, v));
    setEditing(null);
  };

  return (
    <div className="page">
      <h1>{stage === 'define' ? '1. Define the game' : '2. Player experience'}</h1>
      <div className="progress" aria-label={`${progress}% answered`}>
        <div style={{ width: `${progress}%` }} />
      </div>
      {current ? (
        <QuestionCard
          key={current.id}
          q={current}
          value={project.answers[current.id]}
          answers={project.answers}
          onAnswer={(v) => answer(current, v)}
          onCancel={editing ? () => setEditing(null) : undefined}
          index={all.findIndex((q) => q.id === current.id) + 1}
          total={all.length}
        />
      ) : (
        <div className="card" data-testid="questions-done">
          <h2>{stage === 'define' ? 'Your game is described.' : 'Movement and camera are set.'}</h2>
          <p className="muted">You can change any answer below at any time. Nothing has been added to your game except what you approve.</p>
          {stage === 'define' ? (
            <a className="btn primary" href={projectHref(project.id, 'overview')}>
              See recommended systems
            </a>
          ) : (
            <a className="btn primary" href={projectHref(project.id, 'map')}>
              Continue to the map
            </a>
          )}
        </div>
      )}
      {stage === 'define' && !current && <SystemRecommendations />}
      {stage === 'player' && !current && <PlayerSettings />}
      <div className="card flat">
        <div className="row">
          <h3 className="grow" style={{ margin: 0 }}>
            Your answers
          </h3>
          <label className="row small">
            <input type="checkbox" checked={advanced} onChange={(e) => setAdvanced(e.target.checked)} data-testid="show-advanced-questions" /> Show advanced questions
          </label>
        </div>
        <table className="list" style={{ marginTop: 8 }}>
          <tbody>
            {all.map((q) => (
              <tr key={q.id}>
                <td>{q.prompt}</td>
                <td className={q.id in project.answers ? '' : 'muted'}>{answerLabel(q, project.answers[q.id])}</td>
                <td style={{ textAlign: 'right' }}>
                  <button className="btn small" onClick={() => setEditing(q.id)}>
                    {q.id in project.answers ? 'Change' : 'Answer'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function QuestionCard({
  q,
  value,
  answers,
  onAnswer,
  onCancel,
  index,
  total,
}: {
  q: GuidedQuestion;
  value: AnswerValue | undefined;
  answers: Record<string, AnswerValue>;
  onAnswer: (v: AnswerValue) => void;
  onCancel?: () => void;
  index: number;
  total: number;
}) {
  const rec = q.recommended?.(answers);
  const [multi, setMulti] = useState<string[]>(Array.isArray(value) ? value : Array.isArray(rec) ? rec : []);
  const [num, setNum] = useState<number>(typeof value === 'number' ? value : typeof rec === 'number' ? rec : (q.min ?? 0));
  const [custom, setCustom] = useState(typeof value === 'object' && value && !Array.isArray(value) ? value.custom : '');
  const [showCustom, setShowCustom] = useState(false);

  return (
    <div className="card" data-testid="question-card" data-question={q.id}>
      <div className="small muted">
        Question {index} of {total}
      </div>
      <div className="question">{q.prompt}</div>
      <Help help={q.help} detail={q.detail} />
      {q.type === 'single' && (
        <div className="options">
          {q.options!.map((o) => (
            <button
              key={o.value}
              className={`option ${value === o.value ? 'selected' : ''}`}
              onClick={() => onAnswer(o.value)}
              data-testid={`option-${o.value}`}
            >
              {rec === o.value && <div className="rec">Recommended</div>}
              <div>
                <strong>{o.label}</strong>
              </div>
              {o.description && <div className="desc">{o.description}</div>}
            </button>
          ))}
        </div>
      )}
      {q.type === 'multi' && (
        <>
          <div className="row" style={{ margin: '12px 0' }}>
            {q.options!.map((o) => (
              <button
                key={o.value}
                className={`chip ${multi.includes(o.value) ? 'selected' : ''}`}
                onClick={() => setMulti((m) => (m.includes(o.value) ? m.filter((x) => x !== o.value) : [...m, o.value]))}
                data-testid={`option-${o.value}`}
              >
                {multi.includes(o.value) ? '✓ ' : ''}
                {o.label}
              </button>
            ))}
          </div>
          <button className="btn primary" disabled={multi.length === 0} onClick={() => onAnswer(multi)} data-testid="answer-continue">
            Continue
          </button>
        </>
      )}
      {q.type === 'number' && (
        <div className="row" style={{ margin: '12px 0' }}>
          <div style={{ width: 160 }}>
            <NumberInput value={num} min={q.min} max={q.max} step={q.step} onChange={setNum} testId="answer-number" />
          </div>
          {q.unit && <span className="muted">{q.unit}</span>}
          {typeof rec === 'number' && <span className="small muted">Recommended: {rec}</span>}
          <button className="btn primary" onClick={() => onAnswer(num)} data-testid="answer-continue">
            Continue
          </button>
        </div>
      )}
      {q.type === 'text' && (
        <div className="row" style={{ margin: '12px 0' }}>
          <input type="text" value={custom} onChange={(e) => setCustom(e.target.value)} />
          <button className="btn primary" onClick={() => onAnswer(custom)} disabled={!custom.trim()}>
            Continue
          </button>
        </div>
      )}
      {q.allowCustom && (
        <div style={{ marginTop: 8 }}>
          {showCustom ? (
            <div className="row">
              <input type="text" value={custom} placeholder="Describe it in your own words" onChange={(e) => setCustom(e.target.value)} style={{ maxWidth: 360 }} />
              <button className="btn" disabled={!custom.trim()} onClick={() => onAnswer({ custom: custom.trim() })}>
                Use my answer
              </button>
            </div>
          ) : (
            <button className="btn ghost small" onClick={() => setShowCustom(true)}>
              Something else…
            </button>
          )}
        </div>
      )}
      <div className="row" style={{ marginTop: 12 }}>
        {q.allowUndecided && (
          <button className="btn ghost small" onClick={() => onAnswer('undecided')} data-testid="answer-undecided">
            Not sure yet: decide later
          </button>
        )}
        {onCancel && (
          <button className="btn ghost small" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
