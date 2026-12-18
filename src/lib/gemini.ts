import type {
  AiRecommendation,
  ExtractedOption,
  ExtractedQuestion,
  GeminiErrorKind,
  TestConnectionResult,
} from './protocol';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export interface ParsedGeminiPayload {
  answer: string;
  confidence: number;
  explanation: string;
}

export class GeminiError extends Error {
  readonly kind: GeminiErrorKind;
  readonly retryable: boolean;
  readonly statusCode?: number;

  constructor(
    kind: GeminiErrorKind,
    message: string,
    options?: { retryable?: boolean; statusCode?: number }
  ) {
    super(message);
    this.name = 'GeminiError';
    this.kind = kind;
    this.retryable = options?.retryable ?? false;
    this.statusCode = options?.statusCode;
  }
}

export function sanitizeJsonText(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }
  return trimmed;
}

export function parseGeminiJsonResponse(rawText: string): ParsedGeminiPayload {
  if (!rawText || typeof rawText !== 'string') {
    throw new GeminiError('malformed_json', 'Gemini returned an empty response.', {
      retryable: true,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(sanitizeJsonText(rawText));
  } catch {
    throw new GeminiError(
      'malformed_json',
      'Gemini response was not valid JSON.',
      { retryable: true }
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new GeminiError(
      'malformed_json',
      'Gemini JSON response must be an object.',
      { retryable: true }
    );
  }

  const record = parsed as Record<string, unknown>;
  const answer = typeof record.answer === 'string' ? record.answer.trim() : '';
  const explanation =
    typeof record.explanation === 'string' ? record.explanation.trim() : '';
  const rawConfidence = record.confidence;
  const confidence =
    typeof rawConfidence === 'number' && Number.isFinite(rawConfidence)
      ? rawConfidence
      : Number.NaN;

  if (!answer) {
    throw new GeminiError(
      'malformed_json',
      'Gemini response is missing a non-empty "answer" string.',
      { retryable: true }
    );
  }

  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    throw new GeminiError(
      'malformed_json',
      'Gemini response "confidence" must be a number between 0 and 1.',
      { retryable: true }
    );
  }

  if (!explanation) {
    throw new GeminiError(
      'malformed_json',
      'Gemini response is missing a non-empty "explanation" string.',
      { retryable: true }
    );
  }

  return { answer, confidence, explanation };
}

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function matchOptionByAnswer(
  answer: string,
  options: ExtractedOption[]
): { index: number | null; label: string | null } {
  if (!options.length) return { index: null, label: null };
  const raw = answer.trim();
  const normalized = normalizeText(raw);

  // 1. Strict label match ONLY ("A", "b", "Option B", "B.", "B)", "B:")
  //    Never match a sentence that merely starts with the English article "A " (e.g. "A model that...").
  const strictLabelMatch = raw.match(/^(?:option\s+([a-f])|([a-f])(?:\s*[).:]|$))$/i);
  if (strictLabelMatch) {
    const targetLabel = (strictLabelMatch[1] ?? strictLabelMatch[2]).toUpperCase();
    const byLabel = options.find((opt) => opt.label.toUpperCase() === targetLabel);
    if (byLabel) {
      return { index: byLabel.index, label: byLabel.label };
    }
  }

  // 2. Exact normalized text match
  const exact = options.find((opt) => normalizeText(opt.text) === normalized);
  if (exact) return { index: exact.index, label: exact.label };

  // 3. Unique stripped label+text match (e.g. "D. Using a high temperature...")
  const prefixedMatch = raw.match(/^(?:option\s+)?([a-f])[).:]\s+(.+)$/i);
  const stripped = prefixedMatch ? normalizeText(prefixedMatch[2]) : '';
  if (stripped.length >= 3) {
    const exactStripped = options.find((opt) => normalizeText(opt.text) === stripped);
    if (exactStripped) return { index: exactStripped.index, label: exactStripped.label };
  }

  // 4. Unique substring containment (only if unambiguous)
  const containing = options.filter((opt) => {
    const optNorm = normalizeText(opt.text);
    return optNorm.length >= 4 && (normalized.includes(optNorm) || optNorm.includes(normalized));
  });
  if (containing.length === 1) {
    return { index: containing[0].index, label: containing[0].label };
  }

  // 5. Fallback: explicit "Option X" or "X." / "X)" prefix even if wording slightly differs
  if (prefixedMatch) {
    const targetLabel = prefixedMatch[1].toUpperCase();
    const byLabel = options.find((opt) => opt.label.toUpperCase() === targetLabel);
    if (byLabel) {
      return { index: byLabel.index, label: byLabel.label };
    }
  }

  return { index: null, label: null };
}

