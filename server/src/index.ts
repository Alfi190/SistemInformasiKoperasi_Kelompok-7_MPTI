import { db, initDatabase } from './db/database.js';
import { seedIfEmpty } from './db/seed.js';
import { createApp } from './app.js';

initDatabase();
seedIfEmpty();

const app = createApp();
const PORT = Number(process.env.PORT || 3000);

const server = app.listen(PORT, () => {
  console.log(`SI Koperasi PT ABC Server listening on http://localhost:${PORT}`);
});

function shutdown(signal: string) {
  console.log(`[SERVER] Menerima ${signal}, menutup koneksi...`);
  server.closeAllConnections?.();
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore close error
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref?.();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
