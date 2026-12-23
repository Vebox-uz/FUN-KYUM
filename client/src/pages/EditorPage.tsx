import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import useSWR from 'swr';
import { api } from '../lib/api';
import { ACCEPTED_IMAGE_ATTR, createPreviewUrl, formatBytes, isValidPublicImageUrl, pickPreviewVariant, revokePreviewUrl, uploadImage } from '../lib/images';
import { parseImportedQuizJson, sanitizeDraftForApi, type ImportResult } from '../lib/quizImport';
import { categories } from '../data/categories';
import { backgrounds } from '../data/backgrounds';
import { normalizeQuizLanguage, QUIZ_LANGUAGES } from '../i18n/locales';
import { usePreferences } from '../state/preferences';
import { Icon } from '../components/Icon';
import { CustomSelect, type SelectOption } from '../components/CustomSelect';
import { ImageDropZone, ProgressiveImage } from '../components/Media';
import { getBackgroundMeta, getCategoryColor, ThemeArt, ThemeSwatch } from '../components/ThemePreview';
import { Button, OptionBadge, PageTitle, RouteModal } from '../components/UI';
import type { AiGuideTab } from '../components/AiQuizGuideModal';
import type { Difficulty, QuestionOption, QuestionType, Quiz, QuizDraft, QuizQuestion } from '../types';
import { useI18n, type Translate } from '../i18n/useI18n';

const AiQuizGuideModal = lazy(() => import('../components/AiQuizGuideModal'));

function TypeMini({ type }: { type: QuestionType }) {
  const { t } = useI18n();
  switch (type) {
    case 'multiple_choice':
      return (
        <span className="type-mini type-mini-grid">
          <i className="tm-c0 is-hit" /><i className="tm-c1" /><i className="tm-c2" /><i className="tm-c3" />
        </span>
      );
    case 'multi_select':
      return (
        <span className="type-mini type-mini-grid">
          <i className="tm-c0 is-hit" /><i className="tm-c1" /><i className="tm-c2 is-hit" /><i className="tm-c3" />
        </span>
      );
    case 'true_false':
      return (
        <span className="type-mini type-mini-tf">
          <i className="tm-c1 is-hit">{t('T')}</i><i className="tm-c0">{t('F')}</i>
        </span>
      );
    case 'type_answer':
      return (
        <span className="type-mini type-mini-input">
          <span>{t('Aa')}<i>|</i></span>
        </span>
      );
    case 'number_guess':
      return (
        <span className="type-mini type-mini-input">
          <span>42 ±</span>
        </span>
      );
    case 'image':
      return (
        <span className="type-mini type-mini-image">
          <span className="tm-pic" />
          <span className="tm-bars"><i className="tm-c0" /><i className="tm-c1" /></span>
        </span>
      );
  }
}

function buildQuestionTypes(t: Translate): Array<{ value: QuestionType; label: string; description: string; example: string }> {
  return [
    { value: 'multiple_choice', label: t('Multiple choice'), description: t('Pick one right answer from 4'), example: t('Classic quiz round') },
    { value: 'multi_select', label: t('Multi-select'), description: t('Pick every correct answer'), example: t('Select 2 or more') },
    { value: 'true_false', label: t('True or false'), description: t('Two fast-paced choices'), example: t('Quick fact check') },
    { value: 'type_answer', label: t('Type the answer'), description: t('Players type short text'), example: t('Supports aliases (|)') },
    { value: 'number_guess', label: t('Number guess'), description: t('Exact number or ± range'), example: t('Years, distances, counts') },
    { value: 'image', label: t('Image question'), description: t('Picture clue + 4 choices'), example: t('Maps, art, landmarks') }
  ];
}

const topicOptions: SelectOption<string>[] = categories.map((item) => ({
  value: item,
  label: item,
  preview: <span className="topic-dot" style={{ backgroundColor: getCategoryColor(item) }} />
}));

function buildDifficultyOptions(t: Translate): SelectOption<Difficulty>[] {
  return [
    { value: 'easy', label: t('Easy'), description: t('Friendly warm-up & quick wins'), preview: <span className="level-bars level-1"><i /><i /><i /><i /></span> },
    { value: 'medium', label: t('Medium'), description: t('Balanced everyday challenge'), preview: <span className="level-bars level-2"><i /><i /><i /><i /></span> },
    { value: 'hard', label: t('Hard'), description: t('Made for deep thinkers'), preview: <span className="level-bars level-3"><i /><i /><i /><i /></span> },
    { value: 'expert', label: t('Expert'), description: t('Tough rounds for trivia pros'), preview: <span className="level-bars level-4"><i /><i /><i /><i /></span> }
  ];
}

function buildVisibilityOptions(t: Translate): SelectOption<QuizDraft['visibility']>[] {
  return [
    { value: 'private', label: t('Private'), description: t('Only you can open and edit this draft'), badge: t('Only me'), preview: <span className="vis-icon"><Icon name="lock" size={16} /></span>, triggerPreview: <Icon name="lock" size={15} /> },
    { value: 'unlisted', label: t('Unlisted'), description: t('Anyone with the direct link can play'), badge: t('Link'), preview: <span className="vis-icon"><Icon name="link" size={16} /></span>, triggerPreview: <Icon name="link" size={15} /> },
    { value: 'public', label: t('Public'), description: t('Listed in Discover for everyone'), badge: t('Discover'), preview: <span className="vis-icon"><Icon name="globe" size={16} /></span>, triggerPreview: <Icon name="globe" size={15} /> }
  ];
}

function buildLanguageOptions(t: Translate): SelectOption<string>[] {
  return QUIZ_LANGUAGES.map((language) => ({
    value: language.id,
    label: language.label,
    description: t('Quiz written in {language}', { language: language.label }),
    keywords: `${language.id} ${language.label}`,
    preview: <span className="lang-chip">{language.short}</span>
  }));
}

