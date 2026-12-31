import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Check } from 'lucide-react';
import { collection, doc, getDocs, limit, query, updateDoc, where } from 'firebase/firestore';
import { AppShell } from '../components/AppShell.jsx';
import { SpeakSphereLoader } from '../components/loader/SpeakSphereLoader.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { useToast } from '../contexts/ToastContext.jsx';
import { db } from '../firebase/config.js';
import { isGuestUser } from '../lib/guestSession.js';
import { ERROR_CATEGORIES, logAppError, toUserFriendlyError } from '../lib/errorHandler.js';

export function NotificationsPage() {
  const { user } = useAuth();
  const { notifyError } = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadNotifications = useCallback(async () => {
    if (!user || !user.emailVerified || isGuestUser(user)) {
      setItems([]);
      setError('');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const q = query(collection(db, 'notifications'), where('ownerId', '==', user.uid), limit(40));
      const snap = await getDocs(q);
      setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    } catch (err) {
      logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'notifications-load' });
      setItems([]);
      setError(toUserFriendlyError(err, 'Could not load notifications right now. Please try again.', { category: ERROR_CATEGORIES.DATABASE }));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  async function markRead(item) {
    if (item.read) return;
    setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
    if (user?.emailVerified && !isGuestUser(user)) {
      try {
        await updateDoc(doc(db, 'notifications', item.id), { read: true });
      } catch (err) {
        // Roll back optimistic state so the UI stays truthful
        setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: false } : n)));
        notifyError(err, {
          feature: 'notifications-mark-read',
          category: ERROR_CATEGORIES.DATABASE,
          fallback: 'Could not update this notification right now.',
          onRetry: () => markRead(item),
        });
      }
    }
  }

  return (
    <AppShell title="Notifications Center">
      <div className="page-header">
        <div>
          <h1 className="page-title">Notifications &amp; reminders</h1>
          <p className="page-subtitle">
            Role-aware updates covering practice reminders, assignment deadlines, teacher feedback, and weekly summaries.
          </p>
        </div>
      </div>

      <section className="surface-card">
        {loading ? (
          <div style={{ padding: '12px 0' }}>
            <SpeakSphereLoader variant="inline" message="Loading notifications..." />
          </div>
        ) : error ? (
          <div className="alert alert-error" role="alert" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>{error}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadNotifications}>
              Retry
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <Bell size={22} aria-hidden="true" />
            <span>You are all caught up. No notifications yet.</span>
          </div>
        ) : (
          <div className="list-stack">
            {items.map((n) => (
              <div className="list-row" key={n.id}>
                <div>
                  <div className="list-row-title" style={{ fontWeight: n.read ? 500 : 700 }}>{n.title}</div>
                  <div className="list-row-sub">{n.body}</div>
                </div>
                {!n.read ? (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => markRead(n)}>
                    <Check size={14} aria-hidden="true" />
                    <span>Mark read</span>
                  </button>
                ) : (
                  <span className="meta-row">Read</span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}
