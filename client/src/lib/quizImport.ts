import { backgrounds } from '../data/backgrounds';
import { normalizeQuizLanguage } from '../i18n/locales';
import { categories } from '../data/categories';
import { isValidPublicImageUrl } from './images';
import type { AnswerValue, Difficulty, QuestionOption, QuestionType, QuizDraft, QuizQuestion, Visibility } from '../types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHAPES: QuestionOption['shape'][] = ['circle', 'diamond', 'triangle', 'square'];
const LETTERS = ['a', 'b', 'c', 'd'];

const CATEGORY_MAP = new Map<string, string>(categories.map((c) => [c.toLowerCase(), c]));
const BACKGROUND_SET = new Set<string>(backgrounds.map((b) => b.id));
const DIFFICULTY_SET = new Set<Difficulty>(['easy', 'medium', 'hard', 'expert']);
const VISIBILITY_SET = new Set<Visibility>(['private', 'unlisted', 'public']);

const TYPE_ALIASES: Record<string, QuestionType> = {
  multiple_choice: 'multiple_choice',
  multiplechoice: 'multiple_choice',
  single_choice: 'multiple_choice',
  singlechoice: 'multiple_choice',
  choice: 'multiple_choice',
  mcq: 'multiple_choice',
  quiz: 'multiple_choice',
  multi_select: 'multi_select',
  multiselect: 'multi_select',
  multiple_select: 'multi_select',
  multipleselect: 'multi_select',
  checkbox: 'multi_select',
  true_false: 'true_false',
  truefalse: 'true_false',
  'true-false': 'true_false',
  tf: 'true_false',
  boolean: 'true_false',
  type_answer: 'type_answer',
  typeanswer: 'type_answer',
  short_answer: 'type_answer',
  shortanswer: 'type_answer',
  fill_in_blank: 'type_answer',
  text: 'type_answer',
  open: 'type_answer',
  number_guess: 'number_guess',
  numberguess: 'number_guess',
  number: 'number_guess',
  numeric: 'number_guess',
  slider: 'number_guess',
  image: 'image',
  image_choice: 'image',
  image_question: 'image',
  picture: 'image'
};

export type ImportResult = {
  draft: QuizDraft;
  importedCount: number;
  warnings: string[];
};

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function clip(value: string, max: number, label: string, warnings: string[]): string {
  const chars = [...value];
  if (chars.length <= max) return value;
  warnings.push(`${label} was longer than ${max} characters and was shortened.`);
  return chars.slice(0, max).join('').trimEnd();
}

function unwrapJsonText(raw: string): string {
  const trimmed = raw.trim().replace(/^\uFEFF/, '');
  const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
  if (fenced) return fenced[1].trim();
  const embedded = /```(?:json)?\s*\n([\s\S]*?)\n```/i.exec(trimmed);
  if (embedded) return embedded[1].trim();
  return trimmed;
}

function safeUuid(raw: unknown): string {
  if (typeof raw === 'string' && UUID_RE.test(raw.trim())) return raw.trim();
  return crypto.randomUUID();
}

function resolveType(raw: unknown): QuestionType | null {
  const key = asString(raw).toLowerCase().replace(/[\s-]+/g, '_');
  if (!key) return 'multiple_choice';
  return TYPE_ALIASES[key] ?? TYPE_ALIASES[key.replace(/_/g, '')] ?? null;
}

function resolvePoints(raw: unknown): QuizQuestion['points'] {
  const key = asString(raw).toLowerCase();
  if (key === 'double' || key === '2x' || key === '2000') return 'double';
  if (key === 'none' || key === '0x' || key === '0') return 'none';
  return 'standard';
}

function resolveTimer(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return 20;
  return Math.max(5, Math.min(120, Math.round(num)));
}

function resolveOptionalImage(raw: unknown, label: string, warnings: string[]): string | undefined {
  const text = asString(raw);
  if (!text) return undefined;
  if (!isValidPublicImageUrl(text)) {
    warnings.push(`${label} image URL was skipped (must be a valid public https:// link).`);
    return undefined;
  }
  return text;
}