const backgroundOptions: SelectOption<string>[] = backgrounds.map((background) => ({
  value: background.id,
  label: background.name,
  description: background.tagline,
  keywords: `${background.id} ${background.motif}`,
  preview: <ThemeSwatch backgroundId={background.id} size="md" />,
  triggerPreview: <ThemeSwatch backgroundId={background.id} size="xs" />
}));

function buildQuestionTypeOptions(t: Translate): SelectOption<QuestionType>[] {
  return buildQuestionTypes(t).map((type) => ({
    value: type.value,
    label: type.label,
    description: `${type.description} · ${type.example}`,
    preview: <TypeMini type={type.value} />,
    triggerPreview: <TypeMini type={type.value} />
  }));
}

function buildTimerPresets(t: Translate): Array<{ seconds: number; pace: string; fill: number }> {
  return [
    { seconds: 5, pace: t('Lightning'), fill: 14 },
    { seconds: 10, pace: t('Quick'), fill: 24 },
    { seconds: 15, pace: t('Brisk'), fill: 36 },
    { seconds: 20, pace: t('Recommended'), fill: 48 },
    { seconds: 30, pace: t('Standard'), fill: 60 },
    { seconds: 45, pace: t('Relaxed'), fill: 72 },
    { seconds: 60, pace: t('Thoughtful'), fill: 84 },
    { seconds: 90, pace: t('Long'), fill: 92 },
    { seconds: 120, pace: t('Deep dive'), fill: 100 }
  ];
}

function buildTimerOptions(t: Translate): SelectOption<number>[] {
  return buildTimerPresets(t).map((preset) => ({
    value: preset.seconds,
    label: t('{count} seconds', { count: preset.seconds }),
    badge: preset.pace,
    preview: <span className="timer-mini"><span style={{ width: `${preset.fill}%` }} /></span>
  }));
}

function buildPointsOptions(t: Translate): SelectOption<QuizQuestion['points']>[] {
  return [
    { value: 'standard', label: t('Standard'), description: t('Up to 1,000 pts based on speed'), preview: <span className="pts-pill">1×</span> },
    { value: 'double', label: t('Double'), description: t('Up to 2,000 pts, high-stakes bonus'), preview: <span className="pts-pill pts-pill-double">2×</span> },
    { value: 'none', label: t('No points'), description: t('Great for warm-ups or quick polls'), preview: <span className="pts-pill pts-pill-none">0×</span> }
  ];
}

const blankDraft: QuizDraft = { title: '', description: '', category: 'General Knowledge', difficulty: 'easy', visibility: 'private', background: 'orbit', language: 'en', questions: [] };
const shapeOptions: QuestionOption['shape'][] = ['circle', 'diamond', 'triangle', 'square'];
const labels = ['A', 'B', 'C', 'D'];
function createQuestion(type: QuestionType = 'multiple_choice'): QuizQuestion {
  const options = ['Option one', 'Option two', 'Option three', 'Option four'].map((text, index) => ({ id: labels[index].toLowerCase(), text, shape: shapeOptions[index] }));
  const base: QuizQuestion = { id: crypto.randomUUID(), type, prompt: '', options, answer: options[0].id, timerSeconds: 20, points: 'standard', explanation: '' };
  if (type === 'true_false') return { ...base, options: [{ id: 'true', text: 'True', shape: 'circle' }, { id: 'false', text: 'False', shape: 'square' }], answer: 'true' };
  if (type === 'multi_select') return { ...base, answer: [options[0].id] };
  if (type === 'type_answer') return { ...base, options: undefined, answer: '', acceptedAnswers: [''] };
  if (type === 'number_guess') return { ...base, options: undefined, answer: 42, tolerance: 0 };
  return base;
}
function loadDraft(key: string): QuizDraft {
  try { const raw = localStorage.getItem(key); return raw ? { ...blankDraft, ...JSON.parse(raw) as QuizDraft } : blankDraft; }
  catch { return blankDraft; }
}

const fourOptionTypes = new Set<QuestionType>(['multiple_choice', 'multi_select', 'image']);

