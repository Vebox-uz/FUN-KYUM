import { useEffect, useState } from 'react';
import type { Quiz } from '../types';
import { isDemoQuiz } from '../data/demoArtwork';

const STORAGE_KEY = 'quizblast:demo-engagement:v1';
const CHANGE_EVENT = 'quizblast:demo-engagement-change';

type DemoEngagement = {
  liked: string[];
  plays: Record<string, number>;
};

const emptyEngagement = (): DemoEngagement => ({ liked: [], plays: {} });
let memoryFallback: DemoEngagement | null = null;

function readEngagement(): DemoEngagement {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyEngagement();
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return emptyEngagement();
    const candidate = value as { liked?: unknown; plays?: unknown };
    const liked = Array.isArray(candidate.liked)
      ? [...new Set(candidate.liked.filter((id): id is string => typeof id === 'string' && isDemoQuiz(id)))]
      : [];
    const plays: Record<string, number> = {};
    if (candidate.plays && typeof candidate.plays === 'object' && !Array.isArray(candidate.plays)) {
      for (const [id, count] of Object.entries(candidate.plays)) {
        if (isDemoQuiz(id) && Number.isSafeInteger(count) && Number(count) >= 0) plays[id] = Number(count);
      }
    }
    return { liked, plays };
  } catch {
    return memoryFallback ? { liked: [...memoryFallback.liked], plays: { ...memoryFallback.plays } } : emptyEngagement();
  }
}

function writeEngagement(value: DemoEngagement) {
  memoryFallback = { liked: [...value.liked], plays: { ...value.plays } };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    memoryFallback = null;
  } catch {
    // Keep demo activity available for the current tab when browser storage is blocked.
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function applyDemoEngagement(quiz: Quiz): Quiz {
  if (!isDemoQuiz(quiz.id)) return quiz;
  const engagement = readEngagement();
  const liked = engagement.liked.includes(quiz.id);
  return {
    ...quiz,
    liked,
    likeCount: liked ? 1 : 0,
    playCount: engagement.plays[quiz.id] ?? 0
  };
}

export function setDemoQuizLiked(quizId: string, liked: boolean): number | null {
  if (!isDemoQuiz(quizId)) return null;
  const engagement = readEngagement();
  const alreadyLiked = engagement.liked.includes(quizId);
  if (liked && !alreadyLiked) engagement.liked.push(quizId);
  if (!liked && alreadyLiked) engagement.liked = engagement.liked.filter((id) => id !== quizId);
  writeEngagement(engagement);
  return liked ? 1 : 0;
}

export function recordDemoQuizPlay(quizId: string): number | null {
  if (!isDemoQuiz(quizId)) return null;
  const engagement = readEngagement();
  engagement.plays[quizId] = (engagement.plays[quizId] ?? 0) + 1;
  writeEngagement(engagement);
  return engagement.plays[quizId];
}

export function useDemoEngagement(quiz: Quiz | undefined): Quiz | undefined {
  const [engagedQuiz, setEngagedQuiz] = useState<Quiz | undefined>(() => quiz ? applyDemoEngagement(quiz) : undefined);

  useEffect(() => {
    const sync = () => setEngagedQuiz(quiz ? applyDemoEngagement(quiz) : undefined);
    sync();
    if (!quiz || !isDemoQuiz(quiz.id)) return;
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [quiz]);

  return engagedQuiz;
}
