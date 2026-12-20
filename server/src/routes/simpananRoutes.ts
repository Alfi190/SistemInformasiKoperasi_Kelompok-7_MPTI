import { Router } from 'express';
import { assertPeriodOpen, db, getTodayIso, isValidIsoDate, nextDocNumber, round2, runInTransaction } from '../db/database.js';
import { requireAuth, requireRole, type AuthedRequest } from '../middleware/auth.js';
import { upload, cleanupUploadedFiles, verifyUploadedMagicBytes } from '../middleware/upload.js';
import {
  createCashTransaction,
  getCurrentCashBalance,
  getLatestMemberSalary,
  getMemberBalances,
  getMemberSavingsByType,
  terbilang,
} from '../services/balanceService.js';
import { getSimpananFile, getWithdrawalMeta, saveSimpananFile, saveWithdrawalMeta } from '../services/fileMetaService.js';
import { allocatePaymentToSchedules } from '../services/loanAllocationService.js';
import { broadcastRefresh } from '../services/notificationService.js';
import { getPolicy } from '../services/policyService.js';

function getMemberDueInstallments(idAnggota: number, periode: string): {
  total_due: number;
  total_remaining_all: number;
  loans: Array<{ id_pinjaman: number; no_pinjaman: string; due_amount: number; sisa_tagihan: number; label: string }>;
} {
  const activeLoans = db
    .prepare(`
      SELECT pj.id_pinjaman, pj.no_pinjaman
      FROM pinjaman pj
      JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan
      WHERE pp.id_anggota = ?
        AND pj.status_pencairan = 'Dicairkan'
        AND pj.status_pinjaman = 'Belum Lunas'
      ORDER BY pj.id_pinjaman ASC
    `)
    .all(idAnggota) as Array<{ id_pinjaman: number; no_pinjaman: string }>;

  let totalDue = 0;
  let totalRemainingAll = 0;
  const loans: Array<{ id_pinjaman: number; no_pinjaman: string; due_amount: number; sisa_tagihan: number; label: string }> = [];

  for (const loan of activeLoans) {
    const allUnpaid = db
      .prepare(`
        SELECT angsuran_ke, tgl_jatuh_tempo, sisa_tagihan
        FROM jadwal_angsuran
        WHERE id_pinjaman = ? AND sisa_tagihan > 0.005
        ORDER BY angsuran_ke ASC
      `)
      .all(loan.id_pinjaman) as Array<{ angsuran_ke: number; tgl_jatuh_tempo: string; sisa_tagihan: number }>;

    if (allUnpaid.length === 0) continue;
    const loanRem = round2(allUnpaid.reduce((acc, r) => acc + Number(r.sisa_tagihan), 0));
    totalRemainingAll = round2(totalRemainingAll + loanRem);

    const dueRows = allUnpaid.filter((r) => String(r.tgl_jatuh_tempo).slice(0, 7) <= periode);
    if (dueRows.length === 0) continue;
    const dueAmt = round2(dueRows.reduce((acc, r) => acc + Number(r.sisa_tagihan), 0));
    totalDue = round2(totalDue + dueAmt);
    const keList = dueRows.map((r) => `#${r.angsuran_ke}`).join(',');
    loans.push({
      id_pinjaman: loan.id_pinjaman,
      no_pinjaman: loan.no_pinjaman,
      due_amount: dueAmt,
      sisa_tagihan: loanRem,
      label: `${loan.no_pinjaman} (${keList})`,
    });
  }

  return { total_due: totalDue, total_remaining_all: totalRemainingAll, loans };
}

const router = Router();

// List transaksi_simpanan (Setoran & Penarikan)
router.get('/', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { jenis_simpanan, jenis_transaksi, status_verifikasi, id_anggota } = req.query as {
    jenis_simpanan?: string;
    jenis_transaksi?: string;
    status_verifikasi?: string;
    id_anggota?: string;
  };

  let query = `
    SELECT ts.*, a.no_anggota, a.nip, a.nama_lengkap, a.unit_kerja, tk.no_transaksi AS no_kas
    FROM transaksi_simpanan ts
    JOIN anggota a ON a.id_anggota = ts.id_anggota
    LEFT JOIN transaksi_kas tk ON tk.id_transaksi_kas = ts.id_transaksi_kas
    WHERE 1=1
  `;
  const params: Array<string | number> = [];

  if (user.role === 'Anggota') {
    query += ` AND ts.id_anggota = ?`;
    params.push(user.id_anggota || -1);
  } else if (id_anggota && id_anggota !== 'ALL') {
    query += ` AND ts.id_anggota = ?`;
    params.push(Number(id_anggota));
  }

  if (jenis_simpanan && jenis_simpanan !== 'ALL') {
    query += ` AND ts.jenis_simpanan = ?`;
    params.push(jenis_simpanan);
  }
  if (jenis_transaksi && jenis_transaksi !== 'ALL') {
    query += ` AND ts.jenis_transaksi = ?`;
    params.push(jenis_transaksi);
  }
  if (status_verifikasi && status_verifikasi !== 'ALL') {
    query += ` AND ts.status_verifikasi = ?`;
    params.push(status_verifikasi);
  }

  query += ` ORDER BY ts.tgl_transaksi DESC, ts.id_transaksi DESC`;
  const rows = db.prepare(query).all(...params) as Array<Record<string, unknown>>;
  const enriched = rows.map((r) => ({
    ...r,
    bukti_file: getSimpananFile(String(r.no_transaksi)),
    keperluan: r.jenis_transaksi === 'Penarikan' ? getWithdrawalMeta(String(r.no_transaksi))?.keperluan || null : null,
  }));
  res.json({ simpanan: enriched });
});

// [I-2] List payroll deduction batches
router.get('/batch', requireAuth, requireRole('Pengurus', 'Manajer'), (_req, res) => {
  const batches = db
    .prepare(`SELECT * FROM batch_potongan_gaji ORDER BY periode DESC, id_batch DESC`)
    .all() as Array<Record<string, unknown>>;

  const enriched = batches.map((b) => {
    const rawDetails = db
      .prepare(`
        SELECT d.*, a.no_anggota, a.nip, a.nama_lengkap, a.unit_kerja
        FROM detail_potongan_gaji d
        JOIN anggota a ON a.id_anggota = d.id_anggota
        WHERE d.id_batch = ?
        ORDER BY a.no_anggota ASC
      `)
      .all(Number(b.id_batch)) as Array<Record<string, unknown>>;
    const details = rawDetails.map((d) => ({
      ...d,
      angsuran_pinjaman: Math.max(
        0,
        round2(Number(d.jml_potongan || 0) - Number(d.simpanan_pokok || 0) - Number(d.simpanan_wajib || 0))
      ),
    }));
    return { ...b, details };
  });

  res.json({ batches: enriched });
});