function normalizeOptions(raw: unknown, label: string, warnings: string[]): QuestionOption[] {
  if (!Array.isArray(raw)) return [];
  const usedIds = new Set<string>();
  const out: QuestionOption[] = [];
  for (let i = 0; i < Math.min(raw.length, 4); i += 1) {
    const item = raw[i];
    let id = LETTERS[i] ?? `o${i + 1}`;
    let text = '';
    let shape: QuestionOption['shape'] = SHAPES[i % 4];
    if (typeof item === 'string') {
      text = item.trim();
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const rawId = asString(obj.id).toLowerCase();
      if (rawId && rawId.length <= 12) id = rawId;
      text = asString(obj.text ?? obj.label ?? obj.value);
      const rawShape = asString(obj.shape).toLowerCase();
      if (rawShape === 'circle' || rawShape === 'diamond' || rawShape === 'triangle' || rawShape === 'square') {
        shape = rawShape;
      }
    }
    if (!text) continue;
    text = clip(text, 100, `${label} option ${i + 1}`, warnings);
    while (usedIds.has(id)) id = `${id.slice(0, 10)}${out.length}`;
    usedIds.add(id);
    out.push({ id, text, shape });
  }
  if (raw.length > 4) warnings.push(`${label} had more than 4 options; only the first 4 were kept.`);
  return out;
}

function matchOptionId(value: unknown, options: QuestionOption[]): string | null {
  if (typeof value === 'number' && Number.isInteger(value)) {
    if (value >= 0 && value < options.length) return options[value].id;
    if (value >= 1 && value <= options.length) return options[value - 1].id;
    return null;
  }
  const text = asString(value);
  if (!text) return null;
  const lower = text.toLowerCase();
  const byId = options.find((opt) => opt.id.toLowerCase() === lower);
  if (byId) return byId.id;
  if (/^[a-d]$/.test(lower)) {
    const idx = lower.charCodeAt(0) - 97;
    if (options[idx]) return options[idx].id;
  }
  const byText = options.find((opt) => opt.text.toLowerCase() === lower);
  if (byText) return byText.id;
  return null;
}

