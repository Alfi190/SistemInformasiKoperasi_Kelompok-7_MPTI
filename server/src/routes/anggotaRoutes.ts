import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { assertPeriodOpen, db, getNowIso, getTodayIso, isValidIsoDate, nextDocNumber, runInTransaction } from '../db/database.js';
import { requireAuth, requireRole, revokeUserTokens, type AuthedRequest } from '../middleware/auth.js';
import { upload, cleanupUploadedFiles, verifyUploadedMagicBytes } from '../middleware/upload.js';
import {
  clearRegistrationSecret,
  getRegistrationMeta,
  linkRegistrationMember,
  registerFileOwner,
  saveRegistrationMeta,
  saveSimpananFile,
} from '../services/fileMetaService.js';
import { createCashTransaction, getMemberBalances } from '../services/balanceService.js';
import { broadcastRefresh } from '../services/notificationService.js';
import { getPolicy } from '../services/policyService.js';

const router = Router();

const registerUpload = upload.fields([
  { name: 'berkas_ktp_file', maxCount: 1 },
  { name: 'pas_foto_file', maxCount: 1 },
  { name: 'bukti_sp_file', maxCount: 1 },
]);

const ALLOWED_UPDATE_FIELDS = new Set([
  'nama_lengkap',
  'tempat_lahir',
  'tgl_lahir',
  'jenis_kelamin',
  'unit_kerja',
  'jabatan',
  'alamat',
  'no_hp',
  'email',
]);

// Public policy endpoint (used on LoginPage / I-1 form)
router.get('/public/policy', (_req, res) => {
  res.json({ policy: getPolicy() });
});

// Public Self-Registration [I-1] (id_anggota remains NULL until Pengurus verifies!)
router.post('/public/pendaftaran', registerUpload, verifyUploadedMagicBytes, (req, res) => {
  const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
  const ktpFile = filesMap?.berkas_ktp_file?.[0];
  const fotoFile = filesMap?.pas_foto_file?.[0];
  const spFile = filesMap?.bukti_sp_file?.[0];
  const fail = (status: number, error: string) => {
    cleanupUploadedFiles([ktpFile, fotoFile, spFile]);
    res.status(status).json({ error });
  };

  const policy = getPolicy();
  const body = req.body as Record<string, string | undefined>;
  const nip = (body.nip || '').trim();
  const nik = (body.nik || '').trim();
  const nama_lengkap = (body.nama_lengkap || '').trim();
  const jenis_kelamin = (body.jenis_kelamin || '').trim().toUpperCase();
  const no_hp = (body.no_hp || '').trim();
  const email = (body.email || '').trim() || null;
  const password = (body.password || '').trim();
  const setujuPotong = body.setuju_potong_gaji === 'true' || body.setuju_potong_gaji === '1';
  const setujuSpTunai = body.setuju_sp_tunai === 'true' || body.setuju_sp_tunai === '1';
  const spRef = (body.no_referensi_sp || '').trim() || null;

  if (!nip) return fail(400, 'NIP Pegawai wajib diisi.');
  if (!/^\d{16}$/.test(nik)) return fail(400, 'NIK wajib tepat 16 digit angka.');
  if (!nama_lengkap) return fail(400, 'Nama lengkap sesuai KTP wajib diisi.');
  if (!['L', 'P'].includes(jenis_kelamin)) return fail(400, 'Jenis kelamin wajib dipilih (L/P).');
  if (!no_hp) return fail(400, 'Nomor HP wajib diisi.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Format email tidak valid.');
  if (password.length < 6) return fail(400, 'Password akun baru minimal 6 karakter.');
  if (!ktpFile) return fail(400, 'Fotokopi / scan KTP wajib diunggah.');
  if (!setujuSpTunai) {
    return fail(
      400,
      `Konfirmasi pembayaran Simpanan Pokok awal Rp ${policy.simpanan_pokok.toLocaleString('id-ID')} secara Tunai wajib dicentang.`
    );
  }
  if (!setujuPotong) return fail(400, 'Persetujuan pemotongan gaji Simpanan Wajib bulanan wajib dicentang.');

  if (body.tgl_lahir && !isValidIsoDate(body.tgl_lahir.trim())) {
    return fail(400, 'Format tanggal lahir wajib YYYY-MM-DD.');
  }

  const year = String(new Date().getFullYear());
  const tglDaftar = getTodayIso();
  let noFormulir = '';

  try {
    runInTransaction(() => {
      const dupNip = db.prepare(`SELECT 1 FROM anggota WHERE nip = ?`).get(nip);
      if (dupNip) throw Object.assign(new Error(`NIP ${nip} sudah terdaftar sebagai anggota koperasi.`), { status: 400 });
      const dupNik = db.prepare(`SELECT 1 FROM anggota WHERE nik = ?`).get(nik);
      if (dupNik) throw Object.assign(new Error(`NIK ${nik} sudah terdaftar pada anggota lain.`), { status: 400 });

      const pendingForms = db
        .prepare(`SELECT no_formulir FROM pendaftaran_anggota WHERE status_verifikasi = 'Menunggu'`)
        .all() as Array<{ no_formulir: string }>;
      for (const pf of pendingForms) {
        const pm = getRegistrationMeta(pf.no_formulir);
        if (pm?.nip === nip) {
          throw Object.assign(
            new Error(`NIP ${nip} sudah memiliki pengajuan pendaftaran yang sedang menunggu verifikasi (${pf.no_formulir}).`),
            { status: 400 }
          );
        }
        if (pm?.nik === nik) {
          throw Object.assign(
            new Error(`NIK ${nik} sudah memiliki pengajuan pendaftaran yang sedang menunggu verifikasi (${pf.no_formulir}).`),
            { status: 400 }
          );
        }
      }

      noFormulir = nextDocNumber('pendaftaran_anggota', 'no_formulir', `FORM-${year}-`, 4);
      db.prepare(`
        INSERT INTO pendaftaran_anggota (
          no_formulir, id_anggota, tgl_daftar, berkas_ktp, pas_foto, setuju_potong_gaji, status_verifikasi
        ) VALUES (?, NULL, ?, 1, ?, 1, 'Menunggu')
      `).run(noFormulir, tglDaftar, fotoFile ? 1 : 0);
    });

    saveRegistrationMeta({
      no_formulir: noFormulir,
      id_anggota: null,
      nip,
      nik,
      nama_lengkap,
      tempat_lahir: (body.tempat_lahir || '').trim() || null,
      tgl_lahir: (body.tgl_lahir || '').trim() || null,
      jenis_kelamin: jenis_kelamin as 'L' | 'P',
      unit_kerja: (body.unit_kerja || '').trim() || null,
      jabatan: (body.jabatan || '').trim() || null,
      alamat: (body.alamat || '').trim() || null,
      no_hp,
      email,
      password_hash: bcrypt.hashSync(password, 10),
      ktp_file: ktpFile.filename,
      foto_file: fotoFile?.filename || null,
      sp_nominal: policy.simpanan_pokok,
      sp_ref: spRef,
      sp_file: spFile?.filename || null,
      sp_setuju_tunai: true,
    });
  } catch (err) {
    cleanupUploadedFiles([ktpFile, fotoFile, spFile]);
    throw err;
  }

  broadcastRefresh({
    judul: 'Pendaftaran Anggota Baru [I-1]',
    pesan: `${nama_lengkap} (NIP ${nip}) mengajukan pendaftaran ${noFormulir} (SP Tunai Rp ${policy.simpanan_pokok.toLocaleString('id-ID')}). Menunggu verifikasi Pengurus.`,
    tipe: 'warning',
    kategori: 'VERIFIKASI',
    target_nav: 'anggota',
    referensi_id: noFormulir,
    roles: ['Pengurus'],
  });

  res.status(201).json({
    message: `Pengajuan pendaftaran ${noFormulir} berhasil dikirim. Serahkan Simpanan Pokok Rp ${policy.simpanan_pokok.toLocaleString('id-ID')} secara Tunai ke Pengurus agar akun & saldo awal Anda diaktifkan.`,
    no_formulir: noFormulir,
    status_verifikasi: 'Menunggu',
    sp_nominal: policy.simpanan_pokok,
  });
});

