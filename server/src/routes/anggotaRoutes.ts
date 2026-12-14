import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db, runInTransaction } from '../db/database.js';
import { requireAuth, requireRole, resolveOperatorPetugasId, type AuthedRequest } from '../middleware/auth.js';
import { upload, cleanupUploadedFiles, verifyUploadedMagicBytes } from '../middleware/upload.js';
import { getMemberBalances } from '../services/balanceService.js';
import { recordLog } from '../services/logService.js';
import { notifyMember, notifyRole } from '../services/notificationService.js';
import { getPolicy } from '../services/policyService.js';

const router = Router();

const registerUpload = upload.fields([
  { name: 'lampiran_ktp', maxCount: 1 },
  { name: 'bukti_simpanan_pokok', maxCount: 1 },
]);

function nextSpTxNumber(): string {
  const year = String(new Date().getFullYear());
  const row = db
    .prepare(`SELECT MAX(CAST(substr(no_transaksi, -4) AS INTEGER)) AS max_seq FROM simpanan WHERE no_transaksi LIKE ?`)
    .get(`SP-${year}-%`) as { max_seq: number | null } | undefined;
  const seq = Number(row?.max_seq || 0) + 1;
  return `SP-${year}-${String(seq).padStart(4, '0')}`;
}

function getDefaultPetugasId(): number {
  const row = db
    .prepare(`SELECT id_petugas FROM petugas WHERE peran = 'Petugas' ORDER BY id_petugas ASC LIMIT 1`)
    .get() as { id_petugas: number } | undefined;
  return row?.id_petugas || 2;
}

