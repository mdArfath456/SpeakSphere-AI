import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Flame,
  Headphones,
  Mic,
  PenTool,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AppShell } from '../../components/AppShell.jsx';
import { SpeakSphereLoader } from '../../components/loader/SpeakSphereLoader.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { db } from '../../firebase/config.js';
import { getGuestActivities, isGuestUser } from '../../lib/guestSession.js';
import { buildSkillMasteryMap, detectLearningGaps, generateStudyPlan } from '../../lib/lsrwEngine.js';
import { computeDashboardMetrics } from '../../lib/progressStats.js';
import { ERROR_CATEGORIES, logAppError, toUserFriendlyError } from '../../lib/errorHandler.js';
import { getDashboardGreeting } from '../../lib/occasionGreeting.js';

export function StudentDashboard({ mode = 'student' }) {
  const { user, profile, skillProfile, skillProfileError, retryLoadProfile } = useAuth();
  const [recentActivities, setRecentActivities] = useState([]);
  const [loadingActivities, setLoadingActivities] = useState(true);
  const [activitiesError, setActivitiesError] = useState('');

  const loadRecent = useCallback(async (isCancelled = () => false) => {
    if (!user?.uid) {
      if (!isCancelled()) {
        setRecentActivities([]);
        setActivitiesError('');
        setLoadingActivities(false);
      }
      return;
    }
    if (isGuestUser(user)) {
      if (!isCancelled()) {
        setRecentActivities(getGuestActivities().slice(0, 100));
        setActivitiesError('');
        setLoadingActivities(false);
      }
      return;
    }
    if (!isCancelled()) {
      setLoadingActivities(true);
      setActivitiesError('');
    }
    try {
      const q = query(collection(db, 'dailyActivities'), where('ownerId', '==', user.uid), limit(100));
      const snap = await getDocs(q);
      if (isCancelled()) return;
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      rows.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() || (Date.parse(a.createdAt) || 0);
        const tb = b.createdAt?.toMillis?.() || (Date.parse(b.createdAt) || 0);
        return tb - ta;
      });
      setRecentActivities(rows);
      setActivitiesError('');
    } catch (err) {
      logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'dashboard-load-activities' });
      if (!isCancelled()) {
        setRecentActivities([]);
        setActivitiesError(toUserFriendlyError(err, 'Could not load your learning activity from the database. Please retry.', { category: ERROR_CATEGORIES.DATABASE }));
      }
    } finally {
      if (!isCancelled()) setLoadingActivities(false);
    }
  }, [user]);

  // Immediately clear previous user's activities whenever UID changes to prevent cross-account flash.
  useEffect(() => {
    let cancelled = false;
    setRecentActivities([]);
    setActivitiesError('');
    setLoadingActivities(Boolean(user?.uid));
    loadRecent(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [user?.uid, loadRecent]);

  const metrics = useMemo(
    () => computeDashboardMetrics({ profile, skillProfile, activities: recentActivities }),
    [profile, skillProfile, recentActivities],
  );
  const gapReport = useMemo(() => detectLearningGaps(skillProfile), [skillProfile]);
  const plan = useMemo(() => generateStudyPlan(skillProfile), [skillProfile]);
  const masteryMap = useMemo(() => buildSkillMasteryMap(skillProfile), [skillProfile]);

  const skillCards = [
    {
      id: 'listening',
      label: 'Listening',
      icon: Headphones,
      level: skillProfile.listeningLevel,
      score: skillProfile.listeningScore,
      to: '/learn/listening',
    },
    {
      id: 'speaking',
      label: 'Speaking',
      icon: Mic,
      level: skillProfile.speakingLevel,
      score: skillProfile.speakingScore,
      to: '/learn/speaking',
    },
    {
      id: 'reading',
      label: 'Reading',
      icon: BookOpen,
      level: skillProfile.readingLevel,
      score: skillProfile.readingScore,
      to: '/learn/reading',
    },
    {
      id: 'writing',
      label: 'Writing',
      icon: PenTool,
      level: skillProfile.writingLevel,
      score: skillProfile.writingScore,
      to: '/learn/writing',
    },
  ];

  const activityTrendData = useMemo(() => {
    const scored = recentActivities
      .filter((item) => Number.isFinite(Number(item.score)))
      .slice(0, 8)
      .reverse();
    return scored.map((item, idx) => ({
      session: `#${idx + 1}`,
      label: item.title || item.skill || `Session ${idx + 1}`,
      score: Number(item.score),
    }));
  }, [recentActivities]);

  const firstName = profile?.displayName?.split(' ')[0] || 'Learner';
  const greeting = getDashboardGreeting();
  const focusRoute = metrics.hasSkillScores ? `/learn/${metrics.weakestSkill}` : '/placement';
  const showNewUserBanner = !loadingActivities && !activitiesError && !skillProfileError && !metrics.hasAnyProgress;

  return (
    <AppShell title={mode === 'learner' ? 'Learner Dashboard' : 'Dashboard'}>
      {/* Welcome Banner */}
      <section className="dashboard-welcome-card">
        <div>
          {greeting.occasion && (
            <p className="dashboard-occasion-line" data-testid="dashboard-occasion-label">
              <Calendar size={14} aria-hidden="true" />
              <span>{greeting.occasion.name} · {greeting.timeGreeting}</span>
            </p>
          )}
          <h1 className="dashboard-welcome-title">
            {greeting.headline}, {firstName}
          </h1>
          {greeting.occasion && (
            <p className="dashboard-occasion-wish" data-testid="dashboard-occasion-wish">
              {greeting.wish}
            </p>
          )}
          <p className="dashboard-welcome-sub">
            {showNewUserBanner ? (
              'Welcome! Your English learning journey starts here. Complete your first lesson to begin tracking your progress.'
            ) : metrics.hasSkillScores ? (
              <>
                Steady daily practice builds lasting fluency. Your current priority skill is{' '}
                <strong style={{ color: 'var(--text-primary)', textTransform: 'capitalize' }}>
                  {metrics.weakestSkill}
                </strong>
                .
              </>
            ) : (
              'Great start! Keep completing daily lessons to unlock personalized skill priorities.'
            )}
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Link to="/missions" className="btn btn-secondary">
            Daily Missions
          </Link>
          <Link to="/ai/tutor" className="btn btn-secondary">
            Open AI Tutor
          </Link>
          <Link to={focusRoute} className="btn btn-primary">
            <span>{metrics.hasSkillScores ? 'Continue Learning' : 'Start Placement Check'}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </section>

      {(skillProfileError || activitiesError) && (
        <div className="alert alert-error" role="alert" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span>{skillProfileError || activitiesError}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              if (skillProfileError) retryLoadProfile();
              if (activitiesError) loadRecent();
            }}
          >
            Retry
          </button>
        </div>
      )}

      {/* 4 Real-Data KPI Cards */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Learning Streak</span>
            <span className="icon-tile-sm icon-tile-warning" aria-hidden="true">
              <Flame size={17} />
            </span>
          </div>
          <span className="kpi-value">
            {loadingActivities ? '—' : `${metrics.streakDays} day${metrics.streakDays === 1 ? '' : 's'}`}
          </span>
          <span className="kpi-detail">{metrics.xp} XP earned</span>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Practice Time</span>
            <span className="icon-tile-sm icon-tile-info" aria-hidden="true">
              <Clock size={17} />
            </span>
          </div>
          <span className="kpi-value">{loadingActivities ? '—' : `${metrics.totalMinutesLogged} min`}</span>
          <span className="kpi-detail">Weekly target: {plan.weeklyGoalMinutes} min</span>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Lessons Logged</span>
            <span className="icon-tile-sm icon-tile-success" aria-hidden="true">
              <CheckCircle2 size={17} />
            </span>
          </div>
          <span className="kpi-value">{loadingActivities ? '—' : metrics.lessonsLogged}</span>
          <span className="kpi-detail">Recent completed sessions</span>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Overall Progress</span>
            <span className="icon-tile-sm" aria-hidden="true">
              <TrendingUp size={17} />
            </span>
          </div>
          <span className="kpi-value">{metrics.overallProgress}%</span>
          <span className="kpi-detail">
            {metrics.hasSkillScores ? (
              <>Strongest: <span style={{ textTransform: 'capitalize' }}>{metrics.strongestSkill}</span></>
            ) : (
              'Complete a lesson to begin'
            )}
          </span>
        </div>
      </div>

      {/* 4 LSRW Skill Progress Cards */}
      <div className="skill-level-grid">
        {skillCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link to={card.to} className="skill-card" key={card.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="icon-tile-sm" aria-hidden="true">
                    <Icon size={17} strokeWidth={2} />
                  </span>
                  <span style={{ fontWeight: 700, fontSize: '0.94rem', color: 'var(--text-primary)' }}>
                    {card.label}
                  </span>
                </div>
                <span style={{ fontSize: '0.8rem', color: 'var(--primary)', fontWeight: 600 }}>Open</span>
              </div>
              <div className="skill-card-score-row">
                <span className="skill-card-score">{card.score}%</span>
                <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {card.level}
                </span>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ transform: `scaleX(${Math.max(0, Math.min(1, card.score / 100))})` }} />
              </div>
            </Link>
          );
        })}
      </div>

      {/* Real Activity Charts */}
      <div className="dashboard-two-col">
        <section className="surface-card">
          <div className="card-title-row">
            <h2 className="card-title">Recent Practice Scores</h2>
            <span className="meta-row">Based on your completed sessions</span>
          </div>
          {loadingActivities ? (
            <SpeakSphereLoader
              variant="dashboard"
              message="Loading your learning dashboard..."
              subtitle="Fetching your completed sessions and personal scores."
              minHeight={240}
            />
          ) : activityTrendData.length >= 2 ? (
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={activityTrendData}>
                  <defs>
                    <linearGradient id="scoreAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#635BFF" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#635BFF" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="session" stroke="#64748B" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis domain={[0, 100]} stroke="#64748B" fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      background: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '10px',
                      boxShadow: '0 8px 24px rgba(23,32,51,0.08)',
                    }}
                  />
                  <Area type="monotone" dataKey="score" stroke="#635BFF" strokeWidth={2.5} fill="url(#scoreAreaGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="empty-state" style={{ minHeight: 240 }}>
              <strong style={{ color: 'var(--text-primary)' }}>No score trend yet</strong>
              <span>Complete two or more scored exercises or daily missions to see your real progress curve here.</span>
              <Link to="/missions" className="btn btn-primary btn-sm" style={{ marginTop: 4 }}>
                Start a Daily Mission
              </Link>
            </div>
          )}
        </section>

        <section className="surface-card">
          <div className="card-title-row">
            <h2 className="card-title">Skill Mastery Map</h2>
            <Link to="/passport" className="card-link-action">
              Progress Passport
            </Link>
          </div>
          <div className="chart-box" style={{ height: 185 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={skillCards}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" stroke="#64748B" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis domain={[0, 100]} stroke="#64748B" fontSize={12} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{
                    background: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '10px',
                    boxShadow: '0 8px 24px rgba(23,32,51,0.08)',
                  }}
                />
                <Bar dataKey="score" fill="#635BFF" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mastery-grid">
            {masteryMap.map((item) => {
              const statusClass =
                item.status === 'Mastered'
                  ? 'mastery-status-mastered'
                  : item.status === 'In Progress'
                    ? 'mastery-status-progress'
                    : 'mastery-status-attention';
              return (
                <div className="mastery-item" key={item.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>{item.label}</strong>
                    <span className={statusClass}>{item.status}</span>
                  </div>
                  <div className="meta-row">
                    <span>{item.level}</span>
                    <span className="meta-sep">·</span>
                    <span>CEFR est. {item.cefrEstimate}</span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Next: {item.nextMilestone}</div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Recommended Plan & Recent Activity */}
      <div className="dashboard-equal-col">
        <section className="surface-card">
          <div className="card-title-row">
            <h2 className="card-title">Recommended Study Plan</h2>
            <Link to="/ai/planner" className="card-link-action">
              View planner
            </Link>
          </div>
          <div className="list-stack">
            {plan.schedule.slice(0, 4).map((item) => (
              <div className="list-row" key={item.day}>
                <div>
                  <div className="list-row-title">{item.task}</div>
                  <div className="list-row-sub">{item.day} · {item.skill}</div>
                </div>
                <span className="mono" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  {item.minutes} min
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="surface-card">
          <div className="card-title-row">
            <h2 className="card-title">{recentActivities.length > 0 ? 'Recent Activity' : 'Recommended Labs'}</h2>
            <Link to="/ai/live-voice" className="card-link-action">
              Live Voice Tutor
            </Link>
          </div>
          {recentActivities.length > 0 ? (
            <div className="list-stack">
              {recentActivities.slice(0, 5).map((act) => (
                <div className="list-row" key={act.id}>
                  <div>
                    <div className="list-row-title">{act.title}</div>
                    <div className="list-row-sub">{act.skill} · {act.minutes || 0} min</div>
                  </div>
                  <span className="mono" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                    {act.score ?? '—'}%
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="list-stack">
              <div className="list-row">
                <div>
                  <div className="list-row-title">Conversation Simulator</div>
                  <div className="list-row-sub">Practise interviews, travel, office, and daily dialogues</div>
                </div>
                <Link to="/ai/simulator" className="btn btn-secondary btn-sm">Start</Link>
              </div>
              <div className="list-row">
                <div>
                  <div className="list-row-title">Vocabulary Deck</div>
                  <div className="list-row-sub">Build recall with spaced repetition flashcards</div>
                </div>
                <Link to="/ai/vocabulary" className="btn btn-secondary btn-sm">Revise</Link>
              </div>
              <div className="list-row">
                <div>
                  <div className="list-row-title">StoryWorld</div>
                  <div className="list-row-sub">Interactive reading adventures with glossary hints</div>
                </div>
                <Link to="/ai/storyworld" className="btn btn-secondary btn-sm">Read</Link>
              </div>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