// Direct registration by Pengurus [I-1] -> [O-1] (+ Setoran Awal Simpanan Pokok Tunai)
router.post('/anggota', requireAuth, requireRole('Pengurus'), registerUpload, verifyUploadedMagicBytes, (req: AuthedRequest, res) => {
  const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
  const ktpFile = filesMap?.berkas_ktp_file?.[0];
  const fotoFile = filesMap?.pas_foto_file?.[0];
  const spFile = filesMap?.bukti_sp_file?.[0];
  const fail = (status: number, error: string) => {
    cleanupUploadedFiles([ktpFile, fotoFile, spFile]);
    res.status(status).json({ error });
  };

  const policy = getPolicy();
  const body = req.body as Record<string, string | undefined>;
  const nip = (body.nip || '').trim();
  const nik = (body.nik || '').trim();
  const nama_lengkap = (body.nama_lengkap || '').trim();
  const jenis_kelamin = (body.jenis_kelamin || '').trim().toUpperCase();
  const no_hp = (body.no_hp || '').trim();
  const email = (body.email || '').trim() || null;
  const password = (body.password || '').trim();
  const setujuPotong = body.setuju_potong_gaji === 'true' || body.setuju_potong_gaji === '1';
  const spDiterimaTunai = body.sp_diterima_tunai === 'true' || body.sp_diterima_tunai === '1';
  const spRef = (body.no_referensi_sp || '').trim() || null;

  if (!nip) return fail(400, 'NIP Pegawai wajib diisi.');
  if (!/^\d{16}$/.test(nik)) return fail(400, 'NIK wajib tepat 16 digit angka.');
  if (!nama_lengkap) return fail(400, 'Nama lengkap wajib diisi.');
  if (!['L', 'P'].includes(jenis_kelamin)) return fail(400, 'Jenis kelamin wajib L atau P.');
  if (!no_hp) return fail(400, 'Nomor HP wajib diisi.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Format email tidak valid.');
  if (body.tgl_lahir && !isValidIsoDate(body.tgl_lahir.trim())) return fail(400, 'Format tanggal lahir wajib YYYY-MM-DD.');
  if (body.tgl_daftar && !isValidIsoDate(body.tgl_daftar.trim())) return fail(400, 'Format tanggal daftar wajib YYYY-MM-DD.');
  if (password.length < 6) return fail(400, 'Password awal anggota wajib diisi (minimal 6 karakter).');
  if (!ktpFile) return fail(400, 'Berkas KTP wajib diunggah pada pendaftaran anggota [I-1].');
  if (!spDiterimaTunai) {
    return fail(
      400,
      `Konfirmasi penerimaan uang Tunai Simpanan Pokok awal Rp ${policy.simpanan_pokok.toLocaleString('id-ID')} wajib dicentang.`
    );
  }
  if (!setujuPotong) return fail(400, 'Persetujuan pemotongan gaji wajib dicentang sebelum aktivasi.');

  const year = String(new Date().getFullYear());
  const today = (body.tgl_daftar || getTodayIso()).trim();
  const spNominal = policy.simpanan_pokok;
  let noAnggota = '';
  let noFormulir = '';
  let noTransaksiSp = '';
  let idAnggota = 0;

  try {
    runInTransaction(() => {
      assertPeriodOpen(today);
      const dupNip = db.prepare(`SELECT 1 FROM anggota WHERE nip = ?`).get(nip);
      if (dupNip) throw Object.assign(new Error(`NIP ${nip} sudah terdaftar sebagai anggota koperasi.`), { status: 400 });
      const dupNik = db.prepare(`SELECT 1 FROM anggota WHERE nik = ?`).get(nik);
      if (dupNik) throw Object.assign(new Error(`NIK ${nik} sudah terdaftar pada anggota lain.`), { status: 400 });

      noAnggota = nextDocNumber('anggota', 'no_anggota', `AGT-${year}-`, 4);
      noFormulir = nextDocNumber('pendaftaran_anggota', 'no_formulir', `FORM-${year}-`, 4);

      const aRes = db
        .prepare(`
          INSERT INTO anggota (
            no_anggota, nip, nik, nama_lengkap, tempat_lahir, tgl_lahir, jenis_kelamin,
            unit_kerja, jabatan, alamat, no_hp, email, status_anggota, tgl_daftar, tgl_aktif
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Aktif', ?, ?)
        `)
        .run(
          noAnggota,
          nip,
          nik,
          nama_lengkap,
          (body.tempat_lahir || '').trim() || null,
          (body.tgl_lahir || '').trim() || null,
          jenis_kelamin,
          (body.unit_kerja || '').trim() || null,
          (body.jabatan || '').trim() || null,
          (body.alamat || '').trim() || null,
          no_hp,
          email,
          today,
          today
        );
      idAnggota = Number(aRes.lastInsertRowid);

      db.prepare(`
        INSERT INTO pendaftaran_anggota (
          no_formulir, id_anggota, tgl_daftar, berkas_ktp, pas_foto, setuju_potong_gaji,
          status_verifikasi, tgl_verifikasi, petugas_verifikasi, catatan_verifikasi
        ) VALUES (?, ?, ?, 1, ?, 1, 'Diverifikasi', ?, ?, ?)
      `).run(
        noFormulir,
        idAnggota,
        today,
        fotoFile ? 1 : 0,
        today,
        req.user!.nama,
        `Didaftarkan langsung oleh Pengurus. Simpanan Pokok Tunai Rp ${spNominal.toLocaleString('id-ID')} diterima.`
      );

      db.prepare(`
        INSERT INTO users (id_anggota, nama, username, password_hash, role, status_user)
        VALUES (?, ?, ?, ?, 'Anggota', 'Aktif')
      `).run(idAnggota, nama_lengkap, nip, bcrypt.hashSync(password, 10));

      const idKas = createCashTransaction({
        tgl_transaksi: today,
        jenis_transaksi: 'Penerimaan',
        kategori: 'Simpanan Pokok',
        nominal: spNominal,
        keterangan: `Setoran awal Simpanan Pokok (Tunai) pendaftaran ${noFormulir} — ${nama_lengkap} (${noAnggota})`,
        bukti_transaksi: spFile?.filename || null,
        status_verifikasi: 'Terverifikasi',
        idempotency_key: `KAS-SP-REG-${noFormulir}`,
        petugas: req.user!.nama,
      });

      noTransaksiSp = nextDocNumber('transaksi_simpanan', 'no_transaksi', `SP-${year}-`, 4);
      db.prepare(`
        INSERT INTO transaksi_simpanan (
          no_transaksi, id_anggota, id_detail_potongan, tgl_transaksi, jenis_simpanan,
          jenis_transaksi, nominal, cara_bayar, bank_asal, no_referensi, tgl_transfer,
          status_verifikasi, id_transaksi_kas, idempotency_key, petugas_verifikasi, tgl_verifikasi
        ) VALUES (?, ?, NULL, ?, 'Pokok', 'Setoran', ?, 'Tunai', NULL, ?, NULL, 'Terverifikasi', ?, ?, ?, ?)
      `).run(
        noTransaksiSp,
        idAnggota,
        today,
        spNominal,
        spRef || noFormulir,
        idKas,
        `SIMP-SP-REG-${noFormulir}`,
        req.user!.nama,
        today
      );
    });

    saveRegistrationMeta({
      no_formulir: noFormulir,
      id_anggota: idAnggota,
      nip,
      nik,
      nama_lengkap,
      tempat_lahir: (body.tempat_lahir || '').trim() || null,
      tgl_lahir: (body.tgl_lahir || '').trim() || null,
      jenis_kelamin: jenis_kelamin as 'L' | 'P',
      unit_kerja: (body.unit_kerja || '').trim() || null,
      jabatan: (body.jabatan || '').trim() || null,
      alamat: (body.alamat || '').trim() || null,
      no_hp,
      email,
      ktp_file: ktpFile?.filename || null,
      foto_file: fotoFile?.filename || null,
      sp_nominal: spNominal,
      sp_ref: spRef || noFormulir,
      sp_file: spFile?.filename || null,
      sp_setuju_tunai: true,
    });
    if (spFile) {
      saveSimpananFile(noTransaksiSp, spFile.filename, idAnggota);
    }
  } catch (err) {
    cleanupUploadedFiles([ktpFile, fotoFile, spFile]);
    throw err;
  }

  const created = db.prepare(`SELECT * FROM anggota WHERE id_anggota = ?`).get(idAnggota);
  res.status(201).json({
    message: `Anggota baru ${nama_lengkap} (${noAnggota}) aktif dengan saldo awal Simpanan Pokok Tunai Rp ${spNominal.toLocaleString('id-ID')} (${noTransaksiSp}). Kartu Anggota [O-1] diterbitkan.`,
    anggota: created,
    no_formulir: noFormulir,
    no_transaksi_sp: noTransaksiSp,
    saldo_awal: spNominal,
  });
});

