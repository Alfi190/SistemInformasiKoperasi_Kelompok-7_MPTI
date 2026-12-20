import { Router } from 'express';
import { assertPeriodOpen, db, getTodayIso, isValidIsoDate, nextDocNumber, round2, runInTransaction } from '../db/database.js';
import { requireAuth, requireRole, type AuthedRequest } from '../middleware/auth.js';
import { upload, cleanupUploadedFiles, verifyUploadedMagicBytes } from '../middleware/upload.js';
import {
  addMonthsIso,
  createCashTransaction,
  estimateLoanTerms,
  generateInstallmentSchedule,
  getCurrentCashBalance,
  getLatestMemberSalary,
  getLoanBalance,
  getMemberBalances,
  getRawPlafonRemaining,
} from '../services/balanceService.js';
import { registerFileOwner } from '../services/fileMetaService.js';
import { broadcastRefresh } from '../services/notificationService.js';
import { getPolicy } from '../services/policyService.js';

const router = Router();

// Prefill saldo & batas kebijakan [I-4] sebelum form diisi
router.get('/prefill/:id_anggota', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const idAnggota = Number(req.params.id_anggota);
  if (user.role === 'Anggota' && user.id_anggota !== idAnggota) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }

  const bal = getMemberBalances({ id_anggota: idAnggota })[0];
  if (!bal) {
    res.status(404).json({ error: 'Anggota tidak ditemukan.' });
    return;
  }
  const policy = getPolicy();
  const gajiBersih = getLatestMemberSalary(idAnggota);
  const saldoKas = user.role === 'Anggota' ? null : getCurrentCashBalance();

  res.json({
    policy,
    anggota: bal,
    gaji_bersih_referensi: gajiBersih,
    batas_angsuran: round2((policy.rasio_gaji_maks_persen / 100) * gajiBersih),
    saldo_kas: saldoKas,
  });
});

// List pengajuan_pinjaman [I-4]
router.get('/pengajuan', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const rows =
    user.role === 'Anggota'
      ? db
          .prepare(`
            SELECT pp.*, a.no_anggota, a.nip, a.nama_lengkap, a.unit_kerja,
                   pj.id_pinjaman, pj.no_pinjaman, pj.no_sk, pj.status_pencairan
            FROM pengajuan_pinjaman pp
            JOIN anggota a ON a.id_anggota = pp.id_anggota
            LEFT JOIN pinjaman pj ON pj.id_pengajuan = pp.id_pengajuan
            WHERE pp.id_anggota = ?
            ORDER BY pp.id_pengajuan DESC
          `)
          .all(user.id_anggota || -1)
      : db
          .prepare(`
            SELECT pp.*, a.no_anggota, a.nip, a.nama_lengkap, a.unit_kerja,
                   pj.id_pinjaman, pj.no_pinjaman, pj.no_sk, pj.status_pencairan
            FROM pengajuan_pinjaman pp
            JOIN anggota a ON a.id_anggota = pp.id_anggota
            LEFT JOIN pinjaman pj ON pj.id_pengajuan = pp.id_pengajuan
            ORDER BY pp.id_pengajuan DESC
          `)
          .all();

  const sanitized = (rows as Array<Record<string, unknown>>).map((r) =>
    user.role === 'Anggota' ? { ...r, saldo_kas: null } : r
  );
  res.json({ pengajuan: sanitized });
});

// List pinjaman [O-4] + remaining balances & schedule count
router.get('/', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const rows =
    user.role === 'Anggota'
      ? (db
          .prepare(`
            SELECT pj.*, pp.no_pengajuan, pp.id_anggota, pp.nominal_diajukan, pp.tujuan, pp.tgl_pengajuan,
                   pp.gaji_bersih, pp.saldo_simpanan, pp.plafon,
                   a.no_anggota, a.nip, a.nama_lengkap, a.unit_kerja
            FROM pinjaman pj
            JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan
            JOIN anggota a ON a.id_anggota = pp.id_anggota
            WHERE pp.id_anggota = ?
            ORDER BY pj.id_pinjaman DESC
          `)
          .all(user.id_anggota || -1) as Array<Record<string, unknown>>)
      : (db
          .prepare(`
            SELECT pj.*, pp.no_pengajuan, pp.id_anggota, pp.nominal_diajukan, pp.tujuan, pp.tgl_pengajuan,
                   pp.gaji_bersih, pp.saldo_simpanan, pp.plafon,
                   a.no_anggota, a.nip, a.nama_lengkap, a.unit_kerja
            FROM pinjaman pj
            JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan
            JOIN anggota a ON a.id_anggota = pp.id_anggota
            ORDER BY pj.id_pinjaman DESC
          `)
          .all() as Array<Record<string, unknown>>);

  const enriched = rows.map((r) => ({
    ...r,
    balance: getLoanBalance(Number(r.id_pinjaman)),
  }));

  res.json({ pinjaman: enriched });
});

