import React, { useEffect, useState } from 'react';
import { Bell, Check } from 'lucide-react';
import { collection, doc, getDocs, limit, query, updateDoc, where } from 'firebase/firestore';
import { AppShell } from '../components/AppShell.jsx';
import { SpeakSphereLoader } from '../components/loader/SpeakSphereLoader.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { db } from '../firebase/config.js';
import { isGuestUser } from '../lib/guestSession.js';

export function NotificationsPage() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setItems([]);
    async function load() {
      if (!user || !user.emailVerified || isGuestUser(user)) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const q = query(collection(db, 'notifications'), where('ownerId', '==', user.uid), limit(40));
        const snap = await getDocs(q);
        if (!active) return;
        setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } catch {
        if (active) setItems([]);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [user]);

  async function markRead(item) {
    if (item.read) return;
    setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
    if (user?.emailVerified && !isGuestUser(user)) {
      try {
        await updateDoc(doc(db, 'notifications', item.id), { read: true });
      } catch (err) {
        console.error('Could not mark notification read:', err);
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
