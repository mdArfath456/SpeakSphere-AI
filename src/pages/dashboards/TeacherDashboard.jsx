import React, { useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { Download } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppShell } from '../../components/AppShell.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { db } from '../../firebase/config.js';
import { TEACHER_SAMPLE_CLASSES, TEACHER_SAMPLE_STUDENTS } from '../../data/curriculum.js';
import { analyzeStudentGap, triggerCsvDownload } from '../../lib/gapDetection.js';

const TABS = [
  { id: 'overview', label: 'Overview & Gaps' },
  { id: 'curriculum', label: 'Curriculum Builder' },
  { id: 'assignments', label: 'Assignments' },
  { id: 'arena', label: 'Group Arena' },
];

export function TeacherDashboard() {
  const { user, profile } = useAuth();
  const [activeTab, setActiveTab] = useState('overview');
  const [classes, setClasses] = useState([]);
  const [lessons, setLessons] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [groupActivities, setGroupActivities] = useState([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Curriculum Builder state
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonClass, setLessonClass] = useState('Class 8A');
  const [lessonSkill, setLessonSkill] = useState('speaking');
  const [lessonLevel, setLessonLevel] = useState('Intermediate');
  const [lessonObjectives, setLessonObjectives] = useState('');
  const [lessonReading, setLessonReading] = useState('');
  const [lessonPrompt, setLessonPrompt] = useState('');
  const [lessonRubric, setLessonRubric] = useState('');

  // Assignment form state
  const [asgTitle, setAsgTitle] = useState('');
  const [asgClassId, setAsgClassId] = useState('');
  const [asgSkill, setAsgSkill] = useState('writing');
  const [asgDueDate, setAsgDueDate] = useState('');

  // Group Arena form state
  const [arenaTitle, setArenaTitle] = useState('');
  const [arenaTopic, setArenaTopic] = useState('');

  useEffect(() => {
    let active = true;
    async function loadData() {
      if (!user || !user.emailVerified) return;
      setLoading(true);
      try {
        const isSuper = profile?.role === 'super_admin';
        const classQuery = isSuper
          ? query(collection(db, 'classes'), limit(25))
          : query(collection(db, 'classes'), where('teacherUid', '==', user.uid), limit(25));
        const asgQuery = isSuper
          ? query(collection(db, 'assignments'), limit(25))
          : query(collection(db, 'assignments'), where('teacherUid', '==', user.uid), limit(25));

        const [classSnap, lessonSnap, asgSnap, groupSnap] = await Promise.all([
          getDocs(classQuery).catch(() => null),
          getDocs(query(collection(db, 'lessons'), limit(30))).catch(() => null),
          getDocs(asgQuery).catch(() => null),
          getDocs(query(collection(db, 'groupActivities'), limit(20))).catch(() => null),
        ]);

        if (!active) return;
        if (classSnap) setClasses(classSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        if (lessonSnap) setLessons(lessonSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        if (asgSnap) setAssignments(asgSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        if (groupSnap) setGroupActivities(groupSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } finally {
        if (active) setLoading(false);
      }
    }
    loadData();
    return () => {
      active = false;
    };
  }, [user, profile?.role]);

  async function handleSaveLesson(e) {
    e.preventDefault();
    if (!lessonTitle.trim()) return;
    setError('');
    setNotice('');
    try {
      const payload = {
        title: lessonTitle.trim().slice(0, 160),
        className: lessonClass.trim().slice(0, 60),
        skill: lessonSkill,
        level: lessonLevel,
        objectives: lessonObjectives.trim().slice(0, 500),
        readingMaterial: lessonReading.trim().slice(0, 1500),
        prompt: lessonPrompt.trim().slice(0, 600),
        rubric: lessonRubric.trim().slice(0, 500),
        status: 'draft',
        teacherUid: user?.uid || 'local',
        createdAt: serverTimestamp(),
      };
      if (user?.emailVerified) {
        const ref = await addDoc(collection(db, 'lessons'), payload);
        setLessons((prev) => [{ id: ref.id, ...payload }, ...prev]);
        setNotice('Lesson saved to Firestore as a draft.');
      } else {
        setLessons((prev) => [{ id: `local-${Date.now()}`, ...payload }, ...prev]);
        setNotice('Saved locally (verify your email to sync lessons to Firestore).');
      }
      setLessonTitle('');
      setLessonObjectives('');
      setLessonReading('');
      setLessonPrompt('');
      setLessonRubric('');
    } catch (err) {
      setError(err.message || 'Could not save lesson.');
    }
  }

  async function handleCreateAssignment(e) {
    e.preventDefault();
    if (!asgTitle.trim()) return;
    setError('');
    setNotice('');
    try {
      const payload = {
        classId: (asgClassId || classes[0]?.id || 'general').slice(0, 128),
        teacherUid: user?.uid || 'local',
        title: asgTitle.trim().slice(0, 160),
        skill: asgSkill,
        dueDate: asgDueDate.slice(0, 40),
        createdAt: serverTimestamp(),
      };
      if (user?.emailVerified) {
        const ref = await addDoc(collection(db, 'assignments'), payload);
        setAssignments((prev) => [{ id: ref.id, ...payload }, ...prev]);
        setNotice('Assignment created and stored in Firestore.');
      }
      setAsgTitle('');
      setAsgDueDate('');
    } catch (err) {
      setError(err.message || 'Could not create assignment.');
    }
  }

  async function handleCreateGroupActivity(e) {
    e.preventDefault();
    if (!arenaTitle.trim() || !arenaTopic.trim()) return;
    setError('');
    setNotice('');
    try {
      const payload = {
        title: arenaTitle.trim().slice(0, 160),
        topic: arenaTopic.trim().slice(0, 300),
        teacherUid: user?.uid || 'local',
        status: 'open',
        createdAt: serverTimestamp(),
      };
      if (user?.emailVerified) {
        const ref = await addDoc(collection(db, 'groupActivities'), payload);
        setGroupActivities((prev) => [{ id: ref.id, ...payload }, ...prev]);
        setNotice('Moderated Group Arena topic created.');
      }
      setArenaTitle('');
      setArenaTopic('');
    } catch (err) {
      setError(err.message || 'Could not create group activity.');
    }
  }

  const gapRows = TEACHER_SAMPLE_STUDENTS.map((s) => {
    const scoreMap = { Beginner: 24, Elementary: 42, Intermediate: 62, 'Upper Intermediate': 78, Advanced: 90 };
    const analysis = analyzeStudentGap({
      listeningScore: scoreMap[s.listening] ?? 50,
      speakingScore: scoreMap[s.speaking] ?? 50,
      readingScore: scoreMap[s.reading] ?? 50,
      writingScore: scoreMap[s.writing] ?? 50,
      repeatedMistakes: s.gapFlag === 'On track' ? 0 : 3,
      scoreTrend: s.gapFlag === 'On track' ? 4 : -6,
    });
    return { ...s, analysis };
  });

  function handleExportCsv() {
    triggerCsvDownload(
      'speaksphere-class-lsrw-report.csv',
      ['Student', 'Class', 'Listening', 'Speaking', 'Reading', 'Writing', 'Support Status', 'Recommended Action'],
      gapRows.map((r) => [
        r.name,
        r.className,
        r.listening,
        r.speaking,
        r.reading,
        r.writing,
        r.analysis.status,
        r.analysis.recommendedAction,
      ])
    );
  }

  const chartData = classes.length > 0
    ? classes.map((c) => ({ name: c.name, avgScore: c.avgScore ?? 68 }))
    : TEACHER_SAMPLE_CLASSES;

  return (
    <AppShell title="Teacher / Faculty Dashboard">
      <div className="page-header">
        <div>
          <h1 className="page-title">Faculty workspace &amp; early gap detection</h1>
          <p className="page-subtitle">
            Manage assigned classes, build custom LSRW lessons, moderate Group Arena sessions, and export class reports.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportCsv}>
          <Download size={15} aria-hidden="true" />
          <span>Export CSV Report</span>
        </button>
      </div>

      <div className="segmented-tabs" role="tablist" aria-label="Teacher workspace sections">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`segmented-tab ${activeTab === tab.id ? 'is-active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {notice && <div className="alert alert-success">{notice}</div>}
      {error && <div className="alert alert-error">{error}</div>}
      {loading && <p className="meta-row">Loading assigned records from Firestore...</p>}

      {activeTab === 'overview' && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label">Assigned classes</span>
              <span className="kpi-value">{classes.length}</span>
              <span className="kpi-detail">{classes.length ? 'Live Firestore cohorts' : 'No classes assigned yet'}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Curriculum lessons</span>
              <span className="kpi-value">{lessons.length}</span>
              <span className="kpi-detail">Saved drafts &amp; published</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Assignments created</span>
              <span className="kpi-value">{assignments.length}</span>
              <span className="kpi-detail">Tracked in Firestore</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Group Arena rooms</span>
              <span className="kpi-value">{groupActivities.length}</span>
              <span className="kpi-detail">Teacher-supervised topics</span>
            </div>
          </div>

          <section className="surface-card">
            <div className="card-title-row">
              <h2 className="card-title">Class LSRW Snapshot</h2>
              <span className="meta-row">{classes.length ? 'Live cohorts' : 'Sample preview until classes are assigned'}</span>
            </div>
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="name" stroke="#64748B" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis domain={[0, 100]} stroke="#64748B" fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip />
                  <Bar dataKey="avgScore" fill="#635BFF" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="surface-card">
            <div className="card-title-row">
              <h2 className="card-title">Supportive Early Learning Gap Insights</h2>
              <span className="meta-row">Preview roster format</span>
            </div>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Class</th>
                    <th>Weakest Skill</th>
                    <th>Support Status</th>
                    <th>Suggested Action</th>
                  </tr>
                </thead>
                <tbody>
                  {gapRows.map((row) => (
                    <tr key={row.name}>
                      <td style={{ fontWeight: 600 }}>{row.name}</td>
                      <td>{row.className}</td>
                      <td>{row.analysis.weakestSkill} ({row.analysis.weakestLevel})</td>
                      <td className={row.analysis.status === 'Progressing well' ? 'status-text-ok' : 'status-text-warn'}>
                        {row.analysis.status}
                      </td>
                      <td style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                        {row.analysis.recommendedAction}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {activeTab === 'curriculum' && (
        <div className="dashboard-two-col">
          <form className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} onSubmit={handleSaveLesson}>
            <h2 className="card-title">Create custom lesson</h2>
            <div className="field-group">
              <label className="field-label" htmlFor="les-title">Lesson title</label>
              <input id="les-title" className="field-input" value={lessonTitle} onChange={(e) => setLessonTitle(e.target.value)} placeholder="e.g., Asking Polite Follow-Up Questions" />
            </div>
            <div className="dashboard-equal-col">
              <div className="field-group">
                <label className="field-label" htmlFor="les-class">Class / cohort</label>
                <input id="les-class" className="field-input" value={lessonClass} onChange={(e) => setLessonClass(e.target.value)} />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="les-skill">Skill</label>
                <select id="les-skill" className="field-select" value={lessonSkill} onChange={(e) => setLessonSkill(e.target.value)}>
                  <option value="listening">Listening</option>
                  <option value="speaking">Speaking</option>
                  <option value="reading">Reading</option>
                  <option value="writing">Writing</option>
                </select>
              </div>
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="les-level">Difficulty tier</label>
              <select id="les-level" className="field-select" value={lessonLevel} onChange={(e) => setLessonLevel(e.target.value)}>
                <option>Beginner</option>
                <option>Elementary</option>
                <option>Intermediate</option>
                <option>Upper Intermediate</option>
                <option>Advanced</option>
              </select>
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="les-obj">Learning objectives</label>
              <textarea id="les-obj" className="field-textarea" rows={2} value={lessonObjectives} onChange={(e) => setLessonObjectives(e.target.value)} placeholder="What should learners be able to do?" />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="les-read">Reading / audio script material</label>
              <textarea id="les-read" className="field-textarea" rows={3} value={lessonReading} onChange={(e) => setLessonReading(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="les-prompt">Speaking / writing prompt</label>
              <input id="les-prompt" className="field-input" value={lessonPrompt} onChange={(e) => setLessonPrompt(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="les-rubric">Assessment rubric</label>
              <input id="les-rubric" className="field-input" value={lessonRubric} onChange={(e) => setLessonRubric(e.target.value)} placeholder="e.g., Clarity 40%, Grammar 30%, Relevance 30%" />
            </div>
            <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>
              Save lesson to Firestore
            </button>
          </form>

          <section className="surface-card">
            <h2 className="card-title" style={{ marginBottom: 12 }}>Saved lessons ({lessons.length})</h2>
            {lessons.length === 0 ? (
              <div className="empty-state">No lessons created yet. Use the builder to publish your first lesson.</div>
            ) : (
              <div className="list-stack">
                {lessons.map((l) => (
                  <div className="list-row" key={l.id}>
                    <div>
                      <div className="list-row-title">{l.title}</div>
                      <div className="list-row-sub">
                        {l.className || 'All classes'} · {l.skill} · {l.level} · {l.status || 'draft'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'assignments' && (
        <div className="dashboard-two-col">
          <form className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} onSubmit={handleCreateAssignment}>
            <h2 className="card-title">Assign exercise to class</h2>
            <div className="field-group">
              <label className="field-label" htmlFor="asg-title">Assignment title</label>
              <input id="asg-title" className="field-input" value={asgTitle} onChange={(e) => setAsgTitle(e.target.value)} placeholder="e.g., Write a formal leave request email" />
            </div>
            <div className="dashboard-equal-col">
              <div className="field-group">
                <label className="field-label" htmlFor="asg-skill">Skill</label>
                <select id="asg-skill" className="field-select" value={asgSkill} onChange={(e) => setAsgSkill(e.target.value)}>
                  <option value="listening">Listening</option>
                  <option value="speaking">Speaking</option>
                  <option value="reading">Reading</option>
                  <option value="writing">Writing</option>
                </select>
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="asg-due">Due date</label>
                <input id="asg-due" className="field-input" type="date" value={asgDueDate} onChange={(e) => setAsgDueDate(e.target.value)} />
              </div>
            </div>
            {classes.length > 0 && (
              <div className="field-group">
                <label className="field-label" htmlFor="asg-class">Assigned class</label>
                <select id="asg-class" className="field-select" value={asgClassId} onChange={(e) => setAsgClassId(e.target.value)}>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            )}
            <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>
              Create assignment
            </button>
          </form>

          <section className="surface-card">
            <h2 className="card-title" style={{ marginBottom: 12 }}>Active assignments ({assignments.length})</h2>
            {assignments.length === 0 ? (
              <div className="empty-state">No assignments published yet.</div>
            ) : (
              <div className="list-stack">
                {assignments.map((a) => (
                  <div className="list-row" key={a.id}>
                    <div>
                      <div className="list-row-title">{a.title}</div>
                      <div className="list-row-sub">{a.skill} {a.dueDate ? `· Due ${a.dueDate}` : ''}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'arena' && (
        <div className="dashboard-two-col">
          <form className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} onSubmit={handleCreateGroupActivity}>
            <h2 className="card-title">Open moderated Group Arena room</h2>
            <p className="meta-row">All student group discussions require faculty supervision for child safety.</p>
            <div className="field-group">
              <label className="field-label" htmlFor="ga-title">Session title</label>
              <input id="ga-title" className="field-input" value={arenaTitle} onChange={(e) => setArenaTitle(e.target.value)} placeholder="e.g., Friday Debate: Reading vs Audio" />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="ga-topic">Discussion prompt</label>
              <textarea id="ga-topic" className="field-textarea" rows={3} value={arenaTopic} onChange={(e) => setArenaTopic(e.target.value)} placeholder="Enter a safe, age-appropriate topic..." />
            </div>
            <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>
              Publish room
            </button>
          </form>

          <section className="surface-card">
            <h2 className="card-title" style={{ marginBottom: 12 }}>Supervised rooms ({groupActivities.length})</h2>
            {groupActivities.length === 0 ? (
              <div className="empty-state">No Group Arena rooms opened yet.</div>
            ) : (
              <div className="list-stack">
                {groupActivities.map((g) => (
                  <div className="list-row" key={g.id}>
                    <div>
                      <div className="list-row-title">{g.title}</div>
                      <div className="list-row-sub">{g.topic} · {g.status}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
