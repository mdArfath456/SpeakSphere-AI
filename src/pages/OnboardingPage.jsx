import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';
import { ERROR_CATEGORIES, logAppError, toUserFriendlyError } from '../lib/errorHandler.js';
import { markOnboardingCompletedLocally } from '../lib/authRedirect.js';
import { SUPPORTED_LANGUAGES } from '../lib/lsrwEngine.js';

const CATEGORIES = [
  'School',
  'Intermediate',
  'Undergraduate',
  'Postgraduate',
  'Graduate',
  'Working professional',
  'Independent learner',
];

const STAGES_BY_CATEGORY = {
  School: ['Classes 1–2', 'Classes 3–5', 'Classes 6–8', 'Classes 9–10'],
  Intermediate: ['Intermediate Year 1 (Class 11)', 'Intermediate Year 2 (Class 12)'],
  Undergraduate: ['UG / Engineering Year 1', 'UG / Engineering Year 2', 'UG / Engineering Year 3', 'UG / Engineering Final Year'],
  Postgraduate: ['PG Year 1', 'PG Final Year'],
  Graduate: ['Recent Graduate / Job Seeker'],
  'Working professional': ['Early Career (0–3 yrs)', 'Mid-Career (3–8 yrs)', 'Senior / Lead (8+ yrs)'],
  'Independent learner': ['Self-paced Everyday Learner'],
};

const GOAL_OPTIONS = [
  'Daily spoken fluency',
  'School / board exam writing',
  'Job interview preparation',
  'Group discussion & debate',
  'Workplace emails & meetings',
  'Pronunciation & clarity',
  'Grammar foundations',
  'Reading comprehension',
];

const EXPERIENCE_LEVELS = [
  'Just starting out with English',
  'Can read basic English, hesitate to speak',
  'Comfortable in familiar topics, want fluency',
  'Speak well, refining professional tone',
];

