import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '../../..');
export const DB_PATH = process.env.DB_PATH || path.join(ROOT_DIR, 'database', 'koperasi.db');
export const SCHEMA_PATH = path.join(ROOT_DIR, 'database', 'schema_sqlite.sql');
export const POLICY_PATH = process.env.POLICY_PATH || path.join(ROOT_DIR, 'database', 'kebijakan_koperasi.json');
export const UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(ROOT_DIR, 'server', 'uploads');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(path.dirname(POLICY_PATH), { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function initDatabase(): void {
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schemaSql);

  // Idempotent migration for existing databases
  ensureColumn(
    'simpanan',
    'status_verifikasi',
    "TEXT NOT NULL DEFAULT 'Terverifikasi' CHECK (status_verifikasi IN ('Menunggu Verifikasi', 'Terverifikasi', 'Ditolak'))"
  );
  ensureColumn(
    'cicilan',
    'status_verifikasi',
    "TEXT NOT NULL DEFAULT 'Terverifikasi' CHECK (status_verifikasi IN ('Menunggu Verifikasi', 'Terverifikasi', 'Ditolak'))"
  );

  // Ensure dedicated system self-service operator row exists when petugas is already seeded
  const petugasCount = db.prepare(`SELECT COUNT(*) AS cnt FROM petugas`).get() as { cnt: number };
  if (Number(petugasCount.cnt) > 0) {
    const sysRow = db.prepare(`SELECT id_petugas FROM petugas WHERE peran = 'Sistem' LIMIT 1`).get();
    if (!sysRow) {
      db.prepare(`INSERT INTO petugas (nama_petugas, nip, peran) VALUES ('Sistem Layanan Mandiri', NULL, 'Sistem')`).run();
    }

    // Remove legacy Admin users/operators and reassign foreign-key references safely
    const adminUsers = db
      .prepare(`SELECT id_user FROM user WHERE role = 'Admin' OR username = 'admin'`)
      .all() as Array<{ id_user: number }>;
    const adminPetugas = db
      .prepare(`SELECT id_petugas FROM petugas WHERE peran = 'Admin'`)
      .all() as Array<{ id_petugas: number }>;

    if (adminUsers.length > 0 || adminPetugas.length > 0) {
      runInTransaction(() => {
        if (adminPetugas.length > 0) {
          const fallbackPetugas = (db
            .prepare(`SELECT id_petugas FROM petugas WHERE peran = 'Petugas' ORDER BY id_petugas ASC LIMIT 1`)
            .get() ||
            db.prepare(`SELECT id_petugas FROM petugas WHERE peran = 'Pengurus' ORDER BY id_petugas ASC LIMIT 1`)
              .get() ||
            db.prepare(`SELECT id_petugas FROM petugas WHERE peran = 'Sistem' ORDER BY id_petugas ASC LIMIT 1`)
              .get()) as { id_petugas: number } | undefined;

          if (fallbackPetugas) {
            for (const ap of adminPetugas) {
              db.prepare(`UPDATE simpanan SET id_petugas = ? WHERE id_petugas = ?`).run(
                fallbackPetugas.id_petugas,
                ap.id_petugas
              );
              db.prepare(`UPDATE pinjaman SET id_petugas = ? WHERE id_petugas = ?`).run(
                fallbackPetugas.id_petugas,
                ap.id_petugas
              );
              db.prepare(`UPDATE cicilan SET id_petugas = ? WHERE id_petugas = ?`).run(
                fallbackPetugas.id_petugas,
                ap.id_petugas
              );
            }
          }
        }

        if (adminUsers.length > 0) {
          const fallbackUser = (db
            .prepare(`SELECT id_user FROM user WHERE role = 'Pengurus' ORDER BY id_user ASC LIMIT 1`)
            .get() ||
            db.prepare(`SELECT id_user FROM user WHERE role = 'Petugas' ORDER BY id_user ASC LIMIT 1`)
              .get()) as { id_user: number } | undefined;

          if (fallbackUser) {
            for (const au of adminUsers) {
              db.prepare(`UPDATE log_aktivitas SET id_user = ? WHERE id_user = ?`).run(
                fallbackUser.id_user,
                au.id_user
              );
            }
          }
        }

        db.prepare(`DELETE FROM user WHERE role = 'Admin' OR username = 'admin'`).run();
        db.prepare(`DELETE FROM petugas WHERE peran = 'Admin'`).run();
      });
    }
  }
}

export function runInTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw err;
  }
}
