import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type Express } from 'express';
import { mountMcp } from './mcp/http.js';
import { mountApi } from './routes/api.js';
import { mountChat } from './routes/chat.js';

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: true,
      exposedHeaders: ['mcp-session-id', 'mcp-protocol-version'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'Accept',
        'mcp-session-id',
        'mcp-protocol-version',
        'Last-Event-ID',
      ],
    }),
  );
  app.use(express.json({ limit: '2mb' }));

  mountApi(app);
  mountChat(app);
  mountMcp(app);

  const webDist = path.resolve(process.cwd(), 'web', 'dist');
  if (fs.existsSync(path.join(webDist, 'index.html'))) {
    app.use(express.static(webDist));
    app.get(/^(?!\/(api|mcp)(\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(webDist, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res
        .type('text/plain')
        .send('Twiggy Genie API is running. Build the Genie web app with "npm run build".');
    });
  }

  return app;
}
