import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db, getNowIso } from '../db/database.js';
import {
  loadUserById,
  requireAuth,
  revokeUserTokens,
  signToken,
  type AuthedRequest,
  type UserRole,
} from '../middleware/auth.js';

const router = Router();

router.post('/login', (req, res) => {
  const body = (req.body || {}) as { username?: unknown; password?: unknown };
  const cleanUser = typeof body.username === 'string' ? body.username.trim() : '';
  const cleanPass = typeof body.password === 'string' ? body.password : '';

  if (!cleanUser || !cleanPass) {
    res.status(400).json({ error: 'Username / Nama / NIP dan password wajib diisi.' });
    return;
  }

  const userRow = db
    .prepare(`
      SELECT u.id_user, u.username, u.password_hash, u.role, u.status_user, u.id_anggota, u.nama
      FROM users u
      LEFT JOIN anggota a ON a.id_anggota = u.id_anggota
      WHERE LOWER(u.username) = LOWER(?)
         OR LOWER(COALESCE(a.nip, '')) = LOWER(?)
         OR LOWER(COALESCE(a.no_anggota, '')) = LOWER(?)
         OR LOWER(COALESCE(a.email, '')) = LOWER(?)
         OR LOWER(u.nama) = LOWER(?)
      ORDER BY
        CASE
          WHEN LOWER(u.username) = LOWER(?) THEN 0
          WHEN LOWER(COALESCE(a.nip, '')) = LOWER(?) THEN 1
          WHEN LOWER(COALESCE(a.no_anggota, '')) = LOWER(?) THEN 2
          WHEN LOWER(COALESCE(a.email, '')) = LOWER(?) THEN 3
          ELSE 4
        END,
        u.id_user ASC
      LIMIT 1
    `)
    .get(cleanUser, cleanUser, cleanUser, cleanUser, cleanUser, cleanUser, cleanUser, cleanUser, cleanUser) as
    | {
        id_user: number;
        username: string;
        password_hash: string;
        role: UserRole;
        status_user: string;
        id_anggota: number | null;
        nama: string;
      }
    | undefined;

  if (!userRow || !bcrypt.compareSync(cleanPass, userRow.password_hash)) {
    res.status(401).json({ error: 'Nama / Username / NIP atau password tidak sesuai.' });
    return;
  }

  if (userRow.status_user !== 'Aktif') {
    res.status(403).json({
      error: 'Akun Anda sedang Nonaktif. Silakan hubungi Pengurus Koperasi untuk aktivasi.',
    });
    return;
  }

  db.prepare(`UPDATE users SET last_login = ? WHERE id_user = ?`).run(getNowIso(), userRow.id_user);

  const fullUser = loadUserById(userRow.id_user);
  if (!fullUser) {
    res.status(500).json({ error: 'Gagal memuat profil pengguna.' });
    return;
  }

  const token = signToken({
    id_user: fullUser.id_user,
    username: fullUser.username,
    role: fullUser.role,
  });

  res.json({ token, user: fullUser });
});

router.get('/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

router.post('/change-password', requireAuth, (req: AuthedRequest, res) => {
  const body = (req.body || {}) as { old_password?: unknown; new_password?: unknown };
  const oldPass = typeof body.old_password === 'string' ? body.old_password : '';
  const newPass = typeof body.new_password === 'string' ? body.new_password.trim() : '';
  if (!oldPass || !newPass) {
    res.status(400).json({ error: 'Password lama dan password baru wajib diisi.' });
    return;
  }
  if (newPass.length < 6) {
    res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
    return;
  }

  const row = db
    .prepare(`SELECT password_hash FROM users WHERE id_user = ?`)
    .get(req.user!.id_user) as { password_hash: string } | undefined;
  if (!row || !bcrypt.compareSync(oldPass, row.password_hash)) {
    res.status(400).json({ error: 'Password lama tidak sesuai.' });
    return;
  }

  const nextHash = bcrypt.hashSync(newPass, 10);
  db.prepare(`UPDATE users SET password_hash = ? WHERE id_user = ?`).run(nextHash, req.user!.id_user);
  revokeUserTokens(req.user!.id_user);
  const newToken = signToken({
    id_user: req.user!.id_user,
    username: req.user!.username,
    role: req.user!.role,
  });
  res.json({ message: 'Password akun berhasil diperbarui.', token: newToken });
});

router.post('/logout', requireAuth, (req: AuthedRequest, res) => {
  revokeUserTokens(req.user!.id_user);
  res.json({ message: 'Berhasil keluar dari sistem.' });
});

export default router;