// [I-2] Draft suggestions for a given YYYY-MM period
router.get('/batch/draft', requireAuth, requireRole('Pengurus'), (req, res) => {
  const periode = String(req.query.periode || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periode)) {
    res.status(400).json({ error: 'Format periode wajib YYYY-MM (contoh: 2026-12).' });
    return;
  }

  const policy = getPolicy();
  const activeMembers = db
    .prepare(`SELECT id_anggota, no_anggota, nip, nama_lengkap, unit_kerja FROM anggota WHERE status_anggota = 'Aktif' ORDER BY no_anggota ASC`)
    .all() as Array<{ id_anggota: number; no_anggota: string; nip: string; nama_lengkap: string; unit_kerja: string | null }>;

  const items = activeMembers.map((m) => {
    const hasSp = db
      .prepare(`SELECT 1 FROM transaksi_simpanan WHERE id_anggota = ? AND jenis_simpanan = 'Pokok' AND jenis_transaksi = 'Setoran' AND status_verifikasi != 'Ditolak' LIMIT 1`)
      .get(m.id_anggota);
    const hasSwThisPeriode = db
      .prepare(`
        SELECT 1 FROM detail_potongan_gaji d
        JOIN batch_potongan_gaji b ON b.id_batch = d.id_batch
        WHERE d.id_anggota = ? AND b.periode = ? AND b.status_batch != 'Ditolak' AND d.simpanan_wajib > 0
        LIMIT 1
      `)
      .get(m.id_anggota, periode);

    const hasPendingAng = db
      .prepare(`
        SELECT 1 FROM detail_potongan_gaji d
        JOIN batch_potongan_gaji b ON b.id_batch = d.id_batch
        WHERE d.id_anggota = ? AND b.status_batch = 'Menunggu'
          AND (d.jml_potongan - d.simpanan_pokok - d.simpanan_wajib) > 0.005
        LIMIT 1
      `)
      .get(m.id_anggota);

    const dueInfo = hasPendingAng
      ? { total_due: 0, total_remaining_all: 0, loans: [] }
      : getMemberDueInstallments(m.id_anggota, periode);

    const sp = hasSp ? 0 : policy.simpanan_pokok;
    const sw = hasSwThisPeriode ? 0 : policy.simpanan_wajib;
    const ang = dueInfo.total_due;
    const jml = round2(sp + sw + ang);
    return {
      id_anggota: m.id_anggota,
      no_anggota: m.no_anggota,
      nip: m.nip,
      nama_lengkap: m.nama_lengkap,
      unit_kerja: m.unit_kerja,
      gaji_bersih: getLatestMemberSalary(m.id_anggota),
      simpanan_pokok: sp,
      simpanan_wajib: sw,
      angsuran_pinjaman: ang,
      angsuran_info: dueInfo.loans.map((l) => l.label).join(', ') || null,
      jml_potongan: jml,
      nilai_diterima: jml,
      status_potongan: jml === 0 ? 'Terlaksana' : 'Terlaksana',
    };
  });

  res.json({
    periode,
    no_daftar: `DPG-${periode}`,
    sumber: 'Divisi Penggajian PT ABC',
    items,
  });
});