// List registration forms [I-1] (Pengurus & Manajer)
router.get('/pendaftaran', requireAuth, requireRole('Pengurus', 'Manajer'), (_req, res) => {
  const rows = db
    .prepare(`SELECT * FROM pendaftaran_anggota ORDER BY id_pendaftaran DESC`)
    .all() as Array<Record<string, unknown>>;

  const enriched = rows.map((r) => {
    const meta = getRegistrationMeta(String(r.no_formulir));
    const safeMeta = meta
      ? {
          nip: meta.nip,
          nik: meta.nik,
          nama_lengkap: meta.nama_lengkap,
          tempat_lahir: meta.tempat_lahir,
          tgl_lahir: meta.tgl_lahir,
          jenis_kelamin: meta.jenis_kelamin,
          unit_kerja: meta.unit_kerja,
          jabatan: meta.jabatan,
          alamat: meta.alamat,
          no_hp: meta.no_hp,
          email: meta.email,
          ktp_file: meta.ktp_file || null,
          foto_file: meta.foto_file || null,
          sp_nominal: meta.sp_nominal ?? getPolicy().simpanan_pokok,
          sp_ref: meta.sp_ref || null,
          sp_file: meta.sp_file || null,
        }
      : null;
    return { ...r, detail: safeMeta };
  });

  res.json({ pendaftaran: enriched });
});

