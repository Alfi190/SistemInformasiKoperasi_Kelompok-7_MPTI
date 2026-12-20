import { Router } from 'express';
import { assertPeriodOpen, db, getTodayIso, isValidIsoDate, runInTransaction } from '../db/database.js';
import { requireAuth, requireRole, type AuthedRequest } from '../middleware/auth.js';
import { upload, cleanupUploadedFiles, verifyUploadedMagicBytes } from '../middleware/upload.js';
import { createCashTransaction, getCashSummary } from '../services/balanceService.js';
import { registerFileOwner } from '../services/fileMetaService.js';

const router = Router();

router.get('/', requireAuth, requireRole('Pengurus', 'Manajer'), (req, res) => {
  const { periode_awal, periode_akhir, status_verifikasi, jenis_transaksi } = req.query as {
    periode_awal?: string;
    periode_akhir?: string;
    status_verifikasi?: string;
    jenis_transaksi?: string;
  };

  let query = `
    SELECT tk.*,
           EXISTS(SELECT 1 FROM transaksi_kas rev WHERE rev.id_transaksi_asal = tk.id_transaksi_kas) AS sudah_dibalik,
           (
             EXISTS(SELECT 1 FROM transaksi_simpanan ts WHERE ts.id_transaksi_kas = tk.id_transaksi_kas)
             OR EXISTS(SELECT 1 FROM detail_potongan_gaji d WHERE d.id_transaksi_kas = tk.id_transaksi_kas)
             OR EXISTS(SELECT 1 FROM pembayaran_angsuran pa WHERE pa.id_transaksi_kas = tk.id_transaksi_kas)
             OR EXISTS(SELECT 1 FROM pinjaman pj WHERE pj.id_transaksi_kas = tk.id_transaksi_kas)
           ) AS terhubung_modul
    FROM transaksi_kas tk
    WHERE 1=1
  `;
  const params: string[] = [];
  if (periode_awal && periode_akhir) {
    query += ` AND date(tk.tgl_transaksi) BETWEEN date(?) AND date(?)`;
    params.push(periode_awal, periode_akhir);
  } else if (periode_awal) {
    query += ` AND date(tk.tgl_transaksi) >= date(?)`;
    params.push(periode_awal);
  } else if (periode_akhir) {
    query += ` AND date(tk.tgl_transaksi) <= date(?)`;
    params.push(periode_akhir);
  }
  if (status_verifikasi && status_verifikasi !== 'ALL') {
    query += ` AND tk.status_verifikasi = ?`;
    params.push(status_verifikasi);
  }
  if (jenis_transaksi && jenis_transaksi !== 'ALL') {
    query += ` AND tk.jenis_transaksi = ?`;
    params.push(jenis_transaksi);
  }
  query += ` ORDER BY tk.tgl_transaksi DESC, tk.id_transaksi_kas DESC`;

  const transaksi = db.prepare(query).all(...params);
  const summary = getCashSummary(periode_awal, periode_akhir);
  res.json({ transaksi, summary });
});

router.post('/', requireAuth, requireRole('Pengurus'), upload.single('bukti_transaksi'), verifyUploadedMagicBytes, (req: AuthedRequest, res) => {
  const fail = (status: number, error: string) => {
    cleanupUploadedFiles([req.file]);
    res.status(status).json({ error });
  };
  const body = req.body as {
    tgl_transaksi?: string;
    jenis_transaksi?: 'Penerimaan' | 'Pengeluaran';
    kategori?: string;
    nominal?: string | number;
    keterangan?: string;
    idempotency_key?: string;
  };

  const nominal = Number(body.nominal || 0);
  if (!body.jenis_transaksi || !['Penerimaan', 'Pengeluaran'].includes(body.jenis_transaksi)) {
    return fail(400, 'Jenis transaksi kas wajib Penerimaan atau Pengeluaran.');
  }
  if (!body.kategori?.trim()) return fail(400, 'Kategori / akun kas wajib diisi.');
  if (!Number.isFinite(nominal) || nominal <= 0) return fail(400, 'Nominal transaksi kas harus > Rp 0.');

  const tgl = (body.tgl_transaksi || getTodayIso()).trim();
  if (!isValidIsoDate(tgl)) return fail(400, 'Format tanggal transaksi wajib YYYY-MM-DD.');
  const idempotencyKey = (body.idempotency_key || '').trim() || null;

  let idKas = 0;
  try {
    runInTransaction(() => {
      assertPeriodOpen(tgl);
      if (idempotencyKey) {
        const dup = db
          .prepare(`SELECT id_transaksi_kas FROM transaksi_kas WHERE idempotency_key = ?`)
          .get(idempotencyKey) as { id_transaksi_kas: number } | undefined;
        if (dup) {
          idKas = dup.id_transaksi_kas;
          return;
        }
      }
      if (body.jenis_transaksi === 'Pengeluaran') {
        const kas = getCashSummary().saldo_kas;
        if (nominal > kas) {
          throw Object.assign(
            new Error(`Pengeluaran (Rp ${nominal.toLocaleString('id-ID')}) melebihi Saldo Kas tersedia (Rp ${kas.toLocaleString('id-ID')}).`),
            { status: 400 }
          );
        }
      }
      idKas = createCashTransaction({
        tgl_transaksi: tgl,
        jenis_transaksi: body.jenis_transaksi!,
        kategori: body.kategori!.trim(),
        nominal,
        keterangan: (body.keterangan || '').trim() || `${body.jenis_transaksi} kas operasional`,
        bukti_transaksi: req.file?.filename || null,
        status_verifikasi: 'Terverifikasi',
        idempotency_key: idempotencyKey,
        petugas: req.user!.nama,
      });
    });

    if (req.file) {
      registerFileOwner({
        filename: req.file.filename,
        id_anggota: null,
        ref: String(idKas),
        kind: 'bukti_kas',
      });
    }
  } catch (err) {
    cleanupUploadedFiles([req.file]);
    throw err;
  }

  const created = db.prepare(`SELECT * FROM transaksi_kas WHERE id_transaksi_kas = ?`).get(idKas);
  res.status(201).json({
    message: `Transaksi kas operasional berhasil dicatat.`,
    transaksi: created,
    summary: getCashSummary(),
  });
});

