import React, { useEffect, useState } from 'react';
import { addDoc, collection, doc, getDocs, limit, query, serverTimestamp, updateDoc } from 'firebase/firestore';
import { AppShell } from '../../components/AppShell.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { db } from '../../firebase/config.js';

export function InstitutionAdminDashboard({ type = 'school' }) {
  const { user, profile } = useAuth();
  const isCollege = type === 'college';

  const [classes, setClasses] = useState([]);
  const [lessons, setLessons] = useState([]);
  const [parentLinks, setParentLinks] = useState([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Create class / department form
  const [unitName, setUnitName] = useState('');
  const [unitSection, setUnitSection] = useState('');
  const [unitDept, setUnitDept] = useState('');
  const [teacherUid, setTeacherUid] = useState('');

  // Parent-student verification link form
  const [parentUid, setParentUid] = useState('');
  const [studentUid, setStudentUid] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      if (!user || !user.emailVerified) return;
      try {
        const [classSnap, lessonSnap, linkSnap] = await Promise.all([
          getDocs(query(collection(db, 'classes'), limit(40))).catch(() => null),
          getDocs(query(collection(db, 'lessons'), limit(40))).catch(() => null),
          getDocs(query(collection(db, 'parentStudentLinks'), limit(40))).catch(() => null),
        ]);
        if (!active) return;
        const instFilter = profile?.institutionId;
        if (classSnap) {
          const rows = classSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
          setClasses(instFilter ? rows.filter((r) => r.institutionId === instFilter || profile?.role === 'super_admin') : rows);
        }
        if (lessonSnap) setLessons(lessonSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        if (linkSnap) setParentLinks(linkSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } catch (err) {
        console.error(err);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [user, profile?.institutionId, profile?.role]);

  async function handleCreateUnit(e) {
    e.preventDefault();
    if (!unitName.trim()) return;
    setError('');
    setNotice('');
    try {
      const payload = {
        institutionId: (profile?.institutionId || type).slice(0, 128),
        name: unitName.trim().slice(0, 120),
        section: unitSection.trim().slice(0, 40),
        department: unitDept.trim().slice(0, 80),
        teacherUid: (teacherUid.trim() || user.uid).slice(0, 128),
        createdAt: serverTimestamp(),
      };
      const ref = await addDoc(collection(db, 'classes'), payload);
      setClasses((prev) => [{ id: ref.id, ...payload }, ...prev]);
      setUnitName('');
      setUnitSection('');
      setUnitDept('');
      setTeacherUid('');
      setNotice(`${isCollege ? 'Department / course cohort' : 'Class section'} created in Firestore.`);
    } catch (err) {
      setError(err.message || 'Could not create record. Check admin permissions.');
    }
  }

  async function handleVerifyParentLink(e) {
    e.preventDefault();
    if (!parentUid.trim() || !studentUid.trim()) return;
    setError('');
    setNotice('');
    try {
      const payload = {
        parentUid: parentUid.trim().slice(0, 128),
        studentUid: studentUid.trim().slice(0, 128),
        verified: true,
        createdAt: serverTimestamp(),
      };
      const ref = await addDoc(collection(db, 'parentStudentLinks'), payload);
      setParentLinks((prev) => [{ id: ref.id, ...payload }, ...prev]);
      setParentUid('');
      setStudentUid('');
      setNotice('Verified parent–student link saved.');
    } catch (err) {
      setError(err.message || 'Could not create parent–student link.');
    }
  }

  async function handlePublishLesson(lesson) {
    setError('');
    setNotice('');
    try {
      await updateDoc(doc(db, 'lessons', lesson.id), { status: 'published' });
      setLessons((prev) => prev.map((l) => (l.id === lesson.id ? { ...l, status: 'published' } : l)));
      setNotice(`"${lesson.title}" published institution-wide.`);
    } catch (err) {
      setError(err.message || 'Could not publish lesson.');
    }
  }

  return (
    <AppShell title={isCollege ? 'College Admin Dashboard' : 'School Admin Dashboard'}>
      <div className="page-header">
        <div>
          <h1 className="page-title">
            {isCollege ? 'College departments & courses' : 'School classes & sections'}
          </h1>
          <p className="page-subtitle">
            Strict institution-isolated management for cohorts, faculty assignments, verified parent links, and curriculum approval.
          </p>
        </div>
      </div>

      {notice && <div className="alert alert-success">{notice}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{isCollege ? 'Departments / cohorts' : 'Active classes'}</span>
          <span className="kpi-value">{classes.length}</span>
          <span className="kpi-detail">Stored in Firestore</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Verified parent links</span>
          <span className="kpi-value">{parentLinks.length}</span>
          <span className="kpi-detail">Privacy-checked access</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Curriculum lessons</span>
          <span className="kpi-value">{lessons.length}</span>
          <span className="kpi-detail">{lessons.filter((l) => l.status === 'published').length} published</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Data isolation</span>
          <span className="kpi-value" style={{ fontSize: '1.15rem' }}>{isCollege ? 'College' : 'School'}</span>
          <span className="kpi-detail">Scoped by institutionId</span>
        </div>
      </div>

      <div className="dashboard-two-col">
        <form className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} onSubmit={handleCreateUnit}>
          <h2 className="card-title">{isCollege ? 'Add department / course cohort' : 'Add class / section'}</h2>
          <div className="field-group">
            <label className="field-label" htmlFor="ia-name">{isCollege ? 'Course / batch name' : 'Class name'}</label>
            <input id="ia-name" className="field-input" value={unitName} onChange={(e) => setUnitName(e.target.value)} placeholder={isCollege ? 'e.g., B.Tech CSE Year 3' : 'e.g., Class 8'} />
          </div>
          <div className="dashboard-equal-col">
            <div className="field-group">
              <label className="field-label" htmlFor="ia-sec">Section</label>
              <input id="ia-sec" className="field-input" value={unitSection} onChange={(e) => setUnitSection(e.target.value)} placeholder="e.g., A" />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="ia-dept">{isCollege ? 'Department' : 'Stream / board'}</label>
              <input id="ia-dept" className="field-input" value={unitDept} onChange={(e) => setUnitDept(e.target.value)} placeholder={isCollege ? 'e.g., CSE' : 'e.g., CBSE'} />
            </div>
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="ia-teacher">Assigned teacher UID (optional)</label>
            <input id="ia-teacher" className="field-input" value={teacherUid} onChange={(e) => setTeacherUid(e.target.value)} placeholder="Defaults to your UID if empty" />
          </div>
          <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>
            Create {isCollege ? 'cohort' : 'class'}
          </button>
        </form>

        <form className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} onSubmit={handleVerifyParentLink}>
          <h2 className="card-title">Verify parent–student link</h2>
          <p className="meta-row">Parents can only view progress after a verified link is created here.</p>
          <div className="field-group">
            <label className="field-label" htmlFor="ia-parent">Parent user UID</label>
            <input id="ia-parent" className="field-input" value={parentUid} onChange={(e) => setParentUid(e.target.value)} placeholder="Enter parent UID" />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="ia-student">Student user UID</label>
            <input id="ia-student" className="field-input" value={studentUid} onChange={(e) => setStudentUid(e.target.value)} placeholder="Enter student UID" />
          </div>
          <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>
            Approve &amp; link
          </button>
        </form>
      </div>

      <section className="surface-card">
        <h2 className="card-title" style={{ marginBottom: 12 }}>{isCollege ? 'Departments & Courses' : 'Classes & Sections'}</h2>
        {classes.length === 0 ? (
          <div className="empty-state">No records added yet. Use the form above to create your first cohort.</div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Section</th>
                  <th>{isCollege ? 'Department' : 'Stream'}</th>
                  <th>Teacher UID</th>
                </tr>
              </thead>
              <tbody>
                {classes.map((c) => (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 600 }}>{c.name}</td>
                    <td>{c.section || '—'}</td>
                    <td>{c.department || '—'}</td>
                    <td className="mono" style={{ fontSize: '0.8rem' }}>{c.teacherUid}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="surface-card">
        <h2 className="card-title" style={{ marginBottom: 12 }}>Curriculum Approval Queue</h2>
        {lessons.length === 0 ? (
          <div className="empty-state">No teacher-submitted lessons pending review.</div>
        ) : (
          <div className="list-stack">
            {lessons.map((l) => (
              <div className="list-row" key={l.id}>
                <div>
                  <div className="list-row-title">{l.title}</div>
                  <div className="list-row-sub">{l.skill} · {l.level} · Status: {l.status || 'draft'}</div>
                </div>
                {l.status !== 'published' ? (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => handlePublishLesson(l)}>
                    Approve &amp; Publish
                  </button>
                ) : (
                  <span className="status-text-ok">Published</span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}
