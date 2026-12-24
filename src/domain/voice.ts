import { config } from '../config.js';
import { AppError } from '../errors.js';

/**
 * Voice input transcription via Groq's OpenAI-compatible Speech-to-Text API.
 * The API key lives only on the server (GROQ_API_KEY); the browser records a
 * short clip and POSTs it to /api/voice/transcribe.
 */

export interface VoiceTranscription {
  text: string;
  model: string;
}

export interface VoiceTranscribeOverrides {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const EXT_BY_MIME: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/flac': 'flac',
  'audio/aac': 'aac',
};

/** Food-ordering context nudges Whisper towards dish names and Hinglish phrasing. */
const TRANSCRIBE_PROMPT =
  'The speaker is ordering food in India, often in Hinglish. Transcribe verbatim. ' +
  'Menu words: biryani, dosa, idli, paneer, chole bhature, samosa, naan, jain, veg, non-veg, spicy, bhookh lagi.';

export function voiceConfigured(): boolean {
  return Boolean(config.voice.groqApiKey.trim());
}

export function audioExtension(mimeType: string): string {
  const base = mimeType.split(';')[0].trim().toLowerCase();
  return EXT_BY_MIME[base] ?? 'webm';
}

export async function transcribeWithGroq(
  audio: Buffer,
  mimeType: string,
  overrides: VoiceTranscribeOverrides = {},
): Promise<VoiceTranscription> {
  const apiKey = (overrides.apiKey ?? config.voice.groqApiKey).trim();
  if (!apiKey) {
    throw new AppError(
      'VOICE_NOT_CONFIGURED',
      'Voice transcription is not configured. Set GROQ_API_KEY on the server.',
      503,
    );
  }

  const baseUrl = (overrides.baseUrl ?? config.voice.groqBaseUrl).replace(/\/+$/, '');
  const model = overrides.model ?? config.voice.groqModel;
  const timeoutMs = overrides.timeoutMs ?? config.voice.timeoutMs;
  const doFetch = overrides.fetchImpl ?? fetch;
  const baseMime = mimeType.split(';')[0].trim().toLowerCase() || 'audio/webm';

  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(audio)], { type: baseMime }),
    `voice.${audioExtension(baseMime)}`,
  );
  form.append('model', model);
  form.append('response_format', 'json');
  form.append('temperature', '0');
  form.append('prompt', TRANSCRIBE_PROMPT);

  let response: Response;
  try {
    response = await doFetch(`${baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new AppError('VOICE_TIMEOUT', 'Voice transcription timed out — please try again.', 504);
    }
    throw new AppError(
      'VOICE_PROVIDER_UNAVAILABLE',
      'Could not reach the voice transcription service — please try again.',
      502,
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        'VOICE_PROVIDER_AUTH',
        'The voice transcription service rejected the server API key. Check GROQ_API_KEY.',
        502,
      );
    }
    if (response.status === 429) {
      throw new AppError(
        'VOICE_RATE_LIMITED',
        'The voice transcription service is busy right now — try again in a moment.',
        429,
      );
    }
    if (response.status === 400 || response.status === 413 || response.status === 422) {
      throw new AppError(
        'VOICE_UNPROCESSABLE',
        'The voice recording could not be transcribed. Try a shorter, clearer clip.',
        422,
      );
    }
    throw new AppError(
      'VOICE_PROVIDER_ERROR',
      'The voice transcription service returned an error — please try again.',
      502,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new AppError('VOICE_PROVIDER_ERROR', 'The voice transcription service returned invalid data.', 502);
  }

  const rawText =
    payload && typeof payload === 'object' && typeof (payload as { text?: unknown }).text === 'string'
      ? (payload as { text: string }).text
      : '';
  const text = rawText.replace(/\s+/g, ' ').trim();
  if (!text) {
    throw new AppError('NO_SPEECH', 'Couldn’t hear any words — please tap the mic and try again.', 422);
  }

  return { text, model };
}