// [I-2] Pengurus inputs / uploads daftar potongan gaji -> creates batch & details (status Menunggu)
router.post('/batch', requireAuth, requireRole('Pengurus'), (req: AuthedRequest, res) => {
  const { periode, tgl_terbit, sumber, items } = req.body as {
    periode?: string;
    tgl_terbit?: string;
    sumber?: string;
    items?: Array<{
      id_anggota: number;
      gaji_bersih?: number;
      simpanan_pokok?: number;
      simpanan_wajib?: number;
      angsuran_pinjaman?: number;
      nilai_diterima?: number;
    }>;
  };

  const cleanPeriode = (periode || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(cleanPeriode)) {
    res.status(400).json({ error: 'Format periode wajib YYYY-MM (contoh: 2026-12).' });
    return;
  }
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Minimal 1 rincian anggota harus dimasukkan pada daftar potongan gaji [I-2].' });
    return;
  }

  for (const it of items) {
    const rawSp = Number(it.simpanan_pokok ?? 0);
    const rawSw = Number(it.simpanan_wajib ?? 0);
    const rawAng = Number(it.angsuran_pinjaman ?? 0);
    const rawGaji = Number(it.gaji_bersih ?? 0);
    const rawTerima = it.nilai_diterima !== undefined ? Number(it.nilai_diterima) : rawSp + rawSw + rawAng;
    if (!Number.isFinite(rawSp) || !Number.isFinite(rawSw) || !Number.isFinite(rawAng) || !Number.isFinite(rawGaji) || !Number.isFinite(rawTerima)) {
      res.status(400).json({ error: 'Nominal gaji, simpanan pokok, simpanan wajib, angsuran, dan nilai diterima harus berupa angka valid.' });
      return;
    }
    if (rawSp < 0 || rawSw < 0 || rawAng < 0 || rawGaji < 0 || rawTerima < 0) {
      res.status(400).json({ error: 'Nominal pada daftar potongan gaji tidak boleh bernilai negatif.' });
      return;
    }
  }

  const validItems = items.filter(
    (it) => Number(it.simpanan_pokok || 0) + Number(it.simpanan_wajib || 0) + Number(it.angsuran_pinjaman || 0) > 0
  );
  if (validItems.length === 0) {
    res.status(400).json({ error: 'Tidak ada nominal potongan simpanan atau angsuran (> 0) pada daftar yang dikirim.' });
    return;
  }

  const tgl = (tgl_terbit || getTodayIso()).trim();
  if (!isValidIsoDate(tgl)) {
    res.status(400).json({ error: 'Format tanggal terbit batch wajib YYYY-MM-DD.' });
    return;
  }

  let noDaftar = '';
  let idBatch = 0;

  runInTransaction(() => {
    assertPeriodOpen(tgl);
    const basePrefix = `DPG-${cleanPeriode}`;
    noDaftar = basePrefix;
    let seq = 1;
    while (db.prepare(`SELECT 1 FROM batch_potongan_gaji WHERE no_daftar = ?`).get(noDaftar)) {
      seq += 1;
      noDaftar = `${basePrefix}-${String(seq).padStart(2, '0')}`;
    }

    const bRes = db
      .prepare(`
        INSERT INTO batch_potongan_gaji (no_daftar, periode, tgl_terbit, sumber, status_batch)
        VALUES (?, ?, ?, ?, 'Menunggu')
      `)
      .run(noDaftar, cleanPeriode, tgl, (sumber || 'Divisi Penggajian PT ABC').trim());
    idBatch = Number(bRes.lastInsertRowid);

    const insDetail = db.prepare(`
      INSERT INTO detail_potongan_gaji (
        id_batch, id_anggota, gaji_bersih, simpanan_pokok, simpanan_wajib,
        jml_potongan, nilai_ditagihkan, nilai_diterima, status_potongan,
        status_penerimaan, no_transaksi_penggajian
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Belum Diterima', ?)
    `);

    const seen = new Set<number>();
    for (const it of validItems) {
      const idAgt = Number(it.id_anggota);
      if (seen.has(idAgt)) continue;
      seen.add(idAgt);

      const m = db.prepare(`SELECT no_anggota, nama_lengkap, status_anggota FROM anggota WHERE id_anggota = ?`).get(idAgt) as
        | { no_anggota: string; nama_lengkap: string; status_anggota: string }
        | undefined;
      if (!m || m.status_anggota !== 'Aktif') {
        throw Object.assign(new Error(`Anggota ID ${idAgt} tidak aktif atau tidak ditemukan.`), { status: 400 });
      }

      const sp = round2(Number(it.simpanan_pokok || 0));
      const sw = round2(Number(it.simpanan_wajib || 0));
      const ang = round2(Number(it.angsuran_pinjaman || 0));
      if (sp > 0) {
        const hasSp = db
          .prepare(`
            SELECT 1 FROM transaksi_simpanan
            WHERE id_anggota = ? AND jenis_simpanan = 'Pokok' AND jenis_transaksi = 'Setoran' AND status_verifikasi != 'Ditolak'
            UNION ALL
            SELECT 1 FROM detail_potongan_gaji d
            JOIN batch_potongan_gaji b ON b.id_batch = d.id_batch
            WHERE d.id_anggota = ? AND d.simpanan_pokok > 0 AND b.status_batch != 'Ditolak' AND b.id_batch != ?
            LIMIT 1
          `)
          .get(idAgt, idAgt, idBatch);
        if (hasSp) {
          throw Object.assign(
            new Error(`Simpanan Pokok untuk ${m.nama_lengkap} (${m.no_anggota}) hanya dibayar satu kali dan sudah tercatat.`),
            { status: 400 }
          );
        }
      }
      if (sw > 0) {
        const hasSw = db
          .prepare(`
            SELECT 1 FROM detail_potongan_gaji d
            JOIN batch_potongan_gaji b ON b.id_batch = d.id_batch
            WHERE d.id_anggota = ? AND b.periode = ? AND b.status_batch != 'Ditolak' AND b.id_batch != ? AND d.simpanan_wajib > 0
            LIMIT 1
          `)
          .get(idAgt, cleanPeriode, idBatch);
        if (hasSw) {
          throw Object.assign(
            new Error(`Simpanan Wajib periode ${cleanPeriode} untuk ${m.nama_lengkap} (${m.no_anggota}) sudah pernah diinput.`),
            { status: 400 }
          );
        }
      }
      if (ang > 0) {
        const hasPendingAng = db
          .prepare(`
            SELECT b.no_daftar FROM detail_potongan_gaji d
            JOIN batch_potongan_gaji b ON b.id_batch = d.id_batch
            WHERE d.id_anggota = ? AND b.status_batch = 'Menunggu' AND b.id_batch != ?
              AND (d.jml_potongan - d.simpanan_pokok - d.simpanan_wajib) > 0.005
            LIMIT 1
          `)
          .get(idAgt, idBatch) as { no_daftar: string } | undefined;
        if (hasPendingAng) {
          throw Object.assign(
            new Error(`Potongan angsuran untuk ${m.nama_lengkap} (${m.no_anggota}) sudah menunggu verifikasi pada ${hasPendingAng.no_daftar}.`),
            { status: 400 }
          );
        }
        const hasPendingPay = db
          .prepare(`
            SELECT no_bukti, total_dibayar FROM pembayaran_angsuran
            WHERE id_anggota = ? AND status_verifikasi = 'Menunggu'
            LIMIT 1
          `)
          .get(idAgt) as { no_bukti: string; total_dibayar: number } | undefined;
        if (hasPendingPay) {
          throw Object.assign(
            new Error(
              `Anggota ${m.nama_lengkap} (${m.no_anggota}) sedang memiliki pembayaran angsuran manual menunggu verifikasi (${hasPendingPay.no_bukti}, Rp ${Number(hasPendingPay.total_dibayar).toLocaleString('id-ID')}). Verifikasi atau tolak terlebih dahulu sebelum membuat batch potong gaji angsuran.`
            ),
            { status: 400 }
          );
        }
        const dueCheck = getMemberDueInstallments(idAgt, cleanPeriode);
        if (ang > dueCheck.total_remaining_all + 0.01) {
          throw Object.assign(
            new Error(
              `Potongan angsuran untuk ${m.nama_lengkap} (Rp ${ang.toLocaleString('id-ID')}) melebihi sisa kewajiban pinjaman aktif (Rp ${dueCheck.total_remaining_all.toLocaleString('id-ID')}).`
            ),
            { status: 400 }
          );
        }
      }

      const jml = round2(sp + sw + ang);
      const gaji = round2(Number(it.gaji_bersih || 0));
      const diterima = round2(Math.min(jml, it.nilai_diterima !== undefined ? Number(it.nilai_diterima) : jml));

      const statusPotongan: 'Terlaksana' | 'Parsial' | 'Belum Terlaksana' =
        diterima >= jml && jml > 0 ? 'Terlaksana' : diterima > 0 ? 'Parsial' : 'Belum Terlaksana';

      insDetail.run(
        idBatch,
        idAgt,
        gaji,
        sp,
        sw,
        jml,
        jml,
        diterima,
        statusPotongan,
        `PG-${cleanPeriode.replace('-', '')}-${m.no_anggota}-${idBatch}`
      );
    }
  });

  res.status(201).json({
    message: `Batch potongan gaji ${noDaftar} berhasil diinput dengan status Menunggu Verifikasi.`,
    id_batch: idBatch,
    no_daftar: noDaftar,
  });
});

