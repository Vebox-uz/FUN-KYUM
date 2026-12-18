export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert';
export type Visibility = 'private' | 'unlisted' | 'public';
export type QuestionType = 'multiple_choice' | 'multi_select' | 'true_false' | 'type_answer' | 'number_guess' | 'image';
export type AnswerValue = string | string[] | number;
export type ImageUploadKind = 'avatar' | 'cover' | 'question';

export interface UploadedImage {
  url: string;
  mediumUrl?: string;
  thumbUrl?: string;
  width: number;
  height: number;
  bytes: number;
  mimeType: string;
}

export interface QuestionOption {
  id: string;
  text: string;
  shape?: 'circle' | 'diamond' | 'triangle' | 'square';
}

export interface QuizQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  options?: QuestionOption[];
  answer?: AnswerValue;
  acceptedAnswers?: string[];
  tolerance?: number;
  timerSeconds: number;
  points: 'standard' | 'double' | 'none';
  explanation?: string;
  imageUrl?: string;
  imageThumbUrl?: string;
}

export interface QuizOwner {
  id: string;
  name: string;
  verified?: boolean;
  avatarUrl?: string;
  demo?: boolean;
}

export interface Quiz {
  id: string;
  title: string;
  description: string;
  category: string;
  difficulty: Difficulty;
  visibility: Visibility;
  questions: QuizQuestion[];
  questionCount?: number;
  likeCount: number;
  playCount: number;
  liked?: boolean;
  owner: QuizOwner;
  updatedAt: string;
  background?: string;
  language?: string;
  coverImageUrl?: string;
  coverThumbUrl?: string;
}

export interface User {
  id: string;
  displayName: string;
  email: string;
  avatarUrl?: string;
}

export interface PlayerSummary {
  id: string;
  nickname: string;
  avatar?: string | null;
  connected: boolean;
  score: number;
  answered: boolean;
  rank: number;
}

export interface PublicRoom {
  pin: string;
  quizTitle: string;
  playerCount: number;
  locked: boolean;
  state: string;
  coverImageUrl?: string;
  coverThumbUrl?: string;
}

export interface ApiList<T> {
  items: T[];
  nextCursor: string | null;
}

export interface QuizDraft {
  title: string;
  description: string;
  category: string;
  difficulty: Difficulty;
  visibility: Visibility;
  background?: string;
  language?: string;
  coverImageUrl?: string;
  coverThumbUrl?: string;
  questions: QuizQuestion[];
}