// Verify / reject public registration [I-1] -> [O-1] + Posting Simpanan Pokok Tunai (Pengurus only)
router.post('/pendaftaran/:id/verifikasi', requireAuth, requireRole('Pengurus'), (req: AuthedRequest, res) => {
  const idPendaftaran = Number(req.params.id);
  const { aksi, catatan, sp_diterima_tunai, tgl_terima_sp } = (req.body || {}) as {
    aksi?: 'Diverifikasi' | 'Ditolak';
    catatan?: string;
    sp_diterima_tunai?: boolean;
    tgl_terima_sp?: string;
  };
  if (!aksi || !['Diverifikasi', 'Ditolak'].includes(aksi)) {
    res.status(400).json({ error: 'Aksi verifikasi wajib Diverifikasi atau Ditolak.' });
    return;
  }

  const today = getTodayIso();
  if (aksi === 'Ditolak') {
    let noForm = '';
    runInTransaction(() => {
      const row = db
        .prepare(`SELECT no_formulir, status_verifikasi FROM pendaftaran_anggota WHERE id_pendaftaran = ?`)
        .get(idPendaftaran) as { no_formulir: string; status_verifikasi: string } | undefined;
      if (!row) throw Object.assign(new Error('Formulir pendaftaran tidak ditemukan.'), { status: 404 });
      if (row.status_verifikasi !== 'Menunggu') {
        throw Object.assign(new Error(`Formulir ${row.no_formulir} sudah berstatus '${row.status_verifikasi}'.`), { status: 400 });
      }
      noForm = row.no_formulir;
      const upd = db
        .prepare(`
          UPDATE pendaftaran_anggota
          SET status_verifikasi = 'Ditolak', tgl_verifikasi = ?, petugas_verifikasi = ?, catatan_verifikasi = ?
          WHERE id_pendaftaran = ? AND status_verifikasi = 'Menunggu'
        `)
        .run(today, req.user!.nama, (catatan || '').trim() || 'Ditolak oleh Pengurus.', idPendaftaran);
      if (Number(upd.changes) !== 1) {
        throw Object.assign(new Error(`Formulir ${noForm} sudah diproses oleh permintaan lain.`), { status: 409 });
      }
    });
    clearRegistrationSecret(noForm);
    res.json({ message: `Pendaftaran ${noForm} telah ditolak.` });
    return;
  }

  const policy = getPolicy();
  if (sp_diterima_tunai !== true) {
    res.status(400).json({
      error: `Konfirmasi penerimaan uang Tunai Simpanan Pokok sebesar Rp ${policy.simpanan_pokok.toLocaleString('id-ID')} wajib dicentang sebelum aktivasi.`,
    });
    return;
  }

  const tglTerimaSp = (tgl_terima_sp || today).trim();
  if (!isValidIsoDate(tglTerimaSp)) {
    res.status(400).json({ error: 'Format tanggal penerimaan Simpanan Pokok wajib YYYY-MM-DD.' });
    return;
  }

  const year = String(new Date().getFullYear());
  let noFormulir = '';
  let noAnggota = '';
  let noTransaksiSp = '';
  let idAnggota = 0;
  let namaLengkap = '';
  let spNominal = policy.simpanan_pokok;
  let spFileToLink: string | null = null;

  runInTransaction(() => {
    assertPeriodOpen(tglTerimaSp);
    const row = db
      .prepare(`SELECT * FROM pendaftaran_anggota WHERE id_pendaftaran = ?`)
      .get(idPendaftaran) as
      | {
          id_pendaftaran: number;
          no_formulir: string;
          id_anggota: number | null;
          tgl_daftar: string;
          berkas_ktp: number;
          setuju_potong_gaji: number;
          status_verifikasi: string;
        }
      | undefined;

    if (!row) throw Object.assign(new Error('Formulir pendaftaran tidak ditemukan.'), { status: 404 });
    if (row.status_verifikasi !== 'Menunggu') {
      throw Object.assign(new Error(`Formulir ${row.no_formulir} sudah berstatus '${row.status_verifikasi}'.`), { status: 400 });
    }
    if (!row.berkas_ktp || !row.setuju_potong_gaji) {
      throw Object.assign(new Error('Berkas KTP dan persetujuan potong gaji wajib lengkap sebelum aktivasi.'), { status: 400 });
    }

    const meta = getRegistrationMeta(row.no_formulir);
    if (!meta) throw Object.assign(new Error('Data identitas calon anggota tidak ditemukan.'), { status: 400 });
    if (!meta.password_hash) {
      throw Object.assign(new Error('Kredensial awal calon anggota tidak tersedia. Silakan daftarkan ulang.'), { status: 400 });
    }

    const dupNip = db.prepare(`SELECT 1 FROM anggota WHERE nip = ?`).get(meta.nip);
    if (dupNip) throw Object.assign(new Error(`NIP ${meta.nip} sudah terdaftar sebagai anggota.`), { status: 400 });
    const dupNik = db.prepare(`SELECT 1 FROM anggota WHERE nik = ?`).get(meta.nik);
    if (dupNik) throw Object.assign(new Error(`NIK ${meta.nik} sudah terdaftar pada anggota lain.`), { status: 400 });

    noFormulir = row.no_formulir;
    namaLengkap = meta.nama_lengkap;
    spNominal = meta.sp_nominal && meta.sp_nominal > 0 ? meta.sp_nominal : policy.simpanan_pokok;
    spFileToLink = meta.sp_file || null;
    noAnggota = nextDocNumber('anggota', 'no_anggota', `AGT-${year}-`, 4);

    const aRes = db
      .prepare(`
        INSERT INTO anggota (
          no_anggota, nip, nik, nama_lengkap, tempat_lahir, tgl_lahir, jenis_kelamin,
          unit_kerja, jabatan, alamat, no_hp, email, status_anggota, tgl_daftar, tgl_aktif
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Aktif', ?, ?)
      `)
      .run(
        noAnggota,
        meta.nip,
        meta.nik,
        meta.nama_lengkap,
        meta.tempat_lahir,
        meta.tgl_lahir,
        meta.jenis_kelamin,
        meta.unit_kerja,
        meta.jabatan,
        meta.alamat,
        meta.no_hp,
        meta.email,
        row.tgl_daftar,
        today
      );
    idAnggota = Number(aRes.lastInsertRowid);

    const upd = db
      .prepare(`
        UPDATE pendaftaran_anggota
        SET id_anggota = ?, status_verifikasi = 'Diverifikasi', tgl_verifikasi = ?, petugas_verifikasi = ?, catatan_verifikasi = ?
        WHERE id_pendaftaran = ? AND status_verifikasi = 'Menunggu'
      `)
      .run(
        idAnggota,
        today,
        req.user!.nama,
        (catatan || '').trim() || `Diverifikasi & diaktifkan. Simpanan Pokok Tunai Rp ${spNominal.toLocaleString('id-ID')} diterima.`,
        idPendaftaran
      );
    if (Number(upd.changes) !== 1) {
      throw Object.assign(new Error(`Formulir ${noFormulir} sudah diproses oleh permintaan lain.`), { status: 409 });
    }

    db.prepare(`
      INSERT INTO users (id_anggota, nama, username, password_hash, role, status_user)
      VALUES (?, ?, ?, ?, 'Anggota', 'Aktif')
    `).run(idAnggota, meta.nama_lengkap, meta.nip, meta.password_hash);

    const idKas = createCashTransaction({
      tgl_transaksi: tglTerimaSp,
      jenis_transaksi: 'Penerimaan',
      kategori: 'Simpanan Pokok',
      nominal: spNominal,
      keterangan: `Setoran awal Simpanan Pokok (Tunai) pendaftaran ${noFormulir} — ${meta.nama_lengkap} (${noAnggota})`,
      bukti_transaksi: meta.sp_file || null,
      status_verifikasi: 'Terverifikasi',
      idempotency_key: `KAS-SP-REG-${noFormulir}`,
      petugas: req.user!.nama,
    });

    noTransaksiSp = nextDocNumber('transaksi_simpanan', 'no_transaksi', `SP-${year}-`, 4);
    db.prepare(`
      INSERT INTO transaksi_simpanan (
        no_transaksi, id_anggota, id_detail_potongan, tgl_transaksi, jenis_simpanan,
        jenis_transaksi, nominal, cara_bayar, bank_asal, no_referensi, tgl_transfer,
        status_verifikasi, id_transaksi_kas, idempotency_key, petugas_verifikasi, tgl_verifikasi
      ) VALUES (?, ?, NULL, ?, 'Pokok', 'Setoran', ?, 'Tunai', NULL, ?, NULL, 'Terverifikasi', ?, ?, ?, ?)
    `).run(
      noTransaksiSp,
      idAnggota,
      tglTerimaSp,
      spNominal,
      meta.sp_ref || noFormulir,
      idKas,
      `SIMP-SP-REG-${noFormulir}`,
      req.user!.nama,
      today
    );
  });

  linkRegistrationMember(noFormulir, idAnggota);
  if (spFileToLink) {
    saveSimpananFile(noTransaksiSp, spFileToLink, idAnggota);
  }

  broadcastRefresh({
    judul: 'Pendaftaran Anggota Diverifikasi [O-1]',
    pesan: `${namaLengkap} aktif (${noAnggota}) dengan saldo awal Simpanan Pokok Rp ${spNominal.toLocaleString('id-ID')} (${noTransaksiSp}).`,
    tipe: 'success',
    kategori: 'KEANGGOTAAN',
    target_nav: 'anggota',
    referensi_id: noAnggota,
    roles: ['Pengurus', 'Manajer'],
  });

  res.json({
    message: `Pendaftaran ${noFormulir} diverifikasi! ${namaLengkap} aktif (${noAnggota}) dengan saldo awal Simpanan Pokok Tunai Rp ${spNominal.toLocaleString('id-ID')} (${noTransaksiSp}).`,
    no_anggota: noAnggota,
    id_anggota: idAnggota,
    no_transaksi_sp: noTransaksiSp,
    saldo_awal: spNominal,
  });
});

