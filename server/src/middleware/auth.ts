import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../db/database.js';

export type UserRole = 'Petugas' | 'Pengurus' | 'Anggota';

export interface AuthUser {
  id_user: number;
  username: string;
  role: UserRole;
  status_akun: string;
  id_petugas: number | null;
  no_anggota: string | null;
  nama: string;
  nip: string | null;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
}

const JWT_SECRET = (() => {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.trim().length >= 16) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Environment variable JWT_SECRET wajib disetel (minimal 16 karakter) di mode produksi.');
  }
  if (!secret) {
    console.warn('[SECURITY] Menggunakan fallback JWT_SECRET pengembangan. Setel JWT_SECRET sebelum produksi.');
  }
  return secret || 'koperasi-pt-abc-secret-key-2026';
})();

export function signToken(payload: { id_user: number; username: string; role: UserRole }): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '24h' });
}

export function loadUserById(id_user: number): AuthUser | null {
  const row = db
    .prepare(`
      SELECT u.id_user, u.username, u.role, u.status_akun, u.id_petugas, u.no_anggota,
             COALESCE(p.nama_petugas, pg.nama, u.username) AS nama,
             COALESCE(p.nip, a.nip) AS nip
      FROM user u
      LEFT JOIN petugas p ON p.id_petugas = u.id_petugas
      LEFT JOIN anggota a ON a.no_anggota = u.no_anggota
      LEFT JOIN pegawai pg ON pg.nip = a.nip
      WHERE u.id_user = ?
    `)
    .get(id_user) as AuthUser | undefined;

  return row || null;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;

  if (!token) {
    res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan login kembali.' });
    return;
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { id_user: number };
    const user = loadUserById(decoded.id_user);
    if (!user || user.status_akun !== 'Aktif') {
      res.status(401).json({ error: 'Akun tidak aktif atau tidak ditemukan.' });
      return;
    }
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Token sesi tidak valid atau kedaluwarsa.' });
    return;
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Belum terautentikasi.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        error: `Akses ditolak. Fitur ini hanya untuk peran: ${roles.join(', ')}.`,
      });
      return;
    }
    next();
  };
}

export function resolveOperatorPetugasId(user: AuthUser): number {
  if (user.id_petugas) return user.id_petugas;
  const systemOperator = db
    .prepare(`SELECT id_petugas FROM petugas WHERE peran = 'Sistem' ORDER BY id_petugas ASC LIMIT 1`)
    .get() as { id_petugas: number } | undefined;
  if (systemOperator) return systemOperator.id_petugas;

  const petugasFallback = db
    .prepare(`SELECT id_petugas FROM petugas WHERE peran = 'Petugas' ORDER BY id_petugas ASC LIMIT 1`)
    .get() as { id_petugas: number } | undefined;
  if (petugasFallback) return petugasFallback.id_petugas;

  const fallback = db.prepare(`SELECT id_petugas FROM petugas ORDER BY id_petugas ASC LIMIT 1`).get() as
    | { id_petugas: number }
    | undefined;
  return fallback?.id_petugas || 1;
}
