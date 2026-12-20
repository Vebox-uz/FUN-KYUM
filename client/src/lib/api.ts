import type {
  AccountNotification, ApiList, DeviceList, HomeworkAssignment, HomeworkDetail, HomeworkStatus,
  PublicAssignment, Quiz, QuizDraft, Student, StudentEvent, User
} from '../types';
import { deviceHeaders } from './device';
import { serverErrorMessage } from '../i18n/serverErrors';
import { translate } from '../i18n/useI18n';
import { usePreferences } from '../state/preferences';

/** Server error codes carry canonical English text; translate it via i18n. */
function localizeServerMessage(code: string | undefined, message: string | undefined): string {
  const english = serverErrorMessage(code, message);
  if (!english) return 'The request could not be completed.';
  try {
    return translate(usePreferences.getState().locale, english);
  } catch {
    return english;
  }
}

const API_ORIGIN = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
export const API_BASE = `${API_ORIGIN}/api/v1`;
let accessToken: string | null = null;
export const setAccessToken = (token: string | null) => { accessToken = token; };

export class ApiError extends Error {
  code: string;
  status: number;
  fields?: Record<string, string>;
  constructor(code: string, message: string, status: number, fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.fields = fields;
  }
}

type RequestOptions = Omit<RequestInit, 'body'> & { body?: unknown; retry?: boolean };
type RefreshPayload = { user: User; accessToken: string };

let refreshInFlight: Promise<RefreshPayload | null> | null = null;

