import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db/database.js';
import { loadUserById, requireAuth, signToken, type AuthedRequest } from '../middleware/auth.js';
import { recordLog } from '../services/logService.js';

const router = Router();

router.post('/login', (req, res) => {
  const { username, password } = (req.body || {}) as { username?: unknown; password?: unknown };
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    res.status(400).json({ error: 'Nama / Username / NIP dan password wajib diisi.' });
    return;
  }

  type LoginRow = {
    id_user: number;
    username: string;
    password_hash: string;
    role: 'Petugas' | 'Pimpinan' | 'Anggota';
    status_akun: string;
  };

  const cleanUser = username.trim();
  const exactUser = db
    .prepare(`SELECT id_user, username, password_hash, role, status_akun FROM user WHERE LOWER(username) = LOWER(?)`)
    .get(cleanUser) as LoginRow | undefined;

  const candidates: LoginRow[] = exactUser
    ? [exactUser]
    : (db
        .prepare(`
          SELECT u.id_user, u.username, u.password_hash, u.role, u.status_akun
          FROM user u
          LEFT JOIN petugas p ON p.id_petugas = u.id_petugas
          LEFT JOIN anggota a ON a.no_anggota = u.no_anggota
          LEFT JOIN pegawai pg ON pg.nip = a.nip
          WHERE (TRIM(COALESCE(p.nama_petugas, pg.nama, '')) != '' AND LOWER(TRIM(COALESCE(p.nama_petugas, pg.nama, ''))) = LOWER(?))
             OR (TRIM(COALESCE(a.no_anggota, '')) != '' AND LOWER(TRIM(COALESCE(a.no_anggota, ''))) = LOWER(?))
             OR (TRIM(COALESCE(a.email, pg.email, '')) != '' AND LOWER(TRIM(COALESCE(a.email, pg.email, ''))) = LOWER(?))
          ORDER BY CASE u.role WHEN 'Pimpinan' THEN 1 WHEN 'Petugas' THEN 2 ELSE 3 END, u.id_user ASC
        `)
        .all(cleanUser, cleanUser, cleanUser) as LoginRow[]);

  if (candidates.length === 0) {
    res.status(401).json({ error: 'Nama / Username / NIP tidak terdaftar.' });
    return;
  }

  const activeCandidates = candidates.filter((c) => c.status_akun === 'Aktif');
  const matchedActive = activeCandidates.find((c) => bcrypt.compareSync(password, c.password_hash));

  if (!matchedActive) {
    if (activeCandidates.length === 0) {
      res.status(403).json({ error: 'Akun Anda berstatus Non-Aktif. Hubungi Pimpinan Koperasi.' });
      return;
    }
    res.status(401).json({ error: 'Password salah.' });
    return;
  }

  const userRow = matchedActive;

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
  const { old_password, new_password } = (req.body || {}) as { old_password?: unknown; new_password?: unknown };
  if (typeof old_password !== 'string' || typeof new_password !== 'string' || !old_password || !new_password) {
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
