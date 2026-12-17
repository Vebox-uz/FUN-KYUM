// @vitest-environment node
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../styles.css'), 'utf8');

describe('dark theme surface & contrast overrides', () => {
  it('defines explicit dark-theme rules for every former hardcoded light surface and low-contrast accent', () => {
    expect(css).toContain('color-scheme: light;');
    expect(css.split('{').length).toBe(css.split('}').length);
    for (const selector of [
      ":root[data-theme='dark'] .play-card",
      ":root[data-theme='dark'] .sticker-right",
      ":root[data-theme='dark'] .podium-1",
      ":root[data-theme='dark'] .podium-number",
      ":root[data-theme='dark'] .classroom-final-score.is-winner",
      ":root[data-theme='dark'] .feedback-wrong",
      ":root[data-theme='dark'] .wake-notice",
      ":root[data-theme='dark'] .like-action.is-liked",
      ":root[data-theme='dark'] .host-error",
      ":root[data-theme='dark'] .floating-game-error",
      ":root[data-theme='dark'] .difficulty-easy",
      ":root[data-theme='dark'] .difficulty-medium",
      ":root[data-theme='dark'] .difficulty-hard",
      ":root[data-theme='dark'] .phone-preview",
      ":root[data-theme='dark'] .preview-answer",
      ":root[data-theme='dark'] .round-preset.is-active",
      ":root[data-theme='dark'] .ai-step-num",
      ":root[data-theme='dark'] .choice-check",
      ":root[data-theme='dark'] input:-webkit-autofill"
    ]) {
      expect(css, `missing dark override: ${selector}`).toContain(selector);
    }
  });

  it('keeps cover and progressive images strictly contained inside their frames', () => {
    expect(css).toMatch(/\.classroom-quiz-art\s*\{[^}]*position:\s*relative;[^}]*overflow:\s*hidden;/);
    expect(css).toMatch(/\.prog-image-full\s*\{[^}]*position:\s*absolute;[^}]*inset:\s*0;/);
    expect(css).toMatch(/\.modal-backdrop\s*\{[^}]*z-index:\s*250;/);
  });
});
