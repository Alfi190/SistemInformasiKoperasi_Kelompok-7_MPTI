import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../db/database.js';

export type UserRole = 'Pengurus' | 'Manajer' | 'Anggota';

export interface AuthUser {
  id_user: number;
  id_anggota: number | null;
  no_anggota: string | null;
  nip: string | null;
  nama: string;
  username: string;
  role: UserRole;
  status_user: string;
  last_login: string | null;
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

const revokedBeforeByUser = new Map<number, number>();
const issuedSeqByUser = new Map<number, number>();

function nextTokenStamp(idUser: number): number {
  const prev = Math.max(revokedBeforeByUser.get(idUser) || 0, issuedSeqByUser.get(idUser) || 0);
  const stamp = Math.max(Date.now(), prev + 1);
  issuedSeqByUser.set(idUser, stamp);
  return stamp;
}

export function revokeUserTokens(idUser: number): void {
  // Invalidate every token issued at or before this monotonic millisecond stamp
  const prev = Math.max(revokedBeforeByUser.get(idUser) || 0, issuedSeqByUser.get(idUser) || 0);
  revokedBeforeByUser.set(idUser, Math.max(Date.now(), prev + 1));
}

export function signToken(payload: { id_user: number; username: string; role: UserRole }): string {
  const iatMs = nextTokenStamp(payload.id_user);
  return jwt.sign({ ...payload, iatMs }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '24h' });
}

export function loadUserById(id_user: number): AuthUser | null {
  const row = db
    .prepare(`
      SELECT u.id_user, u.id_anggota, u.nama, u.username, u.role, u.status_user, u.last_login,
             a.no_anggota, a.nip
      FROM users u
      LEFT JOIN anggota a ON a.id_anggota = u.id_anggota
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
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as {
      id_user: number;
      iat?: number;
      iatMs?: number;
    };
    const revokedBefore = revokedBeforeByUser.get(decoded.id_user);
    const tokenStamp = typeof decoded.iatMs === 'number' ? decoded.iatMs : (decoded.iat ?? 0) * 1000;
    if (revokedBefore && tokenStamp <= revokedBefore) {
      res.status(401).json({ error: 'Sesi telah diakhiri. Silakan login kembali.' });
      return;
    }
    const user = loadUserById(decoded.id_user);
    if (!user || user.status_user !== 'Aktif') {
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