// List members
router.get('/anggota', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const idFilter = user.role === 'Anggota' ? user.id_anggota || -1 : undefined;
  const rows = idFilter
    ? (db.prepare(`SELECT * FROM anggota WHERE id_anggota = ? ORDER BY no_anggota ASC`).all(idFilter) as Array<Record<string, unknown>>)
    : (db.prepare(`SELECT * FROM anggota ORDER BY no_anggota ASC`).all() as Array<Record<string, unknown>>);

  const balances = getMemberBalances(idFilter ? { id_anggota: idFilter } : undefined);
  const balMap = new Map(balances.map((b) => [b.id_anggota, b]));

  const enriched = rows.map((m) => {
    const b = balMap.get(Number(m.id_anggota));
    return {
      ...m,
      simpanan_pokok: b?.simpanan_pokok ?? 0,
      simpanan_wajib: b?.simpanan_wajib ?? 0,
      simpanan_sukarela: b?.simpanan_sukarela ?? 0,
      saldo_simpanan: b?.saldo_simpanan ?? 0,
      plafon_maksimal: b?.plafon_maksimal ?? 0,
      sisa_pokok_pinjaman: b?.sisa_pokok_pinjaman ?? 0,
      sisa_plafon_tersedia: b?.sisa_plafon_tersedia ?? 0,
    };
  });

  res.json({ anggota: enriched });
});

