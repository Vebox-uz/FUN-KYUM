import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import useSWR from 'swr';
import { api } from '../lib/api';
import { categories } from '../data/seed';
import { backgrounds } from '../data/backgrounds';
import { Icon } from '../components/Icon';
import { Button, PageTitle } from '../components/UI';
import type { Difficulty, QuestionOption, QuestionType, Quiz, QuizDraft, QuizQuestion } from '../types';

const questionTypes: Array<{ value: QuestionType; label: string; description: string }> = [
  { value: 'multiple_choice', label: 'Multiple choice', description: 'Pick one answer' },
  { value: 'multi_select', label: 'Multi-select', description: 'Pick every correct answer' },
  { value: 'true_false', label: 'True or false', description: 'Two quick choices' },
  { value: 'type_answer', label: 'Type the answer', description: 'Accept spelling variations' },
  { value: 'number_guess', label: 'Number guess', description: 'Closest answer wins' },
  { value: 'image', label: 'Image question', description: 'Picture plus answer choices' }
];
const blankDraft: QuizDraft = { title: '', description: '', category: 'General Knowledge', difficulty: 'easy', visibility: 'private', background: 'orbit', questions: [] };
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

export default function EditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<QuizDraft>(() => loadDraft(`quizblast:draft:${id ?? 'new'}`));
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [quizToDelete, setQuizToDelete] = useState<Quiz | null>(null);
  const { data: existing } = useSWR<Quiz>(id ? `/quizzes/${id}` : null, () => api.quiz(id!), { revalidateOnFocus: false });
  useEffect(() => {
    if (existing) {
      const local = loadDraft(`quizblast:draft:${id}`);
      if (!local.title) setDraft({ title: existing.title, description: existing.description, category: existing.category, difficulty: existing.difficulty, visibility: existing.visibility, background: existing.background ?? 'orbit', questions: existing.questions });
    }
  }, [existing, id]);
  useEffect(() => {
    try { localStorage.setItem(`quizblast:draft:${id ?? 'new'}`, JSON.stringify(draft)); setSaved(true); const timer = window.setTimeout(() => setSaved(false), 1100); return () => window.clearTimeout(timer); }
    catch { setSaved(false); }
  }, [draft, id]);
  const current = draft.questions[selected];
  const previewOptions = useMemo(() => current?.options ?? [], [current]);

  const updateQuestion = (index: number, patch: Partial<QuizQuestion>) => setDraft((value) => ({ ...value, questions: value.questions.map((question, item) => item === index ? { ...question, ...patch } : question) }));
  const changeType = (type: QuestionType) => updateQuestion(selected, createQuestion(type));
  const addQuestion = () => { const next = createQuestion(); setDraft((value) => ({ ...value, questions: [...value.questions, next] })); setSelected(draft.questions.length); };
  const duplicateQuestion = (index: number) => { const copy = { ...draft.questions[index], id: crypto.randomUUID(), prompt: `${draft.questions[index].prompt} (copy)` }; const questions = [...draft.questions]; questions.splice(index + 1, 0, copy); setDraft((value) => ({ ...value, questions })); setSelected(index + 1); };
  const removeQuestion = (index: number) => { const questions = draft.questions.filter((_, item) => item !== index); setDraft((value) => ({ ...value, questions })); setSelected(Math.max(0, Math.min(index, questions.length - 1))); };
  const moveQuestion = (index: number, direction: -1 | 1) => { const to = index + direction; if (to < 0 || to >= draft.questions.length) return; const questions = [...draft.questions]; [questions[index], questions[to]] = [questions[to], questions[index]]; setDraft((value) => ({ ...value, questions })); setSelected(to); };
  const setOption = (index: number, optionIndex: number, patch: Partial<QuestionOption>) => {
    const question = draft.questions[index];
    const options = (question.options ?? []).map((option, i) => i === optionIndex ? { ...option, ...patch } : option);
    updateQuestion(index, { options });
  };
  const imageUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; if (!file) return;
    setError(''); setBusy(true);
    try { const optimized = await optimizeImage(file); const uploaded = await api.uploadImage(optimized); updateQuestion(selected, { imageUrl: uploaded.url }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Image upload failed.'); }
    finally { setBusy(false); event.target.value = ''; }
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
        setDraft((value) => ({ ...value, questions: [...value.questions, ...questions] }));
      } else {
        const parsed = JSON.parse(text) as Partial<QuizDraft>;
        if (!Array.isArray(parsed.questions)) throw new Error('This JSON file must include a questions array.');
        setDraft((value) => ({ ...value, ...parsed, questions: parsed.questions as QuizQuestion[] }));
      }
      setError('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not read that file.'); }
    finally { event.target.value = ''; }
  };
  const exportDraft = () => {
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${slug(draft.title || 'quizblast-draft')}.json`; anchor.click(); URL.revokeObjectURL(url);
  };
  const publish = async (event: FormEvent) => {
    event.preventDefault(); setError('');
    if (draft.title.trim().length < 4) { setError('Give your quiz a title with at least 4 characters.'); return; }
    if (draft.questions.length < 1) { setError('Add at least one question before saving.'); return; }
    if (draft.questions.some((question) => question.prompt.trim().length < 4)) { setError('Every question needs a clear prompt of at least 4 characters.'); return; }
    setBusy(true);
    try {
      const result = id ? await api.updateQuiz(id, { ...draft, title: draft.title.trim() }) : await api.createQuiz({ ...draft, title: draft.title.trim() });
      localStorage.removeItem(`quizblast:draft:${id ?? 'new'}`); navigate(`/quiz/${result.id}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save this quiz.'); }
    finally { setBusy(false); }
  };
  const deleteQuiz = async () => {
    if (!id) return;
    setBusy(true);
    try { await api.deleteQuiz(id); localStorage.removeItem(`quizblast:draft:${id}`); navigate('/me'); }
    catch { setError('Could not delete this quiz.'); }
    finally { setBusy(false); }
  };

  return <div className="editor-page">
    <div className="editor-topline"><Link to={id ? `/quiz/${id}` : '/discover'} className="back-link"><Icon name="back" size={17}/> Exit editor</Link><span className="autosave-status"><i className="save-led"/>{saved ? 'Draft saved on this device' : 'Autosave on'}</span></div>
    <form onSubmit={(event) => void publish(event)}>
      <PageTitle eyebrow={id ? 'QUIZ EDITOR · EDITING' : 'QUIZ EDITOR · NEW DRAFT'} title={id ? 'Tune the good stuff.' : 'Start with a spark.'} description="Shape your round, one question at a time." action={<div className="editor-title-actions"><label className="file-button"><Icon name="upload" size={16}/> Import <input type="file" accept=".json,.csv,application/json,text/csv" onChange={(event) => void importFile(event)}/></label><Button type="button" variant="secondary" onClick={exportDraft}><Icon name="share" size={16}/> Export</Button></div>}/>
      <section className="editor-meta-card"><div className="editor-meta-grid"><label>Quiz title<input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} maxLength={90} placeholder="A title people will remember" required/></label><label>Topic<select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label><label>Difficulty<select value={draft.difficulty} onChange={(event) => setDraft({ ...draft, difficulty: event.target.value as Difficulty })}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option><option value="expert">Expert</option></select></label><label>Who can play?<select value={draft.visibility} onChange={(event) => setDraft({ ...draft, visibility: event.target.value as QuizDraft['visibility'] })}><option value="private">Private — only me</option><option value="unlisted">Unlisted — anyone with a link</option><option value="public">Public — discoverable</option></select></label><label>Room theme<select value={draft.background ?? 'orbit'} onChange={(event) => setDraft({ ...draft, background: event.target.value })}>{backgrounds.map((background) => <option key={background.id} value={background.id}>{background.name}</option>)}</select></label></div><label className="description-field">Description<textarea value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} maxLength={280} rows={2} placeholder="What makes this round worth playing?"/></label></section>
      <div className="editor-workspace"><aside className="question-rail"><div className="rail-heading"><div><span className="eyebrow">YOUR ROUND</span><strong>{draft.questions.length} {draft.questions.length === 1 ? 'question' : 'questions'}</strong></div><button className="icon-button add-question" type="button" onClick={addQuestion} aria-label="Add question"><Icon name="plus"/></button></div><div className="question-list">{draft.questions.map((question, index) => <div className={`question-rail-row ${selected === index ? 'selected' : ''}`} key={question.id}><button type="button" onClick={() => setSelected(index)}><span className="rail-number">{String(index + 1).padStart(2, '0')}</span><span className="rail-question-title">{question.prompt || 'New question'}</span><span className="rail-question-type">{question.type === 'true_false' ? 'T/F' : question.type.replaceAll('_', ' ')}</span></button><div className="rail-row-actions"><button type="button" onClick={() => moveQuestion(index, -1)} aria-label={`Move question ${index + 1} up`} disabled={!index}>↑</button><button type="button" onClick={() => moveQuestion(index, 1)} aria-label={`Move question ${index + 1} down`} disabled={index === draft.questions.length - 1}>↓</button></div></div>)}</div><Button variant="secondary" className="rail-add" type="button" onClick={addQuestion}><Icon name="plus" size={17}/> Add question</Button><p className="rail-help">Reorder with the arrows. Screen readers can navigate each question by name.</p></aside>
        <div className="question-editor-area">{current ? <section className="question-editor-card"><div className="question-editor-top"><div><span className="eyebrow">QUESTION {String(selected + 1).padStart(2, '0')}</span><span className="autosave-inline">{current.timerSeconds}s · {current.points === 'double' ? '2× points' : current.points === 'none' ? 'no points' : 'standard points'}</span></div><div className="question-tools"><button type="button" className="icon-button" onClick={() => duplicateQuestion(selected)} aria-label="Duplicate question"><Icon name="copy" size={17}/></button><button type="button" className="icon-button danger-icon" onClick={() => removeQuestion(selected)} aria-label="Delete question"><Icon name="trash" size={17}/></button></div></div>
          <label className="prompt-label">Question prompt<textarea autoFocus value={current.prompt} onChange={(event) => updateQuestion(selected, { prompt: event.target.value })} maxLength={240} rows={3} placeholder="Ask something worth thinking about…" required/></label>
          <label className="type-select-label">Answer style<select value={current.type} onChange={(event) => changeType(event.target.value as QuestionType)}>{questionTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}</select><span className="field-hint">{questionTypes.find((type) => type.value === current.type)?.description}</span></label>
          {current.type === 'image' && <div className="image-question-upload"><label className="image-drop"><Icon name="upload"/><strong>{current.imageUrl ? 'Replace question image' : 'Add a question image'}</strong><span>JPEG, PNG or WebP · up to 3 MB after optimization</span><input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(event) => void imageUpload(event)}/></label>{current.imageUrl && <img className="question-image-preview" src={current.imageUrl} alt="Question preview" loading="lazy" decoding="async"/>}</div>}
          {(current.type === 'multiple_choice' || current.type === 'multi_select' || current.type === 'image' || current.type === 'true_false') && <div className="answer-editor"><div className="answer-editor-heading"><strong>{current.type === 'multi_select' ? 'Mark every correct answer' : 'Mark the correct answer'}</strong><span>{current.type === 'multi_select' ? 'Select all that apply' : 'Only the host sees this'}</span></div><div className="option-edit-list">{previewOptions.map((option, optionIndex) => <div className={`option-edit-row option-color-${optionIndex}`} key={option.id}><span className={`option-shape shape-${option.shape ?? shapeOptions[optionIndex]}`}>{labels[optionIndex] ?? '•'}</span><input aria-label={`Answer option ${optionIndex + 1}`} value={option.text} onChange={(event) => setOption(selected, optionIndex, { text: event.target.value })} maxLength={100}/>{current.type === 'multi_select' ? <input type="checkbox" checked={Array.isArray(current.answer) && current.answer.includes(option.id)} onChange={(event) => { const answers = Array.isArray(current.answer) ? current.answer : []; updateQuestion(selected, { answer: event.target.checked ? [...answers, option.id] : answers.filter((value) => value !== option.id) }); }} aria-label={`Mark ${option.text || `option ${optionIndex + 1}`} correct`}/> : <input type="radio" name={`correct-${current.id}`} checked={current.answer === option.id} onChange={() => updateQuestion(selected, { answer: option.id })} aria-label={`Mark ${option.text || `option ${optionIndex + 1}`} correct`}/>}</div>)}</div></div>}
          {current.type === 'type_answer' && <div className="answer-editor"><div className="answer-editor-heading"><strong>Accepted answers</strong><span>Case, spaces and accents are normalized.</span></div><label className="accepted-answer-label">Answer or aliases<input value={(current.acceptedAnswers ?? [''])[0]} onChange={(event) => updateQuestion(selected, { acceptedAnswers: event.target.value.split('|').map((item) => item.trim()) })} placeholder="e.g. New York | NYC" maxLength={180}/><span className="field-hint">Separate alternate answers with a vertical bar.</span></label></div>}
          {current.type === 'number_guess' && <div className="number-answer-row"><label>Correct number<input type="number" value={Number(current.answer ?? 0)} onChange={(event) => updateQuestion(selected, { answer: Number(event.target.value) })}/></label><label>Accept within ±<input type="number" min="0" value={current.tolerance ?? 0} onChange={(event) => updateQuestion(selected, { tolerance: Math.max(0, Number(event.target.value)) })}/></label></div>}
          <div className="question-settings"><label>Timer<select value={current.timerSeconds} onChange={(event) => updateQuestion(selected, { timerSeconds: Number(event.target.value) })}>{[5, 10, 15, 20, 30, 45, 60, 90, 120].map((seconds) => <option key={seconds} value={seconds}>{seconds} seconds</option>)}</select></label><label>Points<select value={current.points} onChange={(event) => updateQuestion(selected, { points: event.target.value as QuizQuestion['points'] })}><option value="standard">Standard</option><option value="double">Double</option><option value="none">No points</option></select></label></div>
          <label className="explanation-field">Explanation after answering<textarea value={current.explanation ?? ''} onChange={(event) => updateQuestion(selected, { explanation: event.target.value })} maxLength={500} rows={2} placeholder="A little context makes the answer stick."/></label>
        </section> : <div className="editor-empty"><div className="empty-mark"><Icon name="plus"/></div><h2>Your first question is a good place to start.</h2><p>Choose one of six answer styles. Every question can have its own timer and point setting.</p><Button type="button" onClick={addQuestion}><Icon name="plus"/> Add your first question</Button></div>}
        {current && <aside className="question-preview-card"><span className="eyebrow">PHONE PREVIEW</span><div className="phone-preview"><div className="phone-preview-notch"/><span className="phone-question-count">{String(selected + 1).padStart(2, '0')} / {String(draft.questions.length).padStart(2, '0')}</span><h3>{current.prompt || 'Your question will appear here.'}</h3>{current.imageUrl && <img src={current.imageUrl} alt=""/>}<div className="phone-answer-list">{current.options?.slice(0, 4).map((option, index) => <span className={`preview-answer option-color-${index}`} key={option.id}><i className={`option-shape shape-${option.shape}`}>{labels[index]}</i>{option.text}</span>)}{current.type === 'type_answer' && <span className="preview-answer typed-answer">Type your answer…</span>}{current.type === 'number_guess' && <span className="preview-answer typed-answer">Enter a number…</span>}</div><span className="phone-timer"><Icon name="clock" size={14}/> {current.timerSeconds}s</span></div><p>What players see. Correct answers stay on the host side.</p></aside>}
        </div>
      </div>
      {error && <p className="form-error editor-error" role="alert">{error}</p>}
      <div className="editor-savebar"><span><Icon name="lock" size={15}/> {draft.visibility === 'public' ? 'This quiz will be visible in Discover.' : 'Drafts are private unless you publish them.'}</span><div>{id && <Button type="button" variant="danger" onClick={() => setQuizToDelete(existing ?? null)}>Delete quiz</Button>}<Button disabled={busy}>{busy ? 'Saving…' : id ? 'Save changes' : 'Save quiz'} <Icon name="arrow" size={17}/></Button></div></div>
    </form>
    {quizToDelete && <div className="modal-backdrop" role="presentation" onClick={() => setQuizToDelete(null)}><section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="delete-title" onClick={(event) => event.stopPropagation()}><span className="eyebrow">ONE LAST CHECK</span><h2 id="delete-title">Delete “{quizToDelete.title}”?</h2><p>This removes the quiz and its questions. The action cannot be undone.</p><div><Button type="button" variant="secondary" onClick={() => setQuizToDelete(null)}>Keep quiz</Button><Button type="button" variant="danger" onClick={() => void deleteQuiz()}>Delete permanently</Button></div></section></div>}
  </div>;
}

async function optimizeImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type) || file.size > 12 * 1024 * 1024) throw new Error('Choose a JPEG, PNG, WebP or AVIF image under 12 MB before compression.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas'); canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Image processing is not available in this browser.');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82));
  if (!blob) throw new Error('Could not compress this image.');
  return new File([blob], `${slug(file.name.replace(/\.[^.]+$/, '') || 'quiz-image')}.webp`, { type: 'image/webp' });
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
