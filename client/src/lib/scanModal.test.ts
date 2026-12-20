import { describe, expect, it } from 'vitest';
import { extractPin, parseScanPayload } from './scan';

describe('QR payload parsing', () => {
  it('accepts bare PINs and join links', () => {
    expect(extractPin('123456')).toBe('123456');
    expect(extractPin('https://quizblast.example/join/654321')).toBe('654321');
    expect(extractPin('https://quizblast.example/play/654321')).toBe('654321');
    expect(extractPin('https://quizblast.example/join?pin=111222')).toBe('111222');
    expect(extractPin('Join with code 909090 now')).toBe('909090');
  });

  it('ignores payloads without a usable code', () => {
    expect(extractPin('')).toBeNull();
    expect(extractPin('https://example.com/about')).toBeNull();
    expect(extractPin('12345')).toBeNull();
  });

  it('keeps absolute links so the scanner can open them', () => {
    const payload = parseScanPayload('https://quizblast.example/room/abc');
    expect(payload.pin).toBeNull();
    expect(payload.url).toBe('https://quizblast.example/room/abc');
  });
});
