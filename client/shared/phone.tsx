// Reusable phone screens so each game's Player.tsx stays short.

import { useEffect, useState, type ReactNode } from 'react';
import { haptic } from './sound.ts';
import { AnswerTimer, Chicken, useBeforeDeadline } from './ui.tsx';

/** Buzz the phone whenever `key` changes to something that needs the player's input. */
export function useInputBuzz(key: string, needsInput: boolean) {
  useEffect(() => {
    if (needsInput) haptic(60);
  }, [key, needsInput]);
}

export function WaitScreen({ color, title, subtitle, children }: { color: string; title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="center">
      <Chicken color={color} size={130} className="bob" />
      <h2>{title}</h2>
      {subtitle && <p className="muted">{subtitle}</p>}
      {children}
    </div>
  );
}

export function EndScreen({ color, rank, score, players, unit = 'points' }: { color: string; rank: number; score: number; players: number; unit?: string }) {
  return (
    <div className="center">
      <Chicken color={color} size={140} hat={rank === 1} className="bob" />
      <h1 className="rank">#{rank}</h1>
      <p>
        of {players} · {score.toLocaleString()} {unit}
      </p>
      <p className="muted">{rank === 1 ? 'TOP CHICKEN! 🏆' : rank === players ? 'Better luck next time, nugget.' : 'Not bad at all!'}</p>
    </div>
  );
}

/**
 * Text answer with a countdown bar. Anything typed is sent automatically just before
 * time runs out. Remount it (React `key`) for each new prompt.
 * `rejections` should increase each time the server bounces an answer, so the player can retry.
 */
export function TextPrompt({
  deadline,
  children,
  label,
  placeholder = 'Type something...',
  maxLength = 80,
  error,
  rejections = 0,
  submitLabel = 'Send it',
  multiline = false,
  onSubmit,
}: {
  deadline: number | null;
  children?: ReactNode;
  label?: string;
  placeholder?: string;
  maxLength?: number;
  error?: string | null;
  rejections?: number;
  submitLabel?: string;
  multiline?: boolean;
  onSubmit: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (rejections) setSent(false);
  }, [rejections]);
  const send = () => {
    if (!text.trim() || sent) return;
    setSent(true);
    onSubmit(text);
  };
  useBeforeDeadline(deadline, send);
  return (
    <form
      className="co-answer"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <AnswerTimer deadline={deadline} />
      {children}
      <label className="field">
        {label && <span>{label}</span>}
        {multiline ? (
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), send())}
            maxLength={maxLength}
            rows={3}
            placeholder={placeholder}
            autoFocus
            enterKeyHint="send"
          />
        ) : (
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={maxLength}
            placeholder={placeholder}
            autoComplete="off"
            autoFocus
            enterKeyHint="send"
          />
        )}
      </label>
      {error && <p className="error">{error}</p>}
      <div className="answer-row">
        <span className="muted small">
          {text.length}/{maxLength}
        </span>
        <button className="btn" disabled={!text.trim() || sent}>
          {sent ? 'Sending...' : submitLabel}
        </button>
      </div>
    </form>
  );
}

export interface Choice {
  id: string;
  label: string;
  /** Show a chicken in this color (for picking players). */
  color?: string;
}

/** Big tappable options. The chosen one is highlighted; players can change their mind. */
export function ChoiceList({
  deadline,
  children,
  hint,
  options,
  choice,
  onChoose,
  doneNote = 'Locked in. You can still change your mind.',
}: {
  deadline: number | null;
  children?: ReactNode;
  hint?: string;
  options: Choice[];
  choice: string | null;
  onChoose: (id: string) => void;
  doneNote?: string;
}) {
  return (
    <div className="co-vote">
      <AnswerTimer deadline={deadline} />
      {children}
      {hint && <p className="muted">{hint}</p>}
      <div className={options.some((o) => o.color) ? 'choice-grid' : 'choice-list'}>
        {options.map((o) => (
          <button
            key={o.id}
            className={`btn vote-btn ${choice === o.id ? 'chosen' : ''}`}
            onClick={() => {
              haptic(25);
              onChoose(o.id);
            }}
          >
            {o.color && <Chicken color={o.color} size={34} />}
            {o.label}
          </button>
        ))}
      </div>
      {choice && <p className="muted">{doneNote}</p>}
    </div>
  );
}
