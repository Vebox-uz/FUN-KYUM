import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ClassroomPage from './ClassroomPage';
import { seedQuizzes } from '../data/seed';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('classroom game on the teacher screen', () => {
  it('checks answers, scores the active team, rotates turns and announces the winner', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ error: { code: 'not_found', message: 'Not found.' } })
    }));
    const user = userEvent.setup();
    const quiz = seedQuizzes[0];
    render(<MemoryRouter initialEntries={['/classroom/demo-01']}><Routes><Route path="/classroom/:id" element={<ClassroomPage/>}/></Routes></MemoryRouter>);

    expect(await screen.findByText(quiz.title)).toBeInTheDocument();
    expect(screen.getByText(/No player devices/i)).toBeInTheDocument();
    await user.clear(screen.getByLabelText('First team name'));
    await user.type(screen.getByLabelText('First team name'), 'Red');
    await user.clear(screen.getByLabelText('Second team name'));
    await user.type(screen.getByLabelText('Second team name'), 'Blue');
    await user.click(screen.getByRole('button', { name: /Start classroom game/i }));

    const firstCorrect = quiz.questions[0].options?.find((option) => option.id === quiz.questions[0].answer)?.text;
    expect(firstCorrect).toBeTruthy();
    await user.click(screen.getByRole('button', { name: new RegExp(escapeRegExp(firstCorrect ?? '')) }));
    await user.click(screen.getByRole('button', { name: /Check Red.s answer/i }));
    expect(await screen.findByText('Red earns a point!')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Red score' })).toHaveTextContent('1 point');
    await user.click(screen.getByRole('button', { name: /Next turn · Blue/i }));

    const secondQuestion = quiz.questions[1];
    const wrongOption = secondQuestion.options?.find((option) => option.id !== secondQuestion.answer);
    expect(wrongOption).toBeTruthy();
    await user.click(screen.getByRole('button', { name: new RegExp(escapeRegExp(wrongOption?.text ?? '')) }));
    await user.click(screen.getByRole('button', { name: /Check Blue.s answer/i }));
    expect(await screen.findByText('No point this turn.')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Blue score' })).toHaveTextContent('0 points');
    await user.click(screen.getByRole('button', { name: /Next turn · Red/i }));

    for (let index = 2; index < quiz.questions.length; index += 1) {
      const question = quiz.questions[index];
      const correctText = question.options?.find((option) => option.id === question.answer)?.text;
      expect(correctText).toBeTruthy();
      await user.click(screen.getByRole('button', { name: new RegExp(escapeRegExp(correctText ?? '')) }));
      const team = index % 2 === 0 ? 'Red' : 'Blue';
      await user.click(screen.getByRole('button', { name: new RegExp(`Check ${team}.s answer`, 'i') }));
      await user.click(screen.getByRole('button', { name: index + 1 === quiz.questions.length ? /See the final score/i : /Next turn/i }));
    }

    expect(await screen.findByRole('heading', { name: 'Red wins!' })).toBeInTheDocument();
    expect(screen.getByText('Red').parentElement).toHaveTextContent('8 points');
    expect(screen.getByText('Blue').parentElement).toHaveTextContent('6 points');
  });
});

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