// [I-2 -> O-2] Verify batch -> atomically creates transaksi_kas + transaksi_simpanan (idempotent!)
router.post('/batch/:id/verifikasi', requireAuth, requireRole('Pengurus'), (req: AuthedRequest, res) => {
  const idBatch = Number(req.params.id);
  const { aksi, tgl_transfer_kas } = req.body as { aksi?: 'Diverifikasi' | 'Ditolak'; tgl_transfer_kas?: string };
  if (!aksi || !['Diverifikasi', 'Ditolak'].includes(aksi)) {
    res.status(400).json({ error: 'Aksi wajib Diverifikasi atau Ditolak.' });
    return;
  }

  const today = getTodayIso();
  const transferDate = (tgl_transfer_kas || today).trim();
  if (!isValidIsoDate(transferDate)) {
    res.status(400).json({ error: 'Format tanggal transfer kas wajib YYYY-MM-DD.' });
    return;
  }

  let noDaftar = '';
  let totalKasPosted = 0;
  let countVerified = 0;
  const year = String(new Date().getFullYear());

  runInTransaction(() => {
    const batch = db.prepare(`SELECT * FROM batch_potongan_gaji WHERE id_batch = ?`).get(idBatch) as
      | { id_batch: number; no_daftar: string; periode: string; status_batch: string }
      | undefined;
    if (!batch) throw Object.assign(new Error('Batch potongan gaji tidak ditemukan.'), { status: 404 });
    if (batch.status_batch !== 'Menunggu') {
      throw Object.assign(new Error(`Batch ${batch.no_daftar} sudah berstatus '${batch.status_batch}'.`), { status: 400 });
    }
    noDaftar = batch.no_daftar;

    if (aksi === 'Ditolak') {
      const upd = db
        .prepare(`UPDATE batch_potongan_gaji SET status_batch = 'Ditolak', petugas_verifikasi = ?, tgl_verifikasi = ? WHERE id_batch = ? AND status_batch = 'Menunggu'`)
        .run(req.user!.nama, today, idBatch);
      if (Number(upd.changes) !== 1) {
        throw Object.assign(new Error(`Batch ${noDaftar} sudah diproses oleh permintaan lain.`), { status: 409 });
      }
      return;
    }

    assertPeriodOpen(transferDate);

    const updBatch = db
      .prepare(`
        UPDATE batch_potongan_gaji
        SET status_batch = 'Diverifikasi', petugas_verifikasi = ?, tgl_verifikasi = ?
        WHERE id_batch = ? AND status_batch = 'Menunggu'
      `)
      .run(req.user!.nama, today, idBatch);
    if (Number(updBatch.changes) !== 1) {
      throw Object.assign(new Error(`Batch ${noDaftar} sudah diproses oleh permintaan lain.`), { status: 409 });
    }

    const details = db
      .prepare(`
        SELECT d.*, a.no_anggota, a.nama_lengkap
        FROM detail_potongan_gaji d
        JOIN anggota a ON a.id_anggota = d.id_anggota
        WHERE d.id_batch = ?
      `)
      .all(idBatch) as Array<{
      id_detail: number;
      id_anggota: number;
      no_anggota: string;
      nama_lengkap: string;
      simpanan_pokok: number;
      simpanan_wajib: number;
      jml_potongan: number;
      nilai_diterima: number;
      no_transaksi_penggajian: string | null;
    }>;

    for (const d of details) {
      const diterima = round2(Number(d.nilai_diterima || 0));
      const jml = round2(Number(d.jml_potongan || 0));
      const statusPenerimaan: 'Belum Diterima' | 'Parsial' | 'Diterima' =
        diterima >= jml && jml > 0 ? 'Diterima' : diterima > 0 ? 'Parsial' : 'Belum Diterima';

      if (diterima <= 0) {
        db.prepare(`UPDATE detail_potongan_gaji SET status_penerimaan = 'Belum Diterima' WHERE id_detail = ?`).run(d.id_detail);
        continue;
      }

      // Prioritas alokasi potongan gaji parsial: SP -> SW -> Angsuran Pinjaman
      const spAlloc = round2(Math.min(diterima, Number(d.simpanan_pokok || 0)));
      const swAlloc = round2(Math.min(Math.max(0, diterima - spAlloc), Number(d.simpanan_wajib || 0)));
      const simpAlloc = round2(spAlloc + swAlloc);
      const angDue = Math.max(0, round2(jml - Number(d.simpanan_pokok || 0) - Number(d.simpanan_wajib || 0)));
      const angAlloc = round2(Math.min(Math.max(0, diterima - simpAlloc), angDue));

      let linkedDetailKas: number | null = null;

      // 1) Posting kas terpisah untuk Simpanan (menjaga rekonsiliasi 1:1 pada balanceService.ts)
      if (simpAlloc > 0) {
        const idKasSimp = createCashTransaction({
          tgl_transaksi: transferDate,
          jenis_transaksi: 'Penerimaan',
          kategori: 'Potongan Gaji Simpanan',
          nominal: simpAlloc,
          keterangan: `Potongan gaji simpanan ${batch.no_daftar} (${batch.periode}) — ${d.nama_lengkap} (${d.no_anggota})`,
          status_verifikasi: 'Terverifikasi',
          idempotency_key: `KAS-PG-${d.no_transaksi_penggajian || `${idBatch}-${d.id_detail}`}`,
          petugas: req.user!.nama,
        });
        linkedDetailKas = idKasSimp;

        if (spAlloc > 0) {
          const noTxSp = nextDocNumber('transaksi_simpanan', 'no_transaksi', `SP-${year}-`, 4);
          db.prepare(`
            INSERT INTO transaksi_simpanan (
              no_transaksi, id_anggota, id_detail_potongan, tgl_transaksi, jenis_simpanan,
              jenis_transaksi, nominal, cara_bayar, no_referensi, tgl_transfer,
              status_verifikasi, id_transaksi_kas, idempotency_key, petugas_verifikasi, tgl_verifikasi
            ) VALUES (?, ?, ?, ?, 'Pokok', 'Setoran', ?, 'Transfer', ?, ?, 'Terverifikasi', ?, ?, ?, ?)
          `).run(
            noTxSp,
            d.id_anggota,
            d.id_detail,
            transferDate,
            spAlloc,
            batch.no_daftar,
            transferDate,
            idKasSimp,
            `SIMP-SP-PG-${d.id_detail}`,
            req.user!.nama,
            today
          );
        }

        if (swAlloc > 0) {
          const noTxSw = nextDocNumber('transaksi_simpanan', 'no_transaksi', `SW-${year}-`, 4);
          db.prepare(`
            INSERT INTO transaksi_simpanan (
              no_transaksi, id_anggota, id_detail_potongan, tgl_transaksi, jenis_simpanan,
              jenis_transaksi, nominal, cara_bayar, no_referensi, tgl_transfer,
              status_verifikasi, id_transaksi_kas, idempotency_key, petugas_verifikasi, tgl_verifikasi
            ) VALUES (?, ?, ?, ?, 'Wajib', 'Setoran', ?, 'Transfer', ?, ?, 'Terverifikasi', ?, ?, ?, ?)
          `).run(
            noTxSw,
            d.id_anggota,
            d.id_detail,
            transferDate,
            swAlloc,
            batch.no_daftar,
            transferDate,
            idKasSimp,
            `SIMP-SW-PG-${d.id_detail}`,
            req.user!.nama,
            today
          );
        }
      }

      // 2) Posting kas terpisah & pembayaran angsuran untuk Cicilan Pinjaman (reconciled 1:1!)
      let angPosted = 0;
      if (angAlloc > 0) {
        const pendingManualPay = db
          .prepare(`
            SELECT no_bukti, total_dibayar FROM pembayaran_angsuran
            WHERE id_anggota = ? AND status_verifikasi = 'Menunggu'
            LIMIT 1
          `)
          .get(d.id_anggota) as { no_bukti: string; total_dibayar: number } | undefined;
        if (pendingManualPay) {
          throw Object.assign(
            new Error(
              `Batch tidak dapat diverifikasi karena ${d.nama_lengkap} (${d.no_anggota}) memiliki pembayaran angsuran manual menunggu verifikasi (${pendingManualPay.no_bukti}, Rp ${Number(pendingManualPay.total_dibayar).toLocaleString('id-ID')}). Verifikasi atau tolak pembayaran tersebut terlebih dahulu.`
            ),
            { status: 400 }
          );
        }
        const activeLoans = db
          .prepare(`
            SELECT pj.id_pinjaman, pj.no_pinjaman
            FROM pinjaman pj
            JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan
            WHERE pp.id_anggota = ?
              AND pj.status_pencairan = 'Dicairkan'
              AND pj.status_pinjaman = 'Belum Lunas'
            ORDER BY pj.id_pinjaman ASC
          `)
          .all(d.id_anggota) as Array<{ id_pinjaman: number; no_pinjaman: string }>;

        // Pass 1: prioritaskan cicilan jatuh tempo <= batch.periode; Pass 2: sisa alokasi (bayar lebih/di muka)
        const loanPlan = new Map<number, { no_pinjaman: string; payAmt: number; refTarget: number }>();
        let remAng = angAlloc;

        const loanInfos = activeLoans.map((loan) => {
          const unpaidRows = db
            .prepare(`
              SELECT sisa_tagihan, tgl_jatuh_tempo
              FROM jadwal_angsuran
              WHERE id_pinjaman = ? AND sisa_tagihan > 0.005
              ORDER BY angsuran_ke ASC
            `)
            .all(loan.id_pinjaman) as Array<{ sisa_tagihan: number; tgl_jatuh_tempo: string }>;
          const totalLoanRem = round2(unpaidRows.reduce((acc, r) => acc + Number(r.sisa_tagihan), 0));
          const dueRows = unpaidRows.filter((r) => String(r.tgl_jatuh_tempo).slice(0, 7) <= batch.periode);
          const loanDueAmt = round2(dueRows.reduce((acc, r) => acc + Number(r.sisa_tagihan), 0));
          return { ...loan, totalLoanRem, loanDueAmt };
        });

        for (const info of loanInfos) {
          if (remAng <= 0.005 || info.loanDueAmt <= 0.005) continue;
          const add = round2(Math.min(remAng, info.loanDueAmt));
          loanPlan.set(info.id_pinjaman, { no_pinjaman: info.no_pinjaman, payAmt: add, refTarget: info.loanDueAmt });
          remAng = round2(remAng - add);
        }
        for (const info of loanInfos) {
          if (remAng <= 0.005 || info.totalLoanRem <= 0.005) continue;
          const already = loanPlan.get(info.id_pinjaman)?.payAmt || 0;
          const cap = round2(info.totalLoanRem - already);
          if (cap <= 0.005) continue;
          const add = round2(Math.min(remAng, cap));
          loanPlan.set(info.id_pinjaman, {
            no_pinjaman: info.no_pinjaman,
            payAmt: round2(already + add),
            refTarget: info.loanDueAmt > 0 ? info.loanDueAmt : info.totalLoanRem,
          });
          remAng = round2(remAng - add);
        }

        if (remAng > 0.005) {
          throw Object.assign(
            new Error(
              `Nominal potongan angsuran untuk ${d.nama_lengkap} (Rp ${angAlloc.toLocaleString('id-ID')}) melebihi sisa kewajiban pinjaman aktif.`
            ),
            { status: 400 }
          );
        }

        for (const [idPinjaman, plan] of loanPlan.entries()) {
          const idKasAng = createCashTransaction({
            tgl_transaksi: transferDate,
            jenis_transaksi: 'Penerimaan',
            kategori: 'Potongan Gaji Angsuran',
            nominal: plan.payAmt,
            keterangan: `Potongan gaji angsuran ${batch.no_daftar} (${batch.periode}) — ${plan.no_pinjaman} • ${d.nama_lengkap}`,
            status_verifikasi: 'Terverifikasi',
            idempotency_key: `KAS-PG-ANG-${d.id_detail}-${idPinjaman}`,
            petugas: req.user!.nama,
          });
          if (!linkedDetailKas) linkedDetailKas = idKasAng;

          const jenisPay: 'Angsuran Berjalan' | 'Kekurangan Parsial' | 'Pelunasan Dipercepat' =
            plan.payAmt < plan.refTarget - 0.005 ? 'Kekurangan Parsial' : 'Angsuran Berjalan';

          const noBukti = nextDocNumber('pembayaran_angsuran', 'no_bukti', `ANG-${year}-`, 4);
          const pRes = db
            .prepare(`
              INSERT INTO pembayaran_angsuran (
                no_bukti, id_pinjaman, id_anggota, tgl_bayar, total_dibayar, cara_bayar,
                no_referensi, bukti_transfer, jenis_pembayaran, status_verifikasi,
                id_transaksi_kas, idempotency_key, petugas_verifikasi, tgl_verifikasi
              ) VALUES (?, ?, ?, ?, ?, 'Transfer', ?, NULL, ?, 'Terverifikasi', ?, ?, ?, ?)
            `)
            .run(
              noBukti,
              idPinjaman,
              d.id_anggota,
              transferDate,
              plan.payAmt,
              batch.no_daftar,
              jenisPay,
              idKasAng,
              `ANG-PG-${d.id_detail}-${idPinjaman}`,
              req.user!.nama,
              today
            );

          allocatePaymentToSchedules(Number(pRes.lastInsertRowid), idPinjaman, plan.payAmt, jenisPay, null);
          angPosted = round2(angPosted + plan.payAmt);
        }
      }

      db.prepare(`
        UPDATE detail_potongan_gaji
        SET status_penerimaan = ?, tgl_transfer_kas = ?, id_transaksi_kas = ?
        WHERE id_detail = ?
      `).run(statusPenerimaan, transferDate, linkedDetailKas, d.id_detail);

      totalKasPosted = round2(totalKasPosted + simpAlloc + angPosted);
      countVerified += 1;
    }
  });

  if (aksi === 'Ditolak') {
    res.json({ message: `Batch potongan gaji ${noDaftar} ditolak.` });
    return;
  }

  broadcastRefresh({
    judul: 'Potongan Gaji Diverifikasi [O-2]',
    pesan: `Batch ${noDaftar} diverifikasi (${countVerified} anggota, total Rp ${totalKasPosted.toLocaleString('id-ID')}).`,
    tipe: 'success',
    kategori: 'SIMPANAN',
    target_nav: 'simpanan',
    referensi_id: noDaftar,
    roles: ['Pengurus', 'Manajer'],
  });

  res.json({
    message: `Batch ${noDaftar} berhasil diverifikasi! ${countVerified} anggota tercatat ke Simpanan & Kas (Rp ${totalKasPosted.toLocaleString('id-ID')}). Bukti [O-2] siap dicetak.`,
    total_kas: totalKasPosted,
    count_verified: countVerified,
  });
});