// Koreksi / Transaksi Pembalik (tidak pernah menghapus transaksi keuangan)
router.post('/:id/koreksi', requireAuth, requireRole('Pengurus', 'Manajer'), (req: AuthedRequest, res) => {
  const idAsal = Number(req.params.id);
  const { keterangan } = (req.body || {}) as { keterangan?: unknown };
  const cleanKet = typeof keterangan === 'string' ? keterangan.trim() : '';
  if (!cleanKet) {
    res.status(400).json({ error: 'Alasan koreksi/pembalik wajib diisi.' });
    return;
  }

  const today = getTodayIso();
  let noAsal = '';
  let idKoreksi = 0;

  runInTransaction(() => {
    assertPeriodOpen(today);
    const asal = db.prepare(`SELECT * FROM transaksi_kas WHERE id_transaksi_kas = ?`).get(idAsal) as
      | {
          id_transaksi_kas: number;
          no_transaksi: string;
          jenis_transaksi: 'Penerimaan' | 'Pengeluaran';
          kategori: string;
          nominal: number;
          status_verifikasi: string;
          id_transaksi_asal: number | null;
        }
      | undefined;
    if (!asal) {
      throw Object.assign(new Error('Transaksi kas asal tidak ditemukan.'), { status: 404 });
    }
    noAsal = asal.no_transaksi;
    if (asal.status_verifikasi !== 'Terverifikasi') {
      throw Object.assign(new Error('Hanya transaksi kas Terverifikasi yang dapat dibuatkan pembalik.'), { status: 400 });
    }
    if (asal.id_transaksi_asal !== null) {
      throw Object.assign(
        new Error(`Transaksi ${asal.no_transaksi} merupakan transaksi pembalik dan tidak boleh dibalik ulang.`),
        { status: 400 }
      );
    }

    const linked = db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM transaksi_simpanan WHERE id_transaksi_kas = ?) AS simp,
          (SELECT COUNT(*) FROM detail_potongan_gaji WHERE id_transaksi_kas = ?) AS pg,
          (SELECT COUNT(*) FROM pembayaran_angsuran WHERE id_transaksi_kas = ?) AS pay,
          (SELECT COUNT(*) FROM pinjaman WHERE id_transaksi_kas = ?) AS loan
      `)
      .get(idAsal, idAsal, idAsal, idAsal) as { simp: number; pg: number; pay: number; loan: number };
    if (linked.simp > 0 || linked.pg > 0 || linked.pay > 0 || linked.loan > 0) {
      throw Object.assign(
        new Error(
          `Transaksi ${asal.no_transaksi} terhubung dengan transaksi simpanan/potongan gaji/angsuran/pinjaman sehingga tidak dapat dibalik langsung dari buku kas. Gunakan koreksi pada modul transaksi sumber agar rekonsiliasi tetap seimbang.`
        ),
        { status: 400 }
      );
    }

    const alreadyReversed = db
      .prepare(`SELECT no_transaksi FROM transaksi_kas WHERE id_transaksi_asal = ?`)
      .get(idAsal) as { no_transaksi: string } | undefined;
    if (alreadyReversed) {
      throw Object.assign(
        new Error(`Transaksi ${asal.no_transaksi} sudah pernah dibalik oleh ${alreadyReversed.no_transaksi}.`),
        { status: 400 }
      );
    }

    const reverseType = asal.jenis_transaksi === 'Penerimaan' ? 'Pengeluaran' : 'Penerimaan';
    if (reverseType === 'Pengeluaran') {
      const kasNow = getCashSummary().saldo_kas;
      if (Number(asal.nominal) > kasNow) {
        throw Object.assign(
          new Error(`Saldo kas saat ini (Rp ${kasNow.toLocaleString('id-ID')}) tidak mencukupi untuk membalik penerimaan Rp ${Number(asal.nominal).toLocaleString('id-ID')}.`),
          { status: 400 }
        );
      }
    }

    idKoreksi = createCashTransaction({
      tgl_transaksi: today,
      jenis_transaksi: reverseType,
      kategori: `Koreksi: ${asal.kategori}`,
      nominal: Number(asal.nominal),
      keterangan: `Pembalik atas ${asal.no_transaksi}: ${cleanKet}`,
      status_verifikasi: 'Terverifikasi',
      id_transaksi_asal: idAsal,
      idempotency_key: `REV-KAS-${idAsal}`,
      petugas: req.user!.nama,
    });
  });

  res.status(201).json({
    message: `Transaksi pembalik untuk ${noAsal} berhasil dicatat tanpa menghapus jejak asli.`,
    id_transaksi_kas: idKoreksi,
    summary: getCashSummary(),
  });
});

export default router;
