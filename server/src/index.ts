import { initDatabase } from './db/database.js';
import { seedIfEmpty } from './db/seed.js';
import { createApp } from './app.js';

initDatabase();
seedIfEmpty();

const app = createApp();
const PORT = Number(process.env.PORT || 3000);

app.listen(PORT, () => {
  console.log(`SI Koperasi PT ABC Server listening on http://localhost:${PORT}`);
});
