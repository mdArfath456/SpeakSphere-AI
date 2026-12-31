/**
 * Supportive Early Learning Gap Detection & CSV Export helpers.
 * Pure JS module decoupled from React and Firestore for unit testing.
 */
import { clampScore, scoreToLevel } from './lsrwEngine.js';

export function analyzeStudentGap(student) {
  const skills = [
    { key: 'listening', label: 'Listening', score: clampScore(student?.listeningScore ?? 0) },
    { key: 'speaking', label: 'Speaking', score: clampScore(student?.speakingScore ?? 0) },
    { key: 'reading', label: 'Reading', score: clampScore(student?.readingScore ?? 0) },
    { key: 'writing', label: 'Writing', score: clampScore(student?.writingScore ?? 0) },
  ];

  const sorted = [...skills].sort((a, b) => a.score - b.score);
  const average = Math.round(skills.reduce((s, item) => s + item.score, 0) / skills.length);
  const weakest = sorted[0];
  const repeatedMistakes = Number(student?.repeatedMistakes || 0);
  const declining = Boolean(student?.scoreTrend && Number(student.scoreTrend) < -5);

  const signals = [];
  if (weakest.score < 45) signals.push(`${weakest.label} needs guided foundational practice`);
  if (declining) signals.push('Recent scores have dipped compared with prior check-in');
  if (repeatedMistakes >= 3) signals.push(`${repeatedMistakes} repeated grammar/usage patterns logged`);
  if (average - weakest.score >= 20) signals.push(`Noticeable gap between ${weakest.label} and stronger skills`);

  const status = signals.length >= 2 ? 'Needs extra support' : signals.length === 1 ? 'Check-in recommended' : 'Progressing well';

  const suggestionMap = {
    listening: 'Assign short audio stories with transcript reveal and 3-question check-ins.',
    speaking: 'Recommend one low-pressure roleplay scenario plus two pronunciation drills this week.',
    reading: 'Offer shorter high-interest passages with inline vocabulary support.',
    writing: 'Pair guided sentence frames with one AI Writing Assistant review before grading.',
  };

  return {
    averageScore: average,
    weakestSkill: weakest.label,
    weakestLevel: scoreToLevel(weakest.score),
    status,
    signals,
    recommendedAction: suggestionMap[weakest.key] || 'Continue balanced daily LSRW practice.',
  };
}

export function buildCsvReport(headers, rows) {
  const escapeCell = (val) => {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ].join('\n');
}

export function triggerCsvDownload(filename, headers, rows) {
  const csv = buildCsvReport(headers, rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