// Submit [I-4] Formulir Pengajuan Pinjaman
router.post('/pengajuan', requireAuth, requireRole('Anggota', 'Pengurus'), upload.single('dokumen_pendukung'), verifyUploadedMagicBytes, (req: AuthedRequest, res) => {
  const user = req.user!;
  const fail = (status: number, error: string) => {
    cleanupUploadedFiles([req.file]);
    res.status(status).json({ error });
  };

  const body = req.body as {
    id_anggota?: string | number;
    nominal_diajukan?: string | number;
    tenor_bulan?: string | number;
    gaji_bersih?: string | number;
    tujuan?: string;
    tgl_pengajuan?: string;
  };

  const targetId = user.role === 'Anggota' ? user.id_anggota || 0 : Number(body.id_anggota || 0);
  const nominal = round2(Number(body.nominal_diajukan || 0));
  const rawTenor = Number(body.tenor_bulan);
  const tujuan = (body.tujuan || '').trim();
  const tglPengajuan = (body.tgl_pengajuan || getTodayIso()).trim();

  if (!targetId) return fail(400, 'Anggota wajib dipilih.');
  if (!Number.isFinite(nominal) || nominal <= 0) return fail(400, 'Nominal pinjaman harus lebih besar dari Rp 0.');
  if (!Number.isInteger(rawTenor) || rawTenor <= 0 || rawTenor > 120) {
    return fail(400, 'Tenor wajib bilangan bulat positif (1-120 bulan).');
  }
  const tenor = rawTenor;
  if (!tujuan) return fail(400, 'Tujuan pinjaman wajib diisi.');
  if (!isValidIsoDate(tglPengajuan)) return fail(400, 'Format tanggal pengajuan wajib YYYY-MM-DD.');

  const year = String(new Date().getFullYear());
  let noPengajuan = '';
  let estResult: ReturnType<typeof estimateLoanTerms> | null = null;
  let memberName = '';

  try {
    runInTransaction(() => {
      assertPeriodOpen(tglPengajuan);
      const bal = getMemberBalances({ id_anggota: targetId })[0];
      if (!bal || bal.status_anggota !== 'Aktif') {
        throw Object.assign(new Error('Pengajuan hanya dapat diproses untuk anggota berstatus Aktif.'), { status: 400 });
      }
      memberName = bal.nama_lengkap;

      const policy = getPolicy();
      const saldoKas = getCurrentCashBalance();
      const payrollSalary = getLatestMemberSalary(targetId);
      const rawGaji = Number(body.gaji_bersih ?? 0);
      if (!Number.isFinite(rawGaji) || rawGaji < 0) {
        throw Object.assign(new Error('Gaji bersih harus berupa angka valid (>= 0).'), { status: 400 });
      }

      // [H-1] Cegah manipulasi gaji_bersih oleh Anggota tanpa bukti slip gaji
      let gajiBersih = payrollSalary;
      if (rawGaji > 0) {
        if (user.role === 'Anggota' && (payrollSalary <= 0 || rawGaji > payrollSalary) && !req.file) {
          throw Object.assign(
            new Error(
              payrollSalary > 0
                ? `Nominal gaji bersih yang diajukan melebihi data penggajian (Rp ${payrollSalary.toLocaleString('id-ID')}). Unggah slip gaji terbaru sebagai dokumen pendukung.`
                : 'Data gaji bersih belum tersedia pada penggajian. Unggah slip gaji terbaru sebagai dokumen pendukung.'
            ),
            { status: 400 }
          );
        }
        gajiBersih = round2(rawGaji);
      }
      if (gajiBersih <= 0) {
        throw Object.assign(new Error('Gaji bersih terverifikasi wajib diisi sesuai slip gaji terbaru.'), { status: 400 });
      }

      if (nominal > bal.sisa_plafon_tersedia) {
        throw Object.assign(
          new Error(
            `Nominal diajukan (Rp ${nominal.toLocaleString('id-ID')}) melebihi sisa plafon (${policy.plafon_persen}% × saldo simpanan = Rp ${bal.plafon_maksimal.toLocaleString('id-ID')}; sisa tersedia Rp ${bal.sisa_plafon_tersedia.toLocaleString('id-ID')}).`
          ),
          { status: 400 }
        );
      }
      if (nominal > saldoKas) {
        throw Object.assign(
          new Error(`Nominal diajukan (Rp ${nominal.toLocaleString('id-ID')}) melebihi saldo kas koperasi tersedia saat ini.`),
          { status: 400 }
        );
      }

      const est = estimateLoanTerms(nominal, tenor);
      const batasAngsuran = round2((policy.rasio_gaji_maks_persen / 100) * gajiBersih);
      if (est.angsuran_bulanan > batasAngsuran) {
        throw Object.assign(
          new Error(
            `Estimasi angsuran bulanan (Rp ${est.angsuran_bulanan.toLocaleString('id-ID')}) melebihi batas ${policy.rasio_gaji_maks_persen}% gaji bersih (Rp ${batasAngsuran.toLocaleString('id-ID')}). Perpanjang tenor atau kurangi nominal.`
          ),
          { status: 400 }
        );
      }
      estResult = est;
      noPengajuan = nextDocNumber('pengajuan_pinjaman', 'no_pengajuan', `PJN-${year}-`, 4);

      db.prepare(`
        INSERT INTO pengajuan_pinjaman (
          no_pengajuan, id_anggota, tgl_pengajuan, saldo_simpanan, saldo_kas, plafon,
          gaji_bersih, nominal_diajukan, tenor_bulan, tujuan, angsuran_estimasi,
          dokumen_pendukung, status_pengajuan
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Diajukan')
      `).run(
        noPengajuan,
        targetId,
        tglPengajuan,
        bal.saldo_simpanan,
        saldoKas,
        bal.plafon_maksimal,
        gajiBersih,
        nominal,
        tenor,
        tujuan,
        est.angsuran_bulanan,
        req.file?.filename || null
      );
    });

    if (req.file) {
      registerFileOwner({
        filename: req.file.filename,
        id_anggota: targetId,
        ref: noPengajuan,
        kind: 'bukti_pinjaman',
      });
    }
  } catch (err) {
    cleanupUploadedFiles([req.file]);
    throw err;
  }

  broadcastRefresh({
    judul: 'Pengajuan Pinjaman Baru [I-4]',
    pesan: `${memberName} mengajukan Rp ${nominal.toLocaleString('id-ID')} (${tenor} bln) — ${noPengajuan}.`,
    tipe: 'warning',
    kategori: 'PINJAMAN',
    target_nav: 'keputusan',
    referensi_id: noPengajuan,
    roles: ['Pengurus', 'Manajer'],
  });

  res.status(201).json({
    message: `Pengajuan pinjaman ${noPengajuan} berhasil dikirim dan menunggu pemeriksaan Pengurus serta keputusan Manajer.`,
    no_pengajuan: noPengajuan,
    estimasi: estResult,
  });
});