function normalizeQuestion(raw: unknown, index: number, warnings: string[]): QuizQuestion {
  const label = `Question ${index + 1}`;
  if (!raw || typeof raw !== 'object') {
    throw new Error(`${label} must be a JSON object.`);
  }
  const obj = raw as Record<string, unknown>;
  const type = resolveType(obj.type);
  if (!type) {
    throw new Error(`${label} has an unsupported type (“${String(obj.type)}”).`);
  }
  const promptRaw = asString(obj.prompt ?? obj.question);
  if ([...promptRaw].length < 4) {
    throw new Error(`${label} needs a prompt with at least 4 characters.`);
  }
  const prompt = clip(promptRaw, 240, label, warnings);
  const timerSeconds = resolveTimer(obj.timerSeconds ?? obj.timer ?? obj.timeLimit);
  const points = resolvePoints(obj.points);
  const explanation = clip(asString(obj.explanation), 500, `${label} explanation`, warnings);
  const imageUrl = resolveOptionalImage(obj.imageUrl ?? obj.image ?? obj.mediaUrl, label, warnings);
  const imageThumbUrl = imageUrl ? resolveOptionalImage(obj.imageThumbUrl, `${label} thumbnail`, warnings) : undefined;

  if (type === 'type_answer') {
    const rawAccepted = Array.isArray(obj.acceptedAnswers) ? obj.acceptedAnswers : [];
    const primary = asString(obj.answer ?? obj.correctAnswer);
    const cleaned = [...rawAccepted.map(asString), primary]
      .filter(Boolean)
      .map((item) => clip(item, 120, `${label} accepted answer`, warnings));
    const unique = [...new Set(cleaned)];
    if (!unique.length) {
      throw new Error(`${label} (type_answer) needs at least one accepted answer.`);
    }
    return {
      id: safeUuid(obj.id),
      type,
      prompt,
      answer: unique[0],
      acceptedAnswers: unique,
      tolerance: 0,
      timerSeconds,
      points,
      explanation,
      ...(imageUrl ? { imageUrl } : {}),
      ...(imageThumbUrl ? { imageThumbUrl } : {})
    };
  }

  if (type === 'number_guess') {
    const rawAnswer = obj.answer ?? obj.correctAnswer;
    const numeric = typeof rawAnswer === 'number' ? rawAnswer : Number(asString(rawAnswer).replace(/,/g, ''));
    if (!Number.isFinite(numeric)) {
      throw new Error(`${label} (number_guess) needs a valid numeric answer.`);
    }
    const rawTol = typeof obj.tolerance === 'number' ? obj.tolerance : Number(obj.tolerance ?? 0);
    const tolerance = Number.isFinite(rawTol) && rawTol >= 0 ? Math.min(rawTol, 1_000_000_000) : 0;
    return {
      id: safeUuid(obj.id),
      type,
      prompt,
      answer: numeric,
      acceptedAnswers: [],
      tolerance,
      timerSeconds,
      points,
      explanation,
      ...(imageUrl ? { imageUrl } : {}),
      ...(imageThumbUrl ? { imageThumbUrl } : {})
    };
  }

  if (type === 'true_false') {
    const parsed = normalizeOptions(obj.options, label, warnings);
    const options: QuestionOption[] = parsed.length === 2
      ? [
          { id: parsed[0].id || 'true', text: parsed[0].text, shape: parsed[0].shape ?? 'circle' },
          { id: parsed[1].id || 'false', text: parsed[1].text, shape: parsed[1].shape ?? 'square' }
        ]
      : [
          { id: 'true', text: 'True', shape: 'circle' },
          { id: 'false', text: 'False', shape: 'square' }
        ];
    const rawAnswer = obj.answer ?? obj.correctAnswer;
    let answerId: string | null = null;
    if (typeof rawAnswer === 'boolean') {
      answerId = rawAnswer ? options[0].id : options[1].id;
    } else {
      answerId = matchOptionId(rawAnswer, options);
      if (!answerId) {
        const lower = asString(rawAnswer).toLowerCase();
        if (lower === 'true' || lower === 'yes' || lower === 't') answerId = options[0].id;
        else if (lower === 'false' || lower === 'no' || lower === 'f') answerId = options[1].id;
      }
    }
    if (!answerId) {
      answerId = options[0].id;
      warnings.push(`${label} (true_false) answer was unclear and defaulted to “${options[0].text}”.`);
    }
    return {
      id: safeUuid(obj.id),
      type,
      prompt,
      options,
      answer: answerId,
      acceptedAnswers: [],
      tolerance: 0,
      timerSeconds,
      points,
      explanation,
      ...(imageUrl ? { imageUrl } : {}),
      ...(imageThumbUrl ? { imageThumbUrl } : {})
    };
  }

  const options = normalizeOptions(obj.options ?? obj.choices, label, warnings);
  if (options.length < 2) {
    throw new Error(`${label} (${type}) needs at least 2 answer options.`);
  }
  if (type === 'image' && !imageUrl) {
    warnings.push(`${label} is an image question without a valid imageUrl. Upload or paste one before saving.`);
  }

  if (type === 'multi_select') {
    const rawAnswer = obj.answer ?? obj.correctAnswers ?? obj.correctAnswer;
    const rawList = Array.isArray(rawAnswer) ? rawAnswer : rawAnswer !== undefined ? [rawAnswer] : [];
    const matched = [...new Set(rawList.map((item) => matchOptionId(item, options)).filter((v): v is string => Boolean(v)))];
    if (!matched.length) {
      throw new Error(`${label} (multi_select) must specify at least one valid correct option.`);
    }
    return {
      id: safeUuid(obj.id),
      type,
      prompt,
      options,
      answer: matched,
      acceptedAnswers: [],
      tolerance: 0,
      timerSeconds,
      points,
      explanation,
      ...(imageUrl ? { imageUrl } : {}),
      ...(imageThumbUrl ? { imageThumbUrl } : {})
    };
  }

  const rawAnswer = obj.answer ?? obj.correctAnswer;
  const answerId = matchOptionId(rawAnswer, options);
  if (!answerId) {
    throw new Error(`${label} (${type}) answer must match one of its option IDs or texts.`);
  }
  return {
    id: safeUuid(obj.id),
    type,
    prompt,
    options,
    answer: answerId,
    acceptedAnswers: [],
    tolerance: 0,
    timerSeconds,
    points,
    explanation,
    ...(imageUrl ? { imageUrl } : {}),
    ...(imageThumbUrl ? { imageThumbUrl } : {})
  };
}