// [I-3 -> O-3] Setoran Simpanan Sukarela
router.post('/sukarela', requireAuth, requireRole('Pengurus', 'Anggota'), upload.single('bukti_transfer'), verifyUploadedMagicBytes, (req: AuthedRequest, res) => {
  const user = req.user!;
  const fail = (status: number, error: string) => {
    cleanupUploadedFiles([req.file]);
    res.status(status).json({ error });
  };
  const body = req.body as {
    id_anggota?: string | number;
    nominal?: string | number;
    cara_bayar?: 'Tunai' | 'Transfer';
    bank_asal?: string;
    no_referensi?: string;
    tgl_transfer?: string;
    tgl_transaksi?: string;
    idempotency_key?: string;
  };

  const targetId = user.role === 'Anggota' ? user.id_anggota || 0 : Number(body.id_anggota || 0);
  const nominal = round2(Number(body.nominal || 0));
  const caraBayar = body.cara_bayar || 'Tunai';
  const bankAsal = (body.bank_asal || '').trim() || null;
  const noRef = (body.no_referensi || '').trim() || null;
  const tglTx = (body.tgl_transaksi || getTodayIso()).trim();
  const tglTransfer = caraBayar === 'Transfer' ? (body.tgl_transfer || tglTx).trim() : null;
  const idemKey = (body.idempotency_key || '').trim() || null;

  if (!targetId) return fail(400, 'Anggota wajib dipilih.');
  if (!Number.isFinite(nominal) || nominal <= 0) return fail(400, 'Nominal setoran harus lebih besar dari Rp 0.');
  if (!['Tunai', 'Transfer'].includes(caraBayar)) return fail(400, 'Cara bayar wajib Tunai atau Transfer.');
  if (!isValidIsoDate(tglTx)) return fail(400, 'Format tanggal transaksi wajib YYYY-MM-DD.');
  if (tglTransfer && !isValidIsoDate(tglTransfer)) return fail(400, 'Format tanggal transfer wajib YYYY-MM-DD.');
  if (caraBayar === 'Transfer' && (!bankAsal || !noRef || !req.file)) {
    return fail(400, 'Untuk metode Transfer, Bank Asal, No. Referensi, dan Bukti Transfer wajib dilengkapi.');
  }

  let alreadyExisted = false;
  let existingStatus = '';
  let memberName = '';
  const isAutoVerify = user.role === 'Pengurus';
  const statusVerif = isAutoVerify ? 'Terverifikasi' : 'Menunggu';
  const year = String(new Date().getFullYear());
  let noTransaksi = '';

  try {
    runInTransaction(() => {
      assertPeriodOpen(tglTx);
      if (idemKey) {
        const dup = db
          .prepare(`SELECT no_transaksi, status_verifikasi FROM transaksi_simpanan WHERE idempotency_key = ?`)
          .get(idemKey) as { no_transaksi: string; status_verifikasi: string } | undefined;
        if (dup) {
          alreadyExisted = true;
          noTransaksi = dup.no_transaksi;
          existingStatus = dup.status_verifikasi;
          return;
        }
      }
      if (caraBayar === 'Transfer' && noRef) {
        const dupRef = db
          .prepare(`SELECT no_transaksi FROM transaksi_simpanan WHERE cara_bayar = 'Transfer' AND no_referensi = ? AND status_verifikasi != 'Ditolak' LIMIT 1`)
          .get(noRef) as { no_transaksi: string } | undefined;
        if (dupRef) {
          throw Object.assign(
            new Error(`Nomor referensi transfer '${noRef}' sudah digunakan pada ${dupRef.no_transaksi}.`),
            { status: 400 }
          );
        }
      }

      const member = db.prepare(`SELECT * FROM anggota WHERE id_anggota = ?`).get(targetId) as
        | { id_anggota: number; no_anggota: string; nama_lengkap: string; status_anggota: string }
        | undefined;
      if (!member || member.status_anggota !== 'Aktif') {
        throw Object.assign(new Error('Anggota tidak ditemukan atau berstatus Nonaktif.'), { status: 400 });
      }
      memberName = member.nama_lengkap;

      noTransaksi = nextDocNumber('transaksi_simpanan', 'no_transaksi', `SS-${year}-`, 4);
      let idKas: number | null = null;
      if (isAutoVerify) {
        idKas = createCashTransaction({
          tgl_transaksi: tglTx,
          jenis_transaksi: 'Penerimaan',
          kategori: 'Simpanan Sukarela',
          nominal,
          keterangan: `Setoran Simpanan Sukarela ${member.nama_lengkap} (${member.no_anggota}) via ${caraBayar}`,
          bukti_transaksi: req.file?.filename || null,
          status_verifikasi: 'Terverifikasi',
          idempotency_key: `KAS-SS-${noTransaksi}`,
          petugas: user.nama,
        });
      }

      db.prepare(`
        INSERT INTO transaksi_simpanan (
          no_transaksi, id_anggota, id_detail_potongan, tgl_transaksi, jenis_simpanan,
          jenis_transaksi, nominal, cara_bayar, bank_asal, no_referensi, tgl_transfer,
          status_verifikasi, id_transaksi_kas, idempotency_key, petugas_verifikasi, tgl_verifikasi
        ) VALUES (?, ?, NULL, ?, 'Sukarela', 'Setoran', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        noTransaksi,
        targetId,
        tglTx,
        nominal,
        caraBayar,
        bankAsal,
        noRef,
        tglTransfer,
        statusVerif,
        idKas,
        idemKey,
        isAutoVerify ? user.nama : null,
        isAutoVerify ? getTodayIso() : null
      );
    });

    if (alreadyExisted) {
      cleanupUploadedFiles([req.file]);
      res.status(200).json({ message: `Setoran ${noTransaksi} sudah tercatat (idempoten).`, no_transaksi: noTransaksi, status_verifikasi: existingStatus });
      return;
    }

    if (req.file) {
      saveSimpananFile(noTransaksi, req.file.filename, targetId);
    }
  } catch (err) {
    cleanupUploadedFiles([req.file]);
    throw err;
  }

  broadcastRefresh({
    judul: isAutoVerify ? 'Setoran Sukarela Dicatat [O-3]' : 'Verifikasi Setoran Sukarela [I-3]',
    pesan: `${memberName} - Setoran Sukarela Rp ${nominal.toLocaleString('id-ID')} (${noTransaksi}).`,
    tipe: isAutoVerify ? 'success' : 'warning',
    kategori: isAutoVerify ? 'SIMPANAN' : 'VERIFIKASI',
    target_nav: 'simpanan',
    referensi_id: noTransaksi,
    roles: isAutoVerify ? undefined : ['Pengurus'],
    id_anggota: isAutoVerify ? targetId : undefined,
  });

  const bal = getMemberBalances({ id_anggota: targetId })[0];
  res.status(201).json({
    message: isAutoVerify
      ? `Setoran Simpanan Sukarela ${noTransaksi} terverifikasi dan masuk ke kas. Kuitansi [O-3] diterbitkan.`
      : `Pengajuan setoran sukarela ${noTransaksi} terkirim dan menunggu verifikasi Pengurus.`,
    no_transaksi: noTransaksi,
    status_verifikasi: statusVerif,
    terbilang: terbilang(nominal),
    saldo_setelah: bal?.saldo_simpanan ?? 0,
  });
});

// [I-6 -> O-6] Formulir Penarikan Simpanan
router.post('/penarikan', requireAuth, requireRole('Pengurus', 'Anggota'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const body = req.body as {
    id_anggota?: string | number;
    jenis_simpanan?: 'Pokok' | 'Wajib' | 'Sukarela';
    nominal?: string | number;
    cara_terima?: 'Tunai' | 'Transfer';
    bank_tujuan?: string;
    no_rekening_tujuan?: string;
    keperluan?: string;
    tgl_transaksi?: string;
    idempotency_key?: string;
  };

  const targetId = user.role === 'Anggota' ? user.id_anggota || 0 : Number(body.id_anggota || 0);
  const jenis = body.jenis_simpanan || 'Sukarela';
  const nominal = round2(Number(body.nominal || 0));
  const caraTerima = body.cara_terima || 'Tunai';
  const bankTujuan = (body.bank_tujuan || '').trim() || null;
  const noRek = (body.no_rekening_tujuan || '').trim() || null;
  const tglTx = (body.tgl_transaksi || getTodayIso()).trim();
  const idemKey = (body.idempotency_key || '').trim() || null;

  if (!targetId) {
    res.status(400).json({ error: 'Anggota wajib dipilih.' });
    return;
  }
  if (!['Pokok', 'Wajib', 'Sukarela'].includes(jenis)) {
    res.status(400).json({ error: 'Jenis simpanan wajib Pokok, Wajib, atau Sukarela.' });
    return;
  }
  if (!Number.isFinite(nominal) || nominal <= 0) {
    res.status(400).json({ error: 'Nominal penarikan harus lebih besar dari Rp 0.' });
    return;
  }
  if (!['Tunai', 'Transfer'].includes(caraTerima)) {
    res.status(400).json({ error: 'Cara terima wajib Tunai atau Transfer.' });
    return;
  }
  if (caraTerima === 'Transfer' && (!bankTujuan || !noRek)) {
    res.status(400).json({ error: 'Bank tujuan dan nomor rekening tujuan wajib diisi untuk Transfer.' });
    return;
  }

  if (!isValidIsoDate(tglTx)) {
    res.status(400).json({ error: 'Format tanggal penarikan wajib YYYY-MM-DD.' });
    return;
  }

  const keperluan = (body.keperluan || '').trim() || null;
  const year = String(new Date().getFullYear());
  let noTransaksi = '';
  let memberName = '';
  let alreadyExisted = false;

  runInTransaction(() => {
    assertPeriodOpen(tglTx);
    if (idemKey) {
      const dup = db
        .prepare(`SELECT no_transaksi, status_verifikasi FROM transaksi_simpanan WHERE idempotency_key = ?`)
        .get(idemKey) as { no_transaksi: string; status_verifikasi: string } | undefined;
      if (dup) {
        alreadyExisted = true;
        noTransaksi = dup.no_transaksi;
        return;
      }
    }

    const member = db.prepare(`SELECT * FROM anggota WHERE id_anggota = ?`).get(targetId) as
      | { id_anggota: number; no_anggota: string; nama_lengkap: string; status_anggota: string }
      | undefined;
    if (!member || member.status_anggota !== 'Aktif') {
      throw Object.assign(new Error('Penarikan hanya dapat dilakukan oleh anggota berstatus Aktif.'), { status: 400 });
    }
    memberName = member.nama_lengkap;

    const saldoJenis = getMemberSavingsByType(targetId, jenis);
    const pendingSameType = Number(
      (
        db
          .prepare(`SELECT COALESCE(SUM(nominal), 0) AS s FROM transaksi_simpanan WHERE id_anggota = ? AND jenis_simpanan = ? AND jenis_transaksi = 'Penarikan' AND status_verifikasi = 'Menunggu'`)
          .get(targetId, jenis) as { s: number }
      ).s || 0
    );
    const availJenis = round2(Math.max(0, saldoJenis - pendingSameType));
    if (nominal > availJenis) {
      throw Object.assign(
        new Error(
          `Nominal penarikan (Rp ${nominal.toLocaleString('id-ID')}) melebihi saldo Simpanan ${jenis} tersedia (Rp ${availJenis.toLocaleString('id-ID')}${pendingSameType > 0 ? `; sedang menunggu verifikasi Rp ${pendingSameType.toLocaleString('id-ID')}` : ''}).`
        ),
        { status: 400 }
      );
    }

    // [H-3] Jaga jaminan minimum simpanan terhadap eksposur pinjaman aktif / disetujui / pending
    const bal = getMemberBalances({ id_anggota: targetId })[0];
    const policy = getPolicy();
    const pendingAllTypes = Number(
      (
        db
          .prepare(`SELECT COALESCE(SUM(nominal), 0) AS s FROM transaksi_simpanan WHERE id_anggota = ? AND jenis_transaksi = 'Penarikan' AND status_verifikasi = 'Menunggu'`)
          .get(targetId) as { s: number }
      ).s || 0
    );
    const exposure = round2(Math.max(0, bal.plafon_maksimal - bal.sisa_plafon_tersedia));
    const minRequiredSavings = exposure > 0 ? round2((exposure * 100) / policy.plafon_persen) : 0;
    const freeSavings = round2(Math.max(0, bal.saldo_simpanan - pendingAllTypes - minRequiredSavings));
    if (exposure > 0 && nominal > freeSavings) {
      throw Object.assign(
        new Error(
          `Penarikan ditolak karena sebagian simpanan menjadi jaminan eksposur pinjaman (Rp ${exposure.toLocaleString('id-ID')}, minimum simpanan terjaga Rp ${minRequiredSavings.toLocaleString('id-ID')}). Maksimal penarikan bebas: Rp ${freeSavings.toLocaleString('id-ID')}.`
        ),
        { status: 400 }
      );
    }

    noTransaksi = nextDocNumber('transaksi_simpanan', 'no_transaksi', `TRK-${year}-`, 4);
    db.prepare(`
      INSERT INTO transaksi_simpanan (
        no_transaksi, id_anggota, id_detail_potongan, tgl_transaksi, jenis_simpanan,
        jenis_transaksi, nominal, cara_bayar, bank_asal, no_referensi, tgl_transfer,
        status_verifikasi, id_transaksi_kas, idempotency_key
      ) VALUES (?, ?, NULL, ?, ?, 'Penarikan', ?, ?, ?, ?, NULL, 'Menunggu', NULL, ?)
    `).run(noTransaksi, targetId, tglTx, jenis, nominal, caraTerima, bankTujuan, noRek, idemKey);
  });

  if (alreadyExisted) {
    res.status(200).json({ message: `Penarikan ${noTransaksi} sudah tercatat (idempoten).`, no_transaksi: noTransaksi });
    return;
  }
  saveWithdrawalMeta(noTransaksi, keperluan);

  broadcastRefresh({
    judul: 'Verifikasi Penarikan Simpanan [I-6]',
    pesan: `${memberName} mengajukan penarikan Simpanan ${jenis} Rp ${nominal.toLocaleString('id-ID')} (${noTransaksi}).`,
    tipe: 'warning',
    kategori: 'VERIFIKASI',
    target_nav: 'simpanan',
    referensi_id: noTransaksi,
    roles: ['Pengurus'],
  });

  res.status(201).json({
    message: `Pengajuan penarikan ${noTransaksi} (Simpanan ${jenis}: Rp ${nominal.toLocaleString('id-ID')}) dikirim dan menunggu verifikasi Pengurus.`,
    no_transaksi: noTransaksi,
    status_verifikasi: 'Menunggu',
  });
});

// Verify or Reject transaksi_simpanan (I-3 Setoran / I-6 Penarikan) — Pengurus only
router.post('/:id/verifikasi', requireAuth, requireRole('Pengurus'), (req: AuthedRequest, res) => {
  const idTx = Number(req.params.id);
  const { aksi } = req.body as { aksi?: 'Terverifikasi' | 'Ditolak' };
  if (!aksi || !['Terverifikasi', 'Ditolak'].includes(aksi)) {
    res.status(400).json({ error: 'Aksi wajib Terverifikasi atau Ditolak.' });
    return;
  }

  const today = getTodayIso();
  let txMeta: {
    no_transaksi: string;
    id_anggota: number;
    jenis_simpanan: 'Pokok' | 'Wajib' | 'Sukarela';
    jenis_transaksi: 'Setoran' | 'Penarikan';
    nominal: number;
  } = {
    no_transaksi: '',
    id_anggota: 0,
    jenis_simpanan: 'Sukarela',
    jenis_transaksi: 'Setoran',
    nominal: 0,
  };

  runInTransaction(() => {
    const tx = db
      .prepare(`
        SELECT ts.*, a.no_anggota, a.nama_lengkap, a.status_anggota
        FROM transaksi_simpanan ts
        JOIN anggota a ON a.id_anggota = ts.id_anggota
        WHERE ts.id_transaksi = ?
      `)
      .get(idTx) as
      | {
          id_transaksi: number;
          no_transaksi: string;
          id_anggota: number;
          no_anggota: string;
          nama_lengkap: string;
          status_anggota: string;
          jenis_simpanan: 'Pokok' | 'Wajib' | 'Sukarela';
          jenis_transaksi: 'Setoran' | 'Penarikan';
          nominal: number;
          cara_bayar: string;
          status_verifikasi: string;
          tgl_transaksi: string;
        }
      | undefined;

    if (!tx) throw Object.assign(new Error('Transaksi simpanan tidak ditemukan.'), { status: 404 });
    if (tx.status_verifikasi !== 'Menunggu') {
      throw Object.assign(
        new Error(`Transaksi ${tx.no_transaksi} sudah berstatus '${tx.status_verifikasi}' dan tidak boleh diproses ulang.`),
        { status: 400 }
      );
    }
    assertPeriodOpen(tx.tgl_transaksi);

    txMeta = {
      no_transaksi: tx.no_transaksi,
      id_anggota: tx.id_anggota,
      jenis_simpanan: tx.jenis_simpanan,
      jenis_transaksi: tx.jenis_transaksi,
      nominal: Number(tx.nominal),
    };

    if (aksi === 'Ditolak') {
      const upd = db
        .prepare(`
          UPDATE transaksi_simpanan
          SET status_verifikasi = 'Ditolak', petugas_verifikasi = ?, tgl_verifikasi = ?
          WHERE id_transaksi = ? AND status_verifikasi = 'Menunggu'
        `)
        .run(req.user!.nama, today, idTx);
      if (Number(upd.changes) !== 1) {
        throw Object.assign(new Error(`Transaksi ${tx.no_transaksi} sudah diproses oleh permintaan lain.`), { status: 409 });
      }
      return;
    }

    if (tx.jenis_transaksi === 'Penarikan') {
      if (tx.status_anggota !== 'Aktif') {
        throw Object.assign(new Error('Penarikan hanya dapat diverifikasi untuk anggota berstatus Aktif.'), { status: 400 });
      }
      const saldoJenis = getMemberSavingsByType(tx.id_anggota, tx.jenis_simpanan);
      if (Number(tx.nominal) > saldoJenis) {
        throw Object.assign(
          new Error(`Saldo Simpanan ${tx.jenis_simpanan} tidak mencukupi (Tersedia: Rp ${saldoJenis.toLocaleString('id-ID')}).`),
          { status: 400 }
        );
      }
      const bal = getMemberBalances({ id_anggota: tx.id_anggota })[0];
      const policy = getPolicy();
      const exposure = round2(Math.max(0, bal.plafon_maksimal - bal.sisa_plafon_tersedia));
      const minRequiredSavings = exposure > 0 ? round2((exposure * 100) / policy.plafon_persen) : 0;
      const freeSavings = round2(Math.max(0, bal.saldo_simpanan - minRequiredSavings));
      if (exposure > 0 && Number(tx.nominal) > freeSavings) {
        throw Object.assign(
          new Error(
            `Penarikan tidak dapat diverifikasi karena simpanan menjadi jaminan eksposur pinjaman (maksimal bebas: Rp ${freeSavings.toLocaleString('id-ID')}).`
          ),
          { status: 400 }
        );
      }
      const kasNow = getCurrentCashBalance();
      if (Number(tx.nominal) > kasNow) {
        throw Object.assign(
          new Error(`Saldo Kas Koperasi tidak mencukupi untuk penarikan (Kas: Rp ${kasNow.toLocaleString('id-ID')}).`),
          { status: 400 }
        );
      }
    }

    const kasType = tx.jenis_transaksi === 'Setoran' ? 'Penerimaan' : 'Pengeluaran';
    const idKas = createCashTransaction({
      tgl_transaksi: tx.tgl_transaksi,
      jenis_transaksi: kasType,
      kategori: tx.jenis_transaksi === 'Setoran' ? `Simpanan ${tx.jenis_simpanan}` : `Penarikan Simpanan ${tx.jenis_simpanan}`,
      nominal: Number(tx.nominal),
      keterangan: `${tx.jenis_transaksi} Simpanan ${tx.jenis_simpanan} ${tx.no_transaksi} — ${tx.nama_lengkap} (${tx.no_anggota})`,
      bukti_transaksi: getSimpananFile(tx.no_transaksi),
      status_verifikasi: 'Terverifikasi',
      idempotency_key: `KAS-TS-${tx.no_transaksi}`,
      petugas: req.user!.nama,
    });

    const upd = db
      .prepare(`
        UPDATE transaksi_simpanan
        SET status_verifikasi = 'Terverifikasi', id_transaksi_kas = ?, petugas_verifikasi = ?, tgl_verifikasi = ?
        WHERE id_transaksi = ? AND status_verifikasi = 'Menunggu'
      `)
      .run(idKas, req.user!.nama, today, idTx);
    if (Number(upd.changes) !== 1) {
      throw Object.assign(new Error(`Transaksi ${tx.no_transaksi} sudah diproses oleh permintaan lain.`), { status: 409 });
    }
  });

  broadcastRefresh({
    judul:
      aksi === 'Terverifikasi'
        ? txMeta.jenis_transaksi === 'Penarikan'
          ? 'Penarikan Simpanan Disetujui [O-6]'
          : 'Setoran Simpanan Diterima [O-3]'
        : 'Transaksi Simpanan Ditolak',
    pesan: `${txMeta.no_transaksi} (${txMeta.jenis_transaksi} ${txMeta.jenis_simpanan} Rp ${txMeta.nominal.toLocaleString('id-ID')}) berstatus ${aksi}.`,
    tipe: aksi === 'Terverifikasi' ? 'success' : 'danger',
    kategori: 'SIMPANAN',
    target_nav: 'simpanan',
    referensi_id: txMeta.no_transaksi,
    id_anggota: txMeta.id_anggota,
  });

  res.json({
    message:
      aksi === 'Terverifikasi'
        ? `Transaksi ${txMeta.no_transaksi} diverifikasi dan tercatat ke buku kas. Dokumen [${txMeta.jenis_transaksi === 'Penarikan' ? 'O-6' : 'O-3'}] diterbitkan.`
        : `Transaksi ${txMeta.no_transaksi} telah ditolak.`,
  });
});

export default router;
