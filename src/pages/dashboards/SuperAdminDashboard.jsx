import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  ArrowRight,
  ClipboardList,
  Eye,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '../../components/AppShell.jsx';
import { SpeakSphereLoader } from '../../components/loader/SpeakSphereLoader.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { db } from '../../firebase/config.js';
import {
  MASTER_ADMIN_EMAIL,
  computeAdminStats,
  enrichOwnAdminRecord,
  filterAdminUsers,
  formatAdminDate,
  formatAdminDateTime,
  getRecentlyRegisteredUsers,
  getRecentlyUpdatedUsers,
  getSafePhotoUrl,
  getUserAccountStatus,
  getUserInitials,
  isProtectedAdminUser,
  resolveProviderLabel,
  toEpochMs,
} from '../../lib/adminUsers.js';
import { ERROR_CATEGORIES, logAppError, toUserFriendlyError } from '../../lib/errorHandler.js';
import './SuperAdminDashboard.css';

function UserAvatar({ userDoc, size = 'sm' }) {
  const safePhoto = getSafePhotoUrl(userDoc?.photoURL);
  return (
    <span className={`admin-avatar${size === 'lg' ? ' is-lg' : ''}`} aria-hidden="true">
      {safePhoto ? (
        <img src={safePhoto} alt="" referrerPolicy="no-referrer" />
      ) : (
        getUserInitials(userDoc)
      )}
    </span>
  );
}

function StatusBadge({ status }) {
  const isActive = status === 'active';
  return (
    <span className={`admin-status-badge ${isActive ? 'is-active' : 'is-inactive'}`}>
      {isActive ? 'Active' : 'Inactive'}
    </span>
  );
}

