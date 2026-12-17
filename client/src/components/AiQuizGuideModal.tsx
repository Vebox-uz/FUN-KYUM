import { useEffect, useId, useState, type ChangeEvent, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import promptEn from '../../../docs/AI_QUIZ_PROMPT.md?raw';
import promptUz from '../../../docs/AI_QUIZ_PROMPT_UZ.md?raw';
import { parseImportedQuizJson, SAMPLE_IMPORT_QUIZ, type ImportResult } from '../lib/quizImport';
import type { QuizDraft } from '../types';
import { Icon } from './Icon';
import { Button, OptionBadge } from './UI';

export type AiGuideTab = 'guide' | 'prompt' | 'import';

type ExampleCard = {
  type: string;
  title: string;
  badge: string;
  rule: string;
  image?: string;
  prompt: string;
  preview: 'mcq' | 'multi' | 'tf' | 'text' | 'number' | 'image';
  snippet: string;
};

const EXAMPLES: ExampleCard[] = [
  {
    type: 'multiple_choice',
    title: 'Single choice',
    badge: '1 correct · 2–4 options',
    rule: 'answer is one option ID (e.g. "b"). Optional imageUrl supported.',
    image: '/images/demo-space.jpg',
    prompt: 'Which planet has the largest volcano, Olympus Mons?',
    preview: 'mcq',
    snippet: JSON.stringify({
      type: 'multiple_choice',
      prompt: 'Which planet has Olympus Mons?',
      options: [
        { id: 'a', text: 'Venus', shape: 'circle' },
        { id: 'b', text: 'Mars', shape: 'diamond' }
      ],
      answer: 'b'
    }, null, 2)
  },
  {
    type: 'multi_select',
    title: 'Multiple select',
    badge: '2+ correct · array answer',
    rule: 'answer is an array of option IDs (e.g. ["a", "c"]).',
    image: '/images/demo-nature.jpg',
    prompt: 'Select ALL of the gas giant planets below.',
    preview: 'multi',
    snippet: JSON.stringify({
      type: 'multi_select',
      prompt: 'Select ALL gas giant planets.',
      answer: ['a', 'c'],
      points: 'double'
    }, null, 2)
  },
  {
    type: 'true_false',
    title: 'True / False',
    badge: 'Exactly 2 options',
    rule: 'answer is "true" or "false" as a string (not a boolean).',
    image: '/images/demo-brain.jpg',
    prompt: 'Sound waves travel freely through the vacuum of space.',
    preview: 'tf',
    snippet: JSON.stringify({
      type: 'true_false',
      options: [
        { id: 'true', text: 'True' },
        { id: 'false', text: 'False' }
      ],
      answer: 'false'
    }, null, 2)
  },
  {
    type: 'type_answer',
    title: 'Type the answer',
    badge: 'Free text + aliases',
    rule: 'Omit options. Provide acceptedAnswers[] (case & accents ignored).',
    image: '/images/demo-word.jpg',
    prompt: "Name Earth's closest natural satellite.",
    preview: 'text',
    snippet: JSON.stringify({
      type: 'type_answer',
      answer: 'Moon',
      acceptedAnswers: ['Moon', 'The Moon', 'Luna']
    }, null, 2)
  },
  {
    type: 'number_guess',
    title: 'Number guess',
    badge: 'Numeric + ±tolerance',
    rule: 'Omit options. answer is a JSON number; tolerance is ≥ 0.',
    image: '/images/demo-history.jpg',
    prompt: 'In what year did humans first land on the Moon?',
    preview: 'number',
    snippet: JSON.stringify({
      type: 'number_guess',
      answer: 1969,
      tolerance: 0
    }, null, 2)
  },
  {
    type: 'image',
    title: 'Image question',
    badge: 'HTTPS image required',
    rule: 'Any direct public https:// URL (Wikimedia, Unsplash, Pexels, Pixabay, ImgBB).',
    image: '/images/demo-world.jpg',
    prompt: 'Which mission captured this iconic Blue Marble photograph?',
    preview: 'image',
    snippet: JSON.stringify({
      type: 'image',
      imageUrl: 'https://upload.wikimedia.org/...',
      answer: 'a'
    }, null, 2)
  }
];

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function AiQuizGuideModal({
  initialTab = 'guide',
  currentDraft,
  onApplyImport,
  onClose
}: {
  initialTab?: AiGuideTab;
  currentDraft: QuizDraft;
  onApplyImport: (result: ImportResult) => void;
  onClose: () => void;
}) {
  const fileInputId = useId();
  const [tab, setTab] = useState<AiGuideTab>(initialTab);
  const [promptLang, setPromptLang] = useState<'en' | 'uz'>('en');
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<'replace' | 'append'>(currentDraft.questions.length ? 'append' : 'replace');
  const [rawJson, setRawJson] = useState('');
  const [draggingFile, setDraggingFile] = useState(false);
  const [importError, setImportError] = useState('');
  const [preview, setPreview] = useState<ImportResult | null>(null);

  const activePrompt = promptLang === 'en' ? promptEn : promptUz;
  const activeFilename = promptLang === 'en' ? 'quizblast-ai-prompt.md' : 'quizblast-ai-prompt-uz.md';

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  useEffect(() => {
    const trimmed = rawJson.trim();
    if (!trimmed) {
      setPreview(null);
      return;
    }
    try {
      setPreview(parseImportedQuizJson(trimmed, currentDraft, mode));
      setImportError('');
    } catch {
      setPreview(null);
    }
  }, [rawJson, mode, currentDraft]);

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(activePrompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const area = document.createElement('textarea');
      area.value = activePrompt;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const downloadPrompt = () => downloadTextFile(activeFilename, activePrompt, 'text/markdown;charset=utf-8');
  const downloadSample = () => downloadTextFile('quizblast-sample-quiz.json', JSON.stringify(SAMPLE_IMPORT_QUIZ, null, 2) + '\n', 'application/json;charset=utf-8');

  const readJsonFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      setRawJson(text);
      setImportError('');
      setPreview(parseImportedQuizJson(text, currentDraft, mode));
    } catch (cause) {
      setPreview(null);
      setImportError(cause instanceof Error ? cause.message : 'Could not read that JSON file.');
    }
  };

  const handleJsonFile = async (event: ChangeEvent<HTMLInputElement>) => {
    await readJsonFile(event.target.files?.[0]);
    event.target.value = '';
  };

  const handleJsonDrop = async (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDraggingFile(false);
    await readJsonFile(event.dataTransfer.files?.[0]);
  };

  const runImport = () => {
    setImportError('');
    try {
      const result = parseImportedQuizJson(rawJson, currentDraft, mode);
      setPreview(result);
      onApplyImport(result);
      onClose();
    } catch (cause) {
      setPreview(null);
      setImportError(cause instanceof Error ? cause.message : 'Could not import that JSON.');
    }
  };

  const modal = (
    <div className="modal-backdrop ai-modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="ai-guide-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-guide-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="ai-guide-header">
          <div className="ai-guide-header-copy">
            <span className="eyebrow">TEACHER AI ASSISTANT · NO API KEY NEEDED</span>
            <h2 id="ai-guide-title">Create a quiz with ChatGPT, Claude or Gemini</h2>
            <p>
              Copy or download our structured <code>.md</code> prompt. The AI asks what question types you want,
              optionally adds open-source image URLs, and builds a ready-to-import JSON file.
            </p>
          </div>
          <button type="button" className="icon-button ai-guide-close" aria-label="Close AI guide" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </header>

        <nav className="ai-guide-tabs" role="tablist" aria-label="AI quiz workflow">
          <button type="button" role="tab" aria-selected={tab === 'guide'} className={tab === 'guide' ? 'is-active' : ''} onClick={() => setTab('guide')}>
            <Icon name="info" size={16} /> Guide &amp; Examples
          </button>
          <button type="button" role="tab" aria-selected={tab === 'prompt'} className={tab === 'prompt' ? 'is-active' : ''} onClick={() => setTab('prompt')}>
            <Icon name="spark" size={16} /> AI Prompt (.md)
          </button>
          <button type="button" role="tab" aria-selected={tab === 'import'} className={tab === 'import' ? 'is-active' : ''} onClick={() => setTab('import')}>
            <Icon name="upload" size={16} /> Import JSON
          </button>
        </nav>

        <div className="ai-guide-body">
          {tab === 'guide' && (
            <div className="ai-guide-panel">
              <ol className="ai-steps">
                <li>
                  <span className="ai-step-num">1</span>
                  <div>
                    <strong>Copy or download the <code>.md</code> prompt</strong>
                    <p>Available in English and O‘zbekcha. It teaches any AI every QuizBlast rule and field limit.</p>
                  </div>
                </li>
                <li>
                  <span className="ai-step-num">2</span>
                  <div>
                    <strong>Paste into your favorite AI &amp; reply</strong>
                    <p>The AI interviews you first: topic, grade level, language, count, <strong>which of the 6 question types</strong> to include, and whether to add images.</p>
                  </div>
                </li>
                <li>
                  <span className="ai-step-num">3</span>
                  <div>
                    <strong>Download the <code>.json</code> or copy the code</strong>
                    <p>ChatGPT or Claude returns a downloadable <code>.json</code> file alongside a clean JSON code block.</p>
                  </div>
                </li>
                <li>
                  <span className="ai-step-num">4</span>
                  <div>
                    <strong>Import, review &amp; save</strong>
                    <p>Upload the file or paste the JSON here. Tweak any slide, swap an image if you like, and click <strong>Save quiz</strong>.</p>
                  </div>
                </li>
              </ol>

              <div className="ai-quick-card">
                <div className="ai-quick-top">
                  <div>
                    <strong>Ready-to-use prompt</strong>
                    <span>Choose your prompt language, then copy or download the <code>.md</code> file.</span>
                  </div>
                  <div className="ai-lang-switch" role="group" aria-label="Prompt language">
                    <button type="button" className={promptLang === 'en' ? 'is-active' : ''} aria-pressed={promptLang === 'en'} onClick={() => setPromptLang('en')}>
                      English
                    </button>
                    <button type="button" className={promptLang === 'uz' ? 'is-active' : ''} aria-pressed={promptLang === 'uz'} onClick={() => setPromptLang('uz')}>
                      O‘zbekcha
                    </button>
                  </div>
                </div>
                <div className="ai-quick-actions">
                  <Button type="button" onClick={() => void copyPrompt()}>
                    <Icon name={copied ? 'check' : 'copy'} size={16} /> {copied ? 'Prompt copied!' : 'Copy AI prompt (.md)'}
                  </Button>
                  <Button type="button" variant="secondary" onClick={downloadPrompt}>
                    <Icon name="share" size={16} /> Download {activeFilename}
                  </Button>
                  <Button type="button" variant="secondary" onClick={downloadSample}>
                    <Icon name="image" size={16} /> Sample .json (all 6 types)
                  </Button>
                  <Button type="button" variant="quiet" onClick={() => setTab('prompt')}>
                    View full prompt <Icon name="arrow" size={15} />
                  </Button>
                </div>
              </div>

              <div className="ai-image-callout">
                <span className="ai-callout-icon" aria-hidden="true">
                  <Icon name="globe" size={20} />
                </span>
                <div>
                  <strong>External open-source image URLs work automatically</strong>
                  <p>
                    You don’t need to upload every photo to our server. Both <code>coverImageUrl</code> and per-question <code>imageUrl</code> accept direct public <code>https://</code> image links from <strong>Wikimedia Commons</strong>, <strong>Unsplash</strong>, <strong>Pexels</strong>, <strong>Pixabay</strong>, or <strong>NASA</strong>. You can still upload local photos anytime to optimize them for slow internet.
                  </p>
                </div>
              </div>

              <div className="ai-examples-head">
                <span className="eyebrow">VISUAL EXAMPLES</span>
                <h3>All 6 supported question types</h3>
                <p>See how each format appears to players, or expand any card to inspect its JSON shape.</p>
              </div>

              <div className="ai-example-grid">
                {EXAMPLES.map((ex) => (
                  <article key={ex.type} className="ai-example-card">
                    <div className="ai-example-top">
                      <div>
                        <code>{ex.type}</code>
                        <h4>{ex.title}</h4>
                      </div>
                      <span className="ai-example-badge">{ex.badge}</span>
                    </div>
                    <div className="ai-example-stage">
                      {ex.image && (
                        <div className="ai-example-media">
                          <img src={ex.image} alt={`${ex.title} visual example`} loading="lazy" />
                        </div>
                      )}
                      <p className="ai-example-prompt">{ex.prompt}</p>
                      {ex.preview === 'mcq' && (
                        <div className="ai-mini-options">
                          <span><OptionBadge index={0} shape="circle" size="xs" /> Venus</span>
                          <span className="is-right"><OptionBadge index={1} shape="diamond" size="xs" /> Mars</span>
                        </div>
                      )}
                      {ex.preview === 'multi' && (
                        <div className="ai-mini-options">
                          <span className="is-right"><OptionBadge index={0} shape="circle" size="xs" /> Jupiter</span>
                          <span><OptionBadge index={1} shape="diamond" size="xs" /> Mars</span>
                          <span className="is-right"><OptionBadge index={2} shape="triangle" size="xs" /> Saturn</span>
                          <span><OptionBadge index={3} shape="square" size="xs" /> Earth</span>
                        </div>
                      )}
                      {ex.preview === 'tf' && (
                        <div className="ai-mini-options">
                          <span><OptionBadge index={0} shape="circle" size="xs" /> True</span>
                          <span className="is-right"><OptionBadge index={1} shape="square" size="xs" /> False</span>
                        </div>
                      )}
                      {ex.preview === 'text' && (
                        <div className="ai-mini-input">
                          <span>Moon</span>
                          <small>Also accepts: The Moon, Luna</small>
                        </div>
                      )}
                      {ex.preview === 'number' && (
                        <div className="ai-mini-input">
                          <span>1969</span>
                          <small>Tolerance: ±0</small>
                        </div>
                      )}
                      {ex.preview === 'image' && (
                        <div className="ai-mini-options">
                          <span className="is-right"><OptionBadge index={0} shape="circle" size="xs" /> Apollo 17</span>
                          <span><OptionBadge index={1} shape="diamond" size="xs" /> Voyager 1</span>
                        </div>
                      )}
                    </div>
                    <p className="ai-example-rule">{ex.rule}</p>
                    <details className="ai-example-json-wrap">
                      <summary>View JSON snippet</summary>
                      <pre className="ai-example-json">{ex.snippet}</pre>
                    </details>
                  </article>
                ))}
              </div>
            </div>
          )}

          {tab === 'prompt' && (
            <div className="ai-prompt-panel">
              <div className="ai-prompt-toolbar">
                <div className="ai-lang-switch" role="group" aria-label="Prompt language">
                  <button type="button" className={promptLang === 'en' ? 'is-active' : ''} aria-pressed={promptLang === 'en'} onClick={() => setPromptLang('en')}>
                    English (Recommended)
                  </button>
                  <button type="button" className={promptLang === 'uz' ? 'is-active' : ''} aria-pressed={promptLang === 'uz'} onClick={() => setPromptLang('uz')}>
                    O‘zbekcha
                  </button>
                </div>
                <div className="ai-prompt-buttons">
                  <Button type="button" onClick={() => void copyPrompt()}>
                    <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? 'Copied!' : 'Copy prompt'}
                  </Button>
                  <Button type="button" variant="secondary" onClick={downloadPrompt}>
                    <Icon name="share" size={15} /> Download .md
                  </Button>
                  <Button type="button" variant="secondary" onClick={downloadSample}>
                    Download sample .json
                  </Button>
                </div>
              </div>
              <div className="ai-prompt-pills" aria-hidden="true">
                <span>Interviews teacher first</span>
                <span>Asks which question types</span>
                <span>Open-source HTTPS image URLs</span>
                <span>All 16 categories &amp; 20 themes</span>
                <span>Downloadable .json output</span>
              </div>
              <pre className="ai-prompt-code">{activePrompt}</pre>
            </div>
          )}

          {tab === 'import' && (
            <div className="ai-import-panel">
              <div className="ai-import-controls">
                <div className="ai-lang-switch" role="group" aria-label="Import mode">
                  <button type="button" className={mode === 'replace' ? 'is-active' : ''} aria-pressed={mode === 'replace'} onClick={() => setMode('replace')}>
                    Replace current draft
                  </button>
                  <button type="button" className={mode === 'append' ? 'is-active' : ''} aria-pressed={mode === 'append'} onClick={() => setMode('append')}>
                    Append to questions ({currentDraft.questions.length})
                  </button>
                </div>
                <Button type="button" variant="quiet" onClick={() => { setRawJson(JSON.stringify(SAMPLE_IMPORT_QUIZ, null, 2)); setImportError(''); }}>
                  <Icon name="spark" size={15} /> Load 6-type sample JSON
                </Button>
              </div>

              <label
                htmlFor={fileInputId}
                className={`ai-import-dropzone ${draggingFile ? 'is-dragging' : ''}`}
                onDragOver={(event) => { event.preventDefault(); setDraggingFile(true); }}
                onDragLeave={() => setDraggingFile(false)}
                onDrop={(event) => void handleJsonDrop(event)}
              >
                <span className="ai-callout-icon" aria-hidden="true">
                  <Icon name="upload" size={20} />
                </span>
                <div>
                  <strong>Drop a <code>.json</code> file here, or click to browse</strong>
                  <span>Supports full QuizBlast quizzes or a plain array of questions.</span>
                </div>
                <input id={fileInputId} type="file" accept=".json,.txt,application/json,text/plain" className="sr-only-input" onChange={(event) => void handleJsonFile(event)} />
              </label>

              <label className="ai-import-textarea-label">
                <span>Or paste JSON directly (markdown <code>```json</code> fences are stripped automatically)</span>
                <textarea
                  rows={12}
                  value={rawJson}
                  onChange={(event) => {
                    setRawJson(event.target.value);
                    setImportError('');
                  }}
                  placeholder={'{\n  "title": "My AI-generated quiz",\n  "category": "Science",\n  "difficulty": "medium",\n  "questions": [ ... ]\n}'}
                />
              </label>

              {preview && (
                <div className="ai-import-preview" role="status">
                  <Icon name="check" size={18} />
                  <div>
                    <strong>Ready to import:</strong> {preview.importedCount} {preview.importedCount === 1 ? 'question' : 'questions'}
                    {mode === 'replace' ? ` — “${preview.draft.title}”` : ' will be added to this quiz'}.
                    {preview.warnings.length > 0 && (
                      <ul>
                        {preview.warnings.map((w, i) => <li key={i}>{w}</li>)}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {importError && <p className="form-error" role="alert">{importError}</p>}

              <div className="ai-import-footer">
                <Button type="button" variant="quiet" onClick={() => setTab('guide')}>
                  <Icon name="back" size={15} /> Back to guide
                </Button>
                <div className="ai-import-footer-right">
                  <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
                  <Button type="button" disabled={!rawJson.trim()} onClick={runImport}>
                    <Icon name="check" size={15} /> Import into editor
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