async function runSingleRefresh(): Promise<RefreshPayload | null> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', ...deviceHeaders() },
          body: '{}'
        });
        if (!res.ok) return null;
        const payload = await res.json() as Partial<RefreshPayload>;
        if (!payload?.accessToken || !payload.user) return null;
        setAccessToken(payload.accessToken);
        return payload as RefreshPayload;
      } catch {
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { retry = true, ...requestOptions } = options;
  const headers = new Headers(requestOptions.headers);
  if (requestOptions.body !== undefined && !(requestOptions.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  for (const [name, value] of Object.entries(deviceHeaders())) {
    if (!headers.has(name)) headers.set(name, value);
  }
  const body = requestOptions.body === undefined ? undefined : requestOptions.body instanceof FormData ? requestOptions.body : JSON.stringify(requestOptions.body);
  const init: RequestInit = { ...requestOptions, headers, credentials: 'include', body };
  let response = await fetch(`${API_BASE}${path}`, init);
  if (response.status === 401 && retry && !path.startsWith('/auth/')) {
    const session = await runSingleRefresh();
    if (session?.accessToken) {
      headers.set('Authorization', `Bearer ${session.accessToken}`);
      response = await fetch(`${API_BASE}${path}`, { ...init, headers });
    }
  }
  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const payload = data as { error?: { code?: string; message?: string; fields?: Record<string, string> } } | null;
    throw new ApiError(payload?.error?.code ?? 'request_failed', localizeServerMessage(payload?.error?.code, payload?.error?.message), response.status, payload?.error?.fields);
  }
  return data as T;
}

export const api = {
  health: () => request<{ status: string }>('/health', { cache: 'no-store' }),
  categories: () => request<{ items: string[] }>('/categories'),
  quizzes: (params = '') => request<ApiList<Quiz>>(`/quizzes${params}`),
  quiz: (id: string) => request<Quiz>(`/quizzes/${encodeURIComponent(id)}`),
  createQuiz: (draft: QuizDraft) => request<Quiz>('/quizzes', { method: 'POST', body: draft }),
  updateQuiz: (id: string, draft: QuizDraft) => request<Quiz>(`/quizzes/${encodeURIComponent(id)}`, { method: 'PUT', body: draft }),
  deleteQuiz: (id: string) => request<void>(`/quizzes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  duplicateQuiz: (id: string) => request<Quiz>(`/quizzes/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),
  likeQuiz: (id: string, liked: boolean) => request<{ liked: boolean; likeCount: number }>(`/quizzes/${encodeURIComponent(id)}/like`, { method: liked ? 'PUT' : 'DELETE' }),
  recordPlay: (id: string) => request<{ playCount: number }>(`/quizzes/${encodeURIComponent(id)}/play`, { method: 'POST' }),
  checkRoom: (pin: string) => request<{ valid: boolean; quizTitle?: string }>('/rooms/check', { method: 'POST', body: { pin } }),
  room: (pin: string) => request<import('../types').PublicRoom>(`/rooms/${encodeURIComponent(pin)}/public`),
  register: (body: { displayName: string; email: string; password: string }) => request<{ user: User; accessToken: string }>('/auth/register', { method: 'POST', body }),
  login: (body: { email: string; password: string }) => request<{ user: User; accessToken: string }>('/auth/login', { method: 'POST', body }),
  refresh: async () => {
    const session = await runSingleRefresh();
    if (!session) throw new ApiError('unauthorized', 'Your session has expired.', 401);
    return session;
  },
  logout: () => request<void>('/auth/logout', { method: 'POST', body: {} }),
  me: () => request<User>('/me'),
  patchMe: (body: { displayName?: string; email?: string; currentPassword?: string; avatarUrl?: string | null }) => request<User>('/me', { method: 'PATCH', body }),
  changePassword: (body: { currentPassword: string; newPassword: string }) => request<{ user: User; accessToken: string }>('/me/password', { method: 'POST', body }),
  logoutAll: () => request<void>('/me/logout-all', { method: 'POST', body: {} }),
  deleteMe: () => request<void>('/me', { method: 'DELETE', body: {} }),
  myQuizzes: () => request<ApiList<Quiz>>('/me/quizzes'),
  myLikes: () => request<ApiList<Quiz>>('/me/likes'),
  uploadImage: (file: File, kind: import('../types').ImageUploadKind = 'question') => {
    const form = new FormData();
    form.set('kind', kind);
    form.set('image', file);
    return request<import('../types').UploadedImage>('/images', { method: 'POST', body: form });
  },
  devices: () => request<DeviceList>('/devices'),
  revokeDevice: (id: string) => request<{ revoked: boolean; remainingDevices?: number }>(`/devices/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  signOutOtherDevices: () => request<{ revoked: boolean }>('/devices/sign-out-others', { method: 'POST', body: {} }),
  updateDeviceLocation: (body: { latitude?: number; longitude?: number; label?: string; source?: 'gps' | 'manual' }) =>
    request<{ ok: boolean }>('/devices/location', { method: 'POST', body }),
  notifications: () => request<{ items: AccountNotification[]; unread: number }>('/notifications'),
  markNotificationRead: (id: string) => request<{ ok: boolean }>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST', body: {} }),
  markAllNotificationsRead: () => request<{ ok: boolean }>('/notifications/read-all', { method: 'POST', body: {} }),
  students: () => request<{ items: Student[] }>('/teacher/students'),
  createStudent: (body: { displayName: string; username?: string; avatarUrl?: string; grade?: string; notes?: string }) =>
    request<Student>('/teacher/students', { method: 'POST', body }),
  updateStudent: (id: string, body: { displayName?: string; username?: string; avatarUrl?: string; grade?: string; notes?: string }) =>
    request<Student>(`/teacher/students/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  deleteStudent: (id: string) => request<void>(`/teacher/students/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  studentActivity: (id: string, days = 30) => request<{ items: StudentEvent[]; days: number }>(`/teacher/students/${encodeURIComponent(id)}/activity?days=${days}`),
  assignments: () => request<{ items: HomeworkAssignment[] }>('/teacher/assignments'),
  createAssignment: (body: { quizId: string; title: string; instructions?: string; dueAt?: string | null; shuffle?: boolean; questionCount?: number; studentIds: string[] }) =>
    request<HomeworkAssignment>('/teacher/assignments', { method: 'POST', body }),
  updateAssignment: (id: string, body: { title?: string; instructions?: string; dueAt?: string | null; shuffle?: boolean; questionCount?: number; studentIds?: string[] }) =>
    request<HomeworkAssignment>(`/teacher/assignments/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  deleteAssignment: (id: string) => request<void>(`/teacher/assignments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  assignment: (id: string) => request<HomeworkDetail>(`/teacher/assignments/${encodeURIComponent(id)}`),
  publicAssignment: (token: string) => request<PublicAssignment>(`/classwork/${encodeURIComponent(token)}`),
  submitClasswork: (token: string, body: { studentId: string; answers: Array<{ questionId: string; answer: import('../types').AnswerValue }> }) =>
    request<{ status: HomeworkStatus; correctCount: number; totalCount: number; score: number }>(`/classwork/${encodeURIComponent(token)}`, { method: 'POST', body })
};

export function isNetworkError(error: unknown): boolean {
  return error instanceof TypeError || (error instanceof ApiError && error.status >= 500);
}