export function SuperAdminDashboard({ section = 'overview' }) {
  const { user } = useAuth();
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const [usersTab, setUsersTab] = useState('accounts');
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditLoaded, setAuditLoaded] = useState(false);
  const [auditError, setAuditError] = useState('');

  const loadUsers = React.useCallback(async (isActive = () => true) => {
    if (!user || !user.emailVerified) {
      if (isActive()) setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const uSnap = await getDocs(query(collection(db, 'users'), limit(200)));
      if (!isActive()) return;
      const rows = uSnap.docs.map((d) =>
        enrichOwnAdminRecord({ id: d.id, uid: d.id, ...d.data() }, user),
      );
      setUsers(rows);
    } catch (err) {
      logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'admin-load-users' });
      if (isActive()) {
        setError(
          err?.code === 'permission-denied'
            ? 'You do not have permission to manage registered accounts.'
            : toUserFriendlyError(err, 'Could not load registered user accounts right now.', { category: ERROR_CATEGORIES.DATABASE }),
        );
      }
    } finally {
      if (isActive()) setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    loadUsers(() => active);
    return () => {
      active = false;
    };
  }, [loadUsers]);

  async function loadAuditLogs() {
    if (!user || !user.emailVerified) return;
    setAuditLoading(true);
    setAuditError('');
    try {
      const snap = await getDocs(query(collection(db, 'auditLogs'), limit(60)));
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (toEpochMs(b.createdAt) || 0) - (toEpochMs(a.createdAt) || 0));
      setAuditLogs(rows);
      setAuditLoaded(true);
    } catch (err) {
      logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'admin-load-audit' });
      setAuditError(
        err?.code === 'permission-denied'
          ? 'You do not have permission to view audit logs.'
          : toUserFriendlyError(err, 'Could not load audit logs right now.', { category: ERROR_CATEGORIES.DATABASE }),
      );
    } finally {
      setAuditLoading(false);
    }
  }

  useEffect(() => {
    if (section === 'users' && usersTab === 'audit' && !auditLoaded && !auditLoading) {
      loadAuditLogs();
    }
  }, [section, usersTab, auditLoaded, auditLoading]);

  async function logAudit(action, targetId = '') {
    try {
      const ref = await addDoc(collection(db, 'auditLogs'), {
        actorUid: user.uid,
        action: String(action).slice(0, 160),
        targetId: String(targetId).slice(0, 128),
        createdAt: serverTimestamp(),
      });
      setAuditLogs((prev) => [
        {
          id: ref.id,
          actorUid: user.uid,
          action: String(action).slice(0, 160),
          targetId: String(targetId).slice(0, 128),
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
    } catch {
      // Non-blocking audit record write
    }
  }

  function requestAccountStatusChange(targetUser) {
    if (isProtectedAdminUser(targetUser, user?.uid)) return;
    const currentStatus = getUserAccountStatus(targetUser);
    const nextFirestoreStatus = currentStatus === 'inactive' ? 'active' : 'suspended';
    const nextLabel = nextFirestoreStatus === 'active' ? 'Activate' : 'Deactivate';

    setConfirmState({
      title: `${nextLabel} account?`,
      message: `${nextLabel} access for ${targetUser.displayName || targetUser.email}? This action is authorized by your Master Admin account and logged in audit history.`,
      confirmLabel: `${nextLabel} Account`,
      destructive: nextFirestoreStatus === 'suspended',
      onConfirm: async () => {
        setConfirmState(null);
        setError('');
        setNotice('');
        try {
          await updateDoc(doc(db, 'users', targetUser.id), {
            accountStatus: nextFirestoreStatus,
            updatedAt: serverTimestamp(),
          });
          const updatedAt = new Date().toISOString();
          setUsers((prev) =>
            prev.map((u) =>
              u.id === targetUser.id
                ? { ...u, accountStatus: nextFirestoreStatus, updatedAt }
                : u,
            ),
          );
          setSelectedUser((prev) =>
            prev && prev.id === targetUser.id
              ? { ...prev, accountStatus: nextFirestoreStatus, updatedAt }
              : prev,
          );
          await logAudit(
            `Set accountStatus=${nextFirestoreStatus} for ${targetUser.email || targetUser.id}`,
            targetUser.id,
          );
          setNotice(
            `Account ${nextFirestoreStatus === 'active' ? 'activated' : 'deactivated'} for ${targetUser.displayName || targetUser.email}.`,
          );
        } catch (err) {
          logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'admin-update-status' });
          setError(
            err?.code === 'permission-denied'
              ? 'You do not have permission to modify this account.'
              : toUserFriendlyError(err, 'Could not update account status right now.', { category: ERROR_CATEGORIES.DATABASE }),
          );
        }
      },
    });
  }

  function requestDeleteUser(targetUser) {
    if (isProtectedAdminUser(targetUser, user?.uid)) return;
    setConfirmState({
      title: 'Delete user account?',
      message: `Permanently remove ${targetUser.displayName || targetUser.email}'s account profile from the database? To also delete their Firebase sign-in credentials, remove them in Firebase Console → Authentication → Users.`,
      confirmLabel: 'Delete Account',
      destructive: true,
      onConfirm: async () => {
        setConfirmState(null);
        setError('');
        setNotice('');
        try {
          await deleteDoc(doc(db, 'users', targetUser.id));
          setUsers((prev) => prev.filter((u) => u.id !== targetUser.id));
          setSelectedUser((prev) => (prev && prev.id === targetUser.id ? null : prev));
          await logAudit(
            `Deleted user profile for ${targetUser.email || targetUser.id}`,
            targetUser.id,
          );
          setNotice(`Deleted account profile for ${targetUser.displayName || targetUser.email}.`);
        } catch (err) {
          logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'admin-delete-user' });
          setError(
            err?.code === 'permission-denied'
              ? 'You do not have permission to delete this account.'
              : toUserFriendlyError(err, 'Could not delete account profile right now.', { category: ERROR_CATEGORIES.DATABASE }),
          );
        }
      },
    });
  }

  const stats = useMemo(() => computeAdminStats(users), [users]);
  const recentRegistered = useMemo(() => getRecentlyRegisteredUsers(users, 5), [users]);
  const recentUpdated = useMemo(() => getRecentlyUpdatedUsers(users, 5), [users]);
  const filteredUsers = useMemo(
    () => filterAdminUsers(users, { search, statusFilter }),
    [users, search, statusFilter],
  );

  const isUsersView = section === 'users';

  return (
    <AppShell title={isUsersView ? 'User Management' : 'Overview'}>
      <div className="page-header">
        <div>
          <h1 className="page-title">{isUsersView ? 'User Management' : 'Admin Overview'}</h1>
          <p className="page-subtitle">
            {isUsersView
              ? 'Review registered accounts, inspect details, activate or deactivate access, and remove accounts.'
              : 'Monitor registered SpeakSphere AI user accounts and manage access from one place.'}
          </p>
        </div>
        {!isUsersView && (
          <Link to="/super-admin/users" className="btn btn-primary btn-sm">
            <span>Manage Users</span>
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        )}
      </div>

      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {error && (
        <div className="alert alert-error" role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span>{error}</span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadUsers()}>Retry</button>
            <button type="button" className="alert-dismiss-btn" aria-label="Dismiss error" onClick={() => setError('')}>×</button>
          </div>
        </div>
      )}

      {!isUsersView && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">Total Registered Users</span>
                <span className="icon-tile-sm" aria-hidden="true"><Users size={17} /></span>
              </div>
              <span className="kpi-value">{loading ? '—' : stats.totalUsers}</span>
              <span className="kpi-detail">Registered accounts in database</span>
            </div>

            <div className="kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">Active Users</span>
                <span className="icon-tile-sm icon-tile-success" aria-hidden="true"><UserCheck size={17} /></span>
              </div>
              <span className="kpi-value">{loading ? '—' : stats.activeUsers}</span>
              <span className="kpi-detail">Accounts enabled to sign in</span>
            </div>

            <div className="kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">Inactive Users</span>
                <span className="icon-tile-sm icon-tile-warning" aria-hidden="true"><UserX size={17} /></span>
              </div>
              <span className="kpi-value">{loading ? '—' : stats.inactiveUsers}</span>
              <span className="kpi-detail">Deactivated accounts</span>
            </div>

            <div className="kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">New Registrations</span>
                <span className="icon-tile-sm icon-tile-info" aria-hidden="true"><UserPlus size={17} /></span>
              </div>
              <span className="kpi-value">{loading ? '—' : stats.newLast7Days}</span>
              <span className="kpi-detail">Joined in the last 7 days</span>
            </div>
          </div>

          <section className="surface-card admin-quick-access">
            <div>
              <h2 className="card-title">Quick Access to User Management</h2>
              <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                Search registered accounts, view Firebase account details, activate or deactivate access, or delete accounts.
              </p>
            </div>
            <Link to="/super-admin/users" className="btn btn-primary btn-sm">
              <span>Open User Management</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </section>

          <div className="dashboard-equal-col">
            <section className="surface-card">
              <div className="card-title-row">
                <h2 className="card-title">Recently Registered Users</h2>
                <Link to="/super-admin/users" className="card-link-action">View all</Link>
              </div>
              {loading ? (
                <div className="empty-state">
                  <SpeakSphereLoader variant="inline" message="Loading registered accounts..." />
                </div>
              ) : recentRegistered.length === 0 ? (
                <div className="empty-state">No registered accounts found yet.</div>
              ) : (
                <div className="list-stack">
                  {recentRegistered.map((u) => {
                    const status = getUserAccountStatus(u);
                    return (
                      <div className="list-row" key={u.id}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <UserAvatar userDoc={u} />
                          <div style={{ minWidth: 0 }}>
                            <div className="list-row-title">{u.displayName || 'Registered User'}</div>
                            <div className="list-row-sub">
                              {u.email || 'No email'} · {formatAdminDate(u.createdAt)}
                            </div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <StatusBadge status={status} />
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setSelectedUser(u)}
                            aria-label={`View details for ${u.email || u.displayName || u.id}`}
                          >
                            View
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="surface-card">
              <div className="card-title-row">
                <h2 className="card-title">Recently Updated Accounts</h2>
                <Link to="/super-admin/users" className="card-link-action">View all</Link>
              </div>
              {loading ? (
                <div className="empty-state">
                  <SpeakSphereLoader variant="inline" message="Loading account updates..." />
                </div>
              ) : recentUpdated.length === 0 ? (
                <div className="empty-state">No recent account updates found.</div>
              ) : (
                <div className="list-stack">
                  {recentUpdated.map((u) => {
                    const status = getUserAccountStatus(u);
                    return (
                      <div className="list-row" key={u.id}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <UserAvatar userDoc={u} />
                          <div style={{ minWidth: 0 }}>
                            <div className="list-row-title">{u.displayName || 'Registered User'}</div>
                            <div className="list-row-sub">
                              {u.email || 'No email'} · Updated {formatAdminDate(u.updatedAt || u.createdAt)}
                            </div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <StatusBadge status={status} />
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setSelectedUser(u)}
                            aria-label={`View details for ${u.email || u.displayName || u.id}`}
                          >
                            View
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {isUsersView && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div className="segmented-tabs" role="tablist" aria-label="User management views">
              <button
                type="button"
                role="tab"
                aria-selected={usersTab === 'accounts'}
                className={`segmented-tab ${usersTab === 'accounts' ? 'is-active' : ''}`}
                onClick={() => setUsersTab('accounts')}
              >
                <Users size={14} aria-hidden="true" style={{ marginRight: 6, verticalAlign: '-2px' }} />
                Accounts ({users.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={usersTab === 'audit'}
                className={`segmented-tab ${usersTab === 'audit' ? 'is-active' : ''}`}
                onClick={() => setUsersTab('audit')}
              >
                <ClipboardList size={14} aria-hidden="true" style={{ marginRight: 6, verticalAlign: '-2px' }} />
                Audit Logs
              </button>
            </div>
            {usersTab === 'audit' && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={loadAuditLogs}
                disabled={auditLoading}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>{auditLoading ? 'Refreshing...' : 'Refresh Logs'}</span>
              </button>
            )}
          </div>

          {usersTab === 'accounts' && (
            <section className="surface-card">
              <div className="table-toolbar">
                <div>
                  <h2 className="card-title">Registered Accounts ({filteredUsers.length})</h2>
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    Master Admin account ({MASTER_ADMIN_EMAIL}) is permanently protected.
                  </p>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                  <div className="segmented-tabs" role="tablist" aria-label="Filter users by account status">
                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === 'all'}
                  className={`segmented-tab ${statusFilter === 'all' ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter('all')}
                >
                  All
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === 'active'}
                  className={`segmented-tab ${statusFilter === 'active' ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter('active')}
                >
                  Active
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === 'inactive'}
                  className={`segmented-tab ${statusFilter === 'inactive' ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter('inactive')}
                >
                  Inactive
                </button>
              </div>
              <input
                type="search"
                className="field-input"
                style={{ maxWidth: 260, padding: '8px 12px', fontSize: '0.88rem' }}
                aria-label="Search registered users"
                placeholder="Search name, email, or UID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          {loading ? (
            <div className="empty-state">
              <SpeakSphereLoader variant="inline" message="Loading user accounts..." />
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="empty-state">No matching registered user accounts found.</div>
          ) : (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Profile</th>
                    <th>Full Name</th>
                    <th>Email Address</th>
                    <th>Login Provider</th>
                    <th>Registration Date</th>
                    <th>Last Login</th>
                    <th>Account Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u) => {
                    const status = getUserAccountStatus(u);
                    const isProtected = isProtectedAdminUser(u, user?.uid);
                    const isMaster = String(u.email || '').toLowerCase() === MASTER_ADMIN_EMAIL;
                    return (
                      <tr key={u.id}>
                        <td>
                          <UserAvatar userDoc={u} />
                        </td>
                        <td style={{ fontWeight: 600 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span>{u.displayName || 'Registered User'}</span>
                            {isMaster && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 3,
                                  fontSize: '0.72rem',
                                  color: 'var(--primary)',
                                  fontWeight: 700,
                                }}
                              >
                                <ShieldCheck size={13} aria-hidden="true" /> Admin
                              </span>
                            )}
                          </div>
                        </td>
                        <td style={{ color: 'var(--text-secondary)' }}>{u.email || '—'}</td>
                        <td>{resolveProviderLabel(u.authProvider)}</td>
                        <td>{formatAdminDate(u.createdAt)}</td>
                        <td>{formatAdminDate(u.lastLoginAt)}</td>
                        <td><StatusBadge status={status} /></td>
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, justifyContent: 'flex-end' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setSelectedUser(u)}
                              aria-label={`View details for ${u.email || u.displayName || u.id}`}
                            >
                              <Eye size={14} aria-hidden="true" />
                              <span>View</span>
                            </button>
                            {!isProtected ? (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => requestAccountStatusChange(u)}
                                >
                                  {status === 'inactive' ? 'Activate' : 'Deactivate'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  onClick={() => requestDeleteUser(u)}
                                  aria-label={`Delete ${u.email || u.displayName || u.id}`}
                                >
                                  <Trash2 size={14} aria-hidden="true" />
                                  <span>Delete</span>
                                </button>
                              </>
                            ) : (
                              <span style={{ fontSize: '0.78rem', color: 'var(--text-subtle)', paddingLeft: 4 }}>
                                Protected
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
            </section>
          )}

          {usersTab === 'audit' && (
            <section className="surface-card">
              <div className="table-toolbar">
                <div>
                  <h2 className="card-title">Admin Audit Logs ({auditLogs.length})</h2>
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    Immutable history of account status changes and deletions performed by Master Admin.
                  </p>
                </div>
              </div>
              {auditError && (
                <div className="alert alert-error" role="alert" style={{ marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <span>{auditError}</span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={loadAuditLogs}>Retry</button>
                    <button type="button" className="alert-dismiss-btn" aria-label="Dismiss audit log error" onClick={() => setAuditError('')}>×</button>
                  </div>
                </div>
              )}
              {auditLoading ? (
                <div className="empty-state">
                  <SpeakSphereLoader variant="inline" message="Loading audit logs..." />
                </div>
              ) : auditLogs.length === 0 ? (
                <div className="empty-state">No audit log entries recorded yet.</div>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Date &amp; Time</th>
                        <th>Action</th>
                        <th>Actor UID</th>
                        <th>Target Account UID</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditLogs.map((log) => (
                        <tr key={log.id}>
                          <td style={{ whiteSpace: 'nowrap' }}>{formatAdminDateTime(log.createdAt)}</td>
                          <td style={{ fontWeight: 600 }}>{log.action || 'Admin action'}</td>
                          <td className="mono" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                            {log.actorUid || '—'}
                          </td>
                          <td className="mono" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                            {log.targetId || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {selectedUser && (
        <div
          className="admin-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-user-detail-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedUser(null);
          }}
        >
          <div className="admin-modal-card">
            <div className="admin-modal-head">
              <div className="admin-modal-identity">
                <UserAvatar userDoc={selectedUser} size="lg" />
                <div style={{ minWidth: 0 }}>
                  <h2 id="admin-user-detail-title" className="admin-modal-name">
                    {selectedUser.displayName || 'Registered User'}
                  </h2>
                  <p className="admin-modal-email">{selectedUser.email || 'No email recorded'}</p>
                </div>
              </div>
              <button
                type="button"
                className="topbar-icon-btn"
                onClick={() => setSelectedUser(null)}
                aria-label="Close user details"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="admin-detail-grid">
              <div className="admin-detail-item" style={{ gridColumn: '1 / -1' }}>
                <span className="admin-detail-label">Firebase UID</span>
                <span className="admin-detail-value mono">{selectedUser.uid || selectedUser.id}</span>
              </div>
              <div className="admin-detail-item">
                <span className="admin-detail-label">Authentication Provider</span>
                <span className="admin-detail-value">{resolveProviderLabel(selectedUser.authProvider)}</span>
              </div>
              <div className="admin-detail-item">
                <span className="admin-detail-label">Account Status</span>
                <div><StatusBadge status={getUserAccountStatus(selectedUser)} /></div>
              </div>
              <div className="admin-detail-item">
                <span className="admin-detail-label">Registration Date</span>
                <span className="admin-detail-value">{formatAdminDateTime(selectedUser.createdAt)}</span>
              </div>
              <div className="admin-detail-item">
                <span className="admin-detail-label">Last Login</span>
                <span className="admin-detail-value">{formatAdminDateTime(selectedUser.lastLoginAt)}</span>
              </div>
              <div className="admin-detail-item" style={{ gridColumn: '1 / -1' }}>
                <span className="admin-detail-label">Email Verification Status</span>
                <span className="admin-detail-value">
                  {typeof selectedUser.emailVerified === 'boolean'
                    ? (selectedUser.emailVerified ? 'Verified' : 'Unverified')
                    : 'Not recorded'}
                </span>
              </div>
            </div>

            <div className="admin-modal-actions">
              {!isProtectedAdminUser(selectedUser, user?.uid) && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => requestAccountStatusChange(selectedUser)}
                  >
                    {getUserAccountStatus(selectedUser) === 'inactive' ? 'Activate Account' : 'Deactivate Account'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => requestDeleteUser(selectedUser)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span>Delete Account</span>
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setSelectedUser(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        destructive={Boolean(confirmState?.destructive)}
        onConfirm={() => confirmState?.onConfirm?.()}
        onCancel={() => setConfirmState(null)}
      />
    </AppShell>
  );
}