// Update member status (Aktif / Nonaktif) (Pengurus only)
router.patch('/anggota/:id/status', requireAuth, requireRole('Pengurus'), (req: AuthedRequest, res) => {
  const idAnggota = Number(req.params.id);
  const { status_anggota } = req.body as { status_anggota?: 'Aktif' | 'Nonaktif' };
  if (!status_anggota || !['Aktif', 'Nonaktif'].includes(status_anggota)) {
    res.status(400).json({ error: 'Status keanggotaan wajib Aktif atau Nonaktif.' });
    return;
  }

  const existing = db.prepare(`SELECT * FROM anggota WHERE id_anggota = ?`).get(idAnggota) as
    | { id_anggota: number; no_anggota: string; nama_lengkap: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Anggota tidak ditemukan.' });
    return;
  }

  const nowIso = getNowIso();
  runInTransaction(() => {
    db.prepare(`UPDATE anggota SET status_anggota = ?, updated_at = ? WHERE id_anggota = ?`).run(
      status_anggota,
      nowIso,
      idAnggota
    );
    db.prepare(`UPDATE users SET status_user = ? WHERE id_anggota = ?`).run(status_anggota, idAnggota);
  });
  if (status_anggota === 'Nonaktif') {
    const uRow = db.prepare(`SELECT id_user FROM users WHERE id_anggota = ?`).get(idAnggota) as
      | { id_user: number }
      | undefined;
    if (uRow) revokeUserTokens(uRow.id_user);
  }

  res.json({
    message: `Status keanggotaan ${existing.nama_lengkap} (${existing.no_anggota}) diubah menjadi ${status_anggota}.`,
  });
});

