import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Calendar, Languages, RefreshCw, Sparkles, Target, Zap } from 'lucide-react';
import { AppShell } from '../components/AppShell.jsx';
import { SpeakSphereLoader } from '../components/loader/SpeakSphereLoader.jsx';
import { DynamicQuestionCard } from '../components/DynamicQuestionCard.jsx';
import { MissionCard } from '../components/MissionCard.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { SUPPORTED_LANGUAGES } from '../lib/lsrwEngine.js';
import { computeMissionSessionStats, formatUserFriendlyMissionError } from '../lib/learningLabs.js';
import {
  DIFFICULTY_MODES,
  EDUCATION_STAGES,
  LSRW_SKILLS,
  getLocalDateKey,
  resolveEducationStage,
} from '../lib/questionEngine.js';
import {
  generateCustomPracticeSession,
  loadIncompletePastMissionSessions,
  loadIncompletePastSessions,
  loadOrCreateDailyMissions,
  loadOrCreateDailySession,
  saveQuestionCompletion,
  submitDailyMission,
} from '../services/dailyMissionService.js';
import { recordSkillPracticeScore } from '../services/studentLearningProfileService.js';
import { awardVerifiedXp } from '../services/learningLabService.js';

export function MissionsPage() {
  const { user, profile, skillProfile, authReady, updateUserProfile, applySkillProfile } = useAuth();
  const defaultStage = resolveEducationStage(profile?.educationStage, profile?.educationalCategory);

  const [activeTab, setActiveTab] = useState('missions'); // 'missions' | 'questions'

  // Daily Missions state
  const [missionSession, setMissionSession] = useState(null);
  const [missionSource, setMissionSource] = useState('');
  const [pastMissions, setPastMissions] = useState([]);
  const [missionsLoading, setMissionsLoading] = useState(false);
  const [missionsError, setMissionsError] = useState('');
  const [xpToast, setXpToast] = useState('');

  // Dynamic Question Practice state (preserved from Phase 3)
  const [session, setSession] = useState(null);
  const [sessionSource, setSessionSource] = useState('');
  const [pastSessions, setPastSessions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [difficultyMode, setDifficultyMode] = useState('adaptive');
  const [selectedStageId, setSelectedStageId] = useState(defaultStage.id);
  const [focusSkill, setFocusSkill] = useState('all');

  const [language, setLanguage] = useState(profile?.preferredLanguage || 'English');
  const [explainNative, setExplainNative] = useState(
    Boolean(profile?.preferredLanguage && profile.preferredLanguage !== 'English')
  );

  const loadedMissionsUidRef = useRef('');
  const loadedQuestionsUidRef = useRef('');
  const missionsBusyRef = useRef(false);
  const questionsBusyRef = useRef(false);
  const lastMissionActionRef = useRef({ forceRegenerate: false });
  const lastQuestionActionRef = useRef({ kind: 'daily', forceRegenerate: false, mode: 'adaptive' });

  useEffect(() => {
    setSelectedStageId(defaultStage.id);
  }, [defaultStage.id]);

  const loadMissions = useCallback(
    async ({ forceRegenerate = false } = {}) => {
      if (!user?.uid || missionsBusyRef.current) return;
      missionsBusyRef.current = true;
      lastMissionActionRef.current = { forceRegenerate };
      setMissionsError('');
      setMissionsLoading(true);
      try {
        const [{ session: active, source }, incomplete] = await Promise.all([
          loadOrCreateDailyMissions({ user, profile, skillProfile, forceRegenerate }),
          loadIncompletePastMissionSessions(user),
        ]);
        setMissionSession(active);
        setMissionSource(source);
        setPastMissions(incomplete);
      } catch (err) {
        setMissionsError(formatUserFriendlyMissionError(err, 'your daily missions'));
      } finally {
        missionsBusyRef.current = false;
        setMissionsLoading(false);
      }
    },
    [user, profile, skillProfile]
  );

  const loadTodayQuestions = useCallback(
    async ({ forceRegenerate = false, mode = difficultyMode } = {}) => {
      if (!user?.uid || questionsBusyRef.current) return;
      questionsBusyRef.current = true;
      lastQuestionActionRef.current = { kind: 'daily', forceRegenerate, mode };
      setError('');
      setLoading(true);
      try {
        const [{ session: activeSession, source }, incomplete] = await Promise.all([
          loadOrCreateDailySession({
            user,
            profile,
            skillProfile,
            difficultyMode: mode,
            focusSkill: 'all',
            forceRegenerate,
            count: 6,
          }),
          loadIncompletePastSessions(user),
        ]);
        setSession(activeSession);
        setSessionSource(source);
        setPastSessions(
          incomplete.filter((s) => s.focusSkill !== 'missions')
        );
      } catch (err) {
        setError(formatUserFriendlyMissionError(err, 'your daily question set'));
      } finally {
        questionsBusyRef.current = false;
        setLoading(false);
      }
    },
    [user, profile, skillProfile, difficultyMode]
  );

  useEffect(() => {
    if (!authReady || !user?.uid) {
      setMissionSession(null);
      setMissionSource('');
      setPastMissions([]);
      setSession(null);
      setSessionSource('');
      setPastSessions([]);
      setXpToast('');
      setMissionsError('');
      setError('');
      loadedMissionsUidRef.current = '';
      loadedQuestionsUidRef.current = '';
      return;
    }
    if (loadedMissionsUidRef.current !== user.uid) {
      setMissionSession(null);
      setMissionSource('');
      setPastMissions([]);
      setSession(null);
      setSessionSource('');
      setPastSessions([]);
      setXpToast('');
      setMissionsError('');
      setError('');
      loadedMissionsUidRef.current = user.uid;
      loadedQuestionsUidRef.current = '';
      loadMissions();
    }
  }, [authReady, user?.uid, loadMissions]);

  useEffect(() => {
    if (!authReady || !user?.uid || activeTab !== 'questions') return;
    if (loadedQuestionsUidRef.current !== user.uid) {
      loadedQuestionsUidRef.current = user.uid;
      loadTodayQuestions();
    }
  }, [authReady, user?.uid, activeTab, loadTodayQuestions]);

  async function handleSubmitMission({ mission, userAnswer }) {
    if (!missionSession) return;
    const { updatedSession, xpAwarded, score } = await submitDailyMission({
      user,
      missionSession,
      mission,
      userAnswer,
      language,
      explainNative,
      skillProfile,
    });
    setMissionSession(updatedSession);

    if (xpAwarded > 0) {
      await awardVerifiedXp({
        currentXp: profile?.xp || 0,
        deltaXp: xpAwarded,
        updateUserProfile,
      });
      setXpToast(`Verified! "${mission.title}" scored ${score}% — earned +${xpAwarded} XP.`);
    } else {
      setXpToast(`Evaluated at ${score}%. Try revising your response next time for XP!`);
    }

    if (mission.skill) {
      try {
        await recordSkillPracticeScore({
          user,
          currentProfile: skillProfile,
          skill: mission.skill,
          activityScore: score,
          weight: 0.2,
          onUpdated: applySkillProfile,
        });
      } catch {
        // non-fatal
      }
    }

    if (updatedSession.status === 'completed' && missionSource === 'past') {
      setPastMissions((prev) => prev.filter((p) => p.id !== updatedSession.id));
    }
  }

  async function handleGenerateCustomSet() {
    if (!user?.uid || questionsBusyRef.current) return;
    questionsBusyRef.current = true;
    lastQuestionActionRef.current = { kind: 'custom', forceRegenerate: true, mode: difficultyMode };
    setError('');
    setLoading(true);
    try {
      const stageObj = EDUCATION_STAGES.find((s) => s.id === selectedStageId) || defaultStage;
      const customSession = await generateCustomPracticeSession({
        user,
        profile,
        skillProfile,
        stageIdOrLabel: stageObj.label,
        difficultyMode,
        focusSkill,
        count: 5,
      });
      setSession(customSession);
      setSessionSource('custom');
    } catch (err) {
      setError(formatUserFriendlyMissionError(err, 'your custom question set'));
    } finally {
      questionsBusyRef.current = false;
      setLoading(false);
    }
  }

  async function handleQuestionCompleted({ questionId, userAnswer, evaluation }) {
    if (!session) return;
    const targetQ = session.questions.find((q) => q.id === questionId);
    const updated = await saveQuestionCompletion({ user, session, questionId, userAnswer, evaluation });
    setSession(updated);

    if (targetQ?.skill && typeof evaluation?.score === 'number') {
      try {
        await recordSkillPracticeScore({
          user,
          currentProfile: skillProfile,
          skill: targetQ.skill,
          activityScore: evaluation.score,
          weight: 0.2,
          onUpdated: applySkillProfile,
        });
      } catch {
        // non-fatal
      }
    }

    if (updated.status === 'completed' && sessionSource === 'past') {
      setPastSessions((prev) => prev.filter((p) => p.id !== updated.id));
    }
  }

  const missions = Array.isArray(missionSession?.questions) ? missionSession.questions : [];
  const missionStats = computeMissionSessionStats(missions);

  const questions = Array.isArray(session?.questions) ? session.questions : [];
  const completedCount = session?.completedCount || 0;
  const totalCount = session?.totalCount || questions.length || 0;

  return (
    <AppShell title="Personalized Daily Missions">
      <div className="page-header">
        <div>
          <h1 className="page-title">Personalized Daily Missions</h1>
          <p className="page-subtitle">
            Fresh LSRW missions generated for your stage, goals, and mistake history. XP is awarded only after AI verification.
          </p>
        </div>

        <div className="segmented-tabs" role="tablist" aria-label="Daily workspace view">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'missions'}
            className={`segmented-tab ${activeTab === 'missions' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('missions')}
          >
            <Target size={14} style={{ marginRight: 5 }} aria-hidden="true" />
            Daily Missions
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'questions'}
            className={`segmented-tab ${activeTab === 'questions' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('questions')}
          >
            <Sparkles size={14} style={{ marginRight: 5 }} aria-hidden="true" />
            Daily Question Set
          </button>
        </div>
      </div>

      {xpToast && (
        <div className="alert alert-success" role="status" style={{ marginBottom: 14 }}>
          {xpToast}
        </div>
      )}

      {/* Language toggle bar shared by both tabs */}
      <div className="dq-session-banner" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className={`toggle-control ${explainNative ? 'is-on' : ''}`}
            aria-pressed={explainNative}
            onClick={() => setExplainNative((v) => !v)}
          >
            <Languages size={14} aria-hidden="true" />
            <span>Feedback language: {explainNative ? language : 'English'}</span>
          </button>
          {explainNative && (
            <select
              className="field-select"
              style={{ width: 'auto', padding: '5px 10px', fontSize: '0.84rem' }}
              aria-label="Choose explanation language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>{lang}</option>
              ))}
            </select>
          )}
        </div>
        <span className="meta-row">
          Total Profile XP: <strong className="mono" style={{ color: 'var(--indigo-900)' }}>{profile?.xp || 0}</strong>
        </span>
      </div>

      {activeTab === 'missions' && (
        <>
          <div className="kpi-grid" style={{ marginBottom: 18 }}>
            <div className="kpi-card">
              <span className="kpi-label">Stage</span>
              <span className="kpi-value" style={{ fontSize: '1.1rem' }}>
                {missionSession?.stageLabel || defaultStage.label}
              </span>
              <span className="kpi-detail">{missionSession?.ageGroup || defaultStage.ageGroup}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Verified missions</span>
              <span className="kpi-value">{missionStats.completedCount}/{missionStats.totalCount}</span>
              <span className="kpi-detail">Balanced L · S · R · W set</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Today’s XP earned</span>
              <span className="kpi-value" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Zap size={18} color="#7c3aed" aria-hidden="true" />
                {missionStats.xpEarned}
              </span>
              <span className="kpi-detail">Up to {missionStats.totalPossibleXp}+ XP with bonus</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Average score</span>
              <span className="kpi-value">{missionStats.averageScore}%</span>
              <span className="kpi-detail">{missionSession?.sessionDate || getLocalDateKey()}</span>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <span className="meta-row">
              {missionSource === 'firestore'
                ? 'Restored today’s saved missions — refreshing keeps your exact set.'
                : missionSource === 'cache'
                  ? 'Restored active same-day missions.'
                  : missionSource === 'generated'
                    ? 'Freshly generated for you by Gemini AI.'
                    : missionSource === 'past'
                      ? `Resuming unfinished missions from ${missionSession?.sessionDate}.`
                      : 'Preparing missions...'}
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {missionSource === 'past' && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => loadMissions({ forceRegenerate: false })}
                >
                  <Calendar size={14} aria-hidden="true" />
                  <span>Back to Today</span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => loadMissions({ forceRegenerate: true })}
                disabled={missionsLoading}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>Refresh Missions</span>
              </button>
            </div>
          </div>

          {missionsError && (
            <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
              {missionsError}{' '}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => loadMissions(lastMissionActionRef.current)}
                disabled={missionsLoading}
              >
                Retry
              </button>
            </div>
          )}

          {missionsLoading && (
            <SpeakSphereLoader
              variant="module"
              message="Creating your personalized LSRW daily missions..."
              subtitle="Balancing your stage, goals, and recent mistake history."
            />
          )}

          {!missionsLoading && missions.length > 0 && (
            <div className="mission-grid">
              {missions.map((mission) => (
                <MissionCard
                  key={mission.id}
                  mission={mission}
                  language={language}
                  explainNative={explainNative}
                  onSubmitMission={handleSubmitMission}
                />
              ))}
            </div>
          )}

          {pastMissions.length > 0 && (
            <section className="dq-past-sessions" aria-label="Unfinished past missions" style={{ marginTop: 22 }}>
              <div>
                <h2 style={{ fontSize: '1.05rem', color: 'var(--indigo-950)' }}>Unfinished Missions from Earlier Days</h2>
                <p className="page-subtitle" style={{ fontSize: '0.84rem' }}>
                  Complete earlier missions anytime to earn their verified XP.
                </p>
              </div>
              <div className="dq-past-grid">
                {pastMissions.map((past) => (
                  <article key={past.id} className="dq-past-item">
                    <strong style={{ color: 'var(--indigo-900)', fontFamily: 'var(--font-mono)' }}>{past.sessionDate}</strong>
                    <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                      {past.stageLabel} · {past.completedCount}/{past.totalCount} verified
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setMissionSession(past);
                        setMissionSource('past');
                      }}
                    >
                      Resume Missions
                    </button>
                  </article>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {activeTab === 'questions' && (
        <>
          <section className="dq-controls-bar" aria-label="Question generation controls">
            <div className="dq-control-group">
              <label className="dq-field">
                <span>Educational Level</span>
                <select className="field-select" value={selectedStageId} onChange={(e) => setSelectedStageId(e.target.value)}>
                  {EDUCATION_STAGES.map((stage) => (
                    <option key={stage.id} value={stage.id}>{stage.label} ({stage.ageGroup})</option>
                  ))}
                </select>
              </label>

              <label className="dq-field">
                <span>Difficulty</span>
                <select className="field-select" value={difficultyMode} onChange={(e) => setDifficultyMode(e.target.value)}>
                  {DIFFICULTY_MODES.map((d) => (
                    <option key={d.id} value={d.id}>{d.label}</option>
                  ))}
                </select>
              </label>

              <label className="dq-field">
                <span>Skill Focus</span>
                <select className="field-select" value={focusSkill} onChange={(e) => setFocusSkill(e.target.value)}>
                  <option value="all">All 4 LSRW Skills</option>
                  {LSRW_SKILLS.map((s) => (
                    <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)} Only</option>
                  ))}
                </select>
              </label>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={handleGenerateCustomSet} disabled={loading}>
                <Sparkles size={15} aria-hidden="true" />
                <span>Generate Custom Set</span>
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadTodayQuestions({ forceRegenerate: true })} disabled={loading}>
                <RefreshCw size={14} aria-hidden="true" />
                <span>Refresh Set</span>
              </button>
            </div>
          </section>

          <div className="dq-session-banner">
            <span><strong>Progress:</strong> {completedCount}/{totalCount} completed · Avg {session?.averageScore ?? 0}%</span>
            <span className="meta-row">{session?.stageLabel || defaultStage.label}</span>
          </div>

          {error && (
            <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
              {error}{' '}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={loading}
                onClick={() => {
                  if (lastQuestionActionRef.current.kind === 'custom') {
                    handleGenerateCustomSet();
                  } else {
                    loadTodayQuestions({
                      forceRegenerate: lastQuestionActionRef.current.forceRegenerate,
                      mode: lastQuestionActionRef.current.mode,
                    });
                  }
                }}
              >
                Retry
              </button>
            </div>
          )}

          {loading && (
            <SpeakSphereLoader
              variant="module"
              message="Preparing your personalized question set..."
            />
          )}

          {!loading && questions.length > 0 && (
            <div className="dq-list">
              {questions.map((q, idx) => (
                <DynamicQuestionCard
                  key={q.id}
                  question={q}
                  index={idx}
                  language={language}
                  explainInMyLanguage={explainNative}
                  skillLevel={skillProfile?.[`${q.skill}Level`]}
                  onCompleted={handleQuestionCompleted}
                />
              ))}
            </div>
          )}

          {pastSessions.length > 0 && (
            <section className="dq-past-sessions" style={{ marginTop: 22 }}>
              <h2 style={{ fontSize: '1.05rem', color: 'var(--indigo-950)' }}>Incomplete Past Question Sets</h2>
              <div className="dq-past-grid">
                {pastSessions.map((past) => (
                  <article key={past.id} className="dq-past-item">
                    <strong style={{ fontFamily: 'var(--font-mono)' }}>{past.sessionDate}</strong>
                    <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                      {past.stageLabel} · {past.completedCount}/{past.totalCount} done
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setSession(past);
                        setSessionSource('past');
                      }}
                    >
                      Resume Session
                    </button>
                  </article>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </AppShell>
  );
}
