const MAX_HISTORY_TURNS = 10;
const MAX_TURN_CHARS = 700;

/**
 * Normalizes and bounds Conversation Memory for an active AI Agent chat session.
 * Prevents unlimited context growth while retaining prior questions, student answers,
 * corrections already provided, and topics discussed.
 */
export function buildBoundedConversationMemory(history = [], latestUserMessage = '') {
  const safeList = Array.isArray(history) ? history.slice(-MAX_HISTORY_TURNS) : [];
  const normalized = [];

  for (const item of safeList) {
    if (!item || typeof item !== 'object') continue;
    const role = item.role === 'assistant' ? 'assistant' : 'user';
    const raw = typeof item.content === 'string'
      ? item.content
      : typeof item.text === 'string'
        ? item.text
        : typeof item.message === 'string'
          ? item.message
          : '';
    const content = raw.trim().slice(0, MAX_TURN_CHARS);
    if (!content) continue;
    normalized.push({ role, content });
  }

  const latest = String(latestUserMessage || '').trim().slice(0, 1800);
  if (latest) {
    normalized.push({ role: 'user', content: latest });
  }
  return normalized;
}

/**
 * Extracts prior assistant corrections/prompts so the AI Agent avoids repeating the exact same question.
 */
export function summarizePriorCorrections(history = []) {
  const items = Array.isArray(history) ? history : [];
  const seen = [];
  for (const entry of items.slice(-10)) {
    if (entry?.role !== 'assistant') continue;
    const correction = typeof entry.correctedSentence === 'string'
      ? entry.correctedSentence
      : typeof entry.correction === 'string'
        ? entry.correction
        : '';
    if (correction && correction.toLowerCase() !== 'none') {
      seen.push(correction.trim().slice(0, 140));
    }
  }
  return seen.slice(-5);
}

/**
 * Produces a concise memory block combining conversation continuity and authorized learning memory.
 */
export function formatMemoryInstruction({ priorCorrections = [], recentMistakes = [] }) {
  const parts = [];
  if (priorCorrections.length > 0) {
    parts.push(`Corrections already shared in this chat (do not repeat verbatim): ${priorCorrections.join(' | ')}`);
  }
  if (recentMistakes.length > 0) {
    parts.push(`Known repeated mistakes from Learning Memory: ${recentMistakes.slice(0, 4).join(' | ')}`);
  }
  return parts.join('\n');
}