// [I-7] -> [O-7] List profile change requests
router.get('/perubahan-data', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const rows =
    user.role === 'Anggota'
      ? db
          .prepare(`
            SELECT p.*, a.no_anggota, a.nip, a.nama_lengkap
            FROM perubahan_data_anggota p
            JOIN anggota a ON a.id_anggota = p.id_anggota
            WHERE p.id_anggota = ?
            ORDER BY p.id_perubahan DESC
          `)
          .all(user.id_anggota || -1)
      : db
          .prepare(`
            SELECT p.*, a.no_anggota, a.nip, a.nama_lengkap
            FROM perubahan_data_anggota p
            JOIN anggota a ON a.id_anggota = p.id_anggota
            ORDER BY p.id_perubahan DESC
          `)
          .all();

  res.json({ perubahan: rows });
});

// [I-7] Submit profile change request
router.post('/perubahan-data', requireAuth, requireRole('Anggota', 'Pengurus'), upload.single('dokumen_pendukung'), verifyUploadedMagicBytes, (req: AuthedRequest, res) => {
  const user = req.user!;
  const body = req.body as {
    id_anggota?: string | number;
    data_diubah?: string;
    data_baru?: string;
    alasan_perubahan?: string;
    idempotency_key?: string;
  };
  const fail = (status: number, error: string) => {
    cleanupUploadedFiles([req.file]);
    res.status(status).json({ error });
  };

  const targetId = user.role === 'Anggota' ? user.id_anggota || 0 : Number(body.id_anggota || 0);
  const field = (body.data_diubah || '').trim();
  const dataBaru = (body.data_baru || '').trim();
  const alasan = (body.alasan_perubahan || '').trim() || null;
  const idemKey = (body.idempotency_key || '').trim() || null;

  if (!targetId) return fail(400, 'Anggota wajib dipilih.');
  if (!ALLOWED_UPDATE_FIELDS.has(field)) {
    return fail(400, `Field '${field}' tidak diizinkan untuk diubah melalui formulir I-7.`);
  }
  if (!dataBaru) return fail(400, 'Nilai data baru wajib diisi.');
  if (field === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dataBaru)) {
    return fail(400, 'Format email baru tidak valid.');
  }
  if (field === 'jenis_kelamin' && !['L', 'P'].includes(dataBaru.toUpperCase())) {
    return fail(400, 'Jenis kelamin wajib L atau P.');
  }
  if (field === 'nama_lengkap' && !req.file) {
    return fail(400, 'Dokumen pendukung (KTP/KK) wajib diunggah untuk perubahan identitas.');
  }

  if (field === 'tgl_lahir' && !isValidIsoDate(dataBaru)) {
    return fail(400, 'Format tanggal lahir baru wajib YYYY-MM-DD.');
  }

  let alreadyExisted = false;
  let noPerubahan = '';
  let memberName = '';
  const year = String(new Date().getFullYear());
  const today = getTodayIso();

  try {
    runInTransaction(() => {
      if (idemKey) {
        const dup = db
          .prepare(`SELECT no_perubahan FROM perubahan_data_anggota WHERE idempotency_key = ?`)
          .get(idemKey) as { no_perubahan: string } | undefined;
        if (dup) {
          alreadyExisted = true;
          noPerubahan = dup.no_perubahan;
          return;
        }
      }

      const member = db.prepare(`SELECT * FROM anggota WHERE id_anggota = ?`).get(targetId) as Record<string, unknown> | undefined;
      if (!member || member.status_anggota !== 'Aktif') {
        throw Object.assign(new Error('Anggota tidak ditemukan atau berstatus Nonaktif.'), { status: 400 });
      }
      memberName = String(member.nama_lengkap);
      const dataLama = member[field] != null ? String(member[field]) : '';
      noPerubahan = nextDocNumber('perubahan_data_anggota', 'no_perubahan', `UBH-${year}-`, 4);

      db.prepare(`
        INSERT INTO perubahan_data_anggota (
          no_perubahan, id_anggota, tgl_perubahan, data_diubah, data_lama, data_baru,
          alasan_perubahan, dokumen_pendukung, status_verifikasi, idempotency_key
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Menunggu', ?)
      `).run(
        noPerubahan,
        targetId,
        today,
        field,
        dataLama,
        field === 'jenis_kelamin' ? dataBaru.toUpperCase() : dataBaru,
        alasan,
        req.file?.filename || null,
        idemKey
      );
    });

    if (alreadyExisted) {
      cleanupUploadedFiles([req.file]);
      res.status(200).json({ message: `Permohonan ${noPerubahan} sudah tercatat sebelumnya.`, no_perubahan: noPerubahan });
      return;
    }

    if (req.file) {
      registerFileOwner({
        filename: req.file.filename,
        id_anggota: targetId,
        ref: noPerubahan,
        kind: 'dokumen_perubahan',
      });
    }
  } catch (err) {
    cleanupUploadedFiles([req.file]);
    throw err;
  }

  broadcastRefresh({
    judul: 'Permohonan Perubahan Data [I-7]',
    pesan: `${memberName} mengajukan perubahan ${field} (${noPerubahan}).`,
    tipe: 'warning',
    kategori: 'PERUBAHAN_DATA',
    target_nav: 'anggota',
    referensi_id: noPerubahan,
    roles: ['Pengurus'],
  });

  res.status(201).json({
    message: `Permohonan perubahan data ${noPerubahan} berhasil diajukan dan menunggu verifikasi Pengurus.`,
    no_perubahan: noPerubahan,
  });
});

