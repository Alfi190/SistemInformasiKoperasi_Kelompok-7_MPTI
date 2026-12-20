import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '../../..');
export const DB_PATH = process.env.DB_PATH || path.join(ROOT_DIR, 'database', 'gaji.db');
export const SCHEMA_PATH = path.join(ROOT_DIR, 'database', 'schema_sqlite.sql');
export const POLICY_PATH = process.env.POLICY_PATH || path.join(ROOT_DIR, 'database', 'kebijakan_koperasi.json');
export const UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(ROOT_DIR, 'server', 'uploads');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(path.dirname(POLICY_PATH), { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

export function round2(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const res = Math.round((n + Math.sign(n) * Number.EPSILON * Math.max(1, Math.abs(n))) * 100) / 100;
  return Object.is(res, -0) ? 0 : res;
}

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getNowIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function assertPeriodOpen(dateIso: string): void {
  if (!isValidIsoDate(dateIso)) return;
  const closed = db
    .prepare(`
      SELECT no_laporan, periode_awal, periode_akhir
      FROM laporan_operasional
      WHERE status_pengesahan = 'Disahkan'
        AND date(?) BETWEEN date(periode_awal) AND date(periode_akhir)
      LIMIT 1
    `)
    .get(dateIso) as { no_laporan: string; periode_awal: string; periode_akhir: string } | undefined;
  if (closed) {
    throw Object.assign(
      new Error(
        `Periode ${closed.periode_awal} s.d. ${closed.periode_akhir} sudah ditutup dan Disahkan pada ${closed.no_laporan}. Transaksi bertanggal ${dateIso} tidak dapat dicatat ke periode tertutup.`
      ),
      { status: 400 }
    );
  }
}

export function initDatabase(): void {
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schemaSql);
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
      // ignore rollback failure
    }
    throw err;
  }
}

export function nextDocNumber(
  table: string,
  column: string,
  prefix: string,
  padLength = 4
): string {
  const startIdx = prefix.length + 1;
  const row = db
    .prepare(
      `SELECT MAX(CAST(substr(${column}, ${startIdx}) AS INTEGER)) AS max_seq FROM ${table} WHERE ${column} LIKE ? AND substr(${column}, ${startIdx}) GLOB '[0-9]*'`
    )
    .get(`${prefix}%`) as { max_seq: number | null } | undefined;
  const seq = Number(row?.max_seq || 0) + 1;
  return `${prefix}${String(seq).padStart(padLength, '0')}`;
}