function derivePeriodeFromDate(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-/);
  if (m) return `${m[2]}/${m[1]}`;
  const now = new Date();
  return `${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
}

function nextAnggotaNumber(): string {
  const year = String(new Date().getFullYear());
  const row = db
    .prepare(`SELECT MAX(CAST(substr(no_anggota, -4) AS INTEGER)) AS max_seq FROM anggota WHERE no_anggota LIKE ?`)
    .get(`AGT-${year}-%`) as { max_seq: number | null } | undefined;
  const seq = Number(row?.max_seq || 0) + 1;
  return `AGT-${year}-${String(seq).padStart(4, '0')}`;
}

function nextFormulirNumber(): string {
  const year = String(new Date().getFullYear());
  const row = db
    .prepare(`SELECT MAX(CAST(substr(no_formulir, -4) AS INTEGER)) AS max_seq FROM anggota WHERE no_formulir LIKE ?`)
    .get(`FORM-${year}-%`) as { max_seq: number | null } | undefined;
  const seq = Number(row?.max_seq || 0) + 1;
  return `FORM-${year}-${String(seq).padStart(4, '0')}`;
}

function getSystemUserIdFallback(): number {
  const row = db.prepare(`SELECT id_user FROM user ORDER BY id_user ASC LIMIT 1`).get() as { id_user: number } | undefined;
  return row?.id_user || 1;
}

function getPimpinanName(): string {
  const row = db
    .prepare(`SELECT nama_petugas FROM petugas WHERE peran = 'Pimpinan' ORDER BY id_petugas ASC LIMIT 1`)
    .get() as { nama_petugas: string } | undefined;
  return row?.nama_petugas || 'Hendra Wijaya';
}

function handleCheckNip(nipInput: string, actorUserId: number, includeSensitivePii = true) {
  const nip = nipInput.trim();
  if (!nip) {
    return { status: 400, body: { error: 'NIP wajib diisi.' } };
  }

  const pegawai = db
    .prepare(`
      SELECT p.*, d.nama_dept
      FROM pegawai p
      JOIN departemen d ON d.kode_dept = p.kode_dept
      WHERE p.nip = ?
    `)
    .get(nip) as
    | {
        nip: string;
        nama: string;
        tempat_lahir: string;
        tgl_lahir: string;
        jenis_kelamin: string;
        alamat: string;
        no_telp: string;
        kode_dept: string;
        nama_dept: string;
        jabatan: string;
        status_pegawai: string;
        gaji_bersih: number;
        potongan_berjalan: number;
        email: string | null;
      }
    | undefined;

  if (!pegawai) {
    recordLog({
      id_user: actorUserId,
      aktivitas: 'Verifikasi NIP SI Personalia [I1]',
      keterangan: `Pencarian NIP ${nip} tidak ditemukan di Basis Data Kepegawaian PT ABC.`,
      kategori: 'SI_PERSONALIA',
      referensi_id: nip,
    });
    return { status: 404, body: { error: `NIP ${nip} tidak terdaftar pada SI Personalia PT ABC.` } };
  }

  const safePegawai = includeSensitivePii
    ? pegawai
    : {
        nip: pegawai.nip,
        nama: pegawai.nama,
        tempat_lahir: pegawai.tempat_lahir,
        tgl_lahir: pegawai.tgl_lahir,
        jenis_kelamin: pegawai.jenis_kelamin,
        kode_dept: pegawai.kode_dept,
        nama_dept: pegawai.nama_dept,
        jabatan: pegawai.jabatan,
        no_telp: pegawai.no_telp,
        email: pegawai.email,
        status_pegawai: pegawai.status_pegawai,
      };

  if (pegawai.status_pegawai !== 'Aktif') {
    recordLog({
      id_user: actorUserId,
      aktivitas: 'Penolakan NIP Non-Aktif SI Personalia [I1/RB-01]',
      keterangan: `NIP ${nip} (${pegawai.nama}) berstatus Non-Aktif. Pendaftaran anggota ditolak otomatis.`,
      kategori: 'SI_PERSONALIA',
      referensi_id: nip,
    });
    return {
      status: 400,
      body: {
        error: `Ditolak (RB-01): Pegawai ${pegawai.nama} (NIP ${nip}) berstatus Non-Aktif pada SI Personalia PT ABC.`,
        pegawai: safePegawai,
      },
    };
  }

  const existing = db.prepare(`SELECT no_anggota FROM anggota WHERE nip = ?`).get(nip) as
    | { no_anggota: string }
    | undefined;

  recordLog({
    id_user: actorUserId,
    aktivitas: 'Verifikasi NIP SI Personalia [I1]',
    keterangan: `NIP ${nip} (${pegawai.nama} - ${pegawai.nama_dept}) terverifikasi Aktif dari SI Personalia.`,
    kategori: 'SI_PERSONALIA',
    referensi_id: nip,
  });

  return {
    status: 200,
    body: {
      valid: true,
      already_member: Boolean(existing),
      existing_no_anggota: existing?.no_anggota || null,
      preview_no_anggota: existing ? existing.no_anggota : nextAnggotaNumber(),
      preview_no_formulir: nextFormulirNumber(),
      pegawai: safePegawai,
    },
  };
}

function handleRegisterMember(
  body: {
    nip?: string;
    nik_ktp?: string;
    no_telp?: string;
    email?: string;
    tgl_daftar?: string;
    password?: string;
    cara_bayar_simpok?: string;
    nominal_simpok?: string | number;
    no_referensi_simpok?: string;
    bank_asal_simpok?: string;
    konfirmasi_simpok?: string | boolean;
  },
  files: { ktpFile?: Express.Multer.File; buktiSimpokFile?: Express.Multer.File },
  actorUserId: number | null,
  actorPetugasId: number | null,
  isPublicSelfRegister: boolean
) {
  const uploadedFiles = [files.ktpFile, files.buktiSimpokFile];
  const fail = (status: number, error: string) => {
    cleanupUploadedFiles(uploadedFiles);
    return { status, body: { error } };
  };

  const cleanNip = (body.nip || '').trim();
  const cleanNik = (body.nik_ktp || '').trim();
  const cleanTelp = (body.no_telp || '').trim();
  const cleanDate = (body.tgl_daftar || new Date().toISOString().slice(0, 10)).trim();
  const rawPassword = (body.password || '').trim();

  if (!cleanNip) {
    return fail(400, 'NIP Pegawai wajib diisi.');
  }
  if (!/^\d{16}$/.test(cleanNik)) {
    return fail(400, 'NIK / No. KTP wajib berupa 16 digit angka.');
  }
  if (!cleanTelp) {
    return fail(400, 'Nomor HP / Telepon wajib diisi.');
  }
  if (isPublicSelfRegister && rawPassword.length < 6) {
    return fail(400, 'Password akun baru minimal 6 karakter.');
  }
  if (!isPublicSelfRegister && rawPassword && rawPassword.length < 6) {
    return fail(400, 'Password minimal 6 karakter.');
  }

  if (!files.ktpFile) {
    return fail(400, 'Unggah berkas scan/foto KTP wajib dilakukan (RB-01).');
  }
  const lampiranFilename = files.ktpFile.filename;

  // Validasi Setoran Awal Simpanan Pokok (wajib saat mendaftar anggota baru)
  const policy = getPolicy();
  const requiredSimpok = Number(policy.simpanan_pokok);
  const konfirmasiSimpok = body.konfirmasi_simpok === true || body.konfirmasi_simpok === 'true' || body.konfirmasi_simpok === '1';
  if (!konfirmasiSimpok) {
    return fail(400, 'Konfirmasi pembayaran setoran awal Simpanan Pokok wajib dicentang saat mendaftar.');
  }

  const caraBayarSimpok = (body.cara_bayar_simpok || '').trim();
  if (!['Transfer', 'Tunai', 'Potong Gaji'].includes(caraBayarSimpok)) {
    return fail(400, 'Metode pembayaran Simpanan Pokok wajib dipilih (Transfer / Tunai / Potong Gaji).');
  }

  const nominalSimpok = Number(body.nominal_simpok);
  if (!Number.isFinite(nominalSimpok) || nominalSimpok !== requiredSimpok) {
    return fail(
      400,
      `Nominal setoran awal Simpanan Pokok wajib sesuai kebijakan koperasi (Rp ${requiredSimpok.toLocaleString('id-ID')}).`
    );
  }

  const noRefSimpok = (body.no_referensi_simpok || '').trim();
  const bankAsalSimpok = (body.bank_asal_simpok || '').trim();
  if (caraBayarSimpok === 'Transfer' && !noRefSimpok) {
    return fail(400, 'No. Referensi transfer Simpanan Pokok wajib diisi untuk metode Transfer.');
  }

  if ((caraBayarSimpok === 'Transfer' || caraBayarSimpok === 'Tunai') && !files.buktiSimpokFile) {
    return fail(400, 'Bukti pembayaran Simpanan Pokok wajib diunggah untuk metode Transfer/Tunai.');
  }
  const buktiSimpokFilename = files.buktiSimpokFile?.filename;

  const pegawai = db
    .prepare(`SELECT p.*, d.nama_dept FROM pegawai p JOIN departemen d ON d.kode_dept = p.kode_dept WHERE p.nip = ?`)
    .get(cleanNip) as
    | {
        nip: string;
        nama: string;
        tempat_lahir: string;
        tgl_lahir: string;
        jenis_kelamin: string;
        alamat: string;
        no_telp: string;
        kode_dept: string;
        nama_dept: string;
        jabatan: string;
        status_pegawai: string;
        email: string | null;
      }
    | undefined;

  if (!pegawai) {
    return fail(404, `NIP ${cleanNip} tidak ditemukan pada SI Personalia.`);
  }
  if (pegawai.status_pegawai !== 'Aktif') {
    recordLog({
      id_user: actorUserId || getSystemUserIdFallback(),
      aktivitas: 'Penolakan Pendaftaran Anggota [I1/RB-01]',
      keterangan: `Pendaftaran NIP ${cleanNip} (${pegawai.nama}) ditolak karena status pegawai Non-Aktif.`,
      kategori: 'SI_PERSONALIA',
      referensi_id: cleanNip,
    });
    return fail(400, `Ditolak (RB-01): Pegawai ${pegawai.nama} bukan pegawai aktif PT ABC.`);
  }

  const dupNip = db.prepare(`SELECT no_anggota FROM anggota WHERE nip = ?`).get(cleanNip);
  if (dupNip) {
    return fail(400, `Pegawai dengan NIP ${cleanNip} sudah terdaftar sebagai anggota koperasi.`);
  }

  const dupNik = db.prepare(`SELECT no_anggota FROM anggota WHERE nik_ktp = ?`).get(cleanNik);
  if (dupNik) {
    return fail(400, `NIK KTP ${cleanNik} sudah digunakan oleh anggota lain.`);
  }

  const periodeSimpok = derivePeriodeFromDate(cleanDate);
  const systemPetugasRow = db
    .prepare(`SELECT id_petugas FROM petugas WHERE peran = 'Sistem' ORDER BY id_petugas ASC LIMIT 1`)
    .get() as { id_petugas: number } | undefined;
  const idPetugasSp = isPublicSelfRegister
    ? systemPetugasRow?.id_petugas || getDefaultPetugasId()
    : actorPetugasId || getDefaultPetugasId();
  const passwordHash = bcrypt.hashSync(rawPassword || 'password123', 10);
  const initialMemberStatus = isPublicSelfRegister ? 'Non-Aktif' : 'Aktif';
  const initialAccountStatus = isPublicSelfRegister ? 'Non-Aktif' : 'Aktif';
  const initialVerifStatus = isPublicSelfRegister ? 'Menunggu Verifikasi' : 'Terverifikasi';

  let noAnggota = '';
  let noFormulir = '';
  let noTransaksiSp = '';

  try {
    runInTransaction(() => {
      noAnggota = nextAnggotaNumber();
      noFormulir = nextFormulirNumber();
      noTransaksiSp = nextSpTxNumber();

      db.prepare(`
        INSERT INTO anggota (no_anggota, nip, tgl_daftar, status_anggota, no_formulir, nik_ktp, no_telp, email, lampiran_ktp)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        noAnggota,
        cleanNip,
        cleanDate,
        initialMemberStatus,
        noFormulir,
        cleanNik,
        cleanTelp,
        body.email || pegawai.email || null,
        lampiranFilename
      );

      let createdUserId = actorUserId;
      const existingUser = db.prepare(`SELECT id_user FROM user WHERE username = ?`).get(cleanNip) as
        | { id_user: number }
        | undefined;
      if (!existingUser) {
        const uRes = db
          .prepare(`
            INSERT INTO user (username, password_hash, role, status_akun, id_petugas, no_anggota)
            VALUES (?, ?, 'Anggota', ?, NULL, ?)
          `)
          .run(cleanNip, passwordHash, initialAccountStatus, noAnggota);
        if (!createdUserId) createdUserId = Number(uRes.lastInsertRowid);
      }

      db.prepare(`
        INSERT INTO simpanan (
          no_transaksi, no_anggota, kode_jenis, id_petugas, tgl_transaksi,
          periode_simpanan, jumlah_setoran, cara_bayar, no_referensi, bank_asal, bukti_lampiran, keterangan, status_verifikasi
        ) VALUES (?, ?, 'SP', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        noTransaksiSp,
        noAnggota,
        idPetugasSp,
        cleanDate,
        periodeSimpok,
        requiredSimpok,
        caraBayarSimpok,
        noRefSimpok || null,
        bankAsalSimpok || null,
        buktiSimpokFilename || null,
        isPublicSelfRegister
          ? 'Pengajuan Setoran Awal Simpanan Pokok (menunggu verifikasi Petugas)'
          : 'Setoran Awal Simpanan Pokok saat pendaftaran anggota baru [I1]',
        initialVerifStatus
      );

      const logActorId = createdUserId || getSystemUserIdFallback();
      recordLog({
        id_user: logActorId,
        aktivitas: isPublicSelfRegister ? 'Pengajuan Pendaftaran Anggota Daring [I1]' : 'Pendaftaran Anggota Baru [I1 -> O1]',
        keterangan: isPublicSelfRegister
          ? `Calon anggota ${pegawai.nama} (NIP ${cleanNip}) mengajukan pendaftaran ${noAnggota} & setoran awal SP [${noTransaksiSp}]. Menunggu verifikasi Petugas.`
          : `Anggota baru ${pegawai.nama} (NIP ${cleanNip}) terdaftar dengan No. Anggota ${noAnggota} & Simpanan Pokok awal Rp ${requiredSimpok.toLocaleString('id-ID')} Lunas [${noTransaksiSp}]. Kartu Anggota [O1] diterbitkan.`,
        kategori: 'SI_PERSONALIA',
        referensi_id: noAnggota,
      });

      if (!isPublicSelfRegister) {
        recordLog({
          id_user: logActorId,
          aktivitas: 'Setoran Awal Simpanan Pokok [I1 -> SP]',
          keterangan: `Setoran awal Simpanan Pokok saat pendaftaran ${noAnggota} (${pegawai.nama}) via ${caraBayarSimpok}${bankAsalSimpok ? ` (${bankAsalSimpok})` : ''}.`,
          kategori: 'RIWAYAT_SALDO',
          referensi_id: noTransaksiSp,
          nominal_perubahan: requiredSimpok,
        });
      }
    });
  } catch (err) {
    cleanupUploadedFiles(uploadedFiles);
    throw err;
  }

  const created = db
    .prepare(`
      SELECT a.*, p.nama, p.tempat_lahir, p.tgl_lahir, p.jenis_kelamin, p.alamat,
             p.kode_dept, p.jabatan, d.nama_dept
      FROM anggota a
      JOIN pegawai p ON p.nip = a.nip
      JOIN departemen d ON d.kode_dept = p.kode_dept
      WHERE a.no_anggota = ?
    `)
    .get(noAnggota) as Record<string, unknown>;

  if (isPublicSelfRegister) {
    notifyRole('Petugas', {
      judul: 'Verifikasi Pendaftaran Anggota Baru',
      pesan: `${pegawai.nama} (NIP ${cleanNip}, ${noAnggota}) mendaftar daring dengan Simpanan Pokok Rp ${requiredSimpok.toLocaleString('id-ID')}. Menunggu aktivasi Petugas.`,
      tipe: 'warning',
      kategori: 'VERIFIKASI',
      target_nav: 'anggota',
      referensi_id: noAnggota,
    });
  } else {
    notifyMember(noAnggota, {
      judul: 'Keanggotaan Koperasi Anda Diterima',
      pesan: `Selamat! Pendaftaran anggota Anda (${noAnggota}) telah aktif dan Simpanan Pokok awal Rp ${requiredSimpok.toLocaleString('id-ID')} tercatat lunas.`,
      tipe: 'success',
      kategori: 'KEANGGOTAAN',
      target_nav: 'anggota',
      referensi_id: noAnggota,
    });
  }

  const pimpinanName = getPimpinanName();
  const simpananPokokAwal = {
    no_transaksi: noTransaksiSp,
    nominal: requiredSimpok,
    cara_bayar: caraBayarSimpok,
    status: isPublicSelfRegister ? 'Menunggu Verifikasi' : 'Lunas',
  };

  return {
    status: 201,
    body: {
      message: isPublicSelfRegister
        ? `Pengajuan pendaftaran (${noAnggota}) berhasil dikirim! Menunggu verifikasi & aktivasi oleh Petugas Koperasi sebelum Anda dapat login.`
        : `Pendaftaran berhasil! Nomor Anggota ${noAnggota}, Setoran Awal Simpanan Pokok (${noTransaksiSp}: Rp ${requiredSimpok.toLocaleString('id-ID')}) Lunas, & Kartu Keanggotaan [O1] telah diterbitkan (username: ${cleanNip}).`,
      anggota: created,
      simpanan_pokok_awal: simpananPokokAwal,
      o1: {
        code: 'O1',
        title: 'Bukti Pendaftaran & Kartu Keanggotaan Aktif',
        items: [
          {
            no_bukti: `KTA-${noAnggota}`,
            tanggal_terbit: cleanDate,
            ...created,
            simpok_no_transaksi: noTransaksiSp,
            simpok_nominal: requiredSimpok,
            simpok_cara_bayar: caraBayarSimpok,
            simpok_status: isPublicSelfRegister ? 'Menunggu Verifikasi' : 'Lunas',
          },
        ],
        signatories: {
          left_label: 'Penerima (Anggota)',
          left_name: String(created.nama || pegawai.nama),
          right_label: 'Pimpinan Koperasi (Arsip Cetak Kode: N)',
          right_name: pimpinanName,
        },
      },
    },
  };
}

// Public Policy & NIP Verification Endpoints (terbatas tanpa data gaji/PII sensitif)
router.get('/public/personalia/list', (_req, res) => {
  res.json({ pegawai: [], policy: getPolicy() });
});

router.get('/public/personalia/check-nip/:nip', (req, res) => {
  const result = handleCheckNip(String(req.params.nip || ''), getSystemUserIdFallback(), false);
  res.status(result.status).json(result.body);
});

router.post('/public/anggota/register', registerUpload, verifyUploadedMagicBytes, (req, res) => {
  const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
  const result = handleRegisterMember(
    req.body,
    {
      ktpFile: filesMap?.lampiran_ktp?.[0],
      buktiSimpokFile: filesMap?.bukti_simpanan_pokok?.[0],
    },
    null,
    null,
    true
  );
  res.status(result.status).json(result.body);
});

// SI Personalia endpoints (Petugas only)
router.get('/personalia/list', requireAuth, requireRole('Petugas'), (_req, res) => {
  const rows = db
    .prepare(`
      SELECT p.nip, p.nama, p.jabatan, p.status_pegawai, d.nama_dept,
             CASE WHEN a.no_anggota IS NOT NULL THEN 1 ELSE 0 END AS already_member
      FROM pegawai p
      JOIN departemen d ON d.kode_dept = p.kode_dept
      LEFT JOIN anggota a ON a.nip = p.nip
      WHERE p.nip NOT IN (SELECT COALESCE(nip, '') FROM petugas)
      ORDER BY p.status_pegawai ASC, p.nip ASC
    `)
    .all();
  res.json({ pegawai: rows, policy: getPolicy() });
});

router.get('/personalia/check-nip/:nip', requireAuth, requireRole('Petugas'), (req: AuthedRequest, res) => {
  const result = handleCheckNip(String(req.params.nip || ''), req.user!.id_user, true);
  res.status(result.status).json(result.body);
});

// List members
router.get('/anggota', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const no_anggota_filter = user.role === 'Anggota' ? user.no_anggota || '__NONE__' : undefined;

  let query = `
    SELECT a.*, p.nama, p.tempat_lahir, p.tgl_lahir, p.jenis_kelamin, p.alamat,
           p.kode_dept, p.jabatan, p.status_pegawai, d.nama_dept
    FROM anggota a
    JOIN pegawai p ON p.nip = a.nip
    JOIN departemen d ON d.kode_dept = p.kode_dept
  `;
  const params: string[] = [];
  if (no_anggota_filter) {
    query += ' WHERE a.no_anggota = ?';
    params.push(no_anggota_filter);
  }
  query += ' ORDER BY a.no_anggota ASC';

  const rows = db.prepare(query).all(...params) as Array<Record<string, unknown>>;
  const pendingSpRows = db
    .prepare(`SELECT no_anggota FROM simpanan WHERE kode_jenis = 'SP' AND status_verifikasi = 'Menunggu Verifikasi'`)
    .all() as Array<{ no_anggota: string }>;
  const pendingSpSet = new Set(pendingSpRows.map((p) => p.no_anggota));

  const balances = getMemberBalances(no_anggota_filter ? { no_anggota: no_anggota_filter } : undefined);
  const balMap = new Map(balances.map((b) => [b.no_anggota, b]));

  const enriched = rows.map((r) => {
    const b = balMap.get(String(r.no_anggota));
    return {
      ...r,
      menunggu_aktivasi: r.status_anggota === 'Non-Aktif' && pendingSpSet.has(String(r.no_anggota)),
      simpok: b?.simpok || 0,
      tot_simwaj: b?.tot_simwaj || 0,
      tot_simsuk: b?.tot_simsuk || 0,
      saldo_simpanan: b?.saldo_simpanan || 0,
      sisa_pinjaman: b?.sisa_pinjaman || 0,
    };
  });

  res.json({ anggota: enriched });
});

// Get single member
router.get('/anggota/:no_anggota', requireAuth, (req: AuthedRequest, res) => {
  const noAnggota = String(req.params.no_anggota);
  if (req.user!.role === 'Anggota' && req.user!.no_anggota !== noAnggota) {
    res.status(403).json({ error: 'Anda hanya dapat melihat data keanggotaan Anda sendiri.' });
    return;
  }

  const row = db
    .prepare(`
      SELECT a.*, p.nama, p.tempat_lahir, p.tgl_lahir, p.jenis_kelamin, p.alamat,
             p.kode_dept, p.jabatan, p.status_pegawai, d.nama_dept
      FROM anggota a
      JOIN pegawai p ON p.nip = a.nip
      JOIN departemen d ON d.kode_dept = p.kode_dept
      WHERE a.no_anggota = ?
    `)
    .get(noAnggota) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Data anggota tidak ditemukan.' });
    return;
  }

  const bal = getMemberBalances({ no_anggota: noAnggota })[0];
  res.json({ anggota: { ...row, balance: bal } });
});

// Register new member [I1] -> [O1] (Petugas only)
router.post('/anggota', requireAuth, requireRole('Petugas'), registerUpload, verifyUploadedMagicBytes, (req: AuthedRequest, res) => {
  const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
  const result = handleRegisterMember(
    req.body,
    {
      ktpFile: filesMap?.lampiran_ktp?.[0],
      buktiSimpokFile: filesMap?.bukti_simpanan_pokok?.[0],
    },
    req.user!.id_user,
    resolveOperatorPetugasId(req.user!),
    false
  );
  res.status(result.status).json(result.body);
});

// Update member contact / status (Petugas only)
router.patch('/anggota/:no_anggota', requireAuth, requireRole('Petugas'), (req: AuthedRequest, res) => {
  const noAnggota = String(req.params.no_anggota);
  const { no_telp, email, status_anggota } = req.body as {
    no_telp?: string;
    email?: string;
    status_anggota?: 'Aktif' | 'Non-Aktif';
  };

  if (status_anggota !== undefined && !['Aktif', 'Non-Aktif'].includes(status_anggota)) {
    res.status(400).json({ error: 'Status keanggotaan harus Aktif atau Non-Aktif.' });
    return;
  }
  if (no_telp !== undefined && !String(no_telp).trim()) {
    res.status(400).json({ error: 'Nomor telepon / HP tidak boleh kosong.' });
    return;
  }

  const existing = db
    .prepare(`SELECT a.*, p.nama FROM anggota a JOIN pegawai p ON p.nip = a.nip WHERE a.no_anggota = ?`)
    .get(noAnggota) as
    | { no_anggota: string; nama: string; no_telp: string; email: string | null; status_anggota: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Anggota tidak ditemukan.' });
    return;
  }

  const nextStatus = status_anggota || existing.status_anggota;
  const petugasId = resolveOperatorPetugasId(req.user!);

  if (existing.status_anggota !== 'Aktif' && nextStatus === 'Aktif') {
    const validSp = db
      .prepare(
        `SELECT 1 FROM simpanan WHERE no_anggota = ? AND kode_jenis = 'SP' AND status_verifikasi IN ('Terverifikasi', 'Menunggu Verifikasi') LIMIT 1`
      )
      .get(noAnggota);
    if (!validSp) {
      res.status(400).json({
        error: `Tidak dapat mengaktifkan anggota ${existing.nama} (${noAnggota}) karena tidak ada setoran Simpanan Pokok awal yang valid/terverifikasi.`,
      });
      return;
    }
  }

  runInTransaction(() => {
    db.prepare(`UPDATE anggota SET no_telp = ?, email = ?, status_anggota = ? WHERE no_anggota = ?`).run(
      no_telp ?? existing.no_telp,
      email ?? existing.email,
      nextStatus,
      noAnggota
    );

    // Sinkronkan status akun login agar anggota Non-Aktif tidak bisa mengakses akun
    db.prepare(`UPDATE user SET status_akun = ? WHERE no_anggota = ?`).run(nextStatus, noAnggota);

    // Jika diaktifkan oleh Petugas, verifikasi otomatis setoran SP awal yang menunggu
    if (nextStatus === 'Aktif') {
      const pendingSp = db
        .prepare(
          `SELECT no_transaksi, jumlah_setoran, cara_bayar
           FROM simpanan
           WHERE no_anggota = ? AND kode_jenis = 'SP' AND status_verifikasi = 'Menunggu Verifikasi'`
        )
        .all(noAnggota) as Array<{ no_transaksi: string; jumlah_setoran: number; cara_bayar: string }>;

      for (const sp of pendingSp) {
        db.prepare(`UPDATE simpanan SET status_verifikasi = 'Terverifikasi', id_petugas = ? WHERE no_transaksi = ?`).run(
          petugasId,
          sp.no_transaksi
        );
        recordLog({
          id_user: req.user!.id_user,
          aktivitas: 'Verifikasi Setoran Awal Simpanan Pokok [I1 -> SP]',
          keterangan: `Petugas memverifikasi Simpanan Pokok ${noAnggota} (${existing.nama}) via ${sp.cara_bayar}.`,
          kategori: 'RIWAYAT_SALDO',
          referensi_id: sp.no_transaksi,
          nominal_perubahan: Number(sp.jumlah_setoran),
        });
      }
    }

    recordLog({
      id_user: req.user!.id_user,
      aktivitas: 'Pembaruan Data & Status Anggota',
      keterangan: `Memperbarui data anggota ${noAnggota} (${existing.nama}) — status keanggotaan & akun: ${nextStatus}.`,
      kategori: 'SISTEM',
      referensi_id: noAnggota,
    });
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

  if (existing.status_anggota !== 'Aktif' && nextStatus === 'Aktif') {
    notifyMember(noAnggota, {
      judul: 'Pendaftaran Anggota Anda Diterima',
      pesan: `Akun keanggotaan Anda (${noAnggota}) telah diverifikasi dan diaktifkan oleh Petugas Koperasi. Simpanan Pokok awal Anda juga telah diverifikasi.`,
      tipe: 'success',
      kategori: 'KEANGGOTAAN',
      target_nav: 'anggota',
      referensi_id: noAnggota,
    });
  } else if (existing.status_anggota === 'Aktif' && nextStatus === 'Non-Aktif') {
    const bal = getMemberBalances({ no_anggota: noAnggota })[0];
    let memberWarningSuffix = '';
    if (bal && bal.sisa_pinjaman > 0) {
      const sisaPinjaman = bal.sisa_pinjaman;
      const saldoSimpanan = bal.saldo_simpanan;
      const potongSimpanan = Math.min(sisaPinjaman, saldoSimpanan);
      const potongPesangonHrd = Math.max(0, sisaPinjaman - saldoSimpanan);
      const sisaSimpananDikembalikan = Math.max(0, saldoSimpanan - sisaPinjaman);

      settlementHrd = {
        no_anggota: noAnggota,
        sisa_pinjaman: sisaPinjaman,
        saldo_simpanan: saldoSimpanan,
        potong_simpanan: potongSimpanan,
        potong_pesangon_hrd: potongPesangonHrd,
        sisa_simpanan_dikembalikan: sisaSimpananDikembalikan,
      };

      const detailSettlement = `Sisa pinjaman Rp ${sisaPinjaman.toLocaleString('id-ID')} diperhitungkan melalui potongan Saldo Simpanan Rp ${potongSimpanan.toLocaleString('id-ID')} + potongan uang pesangon/gaji terakhir melalui HRD Rp ${potongPesangonHrd.toLocaleString('id-ID')}.`;
      extraMessage = ` Perhatian Penyelesaian Resign/HRD: ${detailSettlement}`;
      memberWarningSuffix = ` ${detailSettlement}`;

      recordLog({
        id_user: req.user!.id_user,
        aktivitas: 'Penyelesaian Pinjaman Resign via Simpanan & HRD',
        keterangan: `Keanggotaan ${existing.nama} (${noAnggota}) dinonaktifkan dengan pinjaman belum lunas. ${detailSettlement}`,
        kategori: 'SI_PERSONALIA',
        referensi_id: noAnggota,
        nominal_perubahan: sisaPinjaman,
      });

      notifyRole('Pimpinan', {
        judul: 'Penyelesaian Pinjaman Anggota Non-Aktif / Resign',
        pesan: `${existing.nama} (${noAnggota}) dinonaktifkan dengan pinjaman aktif. ${detailSettlement}`,
        tipe: 'warning',
        kategori: 'PINJAMAN',
        target_nav: 'keputusan',
        referensi_id: noAnggota,
      });
    }

    notifyMember(noAnggota, {
      judul: 'Status Keanggotaan Dinonaktifkan',
      pesan: `Status keanggotaan Anda (${noAnggota}) diubah menjadi Non-Aktif oleh Petugas Koperasi.${memberWarningSuffix}`,
      tipe: 'warning',
      kategori: 'KEANGGOTAAN',
      target_nav: 'anggota',
      referensi_id: noAnggota,
    });
  }

  res.json({
    message: `Data anggota berhasil diperbarui (Status: ${nextStatus}).${extraMessage}`,
    settlement_hrd: settlementHrd,
  });
});

export default router;
