import React, { useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AudioLines,
  Award,
  Bell,
  BookMarked,
  BookOpen,
  Bot,
  Building2,
  Calendar,
  FileText,
  Headphones,
  LayoutDashboard,
  Layers,
  LogOut,
  Menu,
  MessageSquare,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Settings,
  ShieldCheck,
  Sparkles,
  Swords,
  Target,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.jsx';
import { useLiveVoice } from '../contexts/LiveVoiceContext.jsx';
import { appScrollStore, getRouteScrollKey } from '../lib/scrollManager.js';
import { ROLE_META } from '../lib/lsrwEngine.js';
import { BrandMark } from './BrandMark.jsx';

const SIDEBAR_COLLAPSE_KEY = 'speaksphere_sidebar_collapsed';

function readInitialCollapsed() {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

function getNavGroups(role) {
  if (role === 'teacher') {
    return [
      {
        label: 'Teaching Workspace',
        items: [
          { to: '/teacher', label: 'Teacher Dashboard', icon: LayoutDashboard },
          { to: '/learn/listening', label: 'Listening', icon: Headphones },
          { to: '/learn/speaking', label: 'Speaking', icon: Mic },
          { to: '/learn/reading', label: 'Reading', icon: BookOpen },
          { to: '/learn/writing', label: 'Writing', icon: PenTool },
          { to: '/settings', label: 'Settings', icon: Settings },
        ],
      },
    ];
  }
  if (role === 'parent') {
    return [
      {
        label: 'Family View',
        items: [
          { to: '/parent', label: 'Parent Dashboard', icon: LayoutDashboard },
          { to: '/passport', label: 'Progress Passport', icon: Award },
          { to: '/settings', label: 'Settings', icon: Settings },
        ],
      },
    ];
  }
  if (role === 'school_admin') {
    return [
      {
        label: 'School Workspace',
        items: [
          { to: '/school-admin', label: 'School Dashboard', icon: Building2 },
          { to: '/teacher', label: 'Faculty View', icon: Users },
          { to: '/settings', label: 'Settings', icon: Settings },
        ],
      },
    ];
  }
  if (role === 'college_admin') {
    return [
      {
        label: 'College Workspace',
        items: [
          { to: '/college-admin', label: 'College Dashboard', icon: Building2 },
          { to: '/teacher', label: 'Faculty View', icon: Users },
          { to: '/settings', label: 'Settings', icon: Settings },
        ],
      },
    ];
  }
  if (role === 'super_admin') {
    return [
      {
        label: 'Admin Panel',
        items: [
          { to: '/super-admin', label: 'Admin Dashboard', icon: ShieldCheck },
          { to: '/student', label: 'Learner Preview', icon: LayoutDashboard },
        ],
      },
      {
        label: 'AI Learning Labs',
        items: [
          { to: '/ai/tutor', label: 'AI English Tutor', icon: Bot },
          { to: '/ai/live-voice', label: 'Live Voice Tutor', icon: AudioLines },
          { to: '/ai/simulator', label: 'Conversation Sim', icon: MessageSquare },
        ],
      },
      {
        label: 'Account',
        items: [
          { to: '/notifications', label: 'Notifications', icon: Bell },
          { to: '/settings', label: 'Settings', icon: Settings },
        ],
      },
    ];
  }

  const homeTo = role === 'learner' ? '/learner' : '/student';
  const baseLearnerGroups = [
    {
      label: 'Overview',
      items: [
        { to: homeTo, label: 'Dashboard', icon: LayoutDashboard },
        { to: '/curriculum', label: 'Curriculum', icon: Layers },
        { to: '/missions', label: 'Daily Missions', icon: Target },
        { to: '/ai/planner', label: 'Study Planner', icon: Calendar },
        { to: '/passport', label: 'Progress Passport', icon: Award },
      ],
    },
    {
      label: 'Learning Skills',
      items: [
        { to: '/learn/listening', label: 'Listening', icon: Headphones },
        { to: '/learn/speaking', label: 'Speaking', icon: Mic },
        { to: '/learn/reading', label: 'Reading', icon: BookOpen },
        { to: '/learn/writing', label: 'Writing', icon: PenTool },
      ],
    },
    {
      label: 'AI Learning Labs',
      items: [
        { to: '/ai/tutor', label: 'AI English Tutor', icon: Bot },
        { to: '/ai/live-voice', label: 'Live Voice Tutor', icon: AudioLines },
        { to: '/ai/simulator', label: 'Conversation Sim', icon: MessageSquare },
        { to: '/ai/pronunciation', label: 'Pronunciation Lab', icon: Sparkles },
        { to: '/ai/writing-lab', label: 'Writing Assistant', icon: FileText },
        { to: '/ai/vocabulary', label: 'Vocabulary Deck', icon: BookMarked },
        { to: '/ai/mistakes', label: 'Mistake Memory', icon: AlertCircle },
        { to: '/ai/storyworld', label: 'StoryWorld', icon: BookOpen },
        { to: '/ai/debate-arena', label: 'Debate Arena', icon: Swords },
      ],
    },
  ];

  if (role === 'guest') {
    return baseLearnerGroups;
  }

  return [
    ...baseLearnerGroups,
    {
      label: 'Account',
      items: [
        { to: '/notifications', label: 'Notifications', icon: Bell },
        { to: '/settings', label: 'Settings', icon: Settings },
      ],
    },
  ];
}

function getInitials(name) {
  const clean = String(name || '').trim();
  if (!clean) return 'L';
  const parts = clean.split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() || '').join('') || 'L';
}

export function AppShell({ title, children }) {
  const { profile, isGuest: authIsGuest, logout, getHomePath } = useAuth();
  const { isSessionActive } = useLiveVoice();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readInitialCollapsed);
  const sidebarRef = useRef(null);

  const isGuest = Boolean(authIsGuest || profile?.isGuest || profile?.role === 'guest');
  const role = isGuest ? 'guest' : (profile?.role || 'student');
  const roleLabel = isGuest ? 'Guest Mode' : (role === 'super_admin' ? 'Admin' : ROLE_META[role]?.label || 'Learner');
  const displayName = isGuest ? 'Guest Explorer' : (profile?.displayName || 'Learner');
  const groups = getNavGroups(role);
  const homePath = getHomePath();

  useLayoutEffect(() => {
    const el = sidebarRef.current;
    if (!el) return;
    el.scrollTop = appScrollStore.getSidebarScroll();
  }, [location.pathname]);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }

  function handleNavLinkClick() {
    if (sidebarRef.current) {
      appScrollStore.saveSidebarScroll(sidebarRef.current.scrollTop);
    }
    if (typeof window !== 'undefined') {
      appScrollStore.saveRouteScroll(getRouteScrollKey(location), window.scrollY);
    }
    setSidebarOpen(false);
  }

  async function handleLogout() {
    await logout();
    navigate('/', { replace: true });
  }

  async function handleUpgradeToAccount() {
    setSidebarOpen(false);
    await logout();
    navigate('/login?mode=register');
  }

  return (
    <div className={`app-shell ${collapsed ? 'is-collapsed' : ''}`}>
      <div
        className={`sidebar-backdrop ${sidebarOpen ? 'is-open' : ''}`}
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />

      <aside
        ref={sidebarRef}
        className={`app-sidebar no-print ${sidebarOpen ? 'is-open' : ''}`}
        aria-label="Workspace navigation"
        onScroll={(e) => appScrollStore.saveSidebarScroll(e.currentTarget.scrollTop)}
      >
        <div className="sidebar-brand">
          <Link to={homePath} className="brand-lockup" onClick={handleNavLinkClick} title="SpeakSphere AI">
            <BrandMark size={28} />
            <span className="brand-wordmark-text">SpeakSphere AI</span>
          </Link>
          {!collapsed && (
            <button
              type="button"
              className="sidebar-collapse-btn"
              onClick={toggleCollapsed}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <PanelLeftClose size={17} aria-hidden="true" />
            </button>
          )}
        </div>

        <nav className="sidebar-nav">
          {groups.map((group) => (
            <div key={group.label} className="sidebar-group">
              <div className="sidebar-section-label">{group.label}</div>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end
                    title={collapsed ? item.label : undefined}
                    onClick={handleNavLinkClick}
                    className={({ isActive }) => `sidebar-link ${isActive ? 'is-active' : ''}`}
                  >
                    <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
                    <span className="sidebar-link-text">{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          {isGuest && !collapsed && (
            <div className="guest-sidebar-banner">
              <div className="guest-sidebar-head">
                <span className="guest-mode-tag">Guest Mode</span>
              </div>
              <p className="guest-sidebar-copy">
                Progress stays in this visit only and is never saved to a database.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ width: '100%' }}
                onClick={handleUpgradeToAccount}
              >
                <UserPlus size={14} aria-hidden="true" />
                <span>Create Account / Sign Up</span>
              </button>
            </div>
          )}
          <div className="sidebar-user-row">
            <div className="user-avatar-circle" aria-hidden="true">
              {getInitials(displayName)}
            </div>
            <div className="sidebar-user-meta">
              <div className="sidebar-user-name">{displayName}</div>
              <div className="sidebar-user-role">
                {roleLabel} · {profile?.preferredLanguage || 'English'}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm sidebar-signout-btn"
            onClick={handleLogout}
            title={isGuest ? 'Exit Guest Mode' : 'Sign out'}
            aria-label={isGuest ? 'Exit Guest Mode' : 'Sign out'}
          >
            <LogOut size={15} aria-hidden="true" />
            <span className="sidebar-link-text">{isGuest ? 'Exit Guest Mode' : 'Sign out'}</span>
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="app-topbar no-print">
          <div className="topbar-left">
            <button
              type="button"
              className="sidebar-toggle-btn"
              onClick={() => setSidebarOpen((open) => !open)}
              aria-label={sidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
            >
              {sidebarOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
            {collapsed && (
              <button
                type="button"
                className="topbar-icon-btn topbar-desktop-expand"
                onClick={toggleCollapsed}
                aria-label="Expand sidebar"
                title="Expand sidebar"
              >
                <PanelLeftOpen size={17} aria-hidden="true" />
              </button>
            )}
            <span className="topbar-breadcrumb">{title}</span>
            {isGuest && (
              <span className="guest-mode-tag topbar-guest-tag" title="Temporary session — nothing is saved to database">
                Guest Mode
              </span>
            )}
          </div>

          <div className="topbar-actions">
            {isSessionActive && location.pathname !== '/ai/live-voice' && (
              <Link
                to="/ai/live-voice"
                className="live-status-pill"
                onClick={handleNavLinkClick}
              >
                <span className="live-status-dot is-live" aria-hidden="true" />
                <span>Live Call Active</span>
              </Link>
            )}
            {isGuest ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm topbar-signup-btn"
                onClick={handleUpgradeToAccount}
                aria-label="Create Account / Sign Up"
                title="Create Account / Sign Up"
              >
                <UserPlus size={14} aria-hidden="true" />
                <span>Create Account / Sign Up</span>
              </button>
            ) : (
              <>
                <Link
                  to="/notifications"
                  className="topbar-icon-btn"
                  aria-label="Notifications"
                  title="Notifications"
                  onClick={handleNavLinkClick}
                >
                  <Bell size={17} aria-hidden="true" />
                </Link>
                <Link
                  to="/settings"
                  className="user-avatar-circle"
                  aria-label="Account and accessibility settings"
                  title={`${displayName} — Settings`}
                  onClick={handleNavLinkClick}
                >
                  {getInitials(displayName)}
                </Link>
              </>
            )}
            <Link to="/ai/tutor" className="btn btn-primary btn-sm" onClick={handleNavLinkClick}>
              Open AI Tutor
            </Link>
          </div>
        </header>

        <main className="app-content">{children}</main>
      </div>
    </div>
  );
}
