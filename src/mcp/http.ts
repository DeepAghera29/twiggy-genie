import { randomUUID } from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { userFromBearer } from '../auth.js';
import type { User } from '../types.js';
import { createMcpServer } from './server.js';

interface Session {
  transport: StreamableHTTPServerTransport;
  userId: string;
}

interface AuthedRequest extends Request {
  mcpUser?: User;
}

function authenticate(req: AuthedRequest, res: Response, next: NextFunction): void {
  const user = userFromBearer(req.headers.authorization);
  if (!user) {
    res
      .status(401)
      .set('WWW-Authenticate', 'Bearer realm="twiggy-genie"')
      .json({ error: 'unauthorized', message: 'A valid Twiggy bearer token is required.' });
    return;
  }
  req.mcpUser = user;
  next();
}

export function mountMcp(app: Express): void {
  const sessions = new Map<string, Session>();

  app.post('/mcp', authenticate, async (req: AuthedRequest, res: Response) => {
    const user = req.mcpUser!;
    const sessionId = req.headers['mcp-session-id'];
    try {
      if (typeof sessionId === 'string' && sessionId.length > 0) {
        const session = sessions.get(sessionId);
        if (!session) {
          res.status(404).json({
            jsonrpc: '2.0',
            error: { code: -32001, message: 'Session not found' },
            id: null,
          });
          return;
        }
        if (session.userId !== user.id) {
          res.status(403).json({
            jsonrpc: '2.0',
            error: { code: -32003, message: 'Session belongs to a different user' },
            id: null,
          });
          return;
        }
        await session.transport.handleRequest(req, res, req.body);
        return;
      }

      let assignedId: string | undefined;
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => {
          assignedId = randomUUID();
          return assignedId;
        },
        onsessioninitialized: (id) => {
          sessions.set(id, { transport, userId: user.id });
        },
      });
      transport.onclose = () => {
        if (assignedId) sessions.delete(assignedId);
      };
      const server = createMcpServer(user);
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: err instanceof Error ? err.message : 'Internal error' },
          id: null,
        });
      }
    }
  });

  const withSession = async (req: AuthedRequest, res: Response) => {
    const user = req.mcpUser!;
    const sessionId = req.headers['mcp-session-id'];
    if (typeof sessionId !== 'string' || !sessions.has(sessionId)) {
      res.status(400).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Missing or unknown mcp-session-id' },
        id: null,
      });
      return;
    }
    const session = sessions.get(sessionId)!;
    if (session.userId !== user.id) {
      res.status(403).json({
        jsonrpc: '2.0',
        error: { code: -32003, message: 'Session belongs to a different user' },
        id: null,
      });
      return;
    }
    await session.transport.handleRequest(req, res);
    if (req.method === 'DELETE') sessions.delete(sessionId);
  };

  app.get('/mcp', authenticate, withSession);
  app.delete('/mcp', authenticate, withSession);
}