// [I-7] -> [O-7] Verify profile change (Pengurus only)
router.post('/perubahan-data/:id/verifikasi', requireAuth, requireRole('Pengurus'), (req: AuthedRequest, res) => {
  const idPerubahan = Number(req.params.id);
  const { aksi } = req.body as { aksi?: 'Terverifikasi' | 'Ditolak' };
  if (!aksi || !['Terverifikasi', 'Ditolak'].includes(aksi)) {
    res.status(400).json({ error: 'Aksi wajib Terverifikasi atau Ditolak.' });
    return;
  }

  const today = getTodayIso();
  const nowIso = getNowIso();
  let updMeta = { no_perubahan: '', data_diubah: '', id_anggota: 0 };

  runInTransaction(() => {
    const row = db
      .prepare(`SELECT * FROM perubahan_data_anggota WHERE id_perubahan = ?`)
      .get(idPerubahan) as
      | {
          id_perubahan: number;
          no_perubahan: string;
          id_anggota: number;
          data_diubah: string;
          data_baru: string;
          status_verifikasi: string;
        }
      | undefined;

    if (!row) throw Object.assign(new Error('Permohonan perubahan data tidak ditemukan.'), { status: 404 });
    if (row.status_verifikasi !== 'Menunggu') {
      throw Object.assign(new Error(`Permohonan ${row.no_perubahan} sudah berstatus '${row.status_verifikasi}'.`), { status: 400 });
    }
    updMeta = { no_perubahan: row.no_perubahan, data_diubah: row.data_diubah, id_anggota: row.id_anggota };

    const upd = db
      .prepare(`
        UPDATE perubahan_data_anggota
        SET status_verifikasi = ?, petugas_verifikasi = ?, tgl_verifikasi = ?
        WHERE id_perubahan = ? AND status_verifikasi = 'Menunggu'
      `)
      .run(aksi, req.user!.nama, today, idPerubahan);
    if (Number(upd.changes) !== 1) {
      throw Object.assign(new Error(`Permohonan ${row.no_perubahan} sudah diproses oleh permintaan lain.`), { status: 409 });
    }

    if (aksi === 'Terverifikasi' && ALLOWED_UPDATE_FIELDS.has(row.data_diubah)) {
      db.prepare(`UPDATE anggota SET ${row.data_diubah} = ?, updated_at = ? WHERE id_anggota = ?`).run(
        row.data_baru,
        nowIso,
        row.id_anggota
      );
      if (row.data_diubah === 'nama_lengkap') {
        db.prepare(`UPDATE users SET nama = ? WHERE id_anggota = ?`).run(row.data_baru, row.id_anggota);
      }
    }
  });

  broadcastRefresh({
    judul: aksi === 'Terverifikasi' ? 'Perubahan Data Disetujui [O-7]' : 'Perubahan Data Ditolak [O-7]',
    pesan: `Permohonan ${updMeta.no_perubahan} (${updMeta.data_diubah}) berstatus ${aksi}.`,
    tipe: aksi === 'Terverifikasi' ? 'success' : 'danger',
    kategori: 'PERUBAHAN_DATA',
    target_nav: 'anggota',
    referensi_id: updMeta.no_perubahan,
    id_anggota: updMeta.id_anggota,
  });

  res.json({
    message:
      aksi === 'Terverifikasi'
        ? `Perubahan ${updMeta.no_perubahan} diverifikasi dan data anggota telah diperbarui. Konfirmasi [O-7] diterbitkan.`
        : `Permohonan perubahan ${updMeta.no_perubahan} ditolak.`,
  });
});

export default router;
