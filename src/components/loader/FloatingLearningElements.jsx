import React from 'react';
import { GraduationCap, MessageSquare, Sparkles, Star } from 'lucide-react';

const FLOATING_LETTERS = [
  { id: 'let-a', char: 'A', className: 'ss-float-letter-a' },
  { id: 'let-b', char: 'B', className: 'ss-float-letter-b' },
  { id: 'let-c', char: 'C', className: 'ss-float-letter-c' },
];

const VOCAB_CARDS = [
  { id: 'w-discover', word: 'Discover', className: 'ss-vocab-discover' },
  { id: 'w-improve', word: 'Improve', className: 'ss-vocab-improve' },
  { id: 'w-learn', word: 'Learn', className: 'ss-vocab-learn' },
  { id: 'w-speak', word: 'Speak', className: 'ss-vocab-speak' },
  { id: 'w-explore', word: 'Explore', className: 'ss-vocab-explore' },
];

const WORD_FORMATION_LETTERS = ['L', 'E', 'A', 'R', 'N'];

export function FloatingLearningElements({ staticMode = false }) {
  return (
    <div
      className={`ss-floating-layer${staticMode ? ' is-static' : ''}`}
      aria-hidden="true"
    >
      {/* Rising alphabet letters A, B, C from the open book */}
      {FLOATING_LETTERS.map((item) => (
        <span key={item.id} className={`ss-float-letter ${item.className}`}>
          {item.char}
        </span>
      ))}

      {/* Clean floating vocabulary word cards positioned carefully outside the book */}
      {VOCAB_CARDS.map((item) => (
        <span key={item.id} className={`ss-vocab-card ${item.className}`}>
          {item.word}
        </span>
      ))}

      {/* Subtle secondary learning accents */}
      <span className="ss-float-icon ss-float-grad">
        <GraduationCap size={16} strokeWidth={1.9} />
      </span>
      <span className="ss-float-icon ss-float-bubble-left">
        <MessageSquare size={14} strokeWidth={2} />
      </span>
      <span className="ss-float-icon ss-float-bubble-right">
        <MessageSquare size={13} strokeWidth={2} />
      </span>
      <span className="ss-float-icon ss-float-star">
        <Star size={13} strokeWidth={2} />
      </span>
      <span className="ss-float-icon ss-float-sparkle">
        <Sparkles size={15} strokeWidth={2} />
      </span>

      {/* Subtle animated word formation: L -> E -> A -> R -> N */}
      <div className="ss-word-formation">
        {WORD_FORMATION_LETTERS.map((letter, index) => (
          <span
            key={`${letter}-${index}`}
            className="ss-formation-char"
            style={{ '--ss-char-idx': index }}
          >
            {letter}
          </span>
        ))}
      </div>
    </div>
  );
}
