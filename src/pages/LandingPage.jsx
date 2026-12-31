import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  AudioLines,
  BookMarked,
  BookOpen,
  Bot,
  Calendar,
  Headphones,
  Menu,
  MessageSquare,
  Mic,
  PenTool,
  ShieldCheck,
  Sparkles,
  Target,
  User,
  X,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark.jsx';
import { ContactLinksList, ContactSection } from '../components/ContactSection.jsx';
import { CREATOR_INFO } from '../lib/contactInfo.js';
import { MEDIA_ASSETS } from '../data/curriculum.js';

const FOUR_SKILLS = [
  {
    id: 'listening',
    number: '01',
    title: 'Listening',
    icon: Headphones,
    description:
      'Listen to conversations, stories, and audio exercises to improve your understanding of spoken English.',
  },
  {
    id: 'speaking',
    number: '02',
    title: 'Speaking',
    icon: Mic,
    description:
      'Practise conversations with AI and improve your pronunciation, fluency, and confidence.',
  },
  {
    id: 'reading',
    number: '03',
    title: 'Reading',
    icon: BookOpen,
    description:
      'Read interesting passages, learn new vocabulary, and improve your reading comprehension.',
  },
  {
    id: 'writing',
    number: '04',
    title: 'Writing',
    icon: PenTool,
    description:
      'Practise sentences, paragraphs, and essays while receiving AI-powered grammar corrections.',
  },
];

const AI_FEATURES = [
  {
    title: 'AI English Tutor',
    icon: Bot,
    description:
      'Ask questions, learn grammar, correct sentences, and understand English in your preferred language.',
  },
  {
    title: 'Live Voice Tutor',
    icon: AudioLines,
    description:
      'Have real-time voice conversations with AI to practise speaking naturally.',
  },
  {
    title: 'Conversation Simulator',
    icon: MessageSquare,
    description:
      'Practise real-life situations such as job interviews, shopping, travelling, and everyday conversations.',
  },
  {
    title: 'Pronunciation Lab',
    icon: Sparkles,
    description:
      'Practise pronunciation and receive feedback to improve your spoken English.',
  },
  {
    title: 'Writing Assistant',
    icon: PenTool,
    description:
      'Improve your grammar, sentence structure, and writing skills.',
  },
  {
    title: 'Vocabulary Deck',
    icon: BookMarked,
    description:
      'Learn new English words, meanings, and example sentences.',
  },
  {
    title: 'StoryWorld',
    icon: BookOpen,
    description:
      'Learn English through interactive stories and comprehension activities.',
  },
  {
    title: 'Daily Missions',
    icon: Target,
    description:
      'Complete personalized daily English-learning activities.',
  },
  {
    title: 'Study Planner',
    icon: Calendar,
    description:
      'Follow a personalized learning plan based on your performance.',
  },
];

const HOW_IT_WORKS_STEPS = [
  {
    index: '01',
    title: 'Create Your Account',
    description: 'Register and set your learning preferences in minutes.',
  },
  {
    index: '02',
    title: 'Choose Your Learning Level',
    description: 'Start learning according to your English proficiency.',
  },
  {
    index: '03',
    title: 'Practise with AI',
    description: 'Complete lessons, exercises, and interactive voice conversations.',
  },
  {
    index: '04',
    title: 'Track Your Progress',
    description: 'Monitor your improvement and become more confident in English.',
  },
];

const SAMPLE_SKILL_PREVIEW = [
  { label: 'Listening', level: 'Intermediate', pct: 68 },
  { label: 'Speaking', level: 'Elementary', pct: 46 },
  { label: 'Reading', level: 'Advanced', pct: 86 },
  { label: 'Writing', level: 'Intermediate', pct: 62 },
];