export function classifyHttpError(status: number, bodyText: string): GeminiError {
  const lower = bodyText.toLowerCase();

  let extractedMessage = '';
  try {
    const json = JSON.parse(bodyText) as { error?: { message?: string; status?: string } };
    extractedMessage = json.error?.message ?? '';
  } catch {
    extractedMessage = bodyText.slice(0, 220);
  }

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied')
  ) {
    return new GeminiError(
      'invalid_key',
      extractedMessage || 'Invalid or unauthorized Gemini API key.',
      { retryable: false, statusCode: status }
    );
  }

  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return new GeminiError(
      'quota_exceeded',
      extractedMessage || 'Gemini API quota or rate limit exceeded.',
      { retryable: false, statusCode: status }
    );
  }

  if (status === 400 && (lower.includes('api key') || lower.includes('invalid argument'))) {
    const isKey = lower.includes('api key');
    return new GeminiError(
      isKey ? 'invalid_key' : 'unknown',
      extractedMessage || 'Gemini rejected the request parameters.',
      { retryable: false, statusCode: status }
    );
  }

  if (status >= 500) {
    return new GeminiError(
      'network',
      extractedMessage || `Gemini service temporarily unavailable (HTTP ${status}).`,
      { retryable: true, statusCode: status }
    );
  }

  return new GeminiError(
    'unknown',
    extractedMessage || `Gemini API returned HTTP ${status}.`,
    { retryable: false, statusCode: status }
  );
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    finishReason?: string;
  }>;
  promptFeedback?: {
    blockReason?: string;
  };
  usageMetadata?: {
    totalTokenCount?: number;
  };
}

function extractTextFromApiResponse(data: GeminiApiResponse): {
  text: string;
  tokensUsed: number | null;
} {
  if (data.promptFeedback?.blockReason) {
    throw new GeminiError(
      'safety_block',
      `Response blocked by Gemini safety filter (${data.promptFeedback.blockReason}).`,
      { retryable: false }
    );
  }

  const candidate = data.candidates?.[0];
  if (!candidate) {
    throw new GeminiError(
      'malformed_json',
      'Gemini returned no answer candidates.',
      { retryable: true }
    );
  }

  if (
    candidate.finishReason === 'SAFETY' ||
    candidate.finishReason === 'RECITATION' ||
    candidate.finishReason === 'PROHIBITED_CONTENT'
  ) {
    throw new GeminiError(
      'safety_block',
      `Response stopped by Gemini policy (${candidate.finishReason}).`,
      { retryable: false }
    );
  }

  const parts = candidate.content?.parts ?? [];
  const text = parts
    .map((part) => part.text ?? '')
    .join('')
    .trim();

  if (!text) {
    throw new GeminiError(
      'malformed_json',
      'Gemini returned empty candidate text.',
      { retryable: true }
    );
  }

  const tokensUsed =
    typeof data.usageMetadata?.totalTokenCount === 'number'
      ? data.usageMetadata.totalTokenCount
      : null;

  return { text, tokensUsed };
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface AnalyzeQuestionParams {
  apiKey: string;
  model: string;
  question: ExtractedQuestion;
  timeoutMs: number;
  retryLimit: number;
  visionDataUrl?: string | null;
  signal?: AbortSignal;
}

export async function analyzeQuestionWithGemini(
  params: AnalyzeQuestionParams
): Promise<AiRecommendation> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new GeminiError('invalid_key', 'No Gemini API key configured.');
  }

  const url = `${GEMINI_API_BASE}/${encodeURIComponent(params.model)}:generateContent`;
  const optionsText = params.question.options
    .map((opt) => `${opt.label}. ${opt.text}`)
    .join('\n');

  const prompt = [
    'You are an expert technical tutor answering a multiple-choice concept check question.',
    'Carefully read the question and every option, evaluate distractors, and pick the single most accurate option.',
    'Respond strictly with JSON containing these fields in order:',
    '- "explanation": first, briefly reason in 1–2 sentences which option is technically best and why the closest distractor is wrong.',
    '- "answer": the exact single uppercase letter label matching that best option (e.g. "A", "B", "C", or "D").',
    '- "confidence": a number between 0 and 1 representing your genuine certainty.',
    '',
    `Question: ${params.question.text}`,
    'Options:',
    optionsText || '(No text options parsed — rely on the attached screenshot if present.)',
  ].join('\n');

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  let usedVision = false;
  if (params.visionDataUrl) {
    const match = params.visionDataUrl.match(/^data:(image\/[a-zA-Z+]+);base64,(.+)$/);
    if (match) {
      parts.push({
        inline_data: {
          mime_type: match[1],
          data: match[2],
        },
      });
      usedVision = true;
    }
  }

  const body = JSON.stringify({
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          explanation: { type: 'STRING' },
          answer: { type: 'STRING' },
          confidence: { type: 'NUMBER' },
        },
        required: ['explanation', 'answer', 'confidence'],
      },
    },
  });

  const maxAttempts = Math.max(1, Math.min(4, params.retryLimit + 1));
  let lastError: GeminiError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (params.signal?.aborted) {
      throw new GeminiError('network', 'Request cancelled by user.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs);
    const onExternalAbort = () => controller.abort();
    params.signal?.addEventListener('abort', onExternalAbort, { once: true });

    const startedAt = performance.now();
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body,
        signal: controller.signal,
      });

      const rawBody = await response.text();
      if (!response.ok) {
        throw classifyHttpError(response.status, rawBody);
      }

      let apiData: GeminiApiResponse;
      try {
        apiData = JSON.parse(rawBody) as GeminiApiResponse;
      } catch {
        throw new GeminiError(
          'malformed_json',
          'Could not parse Gemini HTTP response payload as JSON.',
          { retryable: true }
        );
      }

      const { text, tokensUsed } = extractTextFromApiResponse(apiData);
      const parsed = parseGeminiJsonResponse(text);
      const matched = matchOptionByAnswer(parsed.answer, params.question.options);
      const latencyMs = Math.round(performance.now() - startedAt);

      return {
        questionId: params.question.id,
        answer: parsed.answer,
        matchedOptionIndex: matched.index,
        matchedOptionLabel: matched.label,
        confidence: parsed.confidence,
        explanation: parsed.explanation,
        model: params.model,
        latencyMs,
        tokensUsed,
        usedVision,
        createdAt: Date.now(),
      };
    } catch (error) {
      if (params.signal?.aborted) {
        throw new GeminiError('network', 'Request cancelled by user.');
      }

      if (error instanceof GeminiError) {
        lastError = error;
      } else if (isAbortError(error)) {
        lastError = new GeminiError(
          'timeout',
          `Gemini request timed out after ${Math.round(params.timeoutMs / 1000)}s.`,
          { retryable: true }
        );
      } else {
        lastError = new GeminiError(
          'network',
          error instanceof Error ? error.message : 'Network error reaching Gemini API.',
          { retryable: true }
        );
      }

      if (!lastError.retryable || attempt >= maxAttempts) {
        throw lastError;
      }
      await wait(450 * attempt);
    } finally {
      clearTimeout(timer);
      params.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  throw lastError ?? new GeminiError('unknown', 'Gemini request failed.');
}

