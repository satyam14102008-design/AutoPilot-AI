import { describe, expect, it } from 'vitest';
import {
  classifyHttpError,
  GeminiError,
  matchOptionByAnswer,
  parseGeminiJsonResponse,
  sanitizeJsonText,
} from '@/lib/gemini';
import type { ExtractedOption } from '@/lib/protocol';

const SAMPLE_OPTIONS: ExtractedOption[] = [
  { index: 0, label: 'A', text: 'Instructing the AI to always use the most common words in its vocabulary.' },
  { index: 1, label: 'B', text: "Setting a very low 'temperature' parameter to ensure consistent output." },
  { index: 2, label: 'C', text: 'Asking the AI to generate the same story idea multiple times.' },
  { index: 3, label: 'D', text: "Using a high 'temperature' parameter to encourage varied outputs." },
];

describe('Gemini response parser', () => {
  it('parses valid strict JSON response', () => {
    const parsed = parseGeminiJsonResponse(
      '{"answer":"D","confidence":0.94,"explanation":"Higher temperature increases randomness."}'
    );
    expect(parsed).toEqual({
      answer: 'D',
      confidence: 0.94,
      explanation: 'Higher temperature increases randomness.',
    });
  });

  it('strips accidental markdown code fences', () => {
    const raw = '```json\n{"answer":"B","confidence":0.7,"explanation":"Low temp is deterministic."}\n```';
    expect(sanitizeJsonText(raw)).toContain('"answer":"B"');
    const parsed = parseGeminiJsonResponse(raw);
    expect(parsed.answer).toBe('B');
    expect(parsed.confidence).toBe(0.7);
  });

  it('throws retryable malformed_json error on non-JSON text', () => {
    expect(() => parseGeminiJsonResponse('I think the answer is D.')).toThrow(GeminiError);
    try {
      parseGeminiJsonResponse('not json');
    } catch (err) {
      expect(err).toBeInstanceOf(GeminiError);
      expect((err as GeminiError).kind).toBe('malformed_json');
      expect((err as GeminiError).retryable).toBe(true);
    }
  });

  it('rejects confidence outside [0, 1]', () => {
    expect(() =>
      parseGeminiJsonResponse('{"answer":"A","confidence":1.5,"explanation":"Out of range"}')
    ).toThrow(GeminiError);
    expect(() =>
      parseGeminiJsonResponse('{"answer":"A","confidence":-0.1,"explanation":"Negative"}')
    ).toThrow(GeminiError);
  });

  it('rejects missing explanation or empty answer', () => {
    expect(() =>
      parseGeminiJsonResponse('{"answer":"","confidence":0.8,"explanation":"Valid"}')
    ).toThrow(GeminiError);
    expect(() =>
      parseGeminiJsonResponse('{"answer":"A","confidence":0.8,"explanation":""}')
    ).toThrow(GeminiError);
  });
});

describe('Option matcher', () => {
  it('matches exact letter label', () => {
    expect(matchOptionByAnswer('D', SAMPLE_OPTIONS)).toEqual({ index: 3, label: 'D' });
    expect(matchOptionByAnswer('Option b', SAMPLE_OPTIONS)).toEqual({ index: 1, label: 'B' });
  });

  it('matches exact normalized option text', () => {
    expect(
      matchOptionByAnswer(
        "using a high 'temperature' parameter to encourage varied outputs.",
        SAMPLE_OPTIONS
      )
    ).toEqual({ index: 3, label: 'D' });
  });

  it('returns null when answer cannot be matched unambiguously', () => {
    expect(matchOptionByAnswer('Z — unrelated statement', SAMPLE_OPTIONS)).toEqual({
      index: null,
      label: null,
    });
  });

  it('does not misread a sentence starting with "A " as Option A', () => {
    const opts: ExtractedOption[] = [
      { index: 0, label: 'A', text: 'Wrong first choice' },
      { index: 1, label: 'B', text: 'A model optimized for a single specific task' },
    ];
    expect(
      matchOptionByAnswer('A model optimized for a single specific task', opts)
    ).toEqual({ index: 1, label: 'B' });
  });
});

describe('HTTP error classifier', () => {
  it('classifies invalid API key', () => {
    const err = classifyHttpError(
      403,
      JSON.stringify({ error: { message: 'API_KEY_INVALID' } })
    );
    expect(err.kind).toBe('invalid_key');
    expect(err.retryable).toBe(false);
  });

  it('classifies quota exceeded', () => {
    const err = classifyHttpError(
      429,
      JSON.stringify({ error: { message: 'RESOURCE_EXHAUSTED: Quota exceeded' } })
    );
    expect(err.kind).toBe('quota_exceeded');
    expect(err.retryable).toBe(false);
  });

  it('classifies 5xx as retryable network error', () => {
    const err = classifyHttpError(503, 'Service unavailable');
    expect(err.kind).toBe('network');
    expect(err.retryable).toBe(true);
  });
});
