import React, { useEffect, useState } from 'react';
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
import { Activity, FileCheck2, Languages, ShieldCheck, Trash2, Users } from 'lucide-react';
import { AppShell } from '../../components/AppShell.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { db } from '../../firebase/config.js';
import { ROLE_META } from '../../lib/lsrwEngine.js';

const ALL_ROLES = Object.keys(ROLE_META);
const MASTER_ADMIN_EMAIL = 'arfath12356@gmail.com';

export function SuperAdminDashboard() {
  const { user } = useAuth();
  const [users, setUsers] = useState([]);
  const [institutions, setInstitutions] = useState([]);
  const [assessmentsCount, setAssessmentsCount] = useState(0);
  const [auditLogs, setAuditLogs] = useState([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Optional workspace group form (preserves existing Firestore schema)
  const [instName, setInstName] = useState('');
  const [instType, setInstType] = useState('school');
  const [instCity, setInstCity] = useState('');
  const [instAdminUid, setInstAdminUid] = useState('');

  const [confirmState, setConfirmState] = useState(null);

  useEffect(() => {
    let active = true;
    async function loadAll() {
      if (!user || !user.emailVerified) {
        if (active) setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [uSnap, iSnap, aSnap, lSnap] = await Promise.all([
          getDocs(query(collection(db, 'users'), limit(100))).catch(() => null),
          getDocs(query(collection(db, 'institutions'), limit(50))).catch(() => null),
          getDocs(query(collection(db, 'assessments'), limit(100))).catch(() => null),
          getDocs(query(collection(db, 'auditLogs'), limit(40))).catch(() => null),
        ]);
        if (!active) return;
        if (uSnap) setUsers(uSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        if (iSnap) setInstitutions(iSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        if (aSnap) setAssessmentsCount(aSnap.size);
        if (lSnap) setAuditLogs(lSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } catch (err) {
        if (active) setError(err.message || 'Could not load admin dashboard data.');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadAll();
    return () => {
      active = false;
    };
  }, [user]);

  async function logAudit(action, targetId = '') {
    try {
      const ref = await addDoc(collection(db, 'auditLogs'), {
        actorUid: user.uid,
        action: action.slice(0, 160),
        targetId: String(targetId).slice(0, 128),
        createdAt: serverTimestamp(),
      });
      setAuditLogs((prev) => [{ id: ref.id, actorUid: user.uid, action, targetId }, ...prev]);
    } catch (err) {
      console.error('Audit log error:', err);
    }
  }

  async function handleCreateInstitution(e) {
    e.preventDefault();
    if (!instName.trim()) return;
    setError('');
    setNotice('');
    try {
      const payload = {
        name: instName.trim().slice(0, 160),
        type: instType,
        city: instCity.trim().slice(0, 80),
        adminUid: (instAdminUid.trim() || user.uid).slice(0, 128),
        active: true,
        createdAt: serverTimestamp(),
      };
      const ref = await addDoc(collection(db, 'institutions'), payload);
      setInstitutions((prev) => [{ id: ref.id, ...payload }, ...prev]);
      await logAudit(`Created ${instType} record: ${payload.name}`, ref.id);
      setInstName('');
      setInstCity('');
      setInstAdminUid('');
      setNotice('Organization record saved and logged.');
    } catch (err) {
      setError(err.message || 'Could not save organization record.');
    }
  }

  function requestRoleChange(targetUser, nextRole) {
    if (nextRole === targetUser.role) return;
    setConfirmState({
      title: 'Confirm role change',
      message: `Change ${targetUser.displayName || targetUser.email}'s role from ${targetUser.role} to ${nextRole}? This immediately updates permissions and is recorded in the audit log.`,
      confirmLabel: 'Update Role',
      destructive: nextRole === 'super_admin',
      onConfirm: async () => {
        setConfirmState(null);
        setError('');
        setNotice('');
        try {
          await updateDoc(doc(db, 'users', targetUser.id), {
            role: nextRole,
            updatedAt: serverTimestamp(),
          });
          setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? { ...u, role: nextRole } : u)));
          await logAudit(`Changed role to ${nextRole} for ${targetUser.email || targetUser.id}`, targetUser.id);
          setNotice(`Role updated to ${ROLE_META[nextRole]?.label || nextRole}.`);
        } catch (err) {
          setError(err.message || 'Could not update role.');
        }
      },
    });
  }

  function requestStatusToggle(targetUser) {
    const current = targetUser.accountStatus || 'active';
    const nextStatus = current === 'suspended' ? 'active' : 'suspended';
    setConfirmState({
      title: nextStatus === 'suspended' ? 'Suspend user account?' : 'Reactivate user account?',
      message: `${nextStatus === 'suspended' ? 'Suspend' : 'Restore'} access for ${targetUser.displayName || targetUser.email}? This action is recorded in the audit log.`,
      confirmLabel: nextStatus === 'suspended' ? 'Suspend Account' : 'Reactivate',
      destructive: nextStatus === 'suspended',
      onConfirm: async () => {
        setConfirmState(null);
        setError('');
        setNotice('');
        try {
          await updateDoc(doc(db, 'users', targetUser.id), {
            accountStatus: nextStatus,
            updatedAt: serverTimestamp(),
          });
          setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? { ...u, accountStatus: nextStatus } : u)));
          await logAudit(`Set accountStatus=${nextStatus} for ${targetUser.email || targetUser.id}`, targetUser.id);
          setNotice(`Account status changed to ${nextStatus}.`);
        } catch (err) {
          setError(err.message || 'Could not update account status.');
        }
      },
    });
  }

  function isProtectedUser(targetUser) {
    return (
      targetUser.id === user?.uid ||
      String(targetUser.email || '').toLowerCase() === MASTER_ADMIN_EMAIL
    );
  }

  function requestRemoveUser(targetUser) {
    if (isProtectedUser(targetUser)) return;
    setConfirmState({
      title: 'Remove user profile?',
      message: `Remove ${targetUser.displayName || targetUser.email} from the app database? To also block or delete their login credentials permanently, suspend them or delete them in Firebase Console → Authentication → Users.`,
      confirmLabel: 'Remove User',
      destructive: true,
      onConfirm: async () => {
        setConfirmState(null);
        setError('');
        setNotice('');
        try {
          await deleteDoc(doc(db, 'users', targetUser.id));
          setUsers((prev) => prev.filter((u) => u.id !== targetUser.id));
          await logAudit(`Removed user profile for ${targetUser.email || targetUser.id}`, targetUser.id);
          setNotice(`Removed user profile for ${targetUser.displayName || targetUser.email}.`);
        } catch (err) {
          setError(err.message || 'Could not remove user profile.');
        }
      },
    });
  }

  function requestRemoveAllNonAdmins() {
    const removable = users.filter((u) => !isProtectedUser(u) && u.role !== 'super_admin');
    if (removable.length === 0) {
      setNotice('No removable non-admin user profiles found.');
      return;
    }
    setConfirmState({
      title: `Remove all ${removable.length} non-admin users?`,
      message: `This removes ${removable.length} user profile(s) from the app database while protecting Admin accounts and the master admin. To delete their sign-in credentials too, remove them in Firebase Console → Authentication → Users.`,
      confirmLabel: `Remove ${removable.length} Users`,
      destructive: true,
      onConfirm: async () => {
        setConfirmState(null);
        setError('');
        setNotice('');
        try {
          const results = await Promise.allSettled(
            removable.map((u) => deleteDoc(doc(db, 'users', u.id)).then(() => u.id))
          );
          const removedIds = new Set(
            results.filter((r) => r.status === 'fulfilled').map((r) => r.value)
          );
          const failedCount = results.length - removedIds.size;
          if (removedIds.size > 0) {
            setUsers((prev) => prev.filter((u) => !removedIds.has(u.id)));
            await logAudit(`Removed ${removedIds.size} non-admin user profile(s)`, 'bulk-remove');
          }
          if (failedCount > 0) {
            setError(`Removed ${removedIds.size} user(s); ${failedCount} could not be removed.`);
          } else {
            setNotice(`Removed ${removedIds.size} non-admin user profile(s).`);
          }
        } catch (err) {
          setError(err.message || 'Could not remove user profiles.');
        }
      },
    });
  }

  const removableNonAdminCount = users.filter(
    (u) => !isProtectedUser(u) && u.role !== 'super_admin'
  ).length;
  const activeUsersCount = users.filter((u) => (u.accountStatus || 'active') === 'active').length;
  const filteredUsers = users.filter((u) => {
    const isAdmin = u.role === 'super_admin';
    if (roleFilter === 'admins' && !isAdmin) return false;
    if (roleFilter === 'users' && isAdmin) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      String(u.displayName || '').toLowerCase().includes(q) ||
      String(u.email || '').toLowerCase().includes(q) ||
      String(u.role || '').toLowerCase().includes(q)
    );
  });

  return (
    <AppShell title="Admin Dashboard">
      <div className="page-header">
        <div>
          <h1 className="page-title">Admin Dashboard</h1>
          <p className="page-subtitle">
            Manage registered users, account status, role permissions, and platform audit logs.
          </p>
        </div>
      </div>

      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Registered Users</span>
            <span className="icon-tile-sm" aria-hidden="true"><Users size={17} /></span>
          </div>
          <span className="kpi-value">{users.length}</span>
          <span className="kpi-detail">Live accounts in database</span>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Active Users</span>
            <span className="icon-tile-sm icon-tile-success" aria-hidden="true"><Activity size={17} /></span>
          </div>
          <span className="kpi-value">{activeUsersCount}</span>
          <span className="kpi-detail">{Math.max(0, users.length - activeUsersCount)} suspended</span>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Assessments Logged</span>
            <span className="icon-tile-sm icon-tile-info" aria-hidden="true"><FileCheck2 size={17} /></span>
          </div>
          <span className="kpi-value">{assessmentsCount}</span>
          <span className="kpi-detail">Saved learning evaluations</span>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Tutor Languages</span>
            <span className="icon-tile-sm icon-tile-neutral" aria-hidden="true"><Languages size={17} /></span>
          </div>
          <span className="kpi-value">7</span>
          <span className="kpi-detail">EN · TE · HI · TA · KN · ML · MR</span>
        </div>
      </div>

      <section className="surface-card">
        <div className="table-toolbar">
          <div>
            <h2 className="card-title">User Management ({filteredUsers.length})</h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Master admin access is permanently protected.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            <div className="segmented-tabs" role="tablist" aria-label="Filter users by role">
              <button
                type="button"
                role="tab"
                aria-selected={roleFilter === 'all'}
                className={`segmented-tab ${roleFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setRoleFilter('all')}
              >
                All
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={roleFilter === 'admins'}
                className={`segmented-tab ${roleFilter === 'admins' ? 'is-active' : ''}`}
                onClick={() => setRoleFilter('admins')}
              >
                Admins
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={roleFilter === 'users'}
                className={`segmented-tab ${roleFilter === 'users' ? 'is-active' : ''}`}
                onClick={() => setRoleFilter('users')}
              >
                Users
              </button>
            </div>
            <input
              type="search"
              className="field-input"
              style={{ maxWidth: 260, padding: '8px 12px', fontSize: '0.88rem' }}
              aria-label="Search users"
              placeholder="Search name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {removableNonAdminCount > 0 && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={requestRemoveAllNonAdmins}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>Remove Non-Admins ({removableNonAdminCount})</span>
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="empty-state">Loading user accounts...</div>
        ) : filteredUsers.length === 0 ? (
          <div className="empty-state">No matching user profiles found.</div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => {
                  const status = u.accountStatus || 'active';
                  const isMasterAdmin = String(u.email || '').toLowerCase() === MASTER_ADMIN_EMAIL;
                  return (
                    <tr key={u.id}>
                      <td style={{ fontWeight: 600 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span>{u.displayName || 'Learner'}</span>
                          {isMasterAdmin && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.76rem', color: 'var(--primary)', fontWeight: 600 }}>
                              <ShieldCheck size={14} aria-hidden="true" /> Master
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ color: 'var(--text-secondary)' }}>{u.email}</td>
                      <td>
                        <select
                          aria-label={`Role for ${u.email}`}
                          className="field-select"
                          style={{ width: 'auto', padding: '5px 9px', fontSize: '0.82rem' }}
                          value={u.role || 'student'}
                          disabled={isMasterAdmin}
                          onChange={(e) => requestRoleChange(u, e.target.value)}
                        >
                          {ALL_ROLES.map((r) => (
                            <option key={r} value={r}>{ROLE_META[r].label}</option>
                          ))}
                        </select>
                      </td>
                      <td className={status === 'active' ? 'status-label-active' : 'status-label-suspended'}>
                        {status === 'active' ? 'Active' : 'Suspended'}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {!isProtectedUser(u) ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, justifyContent: 'flex-end' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => requestStatusToggle(u)}
                            >
                              {status === 'suspended' ? 'Restore' : 'Suspend'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => requestRemoveUser(u)}
                              aria-label={`Remove ${u.email}`}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                              <span>Remove</span>
                            </button>
                          </div>
                        ) : (
                          <span style={{ fontSize: '0.8rem', color: 'var(--text-subtle)' }}>Protected</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="dashboard-two-col">
        <section className="surface-card">
          <div className="card-title-row">
            <h2 className="card-title">Audit Logs ({auditLogs.length})</h2>
          </div>
          {auditLogs.length === 0 ? (
            <div className="empty-state">No admin actions recorded yet.</div>
          ) : (
            <div className="list-stack">
              {auditLogs.map((log) => (
                <div className="list-row" key={log.id}>
                  <div>
                    <div className="list-row-title">{log.action}</div>
                    <div className="list-row-sub mono">Actor: {log.actorUid}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <form className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} onSubmit={handleCreateInstitution}>
          <div>
            <h2 className="card-title">Organization Directory ({institutions.length})</h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Optional group record stored in Firestore.
            </p>
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="sa-inst-name">Name</label>
            <input id="sa-inst-name" className="field-input" value={instName} onChange={(e) => setInstName(e.target.value)} placeholder="Organization name" />
          </div>
          <div className="dashboard-equal-col">
            <div className="field-group">
              <label className="field-label" htmlFor="sa-inst-type">Type</label>
              <select id="sa-inst-type" className="field-select" value={instType} onChange={(e) => setInstType(e.target.value)}>
                <option value="school">School</option>
                <option value="college">College</option>
              </select>
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="sa-inst-city">City</label>
              <input id="sa-inst-city" className="field-input" value={instCity} onChange={(e) => setInstCity(e.target.value)} placeholder="City" />
            </div>
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="sa-inst-admin">Owner UID (optional)</label>
            <input id="sa-inst-admin" className="field-input" value={instAdminUid} onChange={(e) => setInstAdminUid(e.target.value)} placeholder="Defaults to your UID" />
          </div>
          <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>
            Save record
          </button>
        </form>
      </div>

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