// Pengurus memeriksa kelayakan [I-4] sebelum diputuskan Manajer
router.post('/pengajuan/:id/pemeriksaan', requireAuth, requireRole('Pengurus'), (req: AuthedRequest, res) => {
  const idPengajuan = Number(req.params.id);
  const { status_pengajuan, catatan } = req.body as {
    status_pengajuan?: 'Dalam Pemeriksaan' | 'Ditolak';
    catatan?: string;
  };
  if (!status_pengajuan || !['Dalam Pemeriksaan', 'Ditolak'].includes(status_pengajuan)) {
    res.status(400).json({ error: 'Status wajib Dalam Pemeriksaan atau Ditolak.' });
    return;
  }
  let noPengajuan = '';
  let idAnggota = 0;
  runInTransaction(() => {
    const pp = db.prepare(`SELECT * FROM pengajuan_pinjaman WHERE id_pengajuan = ?`).get(idPengajuan) as
      | { id_pengajuan: number; no_pengajuan: string; status_pengajuan: string; id_anggota: number }
      | undefined;
    if (!pp) throw Object.assign(new Error('Pengajuan pinjaman tidak ditemukan.'), { status: 404 });
    if (!['Diajukan', 'Dalam Pemeriksaan'].includes(pp.status_pengajuan)) {
      throw Object.assign(new Error(`Pengajuan ${pp.no_pengajuan} sudah berstatus '${pp.status_pengajuan}'.`), { status: 400 });
    }
    noPengajuan = pp.no_pengajuan;
    idAnggota = pp.id_anggota;

    const upd = db
      .prepare(`
        UPDATE pengajuan_pinjaman
        SET status_pengajuan = ?, petugas_verifikasi = ?, tgl_verifikasi = ?, alasan_penolakan = ?
        WHERE id_pengajuan = ? AND status_pengajuan IN ('Diajukan', 'Dalam Pemeriksaan')
      `)
      .run(
        status_pengajuan,
        req.user!.nama,
        getTodayIso(),
        status_pengajuan === 'Ditolak' ? (catatan || '').trim() || 'Tidak memenuhi syarat kelayakan.' : null,
        idPengajuan
      );
    if (Number(upd.changes) !== 1) {
      throw Object.assign(new Error(`Pengajuan ${noPengajuan} sudah diproses oleh permintaan lain.`), { status: 409 });
    }
  });

  broadcastRefresh({
    judul: status_pengajuan === 'Ditolak' ? 'Pengajuan Pinjaman Ditolak Pemeriksaan' : 'Pengajuan Siap Diputuskan Manajer',
    pesan: `Pengajuan ${noPengajuan} diperbarui menjadi '${status_pengajuan}'.`,
    tipe: status_pengajuan === 'Ditolak' ? 'danger' : 'info',
    kategori: 'PINJAMAN',
    target_nav: 'keputusan',
    referensi_id: noPengajuan,
    roles: status_pengajuan === 'Ditolak' ? ['Manajer'] : ['Manajer'],
    id_anggota: status_pengajuan === 'Ditolak' ? idAnggota : undefined,
  });

  res.json({
    message: `Pengajuan ${noPengajuan} diperbarui menjadi '${status_pengajuan}'.`,
  });
});

