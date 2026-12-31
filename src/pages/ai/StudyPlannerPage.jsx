import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, RefreshCw, Sparkles } from 'lucide-react';
import { AppShell } from '../../components/AppShell.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { detectLearningGaps, generateStudyPlan } from '../../lib/lsrwEngine.js';
import { buildStudentContextSnapshot } from '../../lib/learningLabs.js';
import { requestAgentStudyPlan } from '../../services/aiAgentService.js';
import { loadStudentMistakes } from '../../services/learningLabService.js';

export function StudyPlannerPage() {
  const { user, profile, skillProfile } = useAuth();
  const [completedDays, setCompletedDays] = useState({});
  const [weeklyHours, setWeeklyHours] = useState(4);
  const [focusSkill, setFocusSkill] = useState('Balanced');
  const [examGoal, setExamGoal] = useState('');
  const [aiPlan, setAiPlan] = useState(null);
  const [aiMeta, setAiMeta] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [mistakes, setMistakes] = useState([]);

  const baselinePlan = generateStudyPlan(skillProfile);
  const gapReport = detectLearningGaps(skillProfile);

  useEffect(() => {
    let active = true;
    setCompletedDays({});
    setAiPlan(null);
    setAiMeta(null);
    setMistakes([]);
    setError('');
    async function load() {
      if (!user?.uid) return;
      try {
        const list = await loadStudentMistakes(user, 12);
        if (active) setMistakes(list);
      } catch {
        // Keep baseline planner usable if mistake history cannot load
      }
    }
    load();
    return () => { active = false; };
  }, [user?.uid, user]);

  async function handleGenerateAgentPlan(e) {
    e.preventDefault();
    setError('');
    setGenerating(true);
    try {
      const learnerContext = buildStudentContextSnapshot({
        profile,
        skillProfile,
        mistakes,
      });
      const result = await requestAgentStudyPlan({
        learnerContext,
        weeklyHours,
        focusSkill,
        examGoal,
      });
      if (result?.plan) {
        setAiPlan(result.plan);
        setAiMeta({ provider: result.provider, model: result.model });
      } else {
        setError('AI Agent returned an incomplete study plan.');
      }
    } catch (err) {
      setError(err?.message || 'Could not generate an AI study plan right now.');
    } finally {
      setGenerating(false);
    }
  }

  return (
    <AppShell title="AI Study Planner">
      <div className="page-header">
        <div>
          <h1 className="page-title">Personalized weekly study plan</h1>
          <p className="page-subtitle">
            {aiPlan ? aiPlan.summary : baselinePlan.summary}
          </p>
        </div>
        <span className="mono" style={{ fontWeight: 600, color: 'var(--indigo-900)' }}>
          {aiPlan
            ? `${aiPlan.estimatedHoursPerWeek} hrs / week`
            : `${baselinePlan.weeklyGoalMinutes} min / week`}
        </span>
      </div>

      <section className="surface-card" style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} aria-hidden="true" />
            <span>Generate with Centralized AI Agent</span>
          </h2>
          {aiMeta?.model && (
            <span className="meta-row">
              Active model: {aiMeta.model}
            </span>
          )}
        </div>

        <form onSubmit={handleGenerateAgentPlan} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, alignItems: 'end' }}>
          <div className="field-group">
            <label className="field-label" htmlFor="planner-focus">Focus skill</label>
            <select id="planner-focus" className="field-select" value={focusSkill} onChange={(e) => setFocusSkill(e.target.value)}>
              <option value="Balanced">Balanced LSRW</option>
              <option value="Listening">Listening</option>
              <option value="Speaking">Speaking</option>
              <option value="Reading">Reading</option>
              <option value="Writing">Writing</option>
              <option value="Grammar">Grammar</option>
              <option value="Vocabulary">Vocabulary</option>
            </select>
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="planner-hours">Hours per week</label>
            <input
              id="planner-hours"
              type="number"
              min="1"
              max="28"
              className="field-input"
              value={weeklyHours}
              onChange={(e) => setWeeklyHours(Number(e.target.value) || 4)}
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="planner-goal">Target goal (optional)</label>
            <input
              id="planner-goal"
              type="text"
              className="field-input"
              placeholder="e.g., Campus interview fluency"
              value={examGoal}
              maxLength={160}
              onChange={(e) => setExamGoal(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={generating}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>{generating ? 'Generating…' : 'Generate 7-Day Plan'}</span>
          </button>
        </form>

        {error && (
          <div className="alert alert-error" style={{ marginTop: 12 }}>
            {error}
          </div>
        )}
      </section>

      {gapReport.gaps.length > 0 && (
        <section className="surface-card" style={{ marginBottom: 18 }}>
          <h2 className="card-title" style={{ marginBottom: 10 }}>Early Learning Gap Detection</h2>
          <div className="list-stack">
            {gapReport.gaps.map((gap) => (
              <div className="list-row" key={gap.skill}>
                <div>
                  <div className="list-row-title">
                    {gap.label} · {gap.level} ({gap.score}%) — {gap.severity}
                  </div>
                  <div className="list-row-sub">{gap.recommendation}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {aiPlan ? (
        <section className="surface-card">
          <h2 className="card-title" style={{ marginBottom: 6 }}>{aiPlan.planTitle}</h2>
          {aiPlan.coachTip && (
            <p className="page-subtitle" style={{ marginBottom: 14 }}>Coach tip: {aiPlan.coachTip}</p>
          )}
          <div className="list-stack">
            {aiPlan.days.map((item) => {
              const done = Boolean(completedDays[item.day]);
              return (
                <div className="list-row" key={item.day} style={{ alignItems: 'flex-start' }}>
                  <div style={{ flex: 1 }}>
                    <div className="list-row-title" style={{ textDecoration: done ? 'line-through' : 'none' }}>
                      {item.day} — {item.activityTitle}
                    </div>
                    <div className="list-row-sub" style={{ marginTop: 2 }}>
                      {item.instructions}
                    </div>
                    <div className="meta-row" style={{ marginTop: 6 }}>
                      {item.skill} · {item.difficulty} · {item.durationMinutes} min
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {item.recommendedRoute && (
                      <Link to={item.recommendedRoute} className="btn btn-sm btn-secondary">
                        <span>Open</span>
                        <ArrowRight size={13} aria-hidden="true" />
                      </Link>
                    )}
                    <button
                      type="button"
                      className={`btn btn-sm ${done ? 'btn-indigo' : 'btn-secondary'}`}
                      onClick={() => setCompletedDays((prev) => ({ ...prev, [item.day]: !prev[item.day] }))}
                    >
                      {done ? 'Completed' : 'Mark done'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <section className="surface-card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>Recommended Weekly Schedule</h2>
          <div className="list-stack">
            {baselinePlan.schedule.map((item) => {
              const done = Boolean(completedDays[item.day]);
              return (
                <div className="list-row" key={item.day}>
                  <div>
                    <div className="list-row-title" style={{ textDecoration: done ? 'line-through' : 'none' }}>
                      {item.day} — {item.task}
                    </div>
                    <div className="list-row-sub">
                      Focus: {item.skill} · {item.minutes} minutes
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${done ? 'btn-indigo' : 'btn-secondary'}`}
                    onClick={() => setCompletedDays((prev) => ({ ...prev, [item.day]: !prev[item.day] }))}
                  >
                    {done ? 'Completed' : 'Mark done'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </AppShell>
  );
}
