/**
 * Pure achievement badge evaluation derived strictly from real learner data.
 * Never fabricates earned badges, streaks, or scores for empty profiles.
 */

export function evaluatePassportBadges({ metrics, skillProfile, activities = [] } = {}) {
  const safeActivities = Array.isArray(activities) ? activities : [];
  const lessonsLogged = Math.max(0, Number(metrics?.lessonsLogged ?? safeActivities.length) || 0);
  const streakDays = Math.max(0, Number(metrics?.streakDays) || 0);
  const overallProgress = Math.max(0, Number(metrics?.overallProgress) || 0);

  const lScore = Math.max(0, Number(skillProfile?.listeningScore) || 0);
  const sScore = Math.max(0, Number(skillProfile?.speakingScore) || 0);
  const rScore = Math.max(0, Number(skillProfile?.readingScore) || 0);
  const wScore = Math.max(0, Number(skillProfile?.writingScore) || 0);
  const hasPlacement = lScore > 0 || sScore > 0 || rScore > 0 || wScore > 0;

  const practicedSkills = new Set();
  if (lScore > 0) practicedSkills.add('listening');
  if (sScore > 0) practicedSkills.add('speaking');
  if (rScore > 0) practicedSkills.add('reading');
  if (wScore > 0) practicedSkills.add('writing');

  let bestSessionScore = 0;
  for (const act of safeActivities) {
    const skill = String(act?.skill || act?.module || '').trim().toLowerCase();
    if (['listening', 'speaking', 'reading', 'writing'].includes(skill)) {
      practicedSkills.add(skill);
    }
    const rawScore = Number(act?.score);
    if (Number.isFinite(rawScore) && rawScore > bestSessionScore) {
      bestSessionScore = rawScore;
    }
  }

  const allSkillsCount = practicedSkills.size;

  return [
    {
      id: 'first-step',
      title: 'First Step',
      description: 'Complete your first logged practice session.',
      earned: lessonsLogged >= 1,
      progress: lessonsLogged >= 1 ? 'Earned' : '0 / 1 session',
    },
    {
      id: 'placement-complete',
      title: 'Placement Complete',
      description: 'Finish the 4-skill placement check to map your baseline.',
      earned: hasPlacement,
      progress: hasPlacement ? 'Earned' : 'Not taken yet',
    },
    {
      id: 'three-day-streak',
      title: '3-Day Streak',
      description: 'Practice English on 3 consecutive days.',
      earned: streakDays >= 3,
      progress: streakDays >= 3 ? 'Earned' : `${streakDays} / 3 days`,
    },
    {
      id: 'seven-day-streak',
      title: '7-Day Streak',
      description: 'Stay consistent for a full week of daily practice.',
      earned: streakDays >= 7,
      progress: streakDays >= 7 ? 'Earned' : `${streakDays} / 7 days`,
    },
    {
      id: 'four-skill-explorer',
      title: '4-Skill Explorer',
      description: 'Record progress across Listening, Speaking, Reading, and Writing.',
      earned: allSkillsCount >= 4,
      progress: allSkillsCount >= 4 ? 'Earned' : `${allSkillsCount} / 4 skills`,
    },
    {
      id: 'consistent-learner',
      title: 'Consistent Learner',
      description: 'Complete at least 5 practice sessions or daily missions.',
      earned: lessonsLogged >= 5,
      progress: lessonsLogged >= 5 ? 'Earned' : `${lessonsLogged} / 5 sessions`,
    },
    {
      id: 'high-scorer',
      title: 'High Scorer',
      description: 'Score 80% or higher on any completed practice session.',
      earned: bestSessionScore >= 80,
      progress: bestSessionScore >= 80 ? 'Earned' : bestSessionScore > 0 ? `Best: ${Math.round(bestSessionScore)}%` : 'Target: 80%',
    },
    {
      id: 'fluency-climber',
      title: 'Fluency Climber',
      description: 'Reach an overall LSRW average of 60% or higher.',
      earned: overallProgress >= 60,
      progress: overallProgress >= 60 ? 'Earned' : `${overallProgress}% / 60%`,
    },
  ];
}
