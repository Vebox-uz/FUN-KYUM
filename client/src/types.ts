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

export interface DeviceInfo {
  id: string;
  label: string;
  platform: string;
  browser: string;
  userAgent: string;
  ipAddress: string;
  approximateLocation: string;
  latitude: number | null;
  longitude: number | null;
  locationSource: string;
  firstSeenAt: string;
  lastSeenAt: string;
  lastLoginAt: string | null;
  revokedAt: string | null;
  current: boolean;
  mostRecent: boolean;
}

export interface DeviceList {
  items: DeviceInfo[];
  currentDeviceId: string | null;
  mostRecentDeviceId: string | null;
}

export interface AccountNotification {
  id: string;
  kind: 'new_device' | 'login' | 'password' | 'homework' | 'student';
  title: string;
  body: string;
  meta?: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
}

export interface Student {
  id: string;
  displayName: string;
  username?: string | null;
  avatarUrl?: string | null;
  grade: string;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
  assignmentCount?: number;
  completedCount?: number;
  eventCount?: number;
  lastActivityAt?: string | null;
}

export type StudentEventKind =
  | 'created'
  | 'updated'
  | 'login'
  | 'join'
  | 'answer'
  | 'homework_assigned'
  | 'homework_started'
  | 'homework_completed'
  | 'message'
  | 'achievement';

export interface StudentEvent {
  id: string;
  kind: StudentEventKind;
  summary: string;
  meta?: Record<string, unknown> | null;
  createdAt: string;
}

export type HomeworkStatus = 'not_started' | 'in_progress' | 'completed';

export interface HomeworkAssignment {
  id: string;
  quizId: string;
  quizTitle?: string;
  category?: string;
  title: string;
  instructions: string;
  dueAt: string | null;
  shuffle: boolean;
  questionCount: number | null;
  shareToken?: string;
  createdAt?: string;
  studentCount?: number;
  completedCount?: number;
  inProgressCount?: number;
  notStartedCount?: number;
}

export interface HomeworkStudentProgress {
  studentId: string;
  displayName: string;
  avatarUrl?: string | null;
  status: HomeworkStatus;
  correctCount: number;
  totalCount: number;
  score: number;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string | null;
}

export interface HomeworkDetail {
  assignment: HomeworkAssignment;
  students: HomeworkStudentProgress[];
}

export interface PublicAssignment {
  assignment: {
    id: string;
    title: string;
    instructions: string;
    dueAt: string | null;
    shuffle: boolean;
    questionCount: number | null;
  };
  teacherName?: string | null;
  quiz: {
    id: string;
    title: string;
    description: string;
    category: string;
    difficulty: Difficulty;
    questions: QuizQuestion[];
  };
  students: Array<{ id: string; displayName: string }>;
}
