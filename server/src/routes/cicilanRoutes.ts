import { Router } from 'express';
import { assertPeriodOpen, db, getTodayIso, isValidIsoDate, nextDocNumber, round2, runInTransaction } from '../db/database.js';
import { requireAuth, requireRole, type AuthedRequest } from '../middleware/auth.js';
import { upload, cleanupUploadedFiles, verifyUploadedMagicBytes } from '../middleware/upload.js';
import { createCashTransaction, getLoanBalance, terbilang } from '../services/balanceService.js';
import { registerFileOwner } from '../services/fileMetaService.js';
import { allocatePaymentToSchedules } from '../services/loanAllocationService.js';
import { broadcastRefresh } from '../services/notificationService.js';

const router = Router();

// Get loan schedule + payment history for a loan
router.get('/pinjaman/:id_pinjaman', requireAuth, (req: AuthedRequest, res) => {
  const idPinjaman = Number(req.params.id_pinjaman);
  const loan = db
    .prepare(`
      SELECT pj.*, pp.id_anggota, a.no_anggota, a.nama_lengkap
      FROM pinjaman pj
      JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan
      JOIN anggota a ON a.id_anggota = pp.id_anggota
      WHERE pj.id_pinjaman = ?
    `)
    .get(idPinjaman) as Record<string, unknown> | undefined;

  if (!loan) {
    res.status(404).json({ error: 'Pinjaman tidak ditemukan.' });
    return;
  }
  if (req.user!.role === 'Anggota' && Number(loan.id_anggota) !== req.user!.id_anggota) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }

  const schedule = db
    .prepare(`SELECT * FROM jadwal_angsuran WHERE id_pinjaman = ? ORDER BY angsuran_ke ASC`)
    .all(idPinjaman);

  const payments = (db
    .prepare(`
      SELECT pa.*, tk.no_transaksi AS no_kas
      FROM pembayaran_angsuran pa
      LEFT JOIN transaksi_kas tk ON tk.id_transaksi_kas = pa.id_transaksi_kas
      WHERE pa.id_pinjaman = ?
      ORDER BY pa.tgl_bayar DESC, pa.id_pembayaran DESC
    `)
    .all(idPinjaman) as Array<Record<string, unknown>>).map((p) => {
      const alokasi = db
        .prepare(`
          SELECT al.*, j.angsuran_ke
          FROM alokasi_pembayaran al
          JOIN jadwal_angsuran j ON j.id_jadwal = al.id_jadwal
          WHERE al.id_pembayaran = ?
          ORDER BY j.angsuran_ke ASC
        `)
        .all(Number(p.id_pembayaran));
      return { ...p, alokasi };
    });

  const pendingPayroll = db
    .prepare(`
      SELECT b.no_daftar, b.periode, (d.jml_potongan - d.simpanan_pokok - d.simpanan_wajib) AS ang_pending
      FROM detail_potongan_gaji d
      JOIN batch_potongan_gaji b ON b.id_batch = d.id_batch
      WHERE d.id_anggota = ?
        AND b.status_batch = 'Menunggu'
        AND (d.jml_potongan - d.simpanan_pokok - d.simpanan_wajib) > 0.005
      LIMIT 1
    `)
    .get(Number(loan.id_anggota)) as { no_daftar: string; periode: string; ang_pending: number } | undefined;

  res.json({
    pinjaman: loan,
    balance: getLoanBalance(idPinjaman),
    schedule,
    payments,
    pending_payroll: pendingPayroll || null,
  });
});