// Manajer Keputusan Pinjaman -> menerbitkan [O-4] (BELUM membuat jadwal sampai dicairkan!)
router.post('/pengajuan/:id/keputusan', requireAuth, requireRole('Manajer'), (req: AuthedRequest, res) => {
  const idPengajuan = Number(req.params.id);
  const body = req.body as {
    keputusan?: 'Disetujui' | 'Ditolak';
    jumlah_disetujui?: number;
    tenor_bulan?: number;
    metode_perhitungan?: 'Flat' | 'Tanpa Jasa';
    jasa_persen?: number;
    alasan_penolakan?: string;
  };

  if (!body.keputusan || !['Disetujui', 'Ditolak'].includes(body.keputusan)) {
    res.status(400).json({ error: 'Keputusan Manajer wajib Disetujui atau Ditolak.' });
    return;
  }

  if (body.metode_perhitungan !== undefined && !['Flat', 'Tanpa Jasa'].includes(body.metode_perhitungan)) {
    res.status(400).json({ error: 'Metode perhitungan jasa wajib Flat atau Tanpa Jasa.' });
    return;
  }
  if (body.jasa_persen !== undefined) {
    const jp = Number(body.jasa_persen);
    if (!Number.isFinite(jp) || jp < 0 || jp > 100) {
      res.status(400).json({ error: 'Persentase jasa per bulan wajib antara 0 sampai 100.' });
      return;
    }
  }

  const today = getTodayIso();
  const year = String(new Date().getFullYear());
  const policy = getPolicy();

  if (body.keputusan === 'Ditolak') {
    const alasan = (body.alasan_penolakan || '').trim();
    if (!alasan) {
      res.status(400).json({ error: 'Alasan penolakan wajib diisi saat menolak pengajuan pinjaman.' });
      return;
    }

    let noPinjaman = '';
    let noPengajuan = '';
    let idAnggota = 0;

    runInTransaction(() => {
      const pp = db
        .prepare(`SELECT pp.*, a.nama_lengkap, a.no_anggota FROM pengajuan_pinjaman pp JOIN anggota a ON a.id_anggota = pp.id_anggota WHERE pp.id_pengajuan = ?`)
        .get(idPengajuan) as
        | { id_pengajuan: number; no_pengajuan: string; id_anggota: number; tenor_bulan: number; status_pengajuan: string }
        | undefined;
      if (!pp) throw Object.assign(new Error('Pengajuan pinjaman tidak ditemukan.'), { status: 404 });
      if (!['Diajukan', 'Dalam Pemeriksaan'].includes(pp.status_pengajuan)) {
        throw Object.assign(new Error(`Pengajuan ${pp.no_pengajuan} sudah diputuskan (${pp.status_pengajuan}).`), { status: 400 });
      }
      noPengajuan = pp.no_pengajuan;
      idAnggota = pp.id_anggota;
      noPinjaman = nextDocNumber('pinjaman', 'no_pinjaman', `PJ-${year}-`, 4);
      const noSk = `SK-${noPinjaman}`;

      const upd = db
        .prepare(`
          UPDATE pengajuan_pinjaman
          SET status_pengajuan = 'Ditolak', petugas_verifikasi = ?, tgl_verifikasi = ?, alasan_penolakan = ?
          WHERE id_pengajuan = ? AND status_pengajuan IN ('Diajukan', 'Dalam Pemeriksaan')
        `)
        .run(req.user!.nama, today, alasan, idPengajuan);
      if (Number(upd.changes) !== 1) {
        throw Object.assign(new Error(`Pengajuan ${noPengajuan} sudah diproses oleh permintaan lain.`), { status: 409 });
      }

      db.prepare(`
        INSERT INTO pinjaman (
          no_pinjaman, id_pengajuan, no_sk, keputusan, jumlah_disetujui, tenor_bulan,
          angsuran_bulanan, metode_perhitungan, total_jasa_disetujui, tgl_keputusan,
          status_pencairan, status_pinjaman, alasan_penolakan
        ) VALUES (?, ?, ?, 'Ditolak', 0, ?, 0, NULL, 0, ?, 'Dibatalkan', 'Belum Lunas', ?)
      `).run(noPinjaman, idPengajuan, noSk, pp.tenor_bulan, today, alasan);
    });

    broadcastRefresh({
      judul: 'Keputusan Pinjaman Ditolak [O-4]',
      pesan: `Pengajuan ${noPengajuan} ditolak oleh Manajer. Alasan: ${alasan}`,
      tipe: 'danger',
      kategori: 'PINJAMAN',
      target_nav: 'pinjaman',
      referensi_id: noPinjaman,
      roles: ['Pengurus'],
      id_anggota: idAnggota,
    });

    res.json({
      message: `Pengajuan ${noPengajuan} DITOLAK. Surat Keputusan [O-4] diterbitkan.`,
      no_pinjaman: noPinjaman,
    });
    return;
  }

  // Disetujui -> langsung dicairkan (kas keluar + jadwal angsuran otomatis terbentuk)
  let noPinjaman = '';
  let idPinjaman = 0;
  let memberName = '';
  let idAnggota = 0;
  let approvedAmount = 0;
  let approvedTenor = 0;

  runInTransaction(() => {
    assertPeriodOpen(today);
    const pp = db
      .prepare(`SELECT pp.*, a.nama_lengkap, a.no_anggota, a.status_anggota FROM pengajuan_pinjaman pp JOIN anggota a ON a.id_anggota = pp.id_anggota WHERE pp.id_pengajuan = ?`)
      .get(idPengajuan) as
      | {
          id_pengajuan: number;
          no_pengajuan: string;
          id_anggota: number;
          no_anggota: string;
          nama_lengkap: string;
          status_anggota: string;
          nominal_diajukan: number;
          tenor_bulan: number;
          gaji_bersih: number;
          plafon: number;
          status_pengajuan: string;
        }
      | undefined;
    if (!pp) throw Object.assign(new Error('Pengajuan pinjaman tidak ditemukan.'), { status: 404 });
    if (!['Diajukan', 'Dalam Pemeriksaan'].includes(pp.status_pengajuan)) {
      throw Object.assign(new Error(`Pengajuan ${pp.no_pengajuan} sudah diputuskan (${pp.status_pengajuan}).`), { status: 400 });
    }
    if (pp.status_anggota !== 'Aktif') {
      throw Object.assign(new Error('Keputusan disetujui hanya dapat diberikan untuk anggota berstatus Aktif.'), { status: 400 });
    }

    const jumlah = round2(Number(body.jumlah_disetujui ?? pp.nominal_diajukan));
    const rawTenor = Number(body.tenor_bulan ?? pp.tenor_bulan);
    if (!Number.isFinite(jumlah) || jumlah <= 0 || jumlah > Number(pp.nominal_diajukan)) {
      throw Object.assign(new Error('Jumlah disetujui wajib > 0 dan tidak boleh melebihi nominal diajukan.'), { status: 400 });
    }
    if (!Number.isInteger(rawTenor) || rawTenor <= 0 || rawTenor > 120) {
      throw Object.assign(new Error('Tenor wajib bilangan bulat positif (1-120 bulan).'), { status: 400 });
    }
    const tenor = rawTenor;

    // [C-7] Wajib cek sisa plafon tersedia MENTAH (tanpa clamp ke 0) agar penurunan plafon/saldo tetap terdeteksi
    const rawPlafon = getRawPlafonRemaining(pp.id_anggota, { excludePengajuanId: idPengajuan });
    const sisaPlafonTanpaPengajuanIni = Math.max(0, rawPlafon.sisa_plafon_tersedia);
    if (jumlah > rawPlafon.sisa_plafon_tersedia) {
      throw Object.assign(
        new Error(
          `Jumlah disetujui (Rp ${jumlah.toLocaleString('id-ID')}) melebihi sisa plafon tersedia (${policy.plafon_persen}% saldo simpanan = Rp ${rawPlafon.plafon_maksimal.toLocaleString('id-ID')}; sisa tersedia Rp ${sisaPlafonTanpaPengajuanIni.toLocaleString('id-ID')}).`
        ),
        { status: 400 }
      );
    }
    const saldoKas = getCurrentCashBalance();
    if (jumlah > saldoKas) {
      throw Object.assign(new Error(`Jumlah disetujui melebihi saldo kas tersedia (Rp ${saldoKas.toLocaleString('id-ID')}).`), { status: 400 });
    }

    const terms = estimateLoanTerms(jumlah, tenor, body.metode_perhitungan, body.jasa_persen);
    const batasAngsuran = round2((policy.rasio_gaji_maks_persen / 100) * Number(pp.gaji_bersih));
    if (terms.angsuran_bulanan > batasAngsuran) {
      throw Object.assign(
        new Error(
          `Angsuran bulanan (Rp ${terms.angsuran_bulanan.toLocaleString('id-ID')}) melebihi batas ${policy.rasio_gaji_maks_persen}% gaji bersih (Rp ${batasAngsuran.toLocaleString('id-ID')}).`
        ),
        { status: 400 }
      );
    }

    memberName = pp.nama_lengkap;
    idAnggota = pp.id_anggota;
    approvedAmount = jumlah;
    approvedTenor = tenor;
    noPinjaman = nextDocNumber('pinjaman', 'no_pinjaman', `PJ-${year}-`, 4);
    const noSk = `SK-${noPinjaman}`;
    const tglJtPertama = addMonthsIso(today, 1);

    const upd = db
      .prepare(`
        UPDATE pengajuan_pinjaman
        SET status_pengajuan = 'Disetujui', petugas_verifikasi = ?, tgl_verifikasi = ?, alasan_penolakan = NULL
        WHERE id_pengajuan = ? AND status_pengajuan IN ('Diajukan', 'Dalam Pemeriksaan')
      `)
      .run(req.user!.nama, today, idPengajuan);
    if (Number(upd.changes) !== 1) {
      throw Object.assign(new Error(`Pengajuan ${pp.no_pengajuan} sudah diproses oleh permintaan lain.`), { status: 409 });
    }

    const idKas = createCashTransaction({
      tgl_transaksi: today,
      jenis_transaksi: 'Pengeluaran',
      kategori: 'Pencairan Pinjaman',
      nominal: jumlah,
      keterangan: `Pencairan pinjaman ${noPinjaman} (${noSk}) a.n. ${pp.nama_lengkap} (${pp.no_anggota})`,
      bukti_transaksi: null,
      status_verifikasi: 'Terverifikasi',
      idempotency_key: `KAS-CAIR-${noPinjaman}`,
      petugas: req.user!.nama,
    });

    const pRes = db
      .prepare(`
        INSERT INTO pinjaman (
          no_pinjaman, id_pengajuan, no_sk, keputusan, jumlah_disetujui, tenor_bulan,
          angsuran_bulanan, metode_perhitungan, total_jasa_disetujui, tgl_keputusan,
          tgl_pencairan, tgl_jatuh_tempo_pertama, status_pencairan, status_pinjaman,
          bukti_pencairan, id_transaksi_kas, alasan_penolakan
        ) VALUES (?, ?, ?, 'Disetujui', ?, ?, ?, ?, ?, ?, ?, ?, 'Dicairkan', 'Belum Lunas', ?, ?, NULL)
      `)
      .run(
        noPinjaman,
        idPengajuan,
        noSk,
        jumlah,
        tenor,
        terms.angsuran_bulanan,
        terms.metode_perhitungan,
        terms.total_jasa,
        today,
        today,
        tglJtPertama,
        noSk,
        idKas
      );
    idPinjaman = Number(pRes.lastInsertRowid);

    generateInstallmentSchedule(idPinjaman, jumlah, tenor, terms.total_jasa, tglJtPertama);
  });

  broadcastRefresh({
    judul: 'Pinjaman Disetujui & Dicairkan [O-4]',
    pesan: `${memberName} (${noPinjaman}) disetujui & dicairkan Rp ${approvedAmount.toLocaleString('id-ID')}. Jadwal ${approvedTenor} angsuran telah dibentuk.`,
    tipe: 'success',
    kategori: 'PINJAMAN',
    target_nav: 'cicilan',
    referensi_id: noPinjaman,
    roles: ['Pengurus'],
    id_anggota: idAnggota,
  });

  res.status(201).json({
    message: `Pinjaman ${noPinjaman} DISETUJUI & langsung DICAIRKAN (SK diterbitkan [O-4], kas keluar dicatat & ${approvedTenor} jadwal angsuran dibuat).`,
    id_pinjaman: idPinjaman,
    no_pinjaman: noPinjaman,
  });
});