export function LandingPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="landing-page">
      {/* Header — 3-Zone Contract */}
      <header className="landing-header">
        <div className="landing-header-inner">
          <Link to="/" className="brand-lockup">
            <BrandMark size={28} />
            <span>SpeakSphere AI</span>
          </Link>

          <nav className="landing-nav" aria-label="Primary navigation">
            <a href="#home">Home</a>
            <a href="#features">Features</a>
            <a href="#how-it-works">How It Works</a>
            <a href="#skills">Learning Skills</a>
            <a href="#contact">Contact</a>
          </nav>

          <div className="landing-header-actions">
            <Link to="/login" className="btn btn-ghost btn-sm">
              Login
            </Link>
            <Link to="/login" className="btn btn-primary btn-sm">
              Get Started
            </Link>
          </div>

          <button
            type="button"
            className="mobile-menu-btn"
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((v) => !v)}
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>

        <nav className={`mobile-drawer ${mobileMenuOpen ? 'is-open' : ''}`} aria-label="Mobile navigation">
          <a href="#home" onClick={() => setMobileMenuOpen(false)}>Home</a>
          <a href="#skills" onClick={() => setMobileMenuOpen(false)}>Learning Skills</a>
          <a href="#features" onClick={() => setMobileMenuOpen(false)}>Features</a>
          <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)}>How It Works</a>
          <a href="#roles" onClick={() => setMobileMenuOpen(false)}>User Roles</a>
          <a href="#contact" onClick={() => setMobileMenuOpen(false)}>Contact</a>
          <div style={{ display: 'flex', gap: 10, paddingTop: 10 }}>
            <Link to="/login" className="btn btn-secondary btn-sm" style={{ flex: 1 }}>Login</Link>
            <Link to="/login" className="btn btn-primary btn-sm" style={{ flex: 1 }}>Get Started</Link>
          </div>
        </nav>
      </header>

      {/* Hero Section */}
      <div className="hero-outer" id="home">
        <section className="hero-section">
          <div className="hero-grid">
            <div className="hero-copy">
              <p className="hero-eyebrow">AI-Powered English Learning</p>
              <h1 className="hero-headline">Learn English. Practise Real Life. Build Confidence.</h1>
              <p className="hero-description">
                An intelligent English learning platform that helps learners build real-world
                communication skills through personalized LSRW lessons, interactive labs, and
                real-time AI voice conversations.
              </p>
              <div className="hero-actions">
                <Link to="/login" className="btn btn-primary btn-lg">
                  <span>Start Learning</span>
                  <ArrowRight size={17} aria-hidden="true" />
                </Link>
                <a href="#features" className="btn btn-secondary btn-lg">
                  Explore Features
                </a>
              </div>
              <div className="hero-meta-strip">
                <span>Listening, Speaking, Reading &amp; Writing</span>
                <span className="meta-sep" aria-hidden="true">·</span>
                <span>Multilingual AI Tutor</span>
                <span className="meta-sep" aria-hidden="true">·</span>
                <span>Real-time Voice</span>
              </div>
            </div>

            <div className="hero-stage-wrap">
              <div className="hero-stage-glow" aria-hidden="true" />
              <div className="hero-stage-card">
                <div className="media-frame hero-visual">
                  <img
                    src={MEDIA_ASSETS.hero}
                    alt="Learners practising spoken English communication with confidence"
                    referrerPolicy="no-referrer"
                  />
                </div>
              </div>
              <div className="hero-float-tile" aria-hidden="true">
                <div className="hero-float-orb">
                  <span className="hero-float-bar" style={{ height: 10 }} />
                  <span className="hero-float-bar" style={{ height: 18 }} />
                  <span className="hero-float-bar" style={{ height: 13 }} />
                </div>
                <div>
                  <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                    Live Voice Tutor
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    Natural two-way speaking practice
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* About SpeakSphere AI */}
      <div className="landing-band" id="about">
        <section className="landing-section">
          <div className="about-split">
            <div className="section-header" style={{ marginBottom: 0 }}>
              <p className="section-kicker">About SpeakSphere AI</p>
              <h2 className="section-title">Learn English step by step with intelligent AI guidance.</h2>
              <p className="section-lead">
                SpeakSphere AI is an intelligent English learning platform designed to help learners
                improve their English step by step.
              </p>
              <p className="section-lead" style={{ marginTop: 14 }}>
                It uses Artificial Intelligence to provide personalized lessons, practice exercises,
                feedback, and interactive conversations. Whether you are a beginner or an advanced
                learner, SpeakSphere AI helps you become more confident in English.
              </p>
            </div>

            <div className="about-stat-grid">
              <div className="preview-panel">
                <div className="hero-metric-value">4 Skills</div>
                <div className="hero-metric-label">Listening, Speaking, Reading &amp; Writing</div>
              </div>
              <div className="preview-panel">
                <div className="hero-metric-value">9 Labs</div>
                <div className="hero-metric-label">AI-powered interactive practice tools</div>
              </div>
              <div className="preview-panel">
                <div className="hero-metric-value">Real-Time</div>
                <div className="hero-metric-label">Two-way voice conversations with AI</div>
              </div>
              <div className="preview-panel">
                <div className="hero-metric-value">2 Roles</div>
                <div className="hero-metric-label">Simple Admin &amp; Normal User access</div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Four Skills of English Learning */}
      <section className="landing-section" id="skills">
        <div className="section-header">
          <p className="section-kicker">Four Skills of English Learning</p>
          <h2 className="section-title">Improve your English through four important skills.</h2>
        </div>

        <div className="programmes-grid">
          {FOUR_SKILLS.map((skill) => {
            const Icon = skill.icon;
            return (
              <article className="programme-card" key={skill.id}>
                <div className="skill-card-head">
                  <div className="icon-tile">
                    <Icon size={20} strokeWidth={2} aria-hidden="true" />
                  </div>
                  <span className="programme-index">{skill.number}</span>
                </div>
                <h3>{skill.title}</h3>
                <p>{skill.description}</p>
              </article>
            );
          })}
        </div>
      </section>

      {/* AI-Powered Learning Features */}
      <div className="landing-band-tint" id="features">
        <section className="landing-section">
          <div className="section-header">
            <p className="section-kicker">AI-Powered Learning Features</p>
            <h2 className="section-title">Everything you need to practise English every day.</h2>
          </div>

          <div className="features-nine-grid">
            {AI_FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <article className="ai-feature-card" key={feat.title}>
                  <div className="icon-tile">
                    <Icon size={20} strokeWidth={2} aria-hidden="true" />
                  </div>
                  <h3>{feat.title}</h3>
                  <p>{feat.description}</p>
                </article>
              );
            })}
          </div>
        </section>
      </div>

      {/* Personalized Learning */}
      <section className="landing-section" id="personalized">
        <div className="about-split">
          <div className="section-header" style={{ marginBottom: 0 }}>
            <p className="section-kicker">Personalized Learning</p>
            <h2 className="section-title">Track every skill independently as you grow.</h2>
            <p className="section-lead">
              Every learner has a different level of English proficiency. SpeakSphere AI tracks your
              progress separately across Listening, Speaking, Reading, and Writing.
            </p>
            <p className="section-lead" style={{ marginTop: 14 }}>
              It helps identify your strengths and areas for focus, recommending tailored activities
              to build steady fluency.
            </p>
          </div>

          <div className="preview-panel" style={{ padding: 28, gap: 16 }} aria-label="Sample LSRW tracking preview">
            <div className="meta-row" style={{ justifyContent: 'space-between' }}>
              <strong style={{ color: 'var(--text-primary)', fontSize: '0.95rem' }}>
                Individual LSRW Progress
              </strong>
              <span>Sample Preview</span>
            </div>
            {SAMPLE_SKILL_PREVIEW.map((item) => (
              <div key={item.label} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="preview-skill-row" style={{ padding: 0 }}>
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{item.label}</span>
                  <span className="mono" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    {item.pct}% · {item.level}
                  </span>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ transform: `scaleX(${item.pct / 100})` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How It Works */}
      <div className="landing-band" id="how-it-works">
        <section className="landing-section">
          <div className="section-header">
            <p className="section-kicker">How It Works</p>
            <h2 className="section-title">Start practising in four simple steps.</h2>
          </div>

          <div className="programmes-grid">
            {HOW_IT_WORKS_STEPS.map((step) => (
              <article className="programme-card" key={step.index}>
                <span className="programme-index">{step.index}</span>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </article>
            ))}
          </div>
        </section>
      </div>

      {/* Two Simple User Roles */}
      <section className="landing-section" id="roles">
        <div className="section-header">
          <p className="section-kicker">Two Simple User Roles</p>
          <h2 className="section-title">Clear, secure access for admins and learners.</h2>
        </div>

        <div className="roles-two-col">
          <article className="ai-feature-card">
            <div className="icon-tile icon-tile-neutral">
              <ShieldCheck size={22} strokeWidth={1.9} aria-hidden="true" />
            </div>
            <h3>Admin</h3>
            <p>
              Manages the platform, including user accounts, roles, learning content, AI features,
              and audit activity logs.
            </p>
          </article>

          <article className="ai-feature-card">
            <div className="icon-tile">
              <User size={22} strokeWidth={1.9} aria-hidden="true" />
            </div>
            <h3>Normal User</h3>
            <p>
              Accesses English lessons, practises with AI tutors and voice conversations, completes
              daily missions, and tracks personal progress.
            </p>
          </article>
        </div>
      </section>

      {/* Final CTA */}
      <section className="landing-section" style={{ paddingTop: 0 }}>
        <div className="cta-band">
          <div>
            <h2>Start Your English Learning Journey Today.</h2>
            <p>
              Learn at your own pace, practise with AI, and build confidence in everyday English
              communication.
            </p>
          </div>
          <Link to="/login" className="btn btn-lg cta-btn-white">
            <span>Get Started</span>
            <ArrowRight size={17} aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* Contact / Connect With Me */}
      <ContactSection variant="landing" />

      {/* Footer */}
      <footer className="landing-footer">
        <div className="footer-inner">
          <div className="footer-grid">
            <div className="footer-col">
              <div className="brand-lockup" style={{ marginBottom: 10 }}>
                <BrandMark size={26} />
                <span>SpeakSphere AI</span>
              </div>
              <p style={{ fontSize: '0.92rem', color: 'var(--text-primary)', fontWeight: 600, marginBottom: 6 }}>
                Learn English. Practise Real Life. Build Confidence.
              </p>
              <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', maxWidth: '38ch' }}>
                An AI-powered platform for better English communication.
              </p>
            </div>
            <div className="footer-col">
              <h4>Explore</h4>
              <div className="footer-links">
                <a href="#about">About SpeakSphere AI</a>
                <a href="#skills">Learning Skills</a>
                <a href="#features">Features</a>
                <a href="#how-it-works">How It Works</a>
              </div>
            </div>
            <div className="footer-col">
              <h4>Account</h4>
              <div className="footer-links">
                <Link to="/login">Get Started</Link>
                <Link to="/login">Login</Link>
                <a href="#roles">User Roles</a>
                <a href="#contact">Contact</a>
              </div>
            </div>
            <div className="footer-col">
              <h4>Connect</h4>
              <ContactLinksList />
            </div>
          </div>
          <div className="footer-bottom">
            <span>&copy; 2026 SpeakSphere AI. Built by {CREATOR_INFO.name}.</span>
            <span>An AI-powered platform for better English communication.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
