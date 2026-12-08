import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db/database.js';
import { loadUserById, requireAuth, signToken, type AuthedRequest } from '../middleware/auth.js';
import { recordLog } from '../services/logService.js';

const router = Router();

router.post('/login', (req, res) => {
  const { username, password } = req.body as { username?: string; password?: string };
  if (!username || !password) {
    res.status(400).json({ error: 'Username / NIP dan password wajib diisi.' });
    return;
  }

  const cleanUser = username.trim();
  const userRow = db
    .prepare(`SELECT id_user, username, password_hash, role, status_akun FROM user WHERE username = ?`)
    .get(cleanUser) as
    | { id_user: number; username: string; password_hash: string; role: 'Petugas' | 'Pengurus' | 'Anggota'; status_akun: string }
    | undefined;

  if (!userRow) {
    res.status(401).json({ error: 'Username / NIP tidak terdaftar.' });
    return;
  }

  if (userRow.status_akun !== 'Aktif') {
    res.status(403).json({ error: 'Akun Anda berstatus Non-Aktif. Hubungi Pengurus Koperasi.' });
    return;
  }

  const valid = bcrypt.compareSync(password, userRow.password_hash);
  if (!valid) {
    res.status(401).json({ error: 'Password salah.' });
    return;
  }

  const profile = loadUserById(userRow.id_user);
  if (!profile) {
    res.status(404).json({ error: 'Profil pengguna tidak ditemukan.' });
    return;
  }

  const token = signToken({
    id_user: userRow.id_user,
    username: userRow.username,
    role: userRow.role,
  });

  recordLog({
    id_user: userRow.id_user,
    aktivitas: 'Login Sistem',
    keterangan: `Pengguna ${profile.nama} (${userRow.role}) masuk ke sistem.`,
    kategori: 'SISTEM',
  });

  res.json({ token, user: profile });
});

router.get('/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

router.post('/change-password', requireAuth, (req: AuthedRequest, res) => {
  const { old_password, new_password } = req.body as { old_password?: string; new_password?: string };
  if (!old_password || !new_password) {
    res.status(400).json({ error: 'Password lama dan password baru wajib diisi.' });
    return;
  }
  if (new_password.length < 6) {
    res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
    return;
  }
  if (old_password === new_password) {
    res.status(400).json({ error: 'Password baru harus berbeda dari password lama.' });
    return;
  }

  const row = db
    .prepare(`SELECT password_hash FROM user WHERE id_user = ?`)
    .get(req.user!.id_user) as { password_hash: string } | undefined;

  if (!row || !bcrypt.compareSync(old_password, row.password_hash)) {
    res.status(400).json({ error: 'Password lama tidak sesuai.' });
    return;
  }

  const nextHash = bcrypt.hashSync(new_password, 10);
  db.prepare(`UPDATE user SET password_hash = ? WHERE id_user = ?`).run(nextHash, req.user!.id_user);

  recordLog({
    id_user: req.user!.id_user,
    aktivitas: 'Perubahan Password Akun',
    keterangan: `Pengguna ${req.user!.nama} (${req.user!.role}) memperbarui password akunnya.`,
    kategori: 'SISTEM',
  });

  res.json({ message: 'Password berhasil diperbarui.' });
});

export default router;
