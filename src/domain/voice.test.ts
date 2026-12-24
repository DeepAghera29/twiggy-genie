import { describe, expect, it } from 'vitest';
import { audioExtension, transcribeWithGroq } from './voice.js';

const base = {
  apiKey: 'gsk_unit',
  baseUrl: 'https://api.groq.com/openai/v1',
  model: 'whisper-large-v3-turbo',
  timeoutMs: 5000,
};

describe('voice transcription service (Groq)', () => {
  it('picks sensible file extensions for recorded audio MIME types', () => {
    expect(audioExtension('audio/webm;codecs=opus')).toBe('webm');
    expect(audioExtension('audio/ogg; codecs=opus')).toBe('ogg');
    expect(audioExtension('audio/mp4')).toBe('m4a');
    expect(audioExtension('audio/mpeg')).toBe('mp3');
    expect(audioExtension('application/octet-stream')).toBe('webm');
  });

  it('maps provider and network failures to clear AppErrors', async () => {
    const audio = Buffer.alloc(256, 3);
    await expect(
      transcribeWithGroq(audio, 'audio/webm', {
        ...base,
        fetchImpl: async () => new Response('nope', { status: 401 }),
      }),
    ).rejects.toMatchObject({ code: 'VOICE_PROVIDER_AUTH', status: 502 });

    await expect(
      transcribeWithGroq(audio, 'audio/webm', {
        ...base,
        fetchImpl: async () => new Response('slow down', { status: 429 }),
      }),
    ).rejects.toMatchObject({ code: 'VOICE_RATE_LIMITED', status: 429 });

    await expect(
      transcribeWithGroq(audio, 'audio/webm', {
        ...base,
        fetchImpl: async () => new Response('{}', { status: 200 }),
      }),
    ).rejects.toMatchObject({ code: 'NO_SPEECH', status: 422 });

    await expect(
      transcribeWithGroq(audio, 'audio/webm', {
        ...base,
        fetchImpl: async () => {
          const err = new Error('timed out');
          err.name = 'TimeoutError';
          throw err;
        },
      }),
    ).rejects.toMatchObject({ code: 'VOICE_TIMEOUT', status: 504 });
  });
});
