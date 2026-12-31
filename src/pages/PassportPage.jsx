import React from 'react';
import { Printer } from 'lucide-react';
import { AppShell } from '../components/AppShell.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { detectLearningGaps, levelToCefrEstimate } from '../lib/lsrwEngine.js';

export function PassportPage() {
  const { profile, skillProfile } = useAuth();
  const analysis = detectLearningGaps(skillProfile);

  return (
    <AppShell title="English Progress Passport">
      <div className="page-header no-print">
        <div>
          <h1 className="page-title">English Progress Passport</h1>
          <p className="page-subtitle">
            Shareable four-skill proficiency summary ready to save or print as a PDF report.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>
          <Printer size={16} aria-hidden="true" />
          <span>Print / Save PDF Report</span>
        </button>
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
            <div className="kpi-value">{analysis.averageScore}%</div>
          </div>
        </div>

        <div className="skill-level-grid">
          {[
            { label: 'Listening', level: skillProfile.listeningLevel, score: skillProfile.listeningScore },
            { label: 'Speaking', level: skillProfile.speakingLevel, score: skillProfile.speakingScore },
            { label: 'Reading', level: skillProfile.readingLevel, score: skillProfile.readingScore },
            { label: 'Writing', level: skillProfile.writingLevel, score: skillProfile.writingScore },
          ].map((item) => (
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

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h3 className="card-title">Badges &amp; Streaks</h3>
          <div className="meta-row" style={{ fontSize: '0.9rem', color: 'var(--text-primary)' }}>
            <span>Adaptive Profile Active</span>
            <span className="meta-sep">·</span>
            <span>{profile?.streakDays || 1}-Day Learning Streak</span>
            <span className="meta-sep">·</span>
            <span>{profile?.xp || 50} XP Earned</span>
            <span className="meta-sep">·</span>
            <span>Strongest Skill: {analysis.strongestSkill}</span>
          </div>
        </div>
      </article>
    </AppShell>
  );
}
