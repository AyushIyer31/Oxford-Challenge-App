import { openDb } from './db/db.js';
import { seed } from './db/seed.js';
import { buildApp } from './app.js';
import { activeSession, tickSession } from './services/replay.js';
import { SITE } from './db/seedData.js';

const PORT = Number(process.env.PORT ?? 4000);
const HOST = process.env.HOST ?? '0.0.0.0';

const db = openDb(process.env.SYMBIOOS_DB);
seed(db); // idempotent: topology, users, coefficients, formulas, dataset registration

const app = buildApp({ db });

// Advance any running replay session even when no client is polling.
const timer = setInterval(() => {
  const session = activeSession(db, SITE.id);
  if (session?.status === 'running') tickSession(db, session.id);
}, 5000);
timer.unref();

app
  .listen({ port: PORT, host: HOST })
  .then(() => {
    console.log(`SymbioOS backend listening on http://${HOST}:${PORT}`);
    console.log(`Health: http://localhost:${PORT}/api/health`);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