// Pencairan dana aktual -> mencatat pengeluaran kas & MEMBENTUK jadwal_angsuran 1..N!
// [M-6] Pemisahan tugas (SoD): Manajer memutuskan SK, Pengurus melaksanakan pencairan dana.
router.post('/:id/cairkan', requireAuth, requireRole('Pengurus'), upload.single('bukti_pencairan'), verifyUploadedMagicBytes, (req: AuthedRequest, res) => {
  const idPinjaman = Number(req.params.id);
  const fail = (status: number, error: string) => {
    cleanupUploadedFiles([req.file]);
    res.status(status).json({ error });
  };
  const body = req.body as {
    tgl_pencairan?: string;
    tgl_jatuh_tempo_pertama?: string;
    bukti_ref?: string;
  };

  const buktiVal = req.file?.filename || (body.bukti_ref || '').trim();
  if (!buktiVal) {
    return fail(400, 'Bukti pencairan (file transfer/kuitansi atau nomor referensi) wajib tersedia saat pencairan.');
  }

  const tglPencairan = (body.tgl_pencairan || getTodayIso()).trim();
  if (!isValidIsoDate(tglPencairan)) return fail(400, 'Format tanggal pencairan wajib YYYY-MM-DD.');
  const tglJtPertama = (body.tgl_jatuh_tempo_pertama || addMonthsIso(tglPencairan, 1)).trim();
  if (!isValidIsoDate(tglJtPertama)) return fail(400, 'Format tanggal jatuh tempo pertama wajib YYYY-MM-DD.');
  if (tglJtPertama < tglPencairan) {
    return fail(400, 'Tanggal jatuh tempo pertama tidak boleh lebih awal dari tanggal pencairan.');
  }

  let pjMeta = { no_pinjaman: '', id_anggota: 0, jumlah_disetujui: 0, tenor_bulan: 0 };

  try {
    runInTransaction(() => {
      assertPeriodOpen(tglPencairan);
      const pj = db
        .prepare(`
          SELECT pj.*, pp.id_anggota, a.no_anggota, a.nama_lengkap, a.status_anggota
          FROM pinjaman pj
          JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan
          JOIN anggota a ON a.id_anggota = pp.id_anggota
          WHERE pj.id_pinjaman = ?
        `)
        .get(idPinjaman) as
        | {
            id_pinjaman: number;
            no_pinjaman: string;
            no_sk: string;
            id_anggota: number;
            no_anggota: string;
            nama_lengkap: string;
            status_anggota: string;
            keputusan: string;
            tgl_keputusan: string;
            status_pencairan: string;
            jumlah_disetujui: number;
            tenor_bulan: number;
            total_jasa_disetujui: number;
          }
        | undefined;

      if (!pj) throw Object.assign(new Error('Data pinjaman tidak ditemukan.'), { status: 404 });
      if (pj.keputusan !== 'Disetujui') {
        throw Object.assign(new Error('Hanya pinjaman berkeputusan Disetujui yang dapat dicairkan.'), { status: 400 });
      }
      if (pj.status_pencairan !== 'Belum Dicairkan') {
        throw Object.assign(new Error(`Pinjaman ${pj.no_pinjaman} sudah berstatus pencairan '${pj.status_pencairan}'.`), { status: 400 });
      }
      if (pj.status_anggota !== 'Aktif') {
        throw Object.assign(new Error('Pencairan hanya dapat dilakukan untuk anggota berstatus Aktif.'), { status: 400 });
      }
      if (tglPencairan < pj.tgl_keputusan) {
        throw Object.assign(
          new Error(`Tanggal pencairan (${tglPencairan}) tidak boleh lebih awal dari tanggal keputusan SK (${pj.tgl_keputusan}).`),
          { status: 400 }
        );
      }

      // [H-2] Re-cek plafon mentah (tanpa clamp ke 0) sebelum pencairan
      const rawPlafon = getRawPlafonRemaining(pj.id_anggota, { excludePinjamanId: pj.id_pinjaman });
      const maxForThisLoan = Math.max(0, rawPlafon.sisa_plafon_tersedia);
      if (Number(pj.jumlah_disetujui) > rawPlafon.sisa_plafon_tersedia) {
        throw Object.assign(
          new Error(
            `Pencairan dibatalkan: saldo simpanan anggota menurun sehingga plafon tersedia saat ini (Rp ${maxForThisLoan.toLocaleString('id-ID')}) kurang dari nilai pencairan (Rp ${Number(pj.jumlah_disetujui).toLocaleString('id-ID')}).`
          ),
          { status: 400 }
        );
      }

      const saldoKas = getCurrentCashBalance();
      if (Number(pj.jumlah_disetujui) > saldoKas) {
        throw Object.assign(
          new Error(`Saldo kas saat ini (Rp ${saldoKas.toLocaleString('id-ID')}) tidak mencukupi untuk mencairkan Rp ${Number(pj.jumlah_disetujui).toLocaleString('id-ID')}.`),
          { status: 400 }
        );
      }

      pjMeta = {
        no_pinjaman: pj.no_pinjaman,
        id_anggota: pj.id_anggota,
        jumlah_disetujui: Number(pj.jumlah_disetujui),
        tenor_bulan: Number(pj.tenor_bulan),
      };

      const idKas = createCashTransaction({
        tgl_transaksi: tglPencairan,
        jenis_transaksi: 'Pengeluaran',
        kategori: 'Pencairan Pinjaman',
        nominal: Number(pj.jumlah_disetujui),
        keterangan: `Pencairan pinjaman ${pj.no_pinjaman} (${pj.no_sk}) a.n. ${pj.nama_lengkap} (${pj.no_anggota})`,
        bukti_transaksi: req.file?.filename || null,
        status_verifikasi: 'Terverifikasi',
        idempotency_key: `KAS-CAIR-${pj.no_pinjaman}`,
        petugas: req.user!.nama,
      });

      const upd = db
        .prepare(`
          UPDATE pinjaman
          SET tgl_pencairan = ?, tgl_jatuh_tempo_pertama = ?, status_pencairan = 'Dicairkan',
              bukti_pencairan = ?, id_transaksi_kas = ?
          WHERE id_pinjaman = ? AND status_pencairan = 'Belum Dicairkan'
        `)
        .run(tglPencairan, tglJtPertama, buktiVal, idKas, idPinjaman);
      if (Number(upd.changes) !== 1) {
        throw Object.assign(new Error(`Pinjaman ${pj.no_pinjaman} sudah dicairkan oleh permintaan lain.`), { status: 409 });
      }

      generateInstallmentSchedule(
        idPinjaman,
        Number(pj.jumlah_disetujui),
        Number(pj.tenor_bulan),
        Number(pj.total_jasa_disetujui),
        tglJtPertama
      );
    });

    if (req.file) {
      registerFileOwner({
        filename: req.file.filename,
        id_anggota: pjMeta.id_anggota,
        ref: pjMeta.no_pinjaman,
        kind: 'bukti_pencairan',
      });
    }
  } catch (err) {
    cleanupUploadedFiles([req.file]);
    throw err;
  }

  broadcastRefresh({
    judul: 'Dana Pinjaman Dicairkan [O-4]',
    pesan: `${pjMeta.no_pinjaman} sebesar Rp ${pjMeta.jumlah_disetujui.toLocaleString('id-ID')} dicairkan. Jadwal ${pjMeta.tenor_bulan} angsuran telah dibentuk.`,
    tipe: 'success',
    kategori: 'PINJAMAN',
    target_nav: 'cicilan',
    referensi_id: pjMeta.no_pinjaman,
    roles: ['Pengurus', 'Manajer'],
    id_anggota: pjMeta.id_anggota,
  });

  res.json({
    message: `Pinjaman ${pjMeta.no_pinjaman} berhasil dicairkan! Pengeluaran kas dicatat & ${pjMeta.tenor_bulan} jadwal angsuran telah dibuat.`,
  });
});

export default router;
