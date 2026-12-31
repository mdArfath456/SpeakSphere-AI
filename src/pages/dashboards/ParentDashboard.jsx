import React, { useEffect, useState } from 'react';
import { addDoc, collection, getDocs, limit, query, serverTimestamp, where } from 'firebase/firestore';
import { Line, LineChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppShell } from '../../components/AppShell.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { db } from '../../firebase/config.js';
import { DEMO_PROGRESS_SERIES } from '../../data/curriculum.js';

export function ParentDashboard() {
  const { user, profile } = useAuth();
  const [links, setLinks] = useState([]);
  const [notes, setNotes] = useState([]);
  const [reply, setReply] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      if (!user || !user.emailVerified) {
        setLoading(false);
        return;
      }
      try {
        const isSuper = profile?.role === 'super_admin';
        const linkQ = isSuper
          ? query(collection(db, 'parentStudentLinks'), limit(20))
          : query(collection(db, 'parentStudentLinks'), where('parentUid', '==', user.uid), limit(10));
        const noteQ = query(collection(db, 'notifications'), where('ownerId', '==', user.uid), limit(20));

        const [linkSnap, noteSnap] = await Promise.all([
          getDocs(linkQ).catch(() => null),
          getDocs(noteQ).catch(() => null),
        ]);
        if (!active) return;
        if (linkSnap) setLinks(linkSnap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((l) => l.verified !== false));
        if (noteSnap) setNotes(noteSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [user, profile?.role]);

  async function handleSendNote(e) {
    e.preventDefault();
    if (!reply.trim() || !user) return;
    const text = reply.trim().slice(0, 500);
    setReply('');
    try {
      if (user.emailVerified) {
        const ref = await addDoc(collection(db, 'notifications'), {
          ownerId: user.uid,
          title: 'Parent note sent',
          body: text,
          read: true,
          createdAt: serverTimestamp(),
        });
        setNotes((prev) => [{ id: ref.id, title: 'Parent note sent', body: text }, ...prev]);
        setNotice('Note saved to your communication log.');
      }
    } catch (err) {
      console.error('Could not save note:', err);
    }
  }

  return (
    <AppShell title="Parent / Guardian Dashboard">
      <div className="page-header">
        <div>
          <h1 className="page-title">Verified child learning overview</h1>
          <p className="page-subtitle">
            Simple summaries showing what your child is improving, where gentle practice helps most, and teacher notes.
          </p>
        </div>
      </div>

      {notice && <div className="alert alert-success">{notice}</div>}

      {!loading && links.length === 0 ? (
        <div className="info-banner">
          <div>
            <strong>No verified student link found yet.</strong> For child privacy, parents only see students linked
            and verified by a school or college administrator. Ask your institution admin to verify your link.
          </div>
        </div>
      ) : (
        <div className="surface-card">
          <h2 className="card-title" style={{ marginBottom: 8 }}>Verified linked children ({links.length})</h2>
          <div className="list-stack">
            {links.map((l) => (
              <div className="list-row" key={l.id}>
                <div>
                  <div className="list-row-title">Student ID: {l.studentUid}</div>
                  <div className="list-row-sub">Verified by institution administration</div>
                </div>
                <span className="status-text-ok">Verified</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="dashboard-two-col">
        <section className="surface-card">
          <div className="card-title-row">
            <h2 className="card-title">How LSRW Progress Looks Weekly</h2>
            <span className="meta-row">Example chart guide</span>
          </div>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={DEMO_PROGRESS_SERIES}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e1f5" />
                <XAxis dataKey="week" stroke="#666287" fontSize={12} />
                <YAxis domain={[0, 100]} stroke="#666287" fontSize={12} />
                <Tooltip />
                <Line type="monotone" dataKey="listening" stroke="#312e81" strokeWidth={2} />
                <Line type="monotone" dataKey="speaking" stroke="#7c3aed" strokeWidth={2.5} />
                <Line type="monotone" dataKey="reading" stroke="#2563eb" strokeWidth={2} />
                <Line type="monotone" dataKey="writing" stroke="#0f766e" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h2 className="card-title">Updates &amp; parent–teacher notes</h2>
          {notes.length === 0 ? (
            <div className="empty-state">No notifications or teacher notes yet.</div>
          ) : (
            <div className="list-stack">
              {notes.map((n) => (
                <div className="list-row" key={n.id} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                  <strong style={{ color: 'var(--indigo-900)', fontSize: '0.9rem' }}>{n.title}</strong>
                  <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>{n.body}</p>
                </div>
              ))}
            </div>
          )}
          <form onSubmit={handleSendNote} style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              className="field-input"
              aria-label="Send a note to teacher"
              placeholder="Write a note or reminder..."
              value={reply}
              onChange={(e) => setReply(e.target.value)}
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={!reply.trim()}>
              Save note
            </button>
          </form>
        </section>
      </div>
    </AppShell>
  );
}
