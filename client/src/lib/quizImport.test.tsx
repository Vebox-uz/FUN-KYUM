import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import promptEn from '../../../docs/AI_QUIZ_PROMPT.md?raw';
import promptUz from '../../../docs/AI_QUIZ_PROMPT_UZ.md?raw';
import { isValidPublicImageUrl } from './images';
import { parseImportedQuizJson, SAMPLE_IMPORT_QUIZ, sanitizeDraftForApi } from './quizImport';
import type { QuizDraft } from '../types';
import EditorPage from '../pages/EditorPage';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const emptyDraft: QuizDraft = {
  title: '',
  description: '',
  category: 'General Knowledge',
  difficulty: 'easy',
  visibility: 'private',
  background: 'orbit',
  questions: []
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('external HTTPS image URL validation', () => {
  it('accepts public HTTPS image URLs including open-source hosts and imgbb', () => {
    expect(isValidPublicImageUrl('https://upload.wikimedia.org/wikipedia/commons/thumb/9/97/The_Earth_seen_from_Apollo_17.jpg/640px-The_Earth_seen_from_Apollo_17.jpg')).toBe(true);
    expect(isValidPublicImageUrl('https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1200&q=80')).toBe(true);
    expect(isValidPublicImageUrl('https://images.pexels.com/photos/414612/pexels-photo-414612.jpeg')).toBe(true);
    expect(isValidPublicImageUrl('https://cdn.pixabay.com/photo/2020/01/01/cat.jpg')).toBe(true);
    expect(isValidPublicImageUrl('https://i.ibb.co/abc/photo.webp')).toBe(true);
  });

  it('rejects insecure, private, local, credentialed, or malformed URLs', () => {
    for (const bad of [
      '',
      'http://upload.wikimedia.org/a.jpg',
      'https://localhost/a.jpg',
      'https://server.local/a.jpg',
      'https://intranet/a.jpg',
      'https://127.0.0.1/a.jpg',
      'https://10.0.0.1/a.jpg',
      'https://172.16.5.4/a.jpg',
      'https://192.168.1.1/a.jpg',
      'https://169.254.169.254/latest',
      'https://100.64.0.1/a.jpg',
      'https://[::1]/a.jpg',
      'https://[fe80::1]/a.jpg',
      'https://[fc00::1]/a.jpg',
      'https://user:pass@example.com/a.jpg',
      'https://example.com:8443/a.jpg',
      'https://example.com/a b.jpg',
      'https://example.com/a"b.jpg',
      'https://example.com/',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      `https://example.com/${'a'.repeat(2040)}.jpg`
    ]) {
      expect(isValidPublicImageUrl(bad), `expected reject: ${bad}`).toBe(false);
    }
  });
});

describe('AI quiz JSON import & markdown prompts', () => {
  it('parses the 6-type sample quiz cleanly with zero warnings and assigns valid UUIDs', () => {
    const result = parseImportedQuizJson(JSON.stringify(SAMPLE_IMPORT_QUIZ), emptyDraft, 'replace');
    expect(result.warnings).toEqual([]);
    expect(result.importedCount).toBe(6);
    expect(result.draft.questions.map((q) => q.type)).toEqual([
      'multiple_choice',
      'multi_select',
      'true_false',
      'type_answer',
      'number_guess',
      'image'
    ]);
    expect(result.draft.coverImageUrl).toMatch(/^https:\/\/upload\.wikimedia\.org\//);
    for (const q of result.draft.questions) {
      expect(q.id).toMatch(UUID_RE);
    }
  });

  it('strips markdown fences, normalizes AI quirks, drops unsafe URLs with warnings, and removes unknown keys', () => {
    const messy = [
      'Here is your quiz:',
      '```json',
      JSON.stringify({
        title: 'AI Messy Quiz',
        extraField: 'should-be-stripped',
        category: 'science',
        difficulty: 'HARD',
        background: 'ocean',
        coverImageUrl: 'http://insecure.example/cover.jpg',
        questions: [
          {
            id: 'q1',
            type: 'mcq',
            prompt: 'Which gas do plants absorb during photosynthesis?',
            options: ['Oxygen', 'Carbon dioxide', 'Nitrogen', 'Argon'],
            answer: 'B',
            note: 'unknown'
          },
          {
            type: 'boolean',
            prompt: 'Water freezes at zero degrees Celsius at sea level.',
            answer: true
          },
          {
            type: 'short_answer',
            prompt: 'Capital city of Uzbekistan?',
            answer: 'Tashkent',
            imageUrl: 'https://images.unsplash.com/photo-1596484552834-6a58f850e0a1?w=800'
          },
          {
            type: 'numeric',
            prompt: 'How many minutes are in an hour?',
            answer: '60',
            tolerance: 0
          }
        ]
      }),
      '```'
    ].join('\n');

    const result = parseImportedQuizJson(messy, emptyDraft, 'replace');
    expect(result.importedCount).toBe(4);
    expect(result.draft.category).toBe('Science');
    expect(result.draft.difficulty).toBe('hard');
    expect(result.draft.coverImageUrl).toBeUndefined();
    expect(result.warnings.some((w) => /cover image URL was skipped/i.test(w))).toBe(true);
    expect(result.draft.questions[0].type).toBe('multiple_choice');
    expect(result.draft.questions[0].answer).toBe('b');
    expect(result.draft.questions[1].type).toBe('true_false');
    expect(result.draft.questions[1].answer).toBe('true');
    expect(result.draft.questions[2].acceptedAnswers).toEqual(['Tashkent']);
    expect(result.draft.questions[2].imageUrl).toMatch(/^https:\/\/images\.unsplash\.com\//);
    expect(result.draft.questions[3].answer).toBe(60);

    const apiPayload = sanitizeDraftForApi({ ...result.draft, extra: 1 } as QuizDraft);
    expect('extra' in apiPayload).toBe(false);
    expect('note' in apiPayload.questions[0]).toBe(false);
    expect(apiPayload.questions[0].id).toMatch(UUID_RE);
  });

  it('both English and Uzbek .md prompts include interview steps, all 6 types, image rules, and a valid embedded JSON example', () => {
    for (const [label, md] of [['en', promptEn], ['uz', promptUz]] as const) {
      for (const qType of ['multiple_choice', 'multi_select', 'true_false', 'type_answer', 'number_guess', 'image']) {
        expect(md, `${label} missing ${qType}`).toContain(qType);
      }
      expect(md, `${label} missing upload.wikimedia.org`).toContain('upload.wikimedia.org');
      const match = /```json\s*\n([\s\S]*?)\n```/.exec(md);
      expect(match, `${label} missing json example`).not.toBeNull();
      const parsed = parseImportedQuizJson(match![1], emptyDraft, 'replace');
      expect(parsed.importedCount, `${label} example count`).toBe(6);
      expect(parsed.warnings, `${label} example warnings`).toEqual([]);
    }
    expect(promptEn).toMatch(/Do NOT output JSON yet/i);
    expect(promptUz).toMatch(/Hali JSON chiqarma/i);
  });

  it('opens the AI Prompt & Guide modal in EditorPage, switches prompt languages, and imports JSON with external URLs', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/create']}>
        <Routes><Route path="/create" element={<EditorPage />} /></Routes>
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: /AI Prompt & Guide/i }));
    expect(await screen.findByRole('heading', { name: /Create a quiz with ChatGPT/i })).toBeInTheDocument();
    expect(screen.getByText(/All 6 supported question types/i)).toBeInTheDocument();

    // Reopening through the import action must select its requested tab even
    // though the route-aware component stays mounted while closed.
    await user.click(screen.getByRole('button', { name: 'Close AI guide' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Paste or import JSON/i }));
    expect(await screen.findByRole('tab', { name: /Import JSON/i })).toHaveAttribute('aria-selected', 'true');

    await user.click(screen.getByRole('tab', { name: /AI Prompt \(\.md\)/i }));
    expect(screen.getByText(/QuizBlast AI Quiz Generator Prompt/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'O‘zbekcha' }));
    expect(screen.getByText(/AI orqali test yaratish promti/)).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Import JSON/i }));
    await user.click(screen.getByRole('button', { name: /Load 6-type sample JSON/i }));
    await user.click(screen.getByRole('button', { name: /Import into editor/i }));

    expect(await screen.findByText(/Imported 6 questions into “Earth & Sky Sampler”/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue('Earth & Sky Sampler')).toBeInTheDocument();
    expect(screen.getByText('6 questions')).toBeInTheDocument();
  });
});