export function OnboardingPage() {
  const { user, profile, updateUserProfile, getHomePath } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState(1);
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [educationalCategory, setEducationalCategory] = useState(profile?.educationalCategory || 'School');
  const [educationStage, setEducationStage] = useState(profile?.educationStage || 'Classes 9–10');
  const [institutionName, setInstitutionName] = useState(profile?.institutionName || '');
  const [courseOrStream, setCourseOrStream] = useState(profile?.courseOrStream || '');
  const [department, setDepartment] = useState(profile?.department || '');
  const [section, setSection] = useState(profile?.section || '');
  const [englishExperience, setEnglishExperience] = useState(profile?.englishExperience || EXPERIENCE_LEVELS[1]);
  const [preferredLanguage, setPreferredLanguage] = useState(profile?.preferredLanguage || 'Telugu');
  const [learningGoals, setLearningGoals] = useState(
    Array.isArray(profile?.learningGoals) && profile.learningGoals.length
      ? profile.learningGoals
      : ['Daily spoken fluency']
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const isAcademicStudent = ['School', 'Intermediate', 'Undergraduate', 'Postgraduate'].includes(educationalCategory);
  const stageOptions = STAGES_BY_CATEGORY[educationalCategory] || ['Classes 9–10'];

  function handleCategoryChange(nextCategory) {
    setEducationalCategory(nextCategory);
    const options = STAGES_BY_CATEGORY[nextCategory] || [];
    setEducationStage(options[0] || nextCategory);
  }

  function toggleGoal(goal) {
    setLearningGoals((prev) => {
      if (prev.includes(goal)) {
        return prev.length > 1 ? prev.filter((g) => g !== goal) : prev;
      }
      if (prev.length >= 6) return prev;
      return [...prev, goal];
    });
  }

  function handleNextStep() {
    if (step === 1 && !displayName.trim()) {
      setError('Please enter your full name to continue.');
      return;
    }
    setError('');
    setStep((s) => Math.min(3, s + 1));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!displayName.trim()) {
      setStep(1);
      setError('Please enter your full name to continue.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      await updateUserProfile({
        displayName: displayName.trim().slice(0, 100),
        educationalCategory,
        educationStage: educationStage.slice(0, 80),
        institutionName: institutionName.trim().slice(0, 140),
        courseOrStream: courseOrStream.trim().slice(0, 100),
        department: department.trim().slice(0, 100),
        section: section.trim().slice(0, 40),
        englishExperience: englishExperience.slice(0, 80),
        preferredLanguage,
        learningGoals: learningGoals.slice(0, 6),
        onboardingComplete: true,
      });
      navigate(getHomePath(), { replace: true });
    } catch (err) {
      logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'onboarding-save' });
      setError(toUserFriendlyError(err, 'Could not save your preferences right now. Please retry.', { category: ERROR_CATEGORIES.DATABASE }));
    } finally {
      setSaving(false);
    }
  }

  async function handleSkip() {
    setError('');
    setSaving(true);
    if (user?.uid) {
      markOnboardingCompletedLocally(user.uid);
    }
    try {
      await updateUserProfile({ onboardingComplete: true });
    } catch {
      // Local completion flag already prevents onboarding redirect loops on reload
    } finally {
      setSaving(false);
      navigate(getHomePath(), { replace: true });
    }
  }

  if (profile?.onboardingComplete === true && !saving) {
    return <Navigate to={getHomePath()} replace />;
  }

  return (
    <div className="onboarding-shell">
      <div className="onboarding-container">
        <div>
          <p className="section-kicker">Step {step} of 3 · Guided setup</p>
          <h1 style={{ fontSize: '2rem', marginBottom: 8 }}>Personalize your SpeakSphere AI journey</h1>
          <p style={{ color: 'var(--text-secondary)' }}>
            Your educational stage selects the right curriculum track. Your Listening, Speaking, Reading, and
            Writing profile grows naturally as you complete lessons, missions, and AI practice.
          </p>
        </div>

        <form className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 20 }} onSubmit={handleSubmit}>
          <div className="wizard-steps" aria-label="Onboarding progress">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className={`wizard-step-bar ${idx <= step ? 'is-active' : ''}`} />
            ))}
          </div>

          {error && <div className="alert alert-error">{error}</div>}

          {step === 1 && (
            <>
              <div className="field-group">
                <label className="field-label" htmlFor="onb-name">Full name</label>
                <input
                  id="onb-name"
                  className="field-input"
                  type="text"
                  maxLength={100}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your full name"
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="onb-cat">Educational or career category</label>
                <select
                  id="onb-cat"
                  className="field-select"
                  value={educationalCategory}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="onb-stage">Class / academic year / stage</label>
                <select
                  id="onb-stage"
                  className="field-select"
                  value={educationStage}
                  onChange={(e) => setEducationStage(e.target.value)}
                >
                  {stageOptions.map((stage) => (
                    <option key={stage} value={stage}>
                      {stage}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              {isAcademicStudent ? (
                <>
                  <div className="field-group">
                    <label className="field-label" htmlFor="onb-inst">School or college name (optional)</label>
                    <input
                      id="onb-inst"
                      className="field-input"
                      type="text"
                      maxLength={140}
                      value={institutionName}
                      onChange={(e) => setInstitutionName(e.target.value)}
                      placeholder="e.g., Sri Chaitanya High School or JNTU Hyderabad"
                    />
                  </div>
                  <div className="dashboard-equal-col">
                    <div className="field-group">
                      <label className="field-label" htmlFor="onb-course">Course / stream (optional)</label>
                      <input
                        id="onb-course"
                        className="field-input"
                        type="text"
                        maxLength={100}
                        value={courseOrStream}
                        onChange={(e) => setCourseOrStream(e.target.value)}
                        placeholder={educationalCategory === 'School' ? 'e.g., CBSE / State Board' : 'e.g., B.Tech / B.Sc / MPC'}
                      />
                    </div>
                    <div className="field-group">
                      <label className="field-label" htmlFor="onb-dept">Department / branch (optional)</label>
                      <input
                        id="onb-dept"
                        className="field-input"
                        type="text"
                        maxLength={100}
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                        placeholder="e.g., CSE, ECE, Commerce"
                      />
                    </div>
                  </div>
                  <div className="field-group">
                    <label className="field-label" htmlFor="onb-sec">Section (optional)</label>
                    <input
                      id="onb-sec"
                      className="field-input"
                      type="text"
                      maxLength={40}
                      value={section}
                      onChange={(e) => setSection(e.target.value)}
                      placeholder="e.g., Section A"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="field-group">
                    <label className="field-label" htmlFor="onb-role-field">Current role or target career field (optional)</label>
                    <input
                      id="onb-role-field"
                      className="field-input"
                      type="text"
                      maxLength={100}
                      value={courseOrStream}
                      onChange={(e) => setCourseOrStream(e.target.value)}
                      placeholder="e.g., Software Developer, Sales Executive, Teaching"
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label" htmlFor="onb-exp">Current English comfort level</label>
                    <select
                      id="onb-exp"
                      className="field-select"
                      value={englishExperience}
                      onChange={(e) => setEnglishExperience(e.target.value)}
                    >
                      {EXPERIENCE_LEVELS.map((exp) => (
                        <option key={exp} value={exp}>
                          {exp}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <div className="field-group">
                <label className="field-label" htmlFor="onb-lang">Preferred explanation language (AI Tutor &amp; coaching notes)</label>
                <select
                  id="onb-lang"
                  className="field-select"
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value)}
                >
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
                <span className="meta-row" style={{ marginTop: 4 }}>
                  You can switch explanation languages anytime inside the AI English Tutor.
                </span>
              </div>

              <div className="field-group">
                <span className="field-label">Your English learning goals (select up to 6)</span>
                <div className="goal-grid">
                  {GOAL_OPTIONS.map((goal) => {
                    const selected = learningGoals.includes(goal);
                    return (
                      <label key={goal} className={`goal-option ${selected ? 'is-selected' : ''}`}>
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleGoal(goal)}
                        />
                        <span>{goal}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, paddingTop: 8 }}>
            <div style={{ display: 'flex', gap: 10 }}>
              {step > 1 ? (
                <button type="button" className="btn btn-secondary" onClick={() => setStep((s) => s - 1)}>
                  Back
                </button>
              ) : (
                <button type="button" className="btn btn-secondary" onClick={handleSkip} disabled={saving}>
                  {saving ? 'Skipping...' : 'Skip for now'}
                </button>
              )}
            </div>

            {step < 3 ? (
              <button type="button" className="btn btn-primary" onClick={handleNextStep}>
                Continue
              </button>
            ) : (
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save & Start Learning'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
