import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { Award, Lock, Printer } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AppShell } from '../components/AppShell.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { db } from '../firebase/config.js';
import { formatAdminDateTime } from '../lib/adminUsers.js';
import { getGuestActivities, isGuestUser } from '../lib/guestSession.js';
import { detectLearningGaps, levelToCefrEstimate } from '../lib/lsrwEngine.js';
import { evaluatePassportBadges } from '../lib/passportBadges.js';
import { computeDashboardMetrics, normalizeSkillProfile } from '../lib/progressStats.js';
import { ERROR_CATEGORIES, logAppError, toUserFriendlyError } from '../lib/errorHandler.js';
import './PassportPage.css';

export function PassportPage() {
  const { user, profile, skillProfile } = useAuth();
  const [activities, setActivities] = useState([]);
  const [loadingActivities, setLoadingActivities] = useState(Boolean(user?.uid));
  const [activitiesError, setActivitiesError] = useState('');

  const loadActivities = React.useCallback(async () => {
    if (!user?.uid) {
      setActivities([]);
      setLoadingActivities(false);
      setActivitiesError('');
      return;
    }
    if (isGuestUser(user)) {
      setActivities(getGuestActivities().slice(0, 100));
      setLoadingActivities(false);
      setActivitiesError('');
      return;
    }
    setLoadingActivities(true);
    setActivitiesError('');
    try {
      const q = query(collection(db, 'dailyActivities'), where('ownerId', '==', user.uid), limit(100));
      const snap = await getDocs(q);
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      rows.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() || (Date.parse(a.createdAt) || 0);
        const tb = b.createdAt?.toMillis?.() || (Date.parse(b.createdAt) || 0);
        return tb - ta;
      });
      setActivities(rows);
    } catch (err) {
      logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'passport-load-activities' });
      setActivities([]);
      setActivitiesError(toUserFriendlyError(err, 'Could not load practice history right now.', { category: ERROR_CATEGORIES.DATABASE }));
    } finally {
      setLoadingActivities(false);
    }
  }, [user]);

  useEffect(() => {
    loadActivities();
  }, [loadActivities]);

  const safeSkills = useMemo(() => normalizeSkillProfile(skillProfile, user?.uid), [skillProfile, user?.uid]);
  const analysis = useMemo(() => detectLearningGaps(safeSkills), [safeSkills]);
  const metrics = useMemo(
    () => computeDashboardMetrics({ profile, skillProfile: safeSkills, activities }),
    [profile, safeSkills, activities],
  );
  const badges = useMemo(
    () => evaluatePassportBadges({ metrics, skillProfile: safeSkills, activities }),
    [metrics, safeSkills, activities],
  );
  const earnedBadgesCount = useMemo(() => badges.filter((b) => b.earned).length, [badges]);

  const skillCards = useMemo(
    () => [
      { label: 'Listening', level: safeSkills.listeningLevel, score: safeSkills.listeningScore },
      { label: 'Speaking', level: safeSkills.speakingLevel, score: safeSkills.speakingScore },
      { label: 'Reading', level: safeSkills.readingLevel, score: safeSkills.readingScore },
      { label: 'Writing', level: safeSkills.writingLevel, score: safeSkills.writingScore },
    ],
    [safeSkills],
  );

  const recentHistory = activities.slice(0, 10);

  return (
    <AppShell title="English Progress Passport">
      <div className="page-header no-print">
        <div>
          <h1 className="page-title">English Progress Passport</h1>
          <p className="page-subtitle">
            Shareable four-skill proficiency summary with real badges, chart, and practice history.
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {!metrics.hasSkillScores && (
            <Link to="/placement" className="btn btn-secondary">
              Take Placement Check
            </Link>
          )}
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>
            <Printer size={16} aria-hidden="true" />
            <span>Print / Save PDF Report</span>
          </button>
        </div>
      </div>

      <article className="passport-sheet">
        <div className="passport-header">
          <div>
            <p style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--violet-600)', marginBottom: 4 }}>
              SpeakSphere AI · Official Learner Snapshot
            </p>
            <h2 style={{ fontSize: '1.7rem' }}>{profile?.displayName || 'Learner'}</h2>
            <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginTop: 4 }}>
              {profile?.educationalCategory ? `${profile.educationalCategory} · ` : ''}
              {profile?.educationStage || 'Student'}
              {profile?.institutionName ? ` · ${profile.institutionName}` : ''}
              {' · '}Preferred language: {profile?.preferredLanguage || 'English'}
            </p>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="kpi-label">Overall LSRW Average</div>
            <div className="kpi-value">{metrics.overallProgress}%</div>
          </div>
        </div>

        <div className="passport-summary-strip">
          <div className="passport-summary-stat">
            <span className="kpi-label">Learning Streak</span>
            <span className="passport-summary-value">
              {metrics.streakDays} {metrics.streakDays === 1 ? 'day' : 'days'}
            </span>
          </div>
          <div className="passport-summary-stat">
            <span className="kpi-label">XP Earned</span>
            <span className="passport-summary-value">{metrics.xp} XP</span>
          </div>
          <div className="passport-summary-stat">
            <span className="kpi-label">Strongest Skill</span>
            <span className="passport-summary-value">
              {metrics.hasSkillScores ? analysis.strongestSkill : 'Not assessed yet'}
            </span>
          </div>
        </div>

        <div className="skill-level-grid">
          {skillCards.map((item) => (
            <div className="skill-card" key={item.label}>
              <span className="kpi-label">{item.label}</span>
              <span className="skill-card-score">{item.score}%</span>
              <span style={{ fontWeight: 700, color: 'var(--violet-700)' }}>{item.level}</span>
              <span className="meta-row">CEFR est. {levelToCefrEstimate(item.level)}</span>
            </div>
          ))}
        </div>
        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: -12 }}>
          CEFR bands are educational reference estimates only, not official certification.
        </p>

        <section className="passport-section" aria-label="Four-skill proficiency chart">
          <div className="passport-section-head">
            <h3 className="card-title">LSRW Skill Profile Chart</h3>
            <span className="meta-row">{metrics.lessonsLogged} completed {metrics.lessonsLogged === 1 ? 'session' : 'sessions'}</span>
          </div>
          <div className="chart-box" style={{ height: 210 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={skillCards}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" stroke="#64748B" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis domain={[0, 100]} stroke="#64748B" fontSize={12} tickLine={false} axisLine={false} />
                <Tooltip
                  formatter={(value) => [`${value}%`, 'Score']}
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
        </section>

        <section className="passport-section" aria-label="Achievement badges">
          <div className="passport-section-head">
            <h3 className="card-title">Badges &amp; Milestones</h3>
            <span className="meta-row">{earnedBadgesCount} of {badges.length} earned</span>
          </div>
          <div className="passport-badges-grid">
            {badges.map((badge) => (
              <div
                key={badge.id}
                className={`passport-badge-card ${badge.earned ? 'is-earned' : 'is-locked'}`}
              >
                <div className="passport-badge-top">
                  <span className="passport-badge-icon" aria-hidden="true">
                    {badge.earned ? <Award size={16} /> : <Lock size={15} />}
                  </span>
                  <span className="passport-badge-status">{badge.progress}</span>
                </div>
                <span className="passport-badge-title">{badge.title}</span>
                <span className="passport-badge-desc">{badge.description}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="passport-section" aria-label="Recent practice history">
          <div className="passport-section-head">
            <h3 className="card-title">Recent Practice History</h3>
            <Link to="/missions" className="card-link-action no-print">
              Open Daily Missions
            </Link>
          </div>
          {activitiesError && (
            <div className="alert alert-error" role="alert" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span>{activitiesError}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={loadActivities}>
                Retry
              </button>
            </div>
          )}
          {loadingActivities ? (
            <div className="empty-state">Loading your practice history...</div>
          ) : recentHistory.length === 0 ? (
            <div className="empty-state">
              <span>
                No completed practice sessions recorded yet. Start a{' '}
                <Link to="/placement" style={{ color: 'var(--primary)', fontWeight: 600 }}>Placement Check</Link> or{' '}
                <Link to="/missions" style={{ color: 'var(--primary)', fontWeight: 600 }}>Daily Mission</Link> to build your history.
              </span>
            </div>
          ) : (
            <div className="list-stack">
              {recentHistory.map((item) => (
                <div className="list-row" key={item.id || `${item.title}-${item.createdAt}`}>
                  <div>
                    <div className="list-row-title">{item.title || 'Practice Session'}</div>
                    <div className="list-row-sub">
                      {(item.skill || item.module || 'General').toString()}
                      {Number(item.minutes) > 0 ? ` · ${item.minutes} min` : ''}
                      {' · '}
                      {formatAdminDateTime(item.createdAt || item.completedAt)}
                    </div>
                  </div>
                  <span className="mono" style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--indigo-900)' }}>
                    {typeof item.score === 'number' && Number.isFinite(item.score) ? `${Math.round(item.score)}%` : 'Logged'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </article>
    </AppShell>
  );
}
