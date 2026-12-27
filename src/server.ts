import { createApp } from './app.js';
import { ensureDemoAccounts } from './auth.js';
import { config } from './config.js';
import { closeDb, getDb } from './db.js';

getDb();
ensureDemoAccounts();
const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`Twiggy Genie listening on http://localhost:${config.port}`);
  console.log(`  Genie web app : http://localhost:${config.port}/`);
  console.log(`  MCP endpoint  : http://localhost:${config.port}/mcp`);
  console.log(`  Eval token    : POST http://localhost:${config.port}/api/eval/token`);
});

function shutdown(): void {
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
