import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db, runInTransaction } from '../db/database.js';
import { requireAuth, requireRole, type AuthedRequest, type UserRole } from '../middleware/auth.js';
import { getMemberBalances } from '../services/balanceService.js';
import { recordLog } from '../services/logService.js';
import { notifyRole } from '../services/notificationService.js';
import { getPolicy, updatePolicy } from '../services/policyService.js';

const router = Router();

router.get('/departemen', requireAuth, (_req, res) => {
  const rows = db.prepare(`SELECT * FROM departemen ORDER BY kode_dept ASC`).all();
  res.json({ departemen: rows });
});

router.get('/pegawai', requireAuth, requireRole('Petugas', 'Pimpinan'), (_req, res) => {
  const rows = db
    .prepare(`
      SELECT p.*, d.nama_dept, a.no_anggota
      FROM pegawai p
      JOIN departemen d ON d.kode_dept = p.kode_dept
      LEFT JOIN anggota a ON a.nip = p.nip
      ORDER BY p.nip ASC
    `)
    .all();
  res.json({ pegawai: rows });
});

// Add new real employee to SI Personalia / SI Penggajian (Pimpinan only)
router.post('/pegawai', requireAuth, requireRole('Pimpinan'), (req: AuthedRequest, res) => {
  const {
    nip,
    nama,
    tempat_lahir,
    tgl_lahir,
    jenis_kelamin,
    alamat,
    no_telp,
    kode_dept,
    jabatan,
    status_pegawai,
    gaji_bersih,
    potongan_berjalan,
    email,
  } = req.body as {
    nip?: string;
    nama?: string;
    tempat_lahir?: string;
    tgl_lahir?: string;
    jenis_kelamin?: string;
    alamat?: string;
    no_telp?: string;
    kode_dept?: string;
    jabatan?: string;
    status_pegawai?: 'Aktif' | 'Non-Aktif';
    gaji_bersih?: number;
    potongan_berjalan?: number;
    email?: string;
  };

  const cleanNip = (nip || '').trim();
  const cleanNama = (nama || '').trim();
  if (!cleanNip || !cleanNama || !kode_dept || !jabatan) {
    res.status(400).json({ error: 'NIP, Nama Pegawai, Departemen, dan Jabatan wajib diisi.' });
    return;
  }

  const deptExists = db.prepare(`SELECT 1 FROM departemen WHERE kode_dept = ?`).get(kode_dept.trim());
  if (!deptExists) {
    res.status(400).json({ error: `Departemen ${kode_dept} tidak ditemukan.` });
    return;
  }

  const gajiBersihVal = Number(gaji_bersih ?? 0);
  const potonganVal = Number(potongan_berjalan ?? 0);
  if (!Number.isFinite(gajiBersihVal) || gajiBersihVal < 0 || !Number.isFinite(potonganVal) || potonganVal < 0) {
    res.status(400).json({ error: 'Gaji bersih dan potongan berjalan harus berupa angka >= 0.' });
    return;
  }
  if (status_pegawai !== undefined && !['Aktif', 'Non-Aktif'].includes(status_pegawai)) {
    res.status(400).json({ error: 'Status pegawai harus Aktif atau Non-Aktif.' });
    return;
  }

  const dup = db.prepare(`SELECT 1 FROM pegawai WHERE nip = ?`).get(cleanNip);
  if (dup) {
    res.status(400).json({ error: `Pegawai dengan NIP ${cleanNip} sudah terdaftar di SI Personalia.` });
    return;
  }

  db.prepare(`
    INSERT INTO pegawai (
      nip, nama, tempat_lahir, tgl_lahir, jenis_kelamin, alamat, no_telp,
      kode_dept, jabatan, status_pegawai, gaji_bersih, potongan_berjalan, email
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    cleanNip,
    cleanNama,
    (tempat_lahir || 'Padang').trim(),
    (tgl_lahir || '1995-01-01').trim(),
    (jenis_kelamin || 'Laki-laki').trim(),
    (alamat || 'Jl. Khatib Sulaiman, Padang, Sumatera Barat').trim(),
    (no_telp || '081200000000').trim(),
    kode_dept.trim(),
    jabatan.trim(),
    status_pegawai === 'Non-Aktif' ? 'Non-Aktif' : 'Aktif',
    gajiBersihVal,
    potonganVal,
    email ? email.trim() : null
  );

  recordLog({
    id_user: req.user!.id_user,
    aktivitas: 'Tambah Data Pegawai Real (SI Personalia)',
    keterangan: `Pegawai baru ${cleanNama} (NIP ${cleanNip}, ${kode_dept}) ditambahkan ke Basis Data Kepegawaian PT ABC.`,
    kategori: 'SI_PERSONALIA',
    referensi_id: cleanNip,
  });

  res.status(201).json({ message: `Pegawai ${cleanNama} (NIP ${cleanNip}) berhasil ditambahkan ke SI Personalia.` });
});

// Allow Pimpinan to simulate SI Personalia / SI Penggajian state changes on a Pegawai (helpful for live demos)
router.patch('/pegawai/:nip', requireAuth, requireRole('Pimpinan'), (req: AuthedRequest, res) => {
  const nip = String(req.params.nip);
  const { status_pegawai, gaji_bersih, potongan_berjalan } = req.body as {
    status_pegawai?: 'Aktif' | 'Non-Aktif';
    gaji_bersih?: number;
    potongan_berjalan?: number;
  };

  const existing = db.prepare(`SELECT * FROM pegawai WHERE nip = ?`).get(nip) as
    | { status_pegawai: string; gaji_bersih: number; potongan_berjalan: number; nama: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Pegawai tidak ditemukan.' });
    return;
  }

  if (status_pegawai !== undefined && !['Aktif', 'Non-Aktif'].includes(status_pegawai)) {
    res.status(400).json({ error: 'Status pegawai harus Aktif atau Non-Aktif.' });
    return;
  }
  const nextGaji = gaji_bersih !== undefined ? Number(gaji_bersih) : existing.gaji_bersih;
  const nextPotongan = potongan_berjalan !== undefined ? Number(potongan_berjalan) : existing.potongan_berjalan;
  if (!Number.isFinite(nextGaji) || nextGaji < 0 || !Number.isFinite(nextPotongan) || nextPotongan < 0) {
    res.status(400).json({ error: 'Gaji bersih dan potongan berjalan harus berupa angka >= 0.' });
    return;
  }

  const nextStatusPegawai = status_pegawai ?? existing.status_pegawai;
  db.prepare(`UPDATE pegawai SET status_pegawai = ?, gaji_bersih = ?, potongan_berjalan = ? WHERE nip = ?`).run(
    nextStatusPegawai,
    nextGaji,
    nextPotongan,
    nip
  );

  recordLog({
    id_user: req.user!.id_user,
    aktivitas: 'Pembaruan Data Simulasi SI Personalia / Penggajian',
    keterangan: `Data pegawai ${existing.nama} (${nip}) diperbarui (status: ${nextStatusPegawai}).`,
    kategori: 'SI_PERSONALIA',
    referensi_id: nip,
  });

  let settlementHrd: {
    no_anggota: string;
    sisa_pinjaman: number;
    saldo_simpanan: number;
    potong_simpanan: number;
    potong_pesangon_hrd: number;
    sisa_simpanan_dikembalikan: number;
  } | null = null;
  let extraMessage = '';

  // Jika pegawai menjadi Non-Aktif (resign/berhenti) dan masih memiliki sisa pinjaman koperasi,
  // hitung penyelesaian otomatis: potong saldo simpanan + uang pesangon/gaji terakhir melalui HRD.
  if (existing.status_pegawai !== 'Non-Aktif' && nextStatusPegawai === 'Non-Aktif') {
    const memberRow = db.prepare(`SELECT no_anggota FROM anggota WHERE nip = ?`).get(nip) as
      | { no_anggota: string }
      | undefined;
    if (memberRow) {
      const bal = getMemberBalances({ no_anggota: memberRow.no_anggota })[0];
      if (bal && bal.sisa_pinjaman > 0) {
        const sisaPinjaman = bal.sisa_pinjaman;
        const saldoSimpanan = bal.saldo_simpanan;
        const potongSimpanan = Math.min(sisaPinjaman, saldoSimpanan);
        const potongPesangonHrd = Math.max(0, sisaPinjaman - saldoSimpanan);
        const sisaSimpananDikembalikan = Math.max(0, saldoSimpanan - sisaPinjaman);

        settlementHrd = {
          no_anggota: memberRow.no_anggota,
          sisa_pinjaman: sisaPinjaman,
          saldo_simpanan: saldoSimpanan,
          potong_simpanan: potongSimpanan,
          potong_pesangon_hrd: potongPesangonHrd,
          sisa_simpanan_dikembalikan: sisaSimpananDikembalikan,
        };

        const detailSettlement = `Sisa pinjaman Rp ${sisaPinjaman.toLocaleString('id-ID')} diselesaikan via potong Saldo Simpanan Rp ${potongSimpanan.toLocaleString('id-ID')} + potongan pesangon/gaji terakhir melalui HRD Rp ${potongPesangonHrd.toLocaleString('id-ID')}.`;
        extraMessage = ` Perhatian Resign/HRD: ${detailSettlement}`;

        recordLog({
          id_user: req.user!.id_user,
          aktivitas: 'Penyelesaian Pinjaman Resign via Simpanan & HRD',
          keterangan: `Pegawai ${existing.nama} (${memberRow.no_anggota}) berstatus Non-Aktif dengan pinjaman belum lunas. ${detailSettlement}`,
          kategori: 'SI_PERSONALIA',
          referensi_id: memberRow.no_anggota,
          nominal_perubahan: sisaPinjaman,
        });

        notifyRole('Petugas', {
          judul: 'Tindak Lanjut Penyelesaian Pinjaman Karyawan Resign',
          pesan: `${existing.nama} (${memberRow.no_anggota}) berstatus Non-Aktif di SI Personalia. ${detailSettlement}`,
          tipe: 'warning',
          kategori: 'PINJAMAN',
          target_nav: 'pinjaman',
          referensi_id: memberRow.no_anggota,
        });

        notifyRole('Pimpinan', {
          judul: 'Laporan Penyelesaian Pinjaman Resign via HRD',
          pesan: `${existing.nama} (${memberRow.no_anggota}) berstatus Non-Aktif di SI Personalia. ${detailSettlement}`,
          tipe: 'warning',
          kategori: 'PINJAMAN',
          target_nav: 'keputusan',
          referensi_id: memberRow.no_anggota,
        });
      }
    }
  }

  res.json({
    message: `Data pegawai berhasil diperbarui.${extraMessage}`,
    settlement_hrd: settlementHrd,
  });
});

// Users & Roles
router.get('/users', requireAuth, requireRole('Pimpinan'), (_req, res) => {
  const rows = db
    .prepare(`
      SELECT u.id_user, u.username, u.role, u.status_akun, u.id_petugas, u.no_anggota,
             COALESCE(pt.nama_petugas, pg.nama, u.username) AS nama
      FROM user u
      LEFT JOIN petugas pt ON pt.id_petugas = u.id_petugas
      LEFT JOIN anggota a ON a.no_anggota = u.no_anggota
      LEFT JOIN pegawai pg ON pg.nip = a.nip
      ORDER BY u.id_user ASC
    `)
    .all();
  res.json({ users: rows });
});

router.post('/users', requireAuth, requireRole('Pimpinan'), (req: AuthedRequest, res) => {
  const { username, password, role, nama_petugas } = req.body as {
    username?: string;
    password?: string;
    role?: UserRole;
    nama_petugas?: string;
  };
  if (!username || !password || !role) {
    res.status(400).json({ error: 'Username, password, dan role wajib diisi.' });
    return;
  }
  if (!['Petugas', 'Pimpinan'].includes(role)) {
    res.status(400).json({ error: 'Akun pengelola hanya boleh ber-role Petugas atau Pimpinan. Akun Anggota dibuat otomatis melalui pendaftaran [I1].' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password minimal 6 karakter.' });
    return;
  }

  const cleanUsername = username.trim();
  if (!cleanUsername) {
    res.status(400).json({ error: 'Username wajib diisi.' });
    return;
  }

  const dup = db.prepare(`SELECT 1 FROM user WHERE LOWER(username) = LOWER(?)`).get(cleanUsername);
  if (dup) {
    res.status(400).json({ error: 'Username sudah digunakan.' });
    return;
  }

  const hash = bcrypt.hashSync(password, 10);
  runInTransaction(() => {
    const info = db
      .prepare(`INSERT INTO petugas (nama_petugas, nip, peran) VALUES (?, NULL, ?)`)
      .run((nama_petugas || cleanUsername).trim(), role);
    const idPetugas = Number(info.lastInsertRowid);

    const uInfo = db
      .prepare(`INSERT INTO user (username, password_hash, role, status_akun, id_petugas, no_anggota) VALUES (?, ?, ?, 'Aktif', ?, NULL)`)
      .run(cleanUsername, hash, role, idPetugas);

    recordLog({
      id_user: req.user!.id_user,
      aktivitas: 'Pembuatan Akun Pengguna Baru',
      keterangan: `Akun ${cleanUsername} dengan role ${role} dibuat oleh Pimpinan.`,
      kategori: 'SISTEM',
      referensi_id: String(uInfo.lastInsertRowid),
    });
  });

  res.status(201).json({ message: 'Akun pengguna berhasil dibuat.' });
});

router.patch('/users/:id_user', requireAuth, requireRole('Pimpinan'), (req: AuthedRequest, res) => {
  const idUser = Number(req.params.id_user);
  const { role, status_akun, password } = req.body as {
    role?: UserRole;
    status_akun?: 'Aktif' | 'Non-Aktif';
    password?: string;
  };

  if (role !== undefined && !['Petugas', 'Pimpinan', 'Anggota'].includes(role)) {
    res.status(400).json({ error: 'Role tidak valid.' });
    return;
  }
  if (status_akun !== undefined && !['Aktif', 'Non-Aktif'].includes(status_akun)) {
    res.status(400).json({ error: 'Status akun harus Aktif atau Non-Aktif.' });
    return;
  }
  if (password !== undefined && password !== '' && password.length < 6) {
    res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
    return;
  }

  const existing = db.prepare(`SELECT * FROM user WHERE id_user = ?`).get(idUser) as
    | {
        id_user: number;
        username: string;
        role: UserRole;
        status_akun: string;
        password_hash: string;
        id_petugas: number | null;
        no_anggota: string | null;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Akun tidak ditemukan.' });
    return;
  }

  if (idUser === req.user!.id_user && (status_akun === 'Non-Aktif' || (role && role !== existing.role))) {
    res.status(400).json({ error: 'Pimpinan tidak dapat menonaktifkan atau mengubah role akunnya sendiri.' });
    return;
  }
  if (role !== undefined && role !== existing.role && (existing.role === 'Anggota' || role === 'Anggota')) {
    res.status(400).json({ error: 'Role akun Anggota tidak dapat diubah atau dialihkan dari/ke akun pengelola.' });
    return;
  }

  const nextHash = password ? bcrypt.hashSync(password, 10) : existing.password_hash;
  const nextRole = role ?? existing.role;
  const nextStatus = status_akun ?? existing.status_akun;

  if (existing.no_anggota && status_akun === 'Aktif' && existing.status_akun !== 'Aktif') {
    const verifiedSp = db
      .prepare(`SELECT 1 FROM simpanan WHERE no_anggota = ? AND kode_jenis = 'SP' AND status_verifikasi = 'Terverifikasi' LIMIT 1`)
      .get(existing.no_anggota);
    if (!verifiedSp) {
      res.status(400).json({
        error: 'Akun anggota ini belum memiliki Simpanan Pokok awal yang terverifikasi. Lakukan aktivasi melalui menu Data Anggota [I1] oleh Petugas.',
      });
      return;
    }
  }

  runInTransaction(() => {
    db.prepare(`UPDATE user SET role = ?, status_akun = ?, password_hash = ? WHERE id_user = ?`).run(
      nextRole,
      nextStatus,
      nextHash,
      idUser
    );

    if (role && existing.id_petugas) {
      db.prepare(`UPDATE petugas SET peran = ? WHERE id_petugas = ?`).run(nextRole, existing.id_petugas);
    }

    if (existing.no_anggota && status_akun !== undefined) {
      db.prepare(`UPDATE anggota SET status_anggota = ? WHERE no_anggota = ?`).run(nextStatus, existing.no_anggota);
    }

    recordLog({
      id_user: req.user!.id_user,
      aktivitas: 'Perubahan Hak Akses / Status Akun',
      keterangan: `Akun ${existing.username} diperbarui (role: ${nextRole}, status: ${nextStatus}).`,
      kategori: 'SISTEM',
      referensi_id: String(idUser),
    });
  });

  res.json({ message: 'Akun berhasil diperbarui.' });
});

// Logs (Pimpinan only)
router.get('/logs', requireAuth, requireRole('Pimpinan'), (req: AuthedRequest, res) => {
  const kategori = typeof req.query.kategori === 'string' ? req.query.kategori : undefined;
  let q = `
    SELECT l.id_log, l.id_user, l.aktivitas, l.waktu_aktivitas, l.keterangan, l.kategori, l.referensi_id,
           l.nominal_perubahan,
           u.username, u.role
    FROM log_aktivitas l
    JOIN user u ON u.id_user = l.id_user
    WHERE 1=1
  `;
  const params: string[] = [];
  if (kategori && kategori !== 'ALL') {
    q += ' AND l.kategori = ?';
    params.push(kategori);
  }
  q += ' ORDER BY l.waktu_aktivitas DESC, l.id_log DESC LIMIT 150';
  const rows = db.prepare(q).all(...params);
  res.json({ logs: rows });
});

// Policy config
router.get('/policy', requireAuth, (_req, res) => {
  res.json({ policy: getPolicy() });
});

router.put('/policy', requireAuth, requireRole('Pimpinan'), (req: AuthedRequest, res) => {
  try {
    const next = updatePolicy(req.body);
    const kelipatan = Number((next.plafon_persen / 100).toFixed(2));
    recordLog({
      id_user: req.user!.id_user,
      aktivitas: 'Pembaruan Kebijakan Koperasi',
      keterangan: `Kebijakan diperbarui: SP Rp ${next.simpanan_pokok}, SW Rp ${next.simpanan_wajib}, Plafon ${next.plafon_persen}% (${kelipatan}x simpanan), Rasio Gaji ${next.rasio_gaji_maks_persen}%, Bunga ${next.bunga_default_persen}%.`,
      kategori: 'SISTEM',
    });
    res.json({ message: 'Kebijakan koperasi berhasil disimpan.', policy: next });
  } catch (err) {
    const e = err as Error & { status?: number };
    res.status(e.status || 400).json({ error: e.message || 'Input kebijakan tidak valid.' });
  }
});

export default router;