// List pembayaran_angsuran (for queue & history)
router.get('/', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { status_verifikasi } = req.query as { status_verifikasi?: string };
  let query = `
    SELECT pa.*, pj.no_pinjaman, pj.jumlah_disetujui, pj.tenor_bulan, pj.status_pinjaman,
           a.no_anggota, a.nama_lengkap, tk.no_transaksi AS no_kas
    FROM pembayaran_angsuran pa
    JOIN pinjaman pj ON pj.id_pinjaman = pa.id_pinjaman
    JOIN anggota a ON a.id_anggota = pa.id_anggota
    LEFT JOIN transaksi_kas tk ON tk.id_transaksi_kas = pa.id_transaksi_kas
    WHERE 1=1
  `;
  const params: Array<string | number> = [];
  if (user.role === 'Anggota') {
    query += ` AND pa.id_anggota = ?`;
    params.push(user.id_anggota || -1);
  }
  if (status_verifikasi && status_verifikasi !== 'ALL') {
    query += ` AND pa.status_verifikasi = ?`;
    params.push(status_verifikasi);
  }
  query += ` ORDER BY pa.tgl_bayar DESC, pa.id_pembayaran DESC`;

  const rows = (db.prepare(query).all(...params) as Array<Record<string, unknown>>).map((r) => {
    const alokasi = db
      .prepare(`
        SELECT al.*, j.angsuran_ke, j.status_realisasi, j.sisa_tagihan
        FROM alokasi_pembayaran al
        JOIN jadwal_angsuran j ON j.id_jadwal = al.id_jadwal
        WHERE al.id_pembayaran = ?
        ORDER BY j.angsuran_ke ASC
      `)
      .all(Number(r.id_pembayaran));
    return { ...r, alokasi };
  });

  res.json({ pembayaran: rows });
});

