import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { Button } from '../components/UI';
import { audio } from '../lib/audio';
import { useI18n } from '../i18n/useI18n';
import { GAME_DEFINITIONS, isWordItem } from '../data/arcadeContent';
import { GameFeedback } from './GameFeedback';
import { GameShell } from './GameShell';
import { clampRatio, isArcadeAnswerCorrect, maskWord } from './engine';
import { useGameTimer } from './useGameTimer';
import { useScore } from './useScore';
import { topicMascot } from './gameVisuals';
import type { SoloGameProps } from './SoloGameProps';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const ROUND_SECONDS = 30;

export function HangmanGame({ items, onExit, onReplay }: SoloGameProps) {
  const { t } = useI18n();
  const rounds = items.filter(isWordItem).slice(0, 8);
  const [index, setIndex] = useState(0);
  const [guessed, setGuessed] = useState<Set<string>>(new Set());
  const [lives, setLives] = useState(6);
  const [answer, setAnswer] = useState('');
  const [endsAt, setEndsAt] = useState(0);
  const [feedback, setFeedback] = useState<{ correct: boolean; message: string } | null>(null);
  const [wrongLetter, setWrongLetter] = useState(false);
  const mistakeTimer = useRef<number | null>(null);
  const [finished, setFinished] = useState(false);
  const { score, streak, award, reset } = useScore();
  const item = rounds[index];
  const { remaining } = useGameTimer(endsAt, 0, () => resolve(false, t('Time is up. The word was {word}.', { word: item?.word ?? '' })));

  useEffect(() => () => {
    if (mistakeTimer.current !== null) window.clearTimeout(mistakeTimer.current);
  }, []);

  useEffect(() => {
    setGuessed(new Set()); setLives(6); setAnswer(''); setFeedback(null); setWrongLetter(false); setFinished(false); setEndsAt(Date.now() + ROUND_SECONDS * 1000);
  }, [index]);

  function resolve(correct: boolean, message: string) {
    if (feedback || finished) return;
    if (mistakeTimer.current !== null) window.clearTimeout(mistakeTimer.current);
    setWrongLetter(false);
    award(correct, 1000, clampRatio(remaining, ROUND_SECONDS * 1000));
    setFeedback({ correct, message });
    audio.play(correct ? (streak >= 2 ? 'streak' : 'correct') : 'wrong');
  }

  function chooseLetter(letter: string) {
    if (!item || feedback || guessed.has(letter)) return;
    const next = new Set(guessed); next.add(letter);
    setGuessed(next);
    if (item.word.toLocaleUpperCase().includes(letter)) {
      const complete = [...item.word].every((character) => !/[a-z]/i.test(character) || next.has(character.toLocaleUpperCase()));
      if (complete) resolve(true, t('You found the word: {word}.', { word: item.word }));
      return;
    }
    setWrongLetter(true);
    if (mistakeTimer.current !== null) window.clearTimeout(mistakeTimer.current);
    mistakeTimer.current = window.setTimeout(() => setWrongLetter(false), 1100);
    const nextLives = lives - 1; setLives(nextLives);
    if (nextLives <= 0) resolve(false, t('The word was {word}.', { word: item.word }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!item || !answer.trim() || feedback) return;
    const correct = isArcadeAnswerCorrect(item, answer);
    resolve(correct, correct ? t('Correct! The word was {word}.', { word: item.word }) : t('The word was {word}.', { word: item.word }));
  }

  function next() {
    if (!feedback) return;
    if (index + 1 >= rounds.length) { setFinished(true); audio.play('podium'); return; }
    setIndex((value) => value + 1);
  }

  function replay() {
    reset(); setIndex(0); setGuessed(new Set()); setLives(6); setAnswer(''); setFeedback(null); setWrongLetter(false); setFinished(false); setEndsAt(Date.now() + ROUND_SECONDS * 1000); onReplay();
  }

  if (!item) return <p role="alert">{t('No word cards are available.')}</p>;
  const revealed = feedback && !feedback.correct;
  const displayWord = revealed ? item.word : maskWord(item.word, guessed);
  const wrongParts = 6 - lives;

  return <GameShell definition={GAME_DEFINITIONS.hangman} score={score} streak={streak} seconds={Math.ceil(remaining / 1000)} round={index + 1} total={rounds.length} onExit={onExit} onReplay={replay} mascotVariant={topicMascot(item.topic)}>
    {finished ? <div className="arcade-results"><span className="eyebrow">{t('ROUND COMPLETE')}</span><h1>{t('Word rescued!')}</h1><p>{t('You scored {score} points.', { score: score.toLocaleString() })}</p><Button onClick={replay}><Icon name="play" size={17}/>{t('Play again')}</Button></div> : <>
      <div className="arcade-game-heading"><span className="eyebrow">{item.topic} · {item.level}</span><h1>{t('Guess the hidden word')}</h1><p>{item.hint}</p></div>
      <div className="hangman-layout">
        <HangmanDrawing wrongParts={wrongParts}/>
        <div className="hangman-board"><div className="hangman-word" aria-label={t('Hidden word')}>{displayWord}</div><span className="arcade-chances">{t('Chances')}: {lives}/6</span></div>
      </div>
      <div className="arcade-letter-grid" aria-label={t('Choose a letter')}>{ALPHABET.map((letter) => <button type="button" key={letter} disabled={guessed.has(letter) || Boolean(feedback)} className={guessed.has(letter) ? 'is-used' : ''} onClick={() => chooseLetter(letter)}>{letter}</button>)}</div>
      <form className="arcade-answer-form" onSubmit={submit}><label htmlFor="hangman-answer">{t('Or type the whole word')}</label><div><input id="hangman-answer" value={answer} onChange={(event) => setAnswer(event.target.value)} autoComplete="off" maxLength={80}/><Button type="submit" disabled={!answer.trim() || Boolean(feedback)}>{t('Submit word')}</Button></div></form>
      {wrongLetter && !feedback && <GameFeedback correct={false} message={t('solo.wrong')} gameId="hangman" mascotVariant={topicMascot(item.topic)}/>}
      <GameFeedback correct={feedback?.correct ?? null} message={feedback?.message ?? ''} onNext={next} last={index + 1 >= rounds.length} gameId="hangman"/>
    </>}
  </GameShell>;
}

function HangmanDrawing({ wrongParts }: { wrongParts: number }) {
  return <svg className="hangman-drawing" viewBox="0 0 180 190" role="img" aria-label={`${wrongParts} wrong letters`}>
    <path d="M20 180H160M45 180V20H135V48" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round"/>
    {wrongParts >= 1 && <circle cx="135" cy="65" r="18" fill="none" stroke="currentColor" strokeWidth="5"/>}
    {wrongParts >= 2 && <path d="M135 83V125" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round"/>}
    {wrongParts >= 3 && <path d="M135 98L110 115M135 98L160 115" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round"/>}
    {wrongParts >= 4 && <path d="M135 125L115 158M135 125L155 158" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round"/>}
    {wrongParts >= 5 && <path d="M110 115L100 105M160 115L170 105" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round"/>}
    {wrongParts >= 6 && <path d="M115 158L105 170M155 158L165 170" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round"/>}
  </svg>;
}