export async function testGeminiConnection(
  apiKey: string,
  model: string,
  timeoutMs = 15000
): Promise<TestConnectionResult> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return {
      ok: false,
      latencyMs: 0,
      model,
      error: 'Please enter your Google Gemini API key first.',
      errorKind: 'invalid_key',
    };
  }

  const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = performance.now();

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': trimmedKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: 'Reply strictly with JSON: {"answer":"OK","confidence":1,"explanation":"Connection verified."}',
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              answer: { type: 'STRING' },
              confidence: { type: 'NUMBER' },
              explanation: { type: 'STRING' },
            },
            required: ['answer', 'confidence', 'explanation'],
          },
        },
      }),
      signal: controller.signal,
    });

    const rawBody = await response.text();
    const latencyMs = Math.round(performance.now() - startedAt);

    if (!response.ok) {
      const classified = classifyHttpError(response.status, rawBody);
      return {
        ok: false,
        latencyMs,
        model,
        error: classified.message,
        errorKind: classified.kind,
      };
    }

    const apiData = JSON.parse(rawBody) as GeminiApiResponse;
    const { text } = extractTextFromApiResponse(apiData);
    parseGeminiJsonResponse(text);

    return {
      ok: true,
      latencyMs,
      model,
    };
  } catch (error) {
    const latencyMs = Math.round(performance.now() - startedAt);
    if (error instanceof GeminiError) {
      return { ok: false, latencyMs, model, error: error.message, errorKind: error.kind };
    }
    if (isAbortError(error)) {
      return {
        ok: false,
        latencyMs,
        model,
        error: `Connection timed out after ${Math.round(timeoutMs / 1000)}s.`,
        errorKind: 'timeout',
      };
    }
    return {
      ok: false,
      latencyMs,
      model,
      error: error instanceof Error ? error.message : 'Network error reaching Gemini API.',
      errorKind: 'network',
    };
  } finally {
    clearTimeout(timer);
  }
}
