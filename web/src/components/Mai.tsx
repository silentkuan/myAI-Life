import React from 'react';

export type MaiPose = 'wave' | 'happy' | 'plug' | 'key' | 'sleep';

/** 小麦 Mai, the myAI-Life mascot. Pictures live in public/mai and are drawn from one source. */
const Mai: React.FC<{ pose?: MaiPose; size?: number; className?: string }> = ({ pose = 'wave', size = 120, className = '' }) => (
  <img src={`${import.meta.env.BASE_URL}mai/${pose}.svg`} alt="" width={size} height={Math.round(size * 1.1)} className={`select-none ${className}`} draggable={false} />
);

/** Wordmark: my + AI + -Life */
export const Wordmark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`font-extrabold tracking-tight whitespace-nowrap text-gray-900 ${className}`}>my<span className="accent-text">AI</span>-Life</span>
);

export default Mai;