export function parseImportedQuizJson(rawText: string, current: QuizDraft, mode: 'replace' | 'append' = 'replace'): ImportResult {
  const cleaned = unwrapJsonText(rawText);
  if (!cleaned) throw new Error('Paste or choose a JSON quiz first.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Invalid JSON syntax.';
    throw new Error(`Could not parse JSON: ${detail}`);
  }

  const warnings: string[] = [];
  const isBareArray = Array.isArray(parsed);
  const obj = (!isBareArray && parsed && typeof parsed === 'object') ? parsed as Record<string, unknown> : null;
  const rawQuestions = isBareArray ? parsed : obj?.questions;

  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    throw new Error('The JSON must contain a non-empty “questions” array.');
  }

  const normalized = rawQuestions.slice(0, 50).map((item, idx) => normalizeQuestion(item, idx, warnings));
  if (rawQuestions.length > 50) {
    warnings.push(`QuizBlast supports up to 50 questions per quiz; ${rawQuestions.length - 50} extra questions were omitted.`);
  }

  if (mode === 'append' || isBareArray) {
    const combined = [...current.questions, ...normalized];
    if (combined.length > 50) {
      warnings.push(`Total questions were capped at 50 (${combined.length - 50} not added).`);
    }
    return {
      draft: { ...current, questions: combined.slice(0, 50) },
      importedCount: Math.max(0, Math.min(50, combined.length) - current.questions.length),
      warnings
    };
  }

  const rawTitle = asString(obj?.title);
  const title = rawTitle ? clip(rawTitle, 90, 'Quiz title', warnings) : (current.title || 'Imported Quiz');
  if (!rawTitle) warnings.push('Quiz title was missing and set to “Imported Quiz”.');

  const description = clip(asString(obj?.description ?? current.description), 280, 'Description', warnings);

  const rawCategory = asString(obj?.category);
  let category = current.category || 'General Knowledge';
  if (rawCategory) {
    const matched = CATEGORY_MAP.get(rawCategory.toLowerCase());
    if (matched) category = matched;
    else {
      category = 'General Knowledge';
      warnings.push(`Unknown category “${rawCategory}” was changed to “General Knowledge”.`);
    }
  }

  const rawDifficulty = asString(obj?.difficulty).toLowerCase() as Difficulty;
  const difficulty: Difficulty = DIFFICULTY_SET.has(rawDifficulty) ? rawDifficulty : 'medium';
  if (obj?.difficulty && !DIFFICULTY_SET.has(rawDifficulty)) {
    warnings.push(`Unknown difficulty “${String(obj.difficulty)}” was changed to “medium”.`);
  }

  const rawVisibility = asString(obj?.visibility).toLowerCase() as Visibility;
  const visibility: Visibility = VISIBILITY_SET.has(rawVisibility) ? rawVisibility : 'private';

  const rawBg = asString(obj?.background).toLowerCase();
  const background = BACKGROUND_SET.has(rawBg) ? rawBg : 'orbit';
  const rawLanguage = asString(obj?.language).toLowerCase();
  const language = normalizeQuizLanguage(rawLanguage);
  if (obj?.background && !BACKGROUND_SET.has(rawBg)) {
    warnings.push(`Unknown room theme “${String(obj.background)}” was changed to “orbit”.`);
  }

  const coverImageUrl = resolveOptionalImage(obj?.coverImageUrl ?? obj?.coverImage, 'Quiz cover', warnings);
  const coverThumbUrl = coverImageUrl ? resolveOptionalImage(obj?.coverThumbUrl, 'Quiz cover thumbnail', warnings) : undefined;

  return {
    draft: {
      title,
      description,
      category,
      difficulty,
      visibility,
      background,
      language,
      ...(coverImageUrl ? { coverImageUrl } : {}),
      ...(coverThumbUrl ? { coverThumbUrl } : {}),
      questions: normalized
    },
    importedCount: normalized.length,
    warnings
  };
}

export function sanitizeDraftForApi(draft: QuizDraft): QuizDraft {
  const questions: QuizQuestion[] = draft.questions.map((q) => {
    const baseId = safeUuid(q.id);
    const isChoice = q.type === 'multiple_choice' || q.type === 'multi_select' || q.type === 'true_false' || q.type === 'image';
    const options = isChoice
      ? (q.options ?? []).map((opt, idx) => ({
          id: opt.id.trim().slice(0, 12) || LETTERS[idx] || `o${idx + 1}`,
          text: opt.text.trim(),
          ...(opt.shape ? { shape: opt.shape } : {})
        }))
      : [];
    let answer: AnswerValue = q.answer ?? '';
    let acceptedAnswers: string[] = [];
    if (q.type === 'type_answer') {
      const cleaned = (q.acceptedAnswers ?? []).map((item) => item.trim()).filter(Boolean);
      acceptedAnswers = cleaned.length ? cleaned : [typeof q.answer === 'string' ? q.answer.trim() : ''];
      answer = acceptedAnswers[0] ?? '';
    }
    const imageUrl = q.imageUrl?.trim() || undefined;
    const imageThumbUrl = imageUrl ? (q.imageThumbUrl?.trim() || undefined) : undefined;
    return {
      id: baseId,
      type: q.type,
      prompt: q.prompt.trim(),
      options,
      answer,
      acceptedAnswers,
      tolerance: Number.isFinite(q.tolerance) ? Number(q.tolerance) : 0,
      timerSeconds: Math.max(5, Math.min(120, Math.round(q.timerSeconds || 20))),
      points: q.points || 'standard',
      explanation: (q.explanation ?? '').trim(),
      ...(imageUrl ? { imageUrl } : {}),
      ...(imageThumbUrl ? { imageThumbUrl } : {})
    };
  });

  const coverImageUrl = draft.coverImageUrl?.trim() || undefined;
  const coverThumbUrl = coverImageUrl ? (draft.coverThumbUrl?.trim() || undefined) : undefined;

  return {
    title: draft.title.trim(),
    description: (draft.description ?? '').trim(),
    category: draft.category,
    difficulty: draft.difficulty,
    visibility: draft.visibility,
    background: draft.background || 'orbit',
    language: normalizeQuizLanguage(draft.language),
    ...(coverImageUrl ? { coverImageUrl } : {}),
    ...(coverThumbUrl ? { coverThumbUrl } : {}),
    questions
  };
}