export default function EditorPage() {
  const { t } = useI18n();
  const questionTypes = useMemo(() => buildQuestionTypes(t), [t]);
  const difficultyOptions = useMemo(() => buildDifficultyOptions(t), [t]);
  const visibilityOptions = useMemo(() => buildVisibilityOptions(t), [t]);
  const languageOptions = useMemo(() => buildLanguageOptions(t), [t]);
  const questionTypeOptions = useMemo(() => buildQuestionTypeOptions(t), [t]);
  const timerOptions = useMemo(() => buildTimerOptions(t), [t]);
  const pointsOptions = useMemo(() => buildPointsOptions(t), [t]);
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const deleteRoute = new URLSearchParams(location.search).get('modal') === 'delete-quiz';
  const textSize = usePreferences((state) => state.textSize);
  const stepTextSize = usePreferences((state) => state.stepTextSize);
  const [draft, setDraft] = useState<QuizDraft>(() => loadDraft(`quizblast:draft:${id ?? 'new'}`));
  const [selected, setSelected] = useState(0);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [quizToDelete, setQuizToDelete] = useState<Quiz | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverStatus, setCoverStatus] = useState('');
  const [coverMeta, setCoverMeta] = useState('');
  const [coverError, setCoverError] = useState('');
  const [coverDragging, setCoverDragging] = useState(false);
  const [coverUrlOpen, setCoverUrlOpen] = useState(false);
  const [coverUrlDraft, setCoverUrlDraft] = useState('');
  const [aiGuideTab, setAiGuideTab] = useState<AiGuideTab | null>(null);
  const [importNotice, setImportNotice] = useState<{ text: string; warnings: string[] } | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [questionUpload, setQuestionUpload] = useState<{
    id: string;
    preview: string | null;
    status: string;
    error: string;
  } | null>(null);
  const [questionImageMeta, setQuestionImageMeta] = useState<Record<string, string>>({});
  const { data: existing } = useSWR<Quiz>(id ? `/quizzes/${id}` : null, () => api.quiz(id!), { revalidateOnFocus: false });
  const deleteTarget = quizToDelete ?? existing ?? null;
  useEffect(() => {
    if (existing) {
      const local = loadDraft(`quizblast:draft:${id}`);
      if (!local.title) setDraft({
        title: existing.title,
        description: existing.description,
        category: existing.category,
        difficulty: existing.difficulty,
        visibility: existing.visibility,
        background: existing.background ?? 'orbit',
        language: normalizeQuizLanguage(existing.language),
        coverImageUrl: existing.coverImageUrl,
        coverThumbUrl: existing.coverThumbUrl,
        questions: existing.questions
      });
    }
  }, [existing, id]);
  useEffect(() => () => { revokePreviewUrl(coverPreview); }, [coverPreview]);
  useEffect(() => () => { revokePreviewUrl(questionUpload?.preview ?? null); }, [questionUpload?.preview]);
  useEffect(() => {
    try { localStorage.setItem(`quizblast:draft:${id ?? 'new'}`, JSON.stringify(draft)); setSaved(true); const timer = window.setTimeout(() => setSaved(false), 1100); return () => window.clearTimeout(timer); }
    catch { setSaved(false); }
  }, [draft, id]);
  const current = draft.questions[selected];
  const previewOptions = useMemo(() => current?.options ?? [], [current]);
  const activeTheme = getBackgroundMeta(draft.background);

  const updateQuestion = (index: number, patch: Partial<QuizQuestion>) => setDraft((value) => ({ ...value, questions: value.questions.map((question, item) => item === index ? { ...question, ...patch } : question) }));
  const updateQuestionById = (questionId: string, patch: Partial<QuizQuestion>) => setDraft((value) => ({ ...value, questions: value.questions.map((question) => question.id === questionId ? { ...question, ...patch } : question) }));
  const changeType = (type: QuestionType) => {
    if (!current || current.type === type) return;
    const fresh = createQuestion(type);
    const keepOptions = fourOptionTypes.has(current.type) && fourOptionTypes.has(type) && (current.options?.length ?? 0) === 4;
    const nextOptions = keepOptions ? current.options : fresh.options;
    let nextAnswer = fresh.answer;
    if (keepOptions && nextOptions) {
      if (type === 'multi_select') {
        nextAnswer = Array.isArray(current.answer) && current.answer.length ? current.answer : [typeof current.answer === 'string' ? current.answer : nextOptions[0].id];
      } else if (typeof current.answer === 'string') {
        nextAnswer = current.answer;
      } else if (Array.isArray(current.answer) && current.answer[0]) {
        nextAnswer = current.answer[0];
      }
    }
    updateQuestion(selected, {
      type,
      options: nextOptions,
      answer: nextAnswer,
      acceptedAnswers: type === 'type_answer' ? fresh.acceptedAnswers : undefined,
      tolerance: type === 'number_guess' ? fresh.tolerance : undefined
    });
  };
  const addQuestion = () => { const next = createQuestion(); setDraft((value) => ({ ...value, questions: [...value.questions, next] })); setSelected(draft.questions.length); };
  const duplicateQuestion = (index: number) => { const copy = { ...draft.questions[index], id: crypto.randomUUID(), prompt: `${draft.questions[index].prompt} (copy)` }; const questions = [...draft.questions]; questions.splice(index + 1, 0, copy); setDraft((value) => ({ ...value, questions })); setSelected(index + 1); };
  const removeQuestion = (index: number) => { const questions = draft.questions.filter((_, item) => item !== index); setDraft((value) => ({ ...value, questions })); setSelected(Math.max(0, Math.min(index, questions.length - 1))); };
  const moveQuestion = (index: number, direction: -1 | 1) => { const to = index + direction; if (to < 0 || to >= draft.questions.length) return; const questions = [...draft.questions]; [questions[index], questions[to]] = [questions[to], questions[index]]; setDraft((value) => ({ ...value, questions })); setSelected(to); };
  const setOption = (index: number, optionIndex: number, patch: Partial<QuestionOption>) => {
    const question = draft.questions[index];
    const options = (question.options ?? []).map((option, i) => i === optionIndex ? { ...option, ...patch } : option);
    updateQuestion(index, { options });
  };
  const uploadCoverFile = async (file: File | undefined) => {
    if (!file || coverBusy) return;
    setCoverError('');
    setCoverMeta('');
    const preview = createPreviewUrl(file);
    revokePreviewUrl(coverPreview);
    setCoverPreview(preview);
    setCoverBusy(true);
    try {
      const uploaded = await uploadImage(file, 'cover', (stage) => {
        setCoverStatus(stage === 'preparing' ? t('Preparing cover…') : t('Optimizing on server…'));
      });
      setDraft((value) => ({
        ...value,
        coverImageUrl: uploaded.url,
        coverThumbUrl: pickPreviewVariant(uploaded)
      }));
      setCoverMeta(`${uploaded.width}×${uploaded.height} · ${formatBytes(uploaded.bytes)}`);
    } catch (cause) {
      setCoverError(cause instanceof Error ? cause.message : t('Cover upload failed.'));
    } finally {
      revokePreviewUrl(preview);
      setCoverPreview(null);
      setCoverBusy(false);
      setCoverStatus('');
      if (coverInputRef.current) coverInputRef.current.value = '';
    }
  };
  const removeCover = () => {
    setDraft((value) => ({ ...value, coverImageUrl: undefined, coverThumbUrl: undefined }));
    setCoverMeta('');
    setCoverError('');
    setCoverUrlDraft('');
    setCoverUrlOpen(false);
  };
  const applyCoverUrl = () => {
    const trimmed = coverUrlDraft.trim();
    if (!isValidPublicImageUrl(trimmed)) {
      setCoverError(t('Use a valid public https:// image URL (no http:// or localhost).'));
      return;
    }
    setCoverError('');
    setCoverMeta(t('External HTTPS URL'));
    setCoverUrlOpen(false);
    setDraft((value) => ({ ...value, coverImageUrl: trimmed, coverThumbUrl: undefined }));
  };
  const uploadQuestionImageFile = async (questionId: string, file: File) => {
    if (questionUpload && !questionUpload.error) return;
    setError('');
    const preview = createPreviewUrl(file);
    revokePreviewUrl(questionUpload?.preview ?? null);
    setQuestionUpload({ id: questionId, preview, status: 'Preparing image…', error: '' });
    try {
      const uploaded = await uploadImage(file, 'question', (stage) => {
        setQuestionUpload((prev) => prev && prev.id === questionId ? { ...prev, status: stage === 'preparing' ? t('Preparing image…') : t('Optimizing on server…') } : prev);
      });
      updateQuestionById(questionId, { imageUrl: uploaded.url, imageThumbUrl: pickPreviewVariant(uploaded) });
      setQuestionImageMeta((prev) => ({
        ...prev,
        [questionId]: `${uploaded.width}×${uploaded.height} · ${formatBytes(uploaded.bytes)}`
      }));
      revokePreviewUrl(preview);
      setQuestionUpload((prev) => prev?.id === questionId ? null : prev);
    } catch (cause) {
      revokePreviewUrl(preview);
      setQuestionUpload({ id: questionId, preview: null, status: '', error: cause instanceof Error ? cause.message : t('Image upload failed.') });
    }
  };
  const removeQuestionImage = (questionId: string) => {
    updateQuestionById(questionId, { imageUrl: undefined, imageThumbUrl: undefined });
    setQuestionImageMeta((prev) => { const next = { ...prev }; delete next[questionId]; return next; });
    setQuestionUpload((prev) => prev?.id === questionId ? null : prev);
  };
  const setQuestionImageUrl = (questionId: string, url: string) => {
    updateQuestionById(questionId, { imageUrl: url, imageThumbUrl: undefined });
    setQuestionImageMeta((prev) => ({ ...prev, [questionId]: 'External HTTPS URL' }));
    setQuestionUpload((prev) => prev?.id === questionId ? null : prev);
  };
  const applyImportResult = (result: ImportResult) => {
    const previousCount = draft.questions.length;
    setDraft(result.draft);
    setSelected(result.draft.questions.length > previousCount && result.importedCount < result.draft.questions.length ? previousCount : 0);
    setError('');
    setImportNotice({
      text: `Imported ${result.importedCount} ${result.importedCount === 1 ? 'question' : 'questions'} into “${result.draft.title || 'your draft'}”. Review the slides and click Save when ready.`,
      warnings: result.warnings
    });
  };
  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; if (!file) return;
    try {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith('.csv')) {
        const rows = parseCSV(text);
        const questions = rows.slice(1).filter((row) => row[0]?.trim()).map((row) => {
          const question = createQuestion('multiple_choice');
          const options = row.slice(1, 5).map((value, index) => ({ ...question.options![index], text: value || `Option ${index + 1}` }));
          const answer = String.fromCharCode(97 + Math.max(0, Number(row[5] ?? 1) - 1));
          return { ...question, prompt: row[0], options, answer, explanation: row[6] ?? '' };
        });
        if (!questions.length) throw new Error('No question rows found.');
        setDraft((value) => ({ ...value, questions: [...value.questions, ...questions].slice(0, 50) }));
        setImportNotice({ text: `Imported ${questions.length} ${questions.length === 1 ? 'question' : 'questions'} from CSV.`, warnings: [] });
      } else {
        const result = parseImportedQuizJson(text, draft, 'replace');
        applyImportResult(result);
      }
      setError('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Could not read that file.')); }
    finally { event.target.value = ''; }
  };
  const exportDraft = () => {
    const clean = sanitizeDraftForApi(draft);
    const blob = new Blob([JSON.stringify(clean, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${slug(draft.title || 'quizblast-draft')}.json`; anchor.click(); URL.revokeObjectURL(url);
  };
  const publish = async (event: FormEvent) => {
    event.preventDefault(); setError('');
    if (coverBusy || (questionUpload && !questionUpload.error)) { setError(t('Please wait for your image upload to finish before saving.')); return; }
    if (draft.title.trim().length < 4) { setError(t('Give your quiz a title with at least 4 characters.')); return; }
    if (draft.coverImageUrl && !isValidPublicImageUrl(draft.coverImageUrl)) { setError(t('Quiz cover image must be a valid public https:// URL.')); return; }
    if (draft.questions.length < 1) { setError(t('Add at least one question before saving.')); return; }
    if (draft.questions.some((question) => question.prompt.trim().length < 4)) { setError(t('Every question needs a clear prompt of at least 4 characters.')); return; }
    if (draft.questions.some((question) => question.type === 'image' && !question.imageUrl)) { setError(t('Every image question needs an uploaded image or a public HTTPS image URL.')); return; }
    if (draft.questions.some((question) => question.imageUrl && !isValidPublicImageUrl(question.imageUrl))) { setError(t('Every question image URL must be a valid public https:// link.')); return; }
    const payload = sanitizeDraftForApi(draft);
    setBusy(true);
    try {
      const result = id ? await api.updateQuiz(id, payload) : await api.createQuiz(payload);
      localStorage.removeItem(`quizblast:draft:${id ?? 'new'}`); navigate(`/quiz/${result.id}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Could not save this quiz.')); }
    finally { setBusy(false); }
  };
  const deleteQuiz = async () => {
    if (!id) return;
    setBusy(true);
    try { await api.deleteQuiz(id); localStorage.removeItem(`quizblast:draft:${id}`); navigate('/me'); }
    catch { setError(t('Could not delete this quiz.')); }
    finally { setBusy(false); }
  };

  return <div className="editor-page">
    <div className="editor-topline">
      <Link to={id ? `/quiz/${id}` : '/discover'} className="back-link"><Icon name="back" size={17}/> {t('Exit editor')}</Link>
      <div className="editor-topline-right">
        <div className="editor-size-quick" aria-label={t('Text size')}>
          <button type="button" className="stepper-btn stepper-btn-sm" onClick={() => stepTextSize(-1)} disabled={textSize === 'sm'} aria-label={t('Smaller text')}>{t('A−')}</button>
          <button type="button" className="stepper-btn stepper-btn-sm" onClick={() => stepTextSize(1)} disabled={textSize === 'xl'} aria-label={t('Larger text')}>{t('A+')}</button>
        </div>
        <span className="autosave-status"><i className="save-led"/>{saved ? t('Draft saved on this device') : t('Autosave on')}</span>
      </div>
    </div>
    <form onSubmit={(event) => void publish(event)}>
      <PageTitle eyebrow={id ? t('QUIZ EDITOR · EDITING') : t('QUIZ EDITOR · NEW DRAFT')} title={id ? t('Tune the good stuff.') : t('Start with a spark.')} description={t('Shape your round, one question at a time, or generate a full quiz with ChatGPT, Claude or Gemini and import the JSON.')} action={<div className="editor-title-actions"><Button type="button" variant="secondary" className="ai-prompt-button" onClick={() => setAiGuideTab('guide')}><Icon name="spark" size={16}/> {t('AI Prompt &amp; Guide')}</Button><label className="file-button"><Icon name="upload" size={16}/> {t('Import')} <input type="file" accept=".json,.csv,application/json,text/csv" onChange={(event) => void importFile(event)}/></label><Button type="button" variant="secondary" onClick={exportDraft}><Icon name="share" size={16}/> {t('Export')}</Button></div>}/>
      {importNotice && (
        <div className="import-notice" role="status">
          <Icon name="check" size={18} />
          <div>
            <strong>{importNotice.text}</strong>
            {importNotice.warnings.length > 0 && (
              <ul>
                {importNotice.warnings.map((warning, idx) => <li key={idx}>{warning}</li>)}
              </ul>
            )}
          </div>
          <button type="button" className="icon-button" aria-label={t('Dismiss import notice')} onClick={() => setImportNotice(null)}>
            <Icon name="close" size={15} />
          </button>
        </div>
      )}
      <section className="editor-meta-card">
        <div className="editor-meta-layout">
          <div className="editor-meta-fields">
            <label className="editor-title-field">
              <span className="label-row">
                <span>{t('Quiz title')}</span>
                <span className="char-counter">{draft.title.length} / 90</span>
              </span>
              <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} maxLength={90} placeholder={t('A title people will remember')} required/>
            </label>
            <div className="editor-meta-grid">
              <CustomSelect
                label={t('Topic')}
                value={draft.category}
                options={topicOptions}
                onChange={(category) => setDraft({ ...draft, category })}
                searchable
                searchPlaceholder="Search topics…"
              />
              <CustomSelect
                label={t('Difficulty')}
                value={draft.difficulty}
                options={difficultyOptions}
                onChange={(difficulty) => setDraft({ ...draft, difficulty })}
              />
              <CustomSelect
                label={t('Who can play?')}
                value={draft.visibility}
                options={visibilityOptions}
                onChange={(visibility) => setDraft({ ...draft, visibility })}
              />
              <CustomSelect
                label={t('Quiz language')}
                value={normalizeQuizLanguage(draft.language)}
                options={languageOptions}
                onChange={(language) => setDraft({ ...draft, language })}
                searchable
                searchPlaceholder="Search quiz languages…"
              />
              <CustomSelect
                label={t('Room theme')}
                value={draft.background ?? 'orbit'}
                options={backgroundOptions}
                onChange={(background) => setDraft({ ...draft, background })}
                columns={2}
                searchable
                searchPlaceholder="Search 20 themes…"
                menuClassName="theme-select-menu"
              />
            </div>
            <label className="description-field">
              <span className="label-row">
                <span>{t('Description')}</span>
                <span className="char-counter">{draft.description.length} / 280</span>
              </span>
              <textarea value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} maxLength={280} rows={2} placeholder={t('What makes this round worth playing?')}/>
            </label>
          </div>
          <aside
            className={`editor-theme-preview ${coverDragging ? 'is-dragging' : ''}`}
            aria-label={t('Live room theme and cover preview')}
            onDragOver={(event) => { event.preventDefault(); if (!coverBusy) setCoverDragging(true); }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setCoverDragging(false); }}
            onDrop={(event) => { event.preventDefault(); setCoverDragging(false); void uploadCoverFile(event.dataTransfer.files?.[0]); }}
          >
            <span className="eyebrow">{t('COVER &amp; THEME PREVIEW')}</span>
            <div className="editor-theme-card">
              <div className="editor-theme-art" style={{ backgroundColor: activeTheme.color }}>
                {(coverPreview || draft.coverImageUrl) ? (
                  <ProgressiveImage
                    src={coverPreview || draft.coverThumbUrl || draft.coverImageUrl!}
                    alt={t('Quiz cover preview')}
                    fit="cover"
                    className="quiz-art-cover"
                    priority
                  />
                ) : (
                  <ThemeArt id={activeTheme.id} className="editor-theme-image" priority />
                )}
                {coverBusy && (
                  <div className="image-drop-overlay" role="status" aria-live="polite">
                    <span>{coverStatus || 'Optimizing…'}</span>
                  </div>
                )}
                <span className="editor-theme-count">{String(draft.questions.length).padStart(2, '0')} {t('Q')}</span>
              </div>
              <div className="editor-theme-copy">
                <div className="editor-theme-meta">
                  <span className="editor-theme-topic">
                    <i className="topic-dot" style={{ backgroundColor: getCategoryColor(draft.category) }} />
                    {draft.category}
                  </span>
                  <span className={`difficulty difficulty-${draft.difficulty}`}>{draft.difficulty}</span>
                </div>
                <strong>{draft.title.trim() || 'Untitled quiz'}</strong>
                <span className="editor-theme-motif">{draft.coverImageUrl ? `Custom cover · ${activeTheme.name} theme` : `${activeTheme.name} — ${activeTheme.tagline}`}</span>
              </div>
            </div>
            <div className="editor-cover-controls">
              <input
                ref={coverInputRef}
                id="quiz-cover-input"
                type="file"
                accept={ACCEPTED_IMAGE_ATTR}
                disabled={coverBusy}
                className="sr-only-input"
                aria-label={t('Upload quiz cover image')}
                onChange={(event) => void uploadCoverFile(event.target.files?.[0])}
              />
              <label htmlFor="quiz-cover-input" className={`button button-secondary small ${coverBusy ? 'is-disabled' : ''}`}>
                <Icon name="upload" size={14} /> {coverBusy ? t('Uploading…') : draft.coverImageUrl ? t('Replace cover') : t('Upload cover')}
              </label>
              <button
                type="button"
                className="button button-quiet small"
                disabled={coverBusy}
                onClick={() => {
                  setCoverUrlDraft(draft.coverImageUrl ?? '');
                  setCoverError('');
                  setCoverUrlOpen((open) => !open);
                }}
              >
                <Icon name="link" size={14} /> {coverUrlOpen ? t('Cancel') : t('Image URL')}
              </button>
              {draft.coverImageUrl && (
                <button type="button" className="button button-quiet small danger-text" disabled={coverBusy} onClick={removeCover}>
                  <Icon name="trash" size={14} /> {t('Remove')}
                </button>
              )}
            </div>
            {coverUrlOpen && (
              <div className="cover-url-row">
                <input
                  type="url"
                  aria-label={t('Quiz cover image URL')}
                  value={coverUrlDraft}
                  placeholder="https://upload.wikimedia.org/… or Unsplash URL"
                  onChange={(event) => { setCoverUrlDraft(event.target.value); setCoverError(''); }}
                  onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); applyCoverUrl(); } }}
                />
                <button type="button" className="button button-secondary small" onClick={applyCoverUrl}>{t('Use')}</button>
              </div>
            )}
            {coverMeta && !coverBusy && <span className="editor-cover-meta">{coverMeta === 'External HTTPS URL' ? coverMeta : `Optimized · ${coverMeta}`}</span>}
            {!draft.coverImageUrl && !coverError && !coverUrlOpen && <span className="editor-cover-meta">{t('Optional · upload JPEG/PNG/WebP/AVIF or paste any HTTPS image URL')}</span>}
            {coverError && <p className="image-drop-error" role="alert">{coverError}</p>}
          </aside>
        </div>
      </section>
      <div className="editor-workspace">
        <aside className="question-rail">
          <div className="rail-heading">
            <div><span className="eyebrow">{t('YOUR ROUND')}</span><strong>{draft.questions.length} {draft.questions.length === 1 ? 'question' : 'questions'}</strong></div>
            <button className="icon-button add-question" type="button" onClick={addQuestion} aria-label={t('Add question')}><Icon name="plus"/></button>
          </div>
          <div className="question-list">
            {draft.questions.map((question, index) => (
              <div className={`question-rail-row ${selected === index ? 'selected' : ''}`} key={question.id}>
                <button type="button" onClick={() => setSelected(index)}>
                  <span className="rail-number">{String(index + 1).padStart(2, '0')}</span>
                  <span className="rail-question-title">{question.prompt || 'New question'}</span>
                  <span className="rail-question-type">
                    {question.type === 'true_false' ? t('True / False') : question.type.replaceAll('_', ' ')}
                    {question.imageUrl && <img className="rail-question-thumb" src={question.imageThumbUrl || question.imageUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
                  </span>
                </button>
                <div className="rail-row-actions">
                  <button type="button" onClick={() => moveQuestion(index, -1)} aria-label={`Move question ${index + 1} up`} disabled={!index}>↑</button>
                  <button type="button" onClick={() => moveQuestion(index, 1)} aria-label={`Move question ${index + 1} down`} disabled={index === draft.questions.length - 1}>↓</button>
                </div>
              </div>
            ))}
          </div>
          <Button variant="secondary" className="rail-add" type="button" onClick={addQuestion}><Icon name="plus" size={17}/> {t('Add question')}</Button>
          <p className="rail-help">{t('Reorder with the arrows. Each question saves automatically.')}</p>
        </aside>
        <div className="question-editor-area">
          {current ? (
            <section className="question-editor-card">
              <div className="question-editor-top">
                <div>
                  <span className="eyebrow">{t('QUESTION')} {String(selected + 1).padStart(2, '0')}</span>
                  <span className="autosave-inline">{current.timerSeconds}{t('s ·')} {current.points === 'double' ? t('2× points') : current.points === 'none' ? t('no points') : t('standard points')}</span>
                </div>
                <div className="question-tools">
                  <button type="button" className="mobile-preview-toggle" onClick={() => setMobilePreviewOpen((value) => !value)}>
                    <Icon name={mobilePreviewOpen ? t('eyeOff') : 'eye'} size={15} /> {mobilePreviewOpen ? t('Hide preview') : t('Preview')}
                  </button>
                  <button type="button" className="icon-button" onClick={() => duplicateQuestion(selected)} aria-label={t('Duplicate question')}><Icon name="copy" size={17}/></button>
                  <button type="button" className="icon-button danger-icon" onClick={() => removeQuestion(selected)} aria-label={t('Delete question')}><Icon name="trash" size={17}/></button>
                </div>
              </div>
              <label className="prompt-label">
                <span className="label-row">
                  <span>{t('Question prompt')}</span>
                  <span className="char-counter">{current.prompt.length} / 240</span>
                </span>
                <textarea autoFocus value={current.prompt} onChange={(event) => updateQuestion(selected, { prompt: event.target.value })} maxLength={240} rows={3} placeholder={t('Ask something worth thinking about…')} required/>
              </label>
              <div className="type-select-wrap">
                <CustomSelect
                  label={t('Answer style')}
                  value={current.type}
                  options={questionTypeOptions}
                  onChange={changeType}
                  columns={2}
                  menuClassName="type-select-menu"
                  hint={questionTypes.find((type) => type.value === current.type)?.description}
                />
              </div>
              <div className="image-question-upload">
                <ImageDropZone
                  label={current.type === 'image' ? t('Add a question image') : t('Add an image to this question')}
                  hint="Drop an image (JPEG, PNG, WebP or AVIF, optimized automatically) or paste any open-source HTTPS URL below"
                  required={current.type === 'image'}
                  value={(questionUpload?.id === current.id ? questionUpload.preview : null) || current.imageUrl}
                  thumbSrc={current.imageThumbUrl}
                  busy={Boolean(questionUpload?.id === current.id && !questionUpload.error)}
                  statusText={questionUpload?.id === current.id ? questionUpload.status : null}
                  metaText={questionImageMeta[current.id]}
                  error={questionUpload?.id === current.id ? questionUpload.error : null}
                  emptyAlt="Question media preview"
                  onSelectFile={(file) => void uploadQuestionImageFile(current.id, file)}
                  onSetUrl={(url) => setQuestionImageUrl(current.id, url)}
                  onRemove={() => removeQuestionImage(current.id)}
                />
              </div>
              {(current.type === 'multiple_choice' || current.type === 'multi_select' || current.type === 'image' || current.type === 'true_false') && (
                <div className="answer-editor">
                  <div className="answer-editor-heading">
                    <strong>{current.type === 'multi_select' ? t('Mark every correct answer') : t('Mark the correct answer')}</strong>
                    <span>{current.type === 'multi_select' ? t('Select all that apply') : t('Only the host sees this')}</span>
                  </div>
                  <div className="option-edit-list">
                    {previewOptions.map((option, optionIndex) => {
                      const isCorrect = current.type === 'multi_select'
                        ? Array.isArray(current.answer) && current.answer.includes(option.id)
                        : current.answer === option.id;
                      return (
                        <div className={`option-edit-row option-color-${optionIndex} ${isCorrect ? 'is-correct' : ''}`} key={option.id}>
                          <OptionBadge index={optionIndex} shape={option.shape ?? shapeOptions[optionIndex]} label={labels[optionIndex] ?? '•'} size="sm"/>
                          <input aria-label={`Answer option ${optionIndex + 1}`} value={option.text} onChange={(event) => setOption(selected, optionIndex, { text: event.target.value })} maxLength={100}/>
                          <label className="option-correct-toggle" title={t('Mark correct')}>
                            {current.type === 'multi_select' ? (
                              <input type="checkbox" checked={isCorrect} onChange={(event) => { const answers = Array.isArray(current.answer) ? current.answer : []; updateQuestion(selected, { answer: event.target.checked ? [...answers, option.id] : answers.filter((value) => value !== option.id) }); }} aria-label={`Mark ${option.text || `option ${optionIndex + 1}`} correct`}/>
                            ) : (
                              <input type="radio" name={`correct-${current.id}`} checked={isCorrect} onChange={() => updateQuestion(selected, { answer: option.id })} aria-label={`Mark ${option.text || `option ${optionIndex + 1}`} correct`}/>
                            )}
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {current.type === 'type_answer' && (
                <div className="answer-editor">
                  <div className="answer-editor-heading"><strong>{t('Accepted answers')}</strong><span>{t('Case, spaces and accents are normalized.')}</span></div>
                  <label className="accepted-answer-label">
                    {t('Answer or aliases')}
                    <input
                      value={(current.acceptedAnswers ?? ['']).join('|')}
                      onChange={(event) => updateQuestion(selected, { acceptedAnswers: event.target.value.split('|') })}
                      placeholder={t('e.g. New York | NYC')}
                      maxLength={180}
                    />
                    <span className="field-hint">{t('Separate alternate answers with a vertical bar (|).')}</span>
                  </label>
                </div>
              )}
              {current.type === 'number_guess' && (
                <div className="number-answer-row">
                  <label>{t('Correct number')}<input type="number" value={Number(current.answer ?? 0)} onChange={(event) => updateQuestion(selected, { answer: Number(event.target.value) })}/></label>
                  <label>{t('Accept within ±')}<input type="number" min="0" value={current.tolerance ?? 0} onChange={(event) => updateQuestion(selected, { tolerance: Math.max(0, Number(event.target.value)) })}/></label>
                </div>
              )}
              <div className="question-settings">
                <CustomSelect
                  label={t('Timer')}
                  value={current.timerSeconds}
                  options={timerOptions}
                  onChange={(timerSeconds) => updateQuestion(selected, { timerSeconds })}
                />
                <CustomSelect
                  label={t('Points')}
                  value={current.points}
                  options={pointsOptions}
                  onChange={(points) => updateQuestion(selected, { points })}
                />
              </div>
              <label className="explanation-field">
                {t('Explanation after answering')}
                <textarea value={current.explanation ?? ''} onChange={(event) => updateQuestion(selected, { explanation: event.target.value })} maxLength={500} rows={2} placeholder={t('A little context makes the answer stick.')}/>
              </label>
            </section>
          ) : (
            <div className="editor-empty">
              <div className="empty-mark"><Icon name="plus"/></div>
              <h2>{t('Your first question is a good place to start.')}</h2>
              <p>{t('Choose one of six answer styles, or copy our AI prompt for ChatGPT, Claude, or Gemini and import the finished JSON in seconds.')}</p>
              <div className="editor-empty-actions">
                <Button type="button" onClick={addQuestion}><Icon name="plus"/> {t('Add your first question')}</Button>
                <Button type="button" variant="secondary" onClick={() => setAiGuideTab('guide')}><Icon name="spark" size={16}/> {t('Generate with AI (.md)')}</Button>
                <Button type="button" variant="quiet" onClick={() => setAiGuideTab('import')}><Icon name="upload" size={16}/> {t('Paste or import JSON')}</Button>
              </div>
            </div>
          )}
          {current && (
            <aside className={`question-preview-card ${mobilePreviewOpen ? 'is-mobile-open' : ''}`}>
              <span className="eyebrow">{t('PHONE PREVIEW')}</span>
              <div className="phone-preview" style={{ background: `color-mix(in srgb, ${activeTheme.color} 22%, var(--phone-bg, #fffaf0))` }}>
                <div className="phone-preview-banner" style={{ backgroundColor: activeTheme.color }} aria-hidden="true">
                  <ThemeArt id={activeTheme.id} className="phone-preview-art" />
                </div>
                <div className="phone-preview-notch"/>
                <div className="phone-preview-body">
                  <span className="phone-question-count">{String(selected + 1).padStart(2, '0')} / {String(draft.questions.length).padStart(2, '0')} · {activeTheme.name}</span>
                  <h3>{current.prompt || 'Your question will appear here.'}</h3>
                  {((questionUpload?.id === current.id && questionUpload.preview) || current.imageUrl) && (
                    <ProgressiveImage
                      src={(questionUpload?.id === current.id && questionUpload.preview) || current.imageThumbUrl || current.imageUrl!}
                      alt=""
                      className="phone-preview-image"
                      fit="contain"
                      priority
                    />
                  )}
                  <div className="phone-answer-list">
                    {current.options?.slice(0, 4).map((option, index) => (
                      <span className={`preview-answer option-color-${index}`} key={option.id}>
                        <OptionBadge index={index} shape={option.shape} label={labels[index]} size="xs"/>
                        <span>{option.text}</span>
                      </span>
                    ))}
                    {current.type === 'type_answer' && <span className="preview-answer typed-answer">{t('Type your answer…')}</span>}
                    {current.type === 'number_guess' && <span className="preview-answer typed-answer">{t('Enter a number…')}</span>}
                  </div>
                  <span className="phone-timer"><Icon name="clock" size={14}/> {current.timerSeconds}{t('s ·')} {current.points === 'double' ? '2×' : current.points === 'none' ? t('0 pts') : '1×'}</span>
                </div>
              </div>
              <p>{t('What players see with the')} <strong>{activeTheme.name}</strong> {t('theme. Correct answers stay on the host screen.')}</p>
            </aside>
          )}
        </div>
      </div>
      {error && <p className="form-error editor-error" role="alert">{error}</p>}
      <div className="editor-savebar"><span><Icon name="lock" size={16}/> {draft.visibility === 'public' ? t('This quiz will be visible in Discover.') : draft.visibility === 'unlisted' ? t('Anyone with the link can play this quiz.') : t('Drafts are private unless you publish them.')}</span><div>{id && <Button type="button" variant="danger" onClick={() => setQuizToDelete(existing ?? null)}>{t('Delete quiz')}</Button>}<Button disabled={busy}>{busy ? t('Saving…') : id ? t('Save changes') : t('Save quiz')} <Icon name="arrow" size={17}/></Button></div></div>
    </form>
    {id && (quizToDelete || deleteRoute) && <RouteModal
      open={Boolean(quizToDelete)}
      route="delete-quiz"
      onClose={() => setQuizToDelete(null)}
      title={deleteTarget ? <>{t('Delete “')}{deleteTarget.title}”?</> : t('Delete quiz')}
      description={t('This removes the quiz and its questions. The action cannot be undone.')}
      >
      {(close) => <div className="modal-actions">
        <Button type="button" variant="secondary" onClick={close}>{t('Keep quiz')}</Button>
        <Button type="button" variant="danger" disabled={!existing || busy} onClick={() => void deleteQuiz()}>{t('Delete permanently')}</Button>
      </div>}
    </RouteModal>}
    <Suspense fallback={null}>
      <AiQuizGuideModal
        open={Boolean(aiGuideTab)}
        initialTab={aiGuideTab ?? 'guide'}
        currentDraft={draft}
        onApplyImport={applyImportResult}
        onClose={() => setAiGuideTab(null)}
      />
    </Suspense>
  </div>;
}

function slug(value: string) { return value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'quiz'; }
function parseCSV(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let field = ''; let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"' && quoted && text[index + 1] === '"') { field += '"'; index += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { row.push(field.trim()); field = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) { if (char === '\r' && text[index + 1] === '\n') index += 1; row.push(field.trim()); rows.push(row); row = []; field = ''; }
    else field += char;
  }
  if (field || row.length) { row.push(field.trim()); rows.push(row); }
  return rows;
}