// [I-5 -> O-5] Submit Pembayaran Angsuran (Angsuran Berjalan / Kekurangan Parsial / Pelunasan Dipercepat)
router.post('/bayar', requireAuth, requireRole('Anggota', 'Pengurus'), upload.single('bukti_transfer'), verifyUploadedMagicBytes, (req: AuthedRequest, res) => {
  const user = req.user!;
  const fail = (status: number, error: string) => {
    cleanupUploadedFiles([req.file]);
    res.status(status).json({ error });
  };

  const body = req.body as {
    id_pinjaman?: string | number;
    id_jadwal?: string | number;
    total_dibayar?: string | number;
    cara_bayar?: 'Tunai' | 'Transfer' | 'Pelunasan';
    jenis_pembayaran?: 'Angsuran Berjalan' | 'Kekurangan Parsial' | 'Pelunasan Dipercepat';
    no_referensi?: string;
    tgl_bayar?: string;
    idempotency_key?: string;
  };

  const idPinjaman = Number(body.id_pinjaman || 0);
  const idJadwal = body.id_jadwal ? Number(body.id_jadwal) : null;
  const totalDibayar = round2(Number(body.total_dibayar || 0));
  const caraBayar = body.cara_bayar || 'Transfer';
  const jenisPembayaran = body.jenis_pembayaran || 'Angsuran Berjalan';
  const noRef = (body.no_referensi || '').trim() || null;
  const tglBayar = (body.tgl_bayar || getTodayIso()).trim();
  const idemKey = (body.idempotency_key || '').trim() || null;

  if (!idPinjaman) return fail(400, 'Pinjaman wajib dipilih.');
  if (!Number.isFinite(totalDibayar) || totalDibayar <= 0) return fail(400, 'Nominal pembayaran harus lebih besar dari Rp 0.');
  if (!['Tunai', 'Transfer', 'Pelunasan'].includes(caraBayar)) return fail(400, 'Cara bayar wajib Tunai, Transfer, atau Pelunasan.');
  if (!['Angsuran Berjalan', 'Kekurangan Parsial', 'Pelunasan Dipercepat'].includes(jenisPembayaran)) {
    return fail(400, 'Jenis pembayaran tidak valid.');
  }
  if (!isValidIsoDate(tglBayar)) return fail(400, 'Format tanggal bayar wajib YYYY-MM-DD.');
  if (caraBayar === 'Transfer' && (!noRef || !req.file)) {
    return fail(400, 'Untuk metode Transfer, No. Referensi dan Bukti Transfer wajib dilengkapi.');
  }

  let alreadyExisted = false;
  let noBukti = '';
  let idPembayaran = 0;
  let pjInfo: { id_anggota: number; no_pinjaman: string; nama_lengkap: string } = {
    id_anggota: 0,
    no_pinjaman: '',
    nama_lengkap: '',
  };
  const isAutoVerify = user.role === 'Pengurus';
  const statusVerif = isAutoVerify ? 'Terverifikasi' : 'Menunggu';
  const year = String(new Date().getFullYear());

  try {
    runInTransaction(() => {
      assertPeriodOpen(tglBayar);

      if (idemKey) {
        const dup = db
          .prepare(`SELECT id_pembayaran, no_bukti, status_verifikasi FROM pembayaran_angsuran WHERE idempotency_key = ?`)
          .get(idemKey) as { id_pembayaran: number; no_bukti: string; status_verifikasi: string } | undefined;
        if (dup) {
          alreadyExisted = true;
          noBukti = dup.no_bukti;
          idPembayaran = dup.id_pembayaran;
          return;
        }
      }

      if (caraBayar === 'Transfer' && noRef) {
        const dupRef = db
          .prepare(`SELECT no_bukti FROM pembayaran_angsuran WHERE cara_bayar = 'Transfer' AND no_referensi = ? AND status_verifikasi != 'Ditolak' LIMIT 1`)
          .get(noRef) as { no_bukti: string } | undefined;
        if (dupRef) {
          throw Object.assign(
            new Error(`Nomor referensi transfer '${noRef}' sudah digunakan pada ${dupRef.no_bukti}.`),
            { status: 400 }
          );
        }
      }

      const pj = db
        .prepare(`
          SELECT pj.*, pp.id_anggota, a.no_anggota, a.nama_lengkap
          FROM pinjaman pj
          JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan
          JOIN anggota a ON a.id_anggota = pp.id_anggota
          WHERE pj.id_pinjaman = ?
        `)
        .get(idPinjaman) as
        | {
            id_pinjaman: number;
            no_pinjaman: string;
            id_anggota: number;
            no_anggota: string;
            nama_lengkap: string;
            status_pencairan: string;
            status_pinjaman: string;
          }
        | undefined;

      if (!pj) throw Object.assign(new Error('Pinjaman tidak ditemukan.'), { status: 404 });
      if (user.role === 'Anggota' && pj.id_anggota !== user.id_anggota) {
        throw Object.assign(new Error('Akses ditolak.'), { status: 403 });
      }
      if (pj.status_pencairan !== 'Dicairkan') {
        throw Object.assign(new Error('Pinjaman ini belum dicairkan sehingga belum memiliki tagihan.'), { status: 400 });
      }
      if (pj.status_pinjaman === 'Lunas') {
        throw Object.assign(new Error('Pinjaman ini sudah berstatus Lunas.'), { status: 400 });
      }
      pjInfo = { id_anggota: pj.id_anggota, no_pinjaman: pj.no_pinjaman, nama_lengkap: pj.nama_lengkap };

      // Cegah bayar ganda jika ada batch potong gaji [I-2] Menunggu yang mencakup angsuran anggota ini
      const pendingPayroll = db
        .prepare(`
          SELECT b.no_daftar, b.periode, (d.jml_potongan - d.simpanan_pokok - d.simpanan_wajib) AS ang_pending
          FROM detail_potongan_gaji d
          JOIN batch_potongan_gaji b ON b.id_batch = d.id_batch
          WHERE d.id_anggota = ?
            AND b.status_batch = 'Menunggu'
            AND (d.jml_potongan - d.simpanan_pokok - d.simpanan_wajib) > 0.005
          LIMIT 1
        `)
        .get(pj.id_anggota) as { no_daftar: string; periode: string; ang_pending: number } | undefined;
      if (pendingPayroll) {
        throw Object.assign(
          new Error(
            `Anggota sedang memiliki potongan gaji angsuran menunggu verifikasi pada ${pendingPayroll.no_daftar} (periode ${pendingPayroll.periode}, Rp ${Number(pendingPayroll.ang_pending).toLocaleString('id-ID')}). Verifikasi atau tolak batch tersebut terlebih dahulu.`
          ),
          { status: 400 }
        );
      }

      const loanBal = getLoanBalance(idPinjaman);
      if (!loanBal || totalDibayar > loanBal.sisa_tagihan + 0.01) {
        throw Object.assign(
          new Error(`Nominal pembayaran (Rp ${totalDibayar.toLocaleString('id-ID')}) melebihi sisa kewajiban (Rp ${(loanBal?.sisa_tagihan || 0).toLocaleString('id-ID')}).`),
          { status: 400 }
        );
      }
      if (jenisPembayaran === 'Pelunasan Dipercepat' && Math.abs(totalDibayar - loanBal.sisa_tagihan) > 0.01) {
        throw Object.assign(
          new Error(`Pelunasan Dipercepat wajib tepat sebesar total sisa kewajiban (Rp ${loanBal.sisa_tagihan.toLocaleString('id-ID')}).`),
          { status: 400 }
        );
      }

      noBukti = nextDocNumber('pembayaran_angsuran', 'no_bukti', `ANG-${year}-`, 4);
      let idKas: number | null = null;

      if (isAutoVerify) {
        idKas = createCashTransaction({
          tgl_transaksi: tglBayar,
          jenis_transaksi: 'Penerimaan',
          kategori: 'Pembayaran Angsuran',
          nominal: totalDibayar,
          keterangan: `Pembayaran angsuran ${noBukti} (${pj.no_pinjaman}) — ${pj.nama_lengkap} (${jenisPembayaran})`,
          bukti_transaksi: req.file?.filename || null,
          status_verifikasi: 'Terverifikasi',
          idempotency_key: `KAS-ANG-${noBukti}`,
          petugas: user.nama,
        });
      }

      const pRes = db
        .prepare(`
          INSERT INTO pembayaran_angsuran (
            no_bukti, id_pinjaman, id_anggota, tgl_bayar, total_dibayar, cara_bayar,
            no_referensi, bukti_transfer, jenis_pembayaran, status_verifikasi,
            id_transaksi_kas, idempotency_key, petugas_verifikasi, tgl_verifikasi
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          noBukti,
          idPinjaman,
          pj.id_anggota,
          tglBayar,
          totalDibayar,
          caraBayar,
          noRef,
          req.file?.filename || null,
          jenisPembayaran,
          statusVerif,
          idKas,
          idemKey,
          isAutoVerify ? user.nama : null,
          isAutoVerify ? getTodayIso() : null
        );
      idPembayaran = Number(pRes.lastInsertRowid);

      if (isAutoVerify) {
        allocatePaymentToSchedules(idPembayaran, idPinjaman, totalDibayar, jenisPembayaran, idJadwal);
      }
    });

    if (alreadyExisted) {
      cleanupUploadedFiles([req.file]);
      res.status(200).json({ message: `Pembayaran ${noBukti} sudah tercatat (idempoten).`, no_bukti: noBukti });
      return;
    }

    if (req.file) {
      registerFileOwner({
        filename: req.file.filename,
        id_anggota: pjInfo.id_anggota,
        ref: noBukti,
        kind: 'bukti_angsuran',
      });
    }
  } catch (err) {
    cleanupUploadedFiles([req.file]);
    throw err;
  }

  broadcastRefresh({
    judul: isAutoVerify ? 'Pembayaran Angsuran Diverifikasi [O-5]' : 'Verifikasi Pembayaran Angsuran [I-5]',
    pesan: `${pjInfo.nama_lengkap} - ${noBukti} Rp ${totalDibayar.toLocaleString('id-ID')} (${jenisPembayaran}).`,
    tipe: isAutoVerify ? 'success' : 'warning',
    kategori: isAutoVerify ? 'ANGSURAN' : 'VERIFIKASI',
    target_nav: 'cicilan',
    referensi_id: noBukti,
    roles: isAutoVerify ? undefined : ['Pengurus'],
    id_anggota: isAutoVerify ? pjInfo.id_anggota : undefined,
  });

  res.status(201).json({
    message: isAutoVerify
      ? `Pembayaran ${noBukti} terverifikasi & dialokasikan ke jadwal angsuran. Kuitansi [O-5] diterbitkan.`
      : `Bukti pembayaran ${noBukti} terkirim dan menunggu verifikasi Pengurus.`,
    no_bukti: noBukti,
    id_pembayaran: idPembayaran,
    terbilang: terbilang(totalDibayar),
    status_verifikasi: statusVerif,
  });
});

// Pengurus verifies / rejects member-submitted payment [I-5] -> [O-5]
router.post('/:id/verifikasi', requireAuth, requireRole('Pengurus'), (req: AuthedRequest, res) => {
  const idPembayaran = Number(req.params.id);
  const { aksi, id_jadwal } = (req.body || {}) as { aksi?: 'Terverifikasi' | 'Ditolak'; id_jadwal?: number };
  if (!aksi || !['Terverifikasi', 'Ditolak'].includes(aksi)) {
    res.status(400).json({ error: 'Aksi wajib Terverifikasi atau Ditolak.' });
    return;
  }

  const today = getTodayIso();
  let payMeta: {
    no_bukti: string;
    total_dibayar: number;
    id_anggota: number;
    id_pinjaman: number;
  } = { no_bukti: '', total_dibayar: 0, id_anggota: 0, id_pinjaman: 0 };

  runInTransaction(() => {
    const pay = db
      .prepare(`
        SELECT pa.*, pj.no_pinjaman, a.nama_lengkap
        FROM pembayaran_angsuran pa
        JOIN pinjaman pj ON pj.id_pinjaman = pa.id_pinjaman
        JOIN anggota a ON a.id_anggota = pa.id_anggota
        WHERE pa.id_pembayaran = ?
      `)
      .get(idPembayaran) as
      | {
          id_pembayaran: number;
          no_bukti: string;
          id_pinjaman: number;
          no_pinjaman: string;
          id_anggota: number;
          nama_lengkap: string;
          total_dibayar: number;
          jenis_pembayaran: 'Angsuran Berjalan' | 'Kekurangan Parsial' | 'Pelunasan Dipercepat';
          bukti_transfer: string | null;
          status_verifikasi: string;
          tgl_bayar: string;
        }
      | undefined;

    if (!pay) {
      throw Object.assign(new Error('Pembayaran angsuran tidak ditemukan.'), { status: 404 });
    }
    if (pay.status_verifikasi !== 'Menunggu') {
      throw Object.assign(new Error(`Pembayaran ${pay.no_bukti} sudah berstatus '${pay.status_verifikasi}'.`), { status: 400 });
    }
    assertPeriodOpen(pay.tgl_bayar);

    payMeta = {
      no_bukti: pay.no_bukti,
      total_dibayar: Number(pay.total_dibayar),
      id_anggota: pay.id_anggota,
      id_pinjaman: pay.id_pinjaman,
    };

    if (aksi === 'Ditolak') {
      const upd = db
        .prepare(`
          UPDATE pembayaran_angsuran
          SET status_verifikasi = 'Ditolak', petugas_verifikasi = ?, tgl_verifikasi = ?
          WHERE id_pembayaran = ? AND status_verifikasi = 'Menunggu'
        `)
        .run(req.user!.nama, today, idPembayaran);
      if (Number(upd.changes) !== 1) {
        throw Object.assign(new Error(`Pembayaran ${pay.no_bukti} sudah diproses oleh permintaan lain.`), { status: 409 });
      }
      return;
    }

    // Guard simetris: tolak verifikasi pembayaran manual jika ada batch potong gaji [I-2] Menunggu untuk angsuran anggota ini
    const pendingPayroll = db
      .prepare(`
        SELECT b.no_daftar, b.periode, (d.jml_potongan - d.simpanan_pokok - d.simpanan_wajib) AS ang_pending
        FROM detail_potongan_gaji d
        JOIN batch_potongan_gaji b ON b.id_batch = d.id_batch
        WHERE d.id_anggota = ?
          AND b.status_batch = 'Menunggu'
          AND (d.jml_potongan - d.simpanan_pokok - d.simpanan_wajib) > 0.005
        LIMIT 1
      `)
      .get(pay.id_anggota) as { no_daftar: string; periode: string; ang_pending: number } | undefined;
    if (pendingPayroll) {
      throw Object.assign(
        new Error(
          `Anggota sedang memiliki potongan gaji angsuran menunggu verifikasi pada ${pendingPayroll.no_daftar} (periode ${pendingPayroll.periode}, Rp ${Number(pendingPayroll.ang_pending).toLocaleString('id-ID')}). Verifikasi atau tolak batch tersebut terlebih dahulu.`
        ),
        { status: 400 }
      );
    }

    // [C-1 & H-6] Gunakan tanggal bayar transaksi sumber untuk kas,
    // dan UPDATE status_verifikasi = 'Terverifikasi' SEBELUM allocatePaymentToSchedules
    // agar getLoanBalance() menghitung pembayaran terakhir dan status_pinjaman berubah menjadi 'Lunas'!
    const idKas = createCashTransaction({
      tgl_transaksi: pay.tgl_bayar,
      jenis_transaksi: 'Penerimaan',
      kategori: 'Pembayaran Angsuran',
      nominal: Number(pay.total_dibayar),
      keterangan: `Pembayaran angsuran ${pay.no_bukti} (${pay.no_pinjaman}) — ${pay.nama_lengkap}`,
      bukti_transaksi: pay.bukti_transfer,
      status_verifikasi: 'Terverifikasi',
      idempotency_key: `KAS-ANG-${pay.no_bukti}`,
      petugas: req.user!.nama,
    });

    const upd = db
      .prepare(`
        UPDATE pembayaran_angsuran
        SET status_verifikasi = 'Terverifikasi', id_transaksi_kas = ?, petugas_verifikasi = ?, tgl_verifikasi = ?
        WHERE id_pembayaran = ? AND status_verifikasi = 'Menunggu'
      `)
      .run(idKas, req.user!.nama, today, idPembayaran);
    if (Number(upd.changes) !== 1) {
      throw Object.assign(new Error(`Pembayaran ${pay.no_bukti} sudah diproses oleh permintaan lain.`), { status: 409 });
    }

    allocatePaymentToSchedules(
      idPembayaran,
      pay.id_pinjaman,
      Number(pay.total_dibayar),
      pay.jenis_pembayaran,
      id_jadwal || null
    );
  });

  broadcastRefresh({
    judul: aksi === 'Terverifikasi' ? 'Angsuran Diterima [O-5]' : 'Angsuran Ditolak',
    pesan: `${payMeta.no_bukti} sebesar Rp ${payMeta.total_dibayar.toLocaleString('id-ID')} berstatus ${aksi}.`,
    tipe: aksi === 'Terverifikasi' ? 'success' : 'danger',
    kategori: 'ANGSURAN',
    target_nav: 'cicilan',
    referensi_id: payMeta.no_bukti,
    id_anggota: payMeta.id_anggota,
  });

  res.json({
    message:
      aksi === 'Terverifikasi'
        ? `Pembayaran ${payMeta.no_bukti} diverifikasi, dialokasikan ke jadwal angsuran, dan tercatat di buku kas. Kuitansi [O-5] diterbitkan.`
        : `Pembayaran ${payMeta.no_bukti} ditolak.`,
  });
});

export default router;
