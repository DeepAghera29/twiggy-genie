import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import { userFromBearer } from '../auth.js';
import { config } from '../config.js';
import { runAgent } from '../agent/planner.js';
import { loadSession, saveSession } from '../agent/session.js';
import { openToolbox, type AgentEvent } from '../agent/tools.js';

const chatBodySchema = z.object({
  message: z.string().trim().min(1).max(2000),
  session_id: z.string().optional(),
});

function bearerToken(req: Request): string {
  const header = req.headers.authorization ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1] ?? '';
}

export function mountChat(app: Express): void {
  app.post('/api/chat', async (req: Request, res: Response) => {
    const user = userFromBearer(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Bearer token required.' });
      return;
    }
    const parsed = chatBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_body', message: 'message is required.' });
      return;
    }

    let session: ReturnType<typeof loadSession>;
    try {
      session = loadSession(parsed.data.session_id, user.id);
    } catch {
      res.status(403).json({ error: 'forbidden', message: 'This chat session belongs to another user.' });
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const emit = (event: AgentEvent): void => {
      if (res.writableEnded) return;
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    const started = Date.now();
    emit({ type: 'session', session_id: session.id });

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    let close: (() => Promise<void>) | undefined;
    try {
      const opened = await openToolbox(baseUrl, bearerToken(req), emit);
      close = opened.close;
      const result = await runAgent({
        user,
        message: parsed.data.message,
        state: session.state,
        tools: opened.toolbox,
        emit,
        streamDelayMs: config.streamDelayMs,
      });
      saveSession(session.id, result.state);
      emit({
        type: 'done',
        tool_calls: opened.toolbox.calls.length,
        latency_ms: Date.now() - started,
      });
    } catch (err) {
      emit({
        type: 'error',
        message: err instanceof Error ? err.message : 'The agent failed unexpectedly.',
      });
    } finally {
      if (close) await close();
      res.end();
    }
  });
}
