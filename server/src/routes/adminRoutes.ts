import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db, getNowIso, runInTransaction } from '../db/database.js';
import { requireAuth, requireRole, revokeUserTokens, signToken, type AuthedRequest, type UserRole } from '../middleware/auth.js';
import { getPolicy, updatePolicy } from '../services/policyService.js';

const router = Router();

router.get('/policy', requireAuth, (_req, res) => {
  res.json({ policy: getPolicy() });
});

router.put('/policy', requireAuth, requireRole('Manajer'), (req: AuthedRequest, res) => {
  const updated = updatePolicy(req.body || {});
  res.json({ message: 'Kebijakan koperasi berhasil diperbarui.', policy: updated });
});

router.get('/users', requireAuth, requireRole('Manajer'), (_req, res) => {
  const rows = db
    .prepare(`
      SELECT u.id_user, u.id_anggota, u.nama, u.username, u.role, u.status_user, u.last_login, u.created_at,
             a.no_anggota, a.nip
      FROM users u
      LEFT JOIN anggota a ON a.id_anggota = u.id_anggota
      ORDER BY u.id_user ASC
    `)
    .all();
  res.json({ users: rows });
});

router.post('/users', requireAuth, requireRole('Manajer'), (req: AuthedRequest, res) => {
  const body = (req.body || {}) as {
    nama?: unknown;
    username?: unknown;
    password?: unknown;
    role?: UserRole;
    id_anggota?: unknown;
  };
  const nama = typeof body.nama === 'string' ? body.nama.trim() : '';
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password.trim() : '';
  const role = body.role;

  if (!nama || !username || password.length < 6) {
    res.status(400).json({ error: 'Nama, username, dan password (minimal 6 karakter non-spasi) wajib diisi.' });
    return;
  }
  if (!role || !['Pengurus', 'Manajer', 'Anggota'].includes(role)) {
    res.status(400).json({ error: 'Role wajib Pengurus, Manajer, atau Anggota.' });
    return;
  }

  let linkedAnggotaId: number | null = null;
  if (role === 'Anggota') {
    const rawId = Number(body.id_anggota || 0);
    if (!Number.isInteger(rawId) || rawId <= 0) {
      res.status(400).json({ error: 'Akun role Anggota wajib ditautkan ke id_anggota yang valid.' });
      return;
    }
    const existsAgt = db.prepare(`SELECT id_anggota FROM anggota WHERE id_anggota = ?`).get(rawId) as
      | { id_anggota: number }
      | undefined;
    if (!existsAgt) {
      res.status(400).json({ error: `Anggota dengan ID ${rawId} tidak ditemukan.` });
      return;
    }
    const dupAgtUser = db.prepare(`SELECT 1 FROM users WHERE id_anggota = ?`).get(rawId);
    if (dupAgtUser) {
      res.status(400).json({ error: 'Anggota tersebut sudah memiliki akun login.' });
      return;
    }
    linkedAnggotaId = rawId;
  }

  const dup = db.prepare(`SELECT 1 FROM users WHERE LOWER(username) = LOWER(?)`).get(username);
  if (dup) {
    res.status(400).json({ error: `Username '${username}' sudah digunakan.` });
    return;
  }

  const info = db
    .prepare(`
      INSERT INTO users (id_anggota, nama, username, password_hash, role, status_user)
      VALUES (?, ?, ?, ?, ?, 'Aktif')
    `)
    .run(linkedAnggotaId, nama, username, bcrypt.hashSync(password, 10), role);

  res.status(201).json({
    message: `Akun ${username} (${role}) berhasil dibuat.`,
    id_user: Number(info.lastInsertRowid),
  });
});

router.patch('/users/:id', requireAuth, requireRole('Manajer'), (req: AuthedRequest, res) => {
  const idUser = Number(req.params.id);
  const body = (req.body || {}) as {
    status_user?: 'Aktif' | 'Nonaktif';
    role?: UserRole;
    reset_password?: unknown;
  };
  const { status_user, role } = body;
  const resetPassword = typeof body.reset_password === 'string' ? body.reset_password.trim() : undefined;

  if (idUser === req.user!.id_user && status_user === 'Nonaktif') {
    res.status(400).json({ error: 'Anda tidak dapat menonaktifkan akun Anda sendiri.' });
    return;
  }

  const existing = db.prepare(`SELECT * FROM users WHERE id_user = ?`).get(idUser) as
    | { id_user: number; id_anggota: number | null; role: UserRole; status_user: string; username: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
    return;
  }

  if (status_user && !['Aktif', 'Nonaktif'].includes(status_user)) {
    res.status(400).json({ error: 'Status user wajib Aktif atau Nonaktif.' });
    return;
  }
  if (role && !['Pengurus', 'Manajer', 'Anggota'].includes(role)) {
    res.status(400).json({ error: 'Role wajib Pengurus, Manajer, atau Anggota.' });
    return;
  }
  if (role === 'Anggota' && !existing.id_anggota) {
    res.status(400).json({ error: 'Akun tanpa tautan data anggota tidak dapat diubah menjadi role Anggota.' });
    return;
  }
  if (body.reset_password !== undefined && body.reset_password !== '' && (!resetPassword || resetPassword.length < 6)) {
    res.status(400).json({ error: 'Password reset minimal 6 karakter non-spasi.' });
    return;
  }

  const nextStatus = status_user || existing.status_user;
  const nextRole = role || existing.role;

  runInTransaction(() => {
    db.prepare(`UPDATE users SET status_user = ?, role = ? WHERE id_user = ?`).run(
      nextStatus,
      nextRole,
      idUser
    );
    if (status_user && existing.id_anggota) {
      db.prepare(`UPDATE anggota SET status_anggota = ?, updated_at = ? WHERE id_anggota = ?`).run(
        status_user,
        getNowIso(),
        existing.id_anggota
      );
    }
    if (resetPassword && resetPassword.length >= 6) {
      db.prepare(`UPDATE users SET password_hash = ? WHERE id_user = ?`).run(
        bcrypt.hashSync(resetPassword, 10),
        idUser
      );
    }
  });

  const mustRevoke = nextStatus === 'Nonaktif' || (resetPassword && resetPassword.length >= 6) || nextRole !== existing.role;
  let newToken: string | undefined;
  if (mustRevoke) {
    revokeUserTokens(idUser);
    if (req.user!.id_user === idUser && nextStatus === 'Aktif') {
      newToken = signToken({ id_user: idUser, username: existing.username, role: nextRole });
    }
  }

  res.json({
    message: `Akun ${existing.username} berhasil diperbarui.`,
    ...(newToken ? { token: newToken } : {}),
  });
});

export default router;
