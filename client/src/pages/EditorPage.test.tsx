import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import EditorPage from './EditorPage';
import { api } from '../lib/api';
import { backgrounds } from '../data/backgrounds';
import type { Quiz } from '../types';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  document.body.style.overflow = '';
});

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}</output>;
}

describe('EditorPage', () => {
  it('uses custom selects with room theme visual examples and no native <select> tags', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <MemoryRouter initialEntries={['/create']}>
        <Routes><Route path="/create" element={<EditorPage />} /></Routes>
      </MemoryRouter>
    );

    expect(container.querySelectorAll('select')).toHaveLength(0);

    await user.click(screen.getByRole('combobox', { name: 'Room theme' }));
    expect(screen.getAllByRole('option')).toHaveLength(backgrounds.length);
    expect(screen.getByText('Layered evening sun')).toBeInTheDocument();

    await user.click(screen.getByRole('option', { name: /Sunset/ }));
    expect(screen.getByText('Sunset — Layered evening sun')).toBeInTheDocument();
  });

  it('preserves question prompt when switching answer style and keeps type_answer aliases', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/create']}>
        <Routes><Route path="/create" element={<EditorPage />} /></Routes>
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: 'Add your first question' }));
    const prompt = screen.getByLabelText(/Question prompt/i);
    await user.type(prompt, 'Which city is called the Big Apple?');

    await user.click(screen.getByRole('combobox', { name: 'Answer style' }));
    await user.click(screen.getByRole('option', { name: /Type the answer/ }));

    expect(screen.getByLabelText(/Question prompt/i)).toHaveValue('Which city is called the Big Apple?');

    const aliases = screen.getByLabelText(/Answer or aliases/i);
    await user.type(aliases, 'New York | NYC');
    expect(aliases).toHaveValue('New York | NYC');
  });

  it('uploads a quiz cover and per-question image on any question type, preserving it across type switches', async () => {
    const user = userEvent.setup();
    const uploadSpy = vi.spyOn(api, 'uploadImage')
      .mockResolvedValueOnce({
        url: 'https://i.ibb.co/c/cover.jpg',
        mediumUrl: 'https://i.ibb.co/c/cover-med.jpg',
        width: 1280,
        height: 720,
        bytes: 112000,
        mimeType: 'image/jpeg'
      })
      .mockResolvedValueOnce({
        url: 'https://i.ibb.co/q/slide1.webp',
        mediumUrl: 'https://i.ibb.co/q/slide1-med.webp',
        width: 960,
        height: 600,
        bytes: 48000,
        mimeType: 'image/webp'
      });

    const { container } = render(
      <MemoryRouter initialEntries={['/create']}>
        <Routes><Route path="/create" element={<EditorPage />} /></Routes>
      </MemoryRouter>
    );

    const coverInput = screen.getByLabelText('Upload quiz cover image') as HTMLInputElement;
    await user.upload(coverInput, new File(['jpgdata'], 'cover.jpg', { type: 'image/jpeg' }));
    await waitFor(() => expect(uploadSpy).toHaveBeenNthCalledWith(1, expect.any(File), 'cover'));
    expect(screen.getByText(/Optimized · 1280×720/)).toBeInTheDocument();

    // Multiple-choice question also gets the Kahoot-style media uploader.
    await user.click(screen.getByRole('button', { name: 'Add your first question' }));
    const questionFileInput = container.querySelector('.image-drop-zone input[type="file"]') as HTMLInputElement;
    expect(questionFileInput).not.toBeNull();
    await user.upload(questionFileInput, new File(['pngdata'], 'slide1.png', { type: 'image/png' }));
    await waitFor(() => expect(uploadSpy).toHaveBeenNthCalledWith(2, expect.any(File), 'question'));
    expect(screen.getByAltText('Question media preview')).toHaveAttribute('src', 'https://i.ibb.co/q/slide1.webp');
    expect(container.querySelector('.rail-question-thumb')).toHaveAttribute('src', 'https://i.ibb.co/q/slide1-med.webp');

    // Switching question style preserves the uploaded image.
    await user.click(screen.getByRole('combobox', { name: 'Answer style' }));
    await user.click(screen.getByRole('option', { name: /True or false/ }));
    expect(screen.getByAltText('Question media preview')).toHaveAttribute('src', 'https://i.ibb.co/q/slide1.webp');
  });

  it('opens a direct delete URL with the loaded quiz and cancels without deleting', async () => {
    const user = userEvent.setup();
    const quiz: Quiz = {
      id: 'demo-01',
      title: 'Solar System, Up Close',
      description: 'A science round',
      category: 'Science',
      difficulty: 'easy',
      visibility: 'public',
      questions: [{
        id: 'q1',
        type: 'multiple_choice',
        prompt: 'What is the Sun?',
        options: [{ id: 'a', text: 'A star' }, { id: 'b', text: 'A planet' }],
        answer: 'a',
        timerSeconds: 20,
        points: 'standard'
      }],
      likeCount: 0,
      playCount: 0,
      owner: { id: 'owner-1', name: 'Teacher' },
      updatedAt: '2026-01-01T00:00:00.000Z'
    };
    vi.spyOn(api, 'quiz').mockResolvedValue(quiz);
    const deleteSpy = vi.spyOn(api, 'deleteQuiz').mockResolvedValue(undefined);

    render(<MemoryRouter initialEntries={['/edit/demo-01?modal=delete-quiz']}>
      <Routes><Route path="/edit/:id" element={<><EditorPage/><LocationProbe/></>}/></Routes>
    </MemoryRouter>);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Delete “Solar System, Up Close”?');
    expect(screen.getByRole('button', { name: 'Delete permanently' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Keep quiz' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('location')).toHaveTextContent('/edit/demo-01');
    expect(deleteSpy).not.toHaveBeenCalled();
  });
});