export const SAMPLE_IMPORT_QUIZ = {
  title: 'Earth & Sky Sampler',
  description: 'A short six-question round demonstrating every QuizBlast question type.',
  category: 'Space',
  difficulty: 'medium',
  visibility: 'private',
  background: 'orbit',
  language: 'en',
  coverImageUrl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/97/The_Earth_seen_from_Apollo_17.jpg/640px-The_Earth_seen_from_Apollo_17.jpg',
  questions: [
    {
      type: 'multiple_choice',
      prompt: 'Which planet in our solar system has the largest volcano, Olympus Mons?',
      options: [
        { id: 'a', text: 'Venus', shape: 'circle' },
        { id: 'b', text: 'Mars', shape: 'diamond' },
        { id: 'c', text: 'Mercury', shape: 'triangle' },
        { id: 'd', text: 'Jupiter', shape: 'square' }
      ],
      answer: 'b',
      timerSeconds: 20,
      points: 'standard',
      explanation: 'Olympus Mons is a giant shield volcano on Mars, nearly three times the height of Mount Everest.'
    },
    {
      type: 'multi_select',
      prompt: 'Select ALL of the gas giant planets below.',
      options: [
        { id: 'a', text: 'Jupiter', shape: 'circle' },
        { id: 'b', text: 'Mars', shape: 'diamond' },
        { id: 'c', text: 'Saturn', shape: 'triangle' },
        { id: 'd', text: 'Earth', shape: 'square' }
      ],
      answer: ['a', 'c'],
      timerSeconds: 30,
      points: 'double',
      explanation: 'Jupiter and Saturn are gas giants composed mostly of hydrogen and helium.'
    },
    {
      type: 'true_false',
      prompt: 'Sound waves can travel freely through the vacuum of outer space.',
      options: [
        { id: 'true', text: 'True', shape: 'circle' },
        { id: 'false', text: 'False', shape: 'square' }
      ],
      answer: 'false',
      timerSeconds: 15,
      points: 'standard',
      explanation: 'Sound needs a medium such as air, water, or rock to vibrate; space is nearly a vacuum.'
    },
    {
      type: 'type_answer',
      prompt: "What is the name of Earth's closest natural satellite?",
      answer: 'Moon',
      acceptedAnswers: ['Moon', 'The Moon', 'Luna'],
      timerSeconds: 25,
      points: 'standard',
      explanation: 'Earth has one permanent natural satellite, commonly called the Moon (or Luna).'
    },
    {
      type: 'number_guess',
      prompt: 'In what year did humans first land on the Moon?',
      answer: 1969,
      tolerance: 0,
      timerSeconds: 25,
      points: 'standard',
      explanation: 'Apollo 11 landed on the Moon on July 20, 1969.'
    },
    {
      type: 'image',
      prompt: 'Which famous space mission captured this iconic photograph known as The Blue Marble?',
      imageUrl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/97/The_Earth_seen_from_Apollo_17.jpg/640px-The_Earth_seen_from_Apollo_17.jpg',
      options: [
        { id: 'a', text: 'Apollo 17', shape: 'circle' },
        { id: 'b', text: 'Voyager 1', shape: 'diamond' },
        { id: 'c', text: 'Sputnik 1', shape: 'triangle' },
        { id: 'd', text: 'Curiosity', shape: 'square' }
      ],
      answer: 'a',
      timerSeconds: 25,
      points: 'standard',
      explanation: 'The Apollo 17 crew took The Blue Marble on December 7, 1972, on their way to the Moon.'
    }
  ]
} as const;
