import { Router } from 'express';
import { db, runInTransaction } from '../db/database.js';
import { requireAuth, requireRole, resolveOperatorPetugasId, type AuthedRequest } from '../middleware/auth.js';
import { upload, cleanupUploadedFiles, verifyUploadedMagicBytes } from '../middleware/upload.js';
import { getLoanRemaining, parsePeriodStrict, terbilang, type ParsedPeriod } from '../services/balanceService.js';
import { recordLog } from '../services/logService.js';
import { notifyMember, notifyRole } from '../services/notificationService.js';

const router = Router();

function nextKuitansiNumber(): string {
  const year = String(new Date().getFullYear());
  const row = db
    .prepare(`SELECT MAX(CAST(substr(no_kuitansi, -4) AS INTEGER)) AS max_seq FROM cicilan WHERE no_kuitansi LIKE ?`)
    .get(`KWT-${year}-%`) as { max_seq: number | null } | undefined;
  const seq = Number(row?.max_seq || 0) + 1;
  return `KWT-${year}-${String(seq).padStart(4, '0')}`;
}

// List installments (filterable by no_pinjaman, status_cicilan, status_potong_gaji; Pimpinan/Petugas/Anggota)
router.get('/', requireAuth, requireRole('Petugas', 'Pimpinan', 'Anggota'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { no_pinjaman, status_cicilan } = req.query as { no_pinjaman?: string; status_cicilan?: string };

  let query = `
    SELECT c.*, pj.no_anggota, pj.jumlah_pinjaman, pj.jumlah_cicilan_kali, pj.nilai_cicilan,
           pj.bunga_persen, pj.status_pinjaman,
           pg.nama AS nama_anggota, pg.nip, pg.gaji_bersih, pg.potongan_berjalan
    FROM cicilan c
    JOIN pinjaman pj ON pj.no_pinjaman = c.no_pinjaman
    JOIN anggota a ON a.no_anggota = pj.no_anggota
    JOIN pegawai pg ON pg.nip = a.nip
    WHERE 1=1
  `;
  const params: string[] = [];

  if (user.role === 'Anggota') {
    query += ' AND pj.no_anggota = ?';
    params.push(user.no_anggota || '__NONE__');
  }
  if (no_pinjaman && no_pinjaman !== 'ALL') {
    query += ' AND c.no_pinjaman = ?';
    params.push(no_pinjaman);
  }
  if (status_cicilan && status_cicilan !== 'ALL') {
    query += ' AND c.status_cicilan = ?';
    params.push(status_cicilan);
  }

  query += ' ORDER BY c.no_pinjaman DESC, c.cicilan_ke ASC';
  const rows = db.prepare(query).all(...params);
  res.json({ cicilan: rows });
});

// Pull & confirm payroll deduction [I5] -> [O6] / [O7] (Petugas only)
router.post('/tarik-penggajian', requireAuth, requireRole('Petugas'), (req: AuthedRequest, res) => {
  const { no_pinjaman, cicilan_ke, tgl_bayar, periode_gaji, allow_early } = req.body as {
    no_pinjaman?: string;
    cicilan_ke?: number;
    tgl_bayar?: string;
    periode_gaji?: string;
    allow_early?: boolean;
  };

  if (!no_pinjaman) {
    res.status(400).json({ error: 'Nomor Pinjaman wajib dipilih untuk konfirmasi potong gaji [I5].' });
    return;
  }

  const loan = db
    .prepare(`
      SELECT pj.*, a.nip, pg.nama AS nama_anggota, pg.status_pegawai, pg.gaji_bersih, pg.potongan_berjalan
      FROM pinjaman pj
      JOIN anggota a ON a.no_anggota = pj.no_anggota
      JOIN pegawai pg ON pg.nip = a.nip
      WHERE pj.no_pinjaman = ?
    `)
    .get(no_pinjaman) as
    | {
        no_pinjaman: string;
        no_anggota: string;
        nip: string;
        nama_anggota: string;
        status_pegawai: string;
        jumlah_pinjaman: number;
        jumlah_cicilan_kali: number;
        nilai_cicilan: number;
        bunga_persen: number;
        status_pinjaman: string;
        gaji_bersih: number;
        potongan_berjalan: number;
      }
    | undefined;

  if (!loan) {
    res.status(404).json({ error: 'Data pinjaman tidak ditemukan.' });
    return;
  }
  if (loan.status_pinjaman !== 'Aktif/Dicairkan') {
    res.status(400).json({ error: `Pinjaman ${no_pinjaman} berstatus '${loan.status_pinjaman}', bukan Aktif/Dicairkan.` });
    return;
  }
  if (loan.status_pegawai !== 'Aktif') {
    res.status(400).json({
      error: `Potong gaji bulanan tidak dapat diproses: status pegawai ${loan.nama_anggota} di SI Personalia adalah Non-Aktif (resign/berhenti). Selesaikan sisa pinjaman melalui pelunasan manual / pemotongan saldo simpanan & pesangon/gaji terakhir melalui HRD [I6].`,
    });
    return;
  }

  const targetRow = cicilan_ke
    ? (db
        .prepare(`SELECT * FROM cicilan WHERE no_pinjaman = ? AND cicilan_ke = ?`)
        .get(no_pinjaman, Number(cicilan_ke)) as
        | { cicilan_ke: number; status_cicilan: string; status_verifikasi: string; tgl_jatuh_tempo: string }
        | undefined)
    : (db
        .prepare(`SELECT * FROM cicilan WHERE no_pinjaman = ? AND status_cicilan = 'Belum Bayar' ORDER BY cicilan_ke ASC LIMIT 1`)
        .get(no_pinjaman) as
        | { cicilan_ke: number; status_cicilan: string; status_verifikasi: string; tgl_jatuh_tempo: string }
        | undefined);

  if (!targetRow) {
    res.status(400).json({ error: 'Tidak ada tagihan cicilan yang belum dibayar pada pinjaman ini.' });
    return;
  }
  if (targetRow.status_cicilan === 'Lunas') {
    res.status(400).json({ error: `Cicilan ke-${targetRow.cicilan_ke} sudah berstatus Lunas.` });
    return;
  }
  if (targetRow.status_verifikasi === 'Menunggu Verifikasi') {
    res.status(400).json({
      error: `Cicilan ke-${targetRow.cicilan_ke} memiliki pengajuan pembayaran manual yang sedang Menunggu Verifikasi. Harap setujui atau tolak bukti manual tersebut terlebih dahulu agar tidak terjadi pemotongan ganda.`,
    });
    return;
  }

  const nowDate = new Date();
  const currentYm = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`;
  if (targetRow.tgl_jatuh_tempo.slice(0, 7) > currentYm && !allow_early) {
    res.status(400).json({
      error: `Cicilan ke-${targetRow.cicilan_ke} baru jatuh tempo pada ${targetRow.tgl_jatuh_tempo}. Centang konfirmasi potong gaji lebih awal apabila ingin memproses sebelum bulan jatuh tempo.`,
      requires_early_confirm: true,
    });
    return;
  }

  const firstUnpaid = db
    .prepare(`SELECT MIN(cicilan_ke) AS first_ke FROM cicilan WHERE no_pinjaman = ? AND status_cicilan = 'Belum Bayar'`)
    .get(no_pinjaman) as { first_ke: number | null } | undefined;

  if (firstUnpaid?.first_ke && targetRow.cicilan_ke > firstUnpaid.first_ke) {
    res.status(400).json({ error: `Harap selesaikan cicilan ke-${firstUnpaid.first_ke} terlebih dahulu secara berurutan.` });
    return;
  }

  const payDate = (tgl_bayar || new Date().toISOString().slice(0, 10)).trim();
  let periodeStr = `${targetRow.tgl_jatuh_tempo.slice(5, 7)}/${targetRow.tgl_jatuh_tempo.slice(0, 4)}`;
  let periodeCompact = `${targetRow.tgl_jatuh_tempo.slice(5, 7)}${targetRow.tgl_jatuh_tempo.slice(0, 4)}`;
  if (periode_gaji && periode_gaji.trim()) {
    const parsedPeriode = parsePeriodStrict(periode_gaji);
    if (!parsedPeriode) {
      res.status(400).json({ error: 'Format Periode Gaji tidak valid. Gunakan MM/YYYY (contoh: 12/2026).' });
      return;
    }
    periodeStr = parsedPeriode.slash;
    periodeCompact = parsedPeriode.compact;
  }
  const batchRef = `DPC-${periodeCompact}`;
  const idPetugas = resolveOperatorPetugasId(req.user!);

  const alreadyDeductedInPeriod = db
    .prepare(`
      SELECT COALESCE(SUM(c.jumlah_dibayar), 0) AS total_used
      FROM cicilan c
      JOIN pinjaman pj ON pj.no_pinjaman = c.no_pinjaman
      WHERE pj.no_anggota = ? AND c.status_potong_gaji = 'Terkonfirmasi' AND c.no_daftar_cicilan = ?
    `)
    .get(loan.no_anggota, batchRef) as { total_used: number };

  const gajiTersedia = Math.max(
    0,
    Number(loan.gaji_bersih) - Number(loan.potongan_berjalan) - Number(alreadyDeductedInPeriod?.total_used || 0)
  );
  const remBefore = getLoanRemaining(no_pinjaman)!;
  const tagihan = Number(loan.nilai_cicilan);
  const jasa = Math.round((loan.jumlah_pinjaman * loan.bunga_persen) / 100);
  const pokok =
    remBefore.sisa_jumlah_cicilan <= 1
      ? remBefore.sisa_pokok_pinjaman
      : Math.min(remBefore.sisa_pokok_pinjaman, Math.max(0, tagihan - jasa));
  const totalBayar = pokok + jasa;
  const cukup = gajiTersedia >= totalBayar;

  if (!cukup) {
    runInTransaction(() => {
      db.prepare(`
        UPDATE cicilan
        SET status_potong_gaji = 'Belum Terlaksana', no_daftar_cicilan = ?, id_petugas = ?
        WHERE no_pinjaman = ? AND cicilan_ke = ?
      `).run(batchRef, idPetugas, no_pinjaman, targetRow.cicilan_ke);

      recordLog({
        id_user: req.user!.id_user,
        aktivitas: 'Potong Gaji Cicilan Tertunda [I5 -> O6]',
        keterangan: `Cicilan ke-${targetRow.cicilan_ke} ${no_pinjaman} (${loan.nama_anggota}) BELUM TERLAKSANA karena sisa gaji bersih (Rp ${gajiTersedia.toLocaleString('id-ID')}) < tagihan (Rp ${totalBayar.toLocaleString('id-ID')}). Segera selesaikan melalui jalur manual [I6].`,
        kategori: 'SI_PENGGAJIAN',
        referensi_id: no_pinjaman,
        nominal_perubahan: 0,
      });
    });

    notifyMember(loan.no_anggota, {
      judul: 'Potong Gaji Cicilan Tertunda',
      pesan: `Cicilan ke-${targetRow.cicilan_ke} pinjaman ${no_pinjaman} (Rp ${totalBayar.toLocaleString('id-ID')}) belum terlaksana karena sisa gaji bersih tidak mencukupi. Silakan lakukan pembayaran manual [I6].`,
      tipe: 'warning',
      kategori: 'CICILAN',
      target_nav: 'cicilan',
      referensi_id: no_pinjaman,
    });

    res.json({
      status_realisasi: 'Belum Terlaksana',
      message: `Konfirmasi SI Penggajian: Gaji tidak mencukupi (tersedia Rp ${gajiTersedia.toLocaleString('id-ID')} < tagihan Rp ${totalBayar.toLocaleString('id-ID')}). Pemberitahuan [O6] diterbitkan.`,
      o6: {
        no_dok_potong: `PGC-${no_pinjaman}-${targetRow.cicilan_ke}`,
        tanggal_terbit: payDate,
        periode_gaji: periodeStr,
        no_referensi_i5: batchRef,
        no_anggota: loan.no_anggota,
        nip_pegawai: loan.nip,
        nama_anggota: loan.nama_anggota,
        no_pinjaman: no_pinjaman,
        cicilan_ke: targetRow.cicilan_ke,
        status_realisasi: 'Belum Terlaksana',
        nominal_tagihan: totalBayar,
        nominal_terpotong: 0,
      },
    });
    return;
  }

  // Sufficient salary -> confirmed deduction (penyesuaian pembulatan pada angsuran terakhir)
  let noKuitansi = '';

  runInTransaction(() => {
    noKuitansi = nextKuitansiNumber();
    db.prepare(`
      UPDATE cicilan
      SET tgl_bayar = ?, jumlah_dibayar = ?, status_cicilan = 'Lunas', cara_bayar = 'Potong Gaji',
          no_kuitansi = ?, no_daftar_cicilan = ?, pokok_dibayar = ?, jasa_dibayar = ?,
          status_potong_gaji = 'Terkonfirmasi', status_verifikasi = 'Terverifikasi', id_petugas = ?
      WHERE no_pinjaman = ? AND cicilan_ke = ?
    `).run(payDate, totalBayar, noKuitansi, batchRef, pokok, jasa, idPetugas, no_pinjaman, targetRow.cicilan_ke);

    const remCheck = getLoanRemaining(no_pinjaman)!;
    if (remCheck.sisa_pokok_pinjaman <= 0) {
      db.prepare(`
        UPDATE cicilan
        SET status_cicilan = 'Lunas', tgl_bayar = COALESCE(tgl_bayar, ?), cara_bayar = COALESCE(cara_bayar, 'Pelunasan Dipercepat'),
            status_potong_gaji = CASE WHEN status_potong_gaji = 'Menunggu' THEN 'Manual' ELSE status_potong_gaji END,
            status_verifikasi = 'Terverifikasi'
        WHERE no_pinjaman = ? AND status_cicilan = 'Belum Bayar'
      `).run(payDate, no_pinjaman);
    }
    const remAfter = getLoanRemaining(no_pinjaman)!;
    if (remAfter.sisa_jumlah_cicilan === 0 && remAfter.sisa_pokok_pinjaman <= 0) {
      db.prepare(`UPDATE pinjaman SET status_pinjaman = 'Lunas' WHERE no_pinjaman = ?`).run(no_pinjaman);
    }

    recordLog({
      id_user: req.user!.id_user,
      aktivitas: 'Konfirmasi Potong Gaji Cicilan [I5 -> O7]',
      keterangan: `Potong gaji cicilan ke-${targetRow.cicilan_ke} ${no_pinjaman} (${loan.nama_anggota}) TERKONFIRMASI sebesar Rp ${totalBayar.toLocaleString('id-ID')}. Sisa cicilan: ${remAfter.sisa_jumlah_cicilan} kali.`,
      kategori: 'SI_PENGGAJIAN',
      referensi_id: no_pinjaman,
      nominal_perubahan: totalBayar,
    });
  });

  const remFinal = getLoanRemaining(no_pinjaman)!;
  const nextLoanRow = db.prepare(`SELECT status_pinjaman FROM pinjaman WHERE no_pinjaman = ?`).get(no_pinjaman) as {
    status_pinjaman: string;
  };

  notifyMember(loan.no_anggota, {
    judul: 'Gaji Terpotong untuk Cicilan',
    pesan: `Gaji Anda terpotong Rp ${totalBayar.toLocaleString('id-ID')} untuk cicilan ke-${targetRow.cicilan_ke} pinjaman ${no_pinjaman}. Sisa cicilan: ${remFinal.sisa_jumlah_cicilan} kali.`,
    tipe: 'success',
    kategori: 'CICILAN',
    target_nav: 'cicilan',
    referensi_id: no_pinjaman,
  });

  res.json({
    status_realisasi: 'Terkonfirmasi',
    message: `Potongan gaji cicilan ke-${targetRow.cicilan_ke} terkonfirmasi! Sisa cicilan: ${remFinal.sisa_jumlah_cicilan} kali.`,
    o6: {
      no_dok_potong: `PGC-${no_pinjaman}-${targetRow.cicilan_ke}`,
      tanggal_terbit: payDate,
      periode_gaji: periodeStr,
      no_referensi_i5: batchRef,
      no_anggota: loan.no_anggota,
      nip_pegawai: loan.nip,
      nama_anggota: loan.nama_anggota,
      no_pinjaman: no_pinjaman,
      cicilan_ke: targetRow.cicilan_ke,
      status_realisasi: 'Terkonfirmasi',
      nominal_tagihan: tagihan,
      nominal_terpotong: totalBayar,
    },
    o7: {
      no_kuitansi: noKuitansi,
      tanggal_bayar: payDate,
      no_anggota: loan.no_anggota,
      nama_anggota: loan.nama_anggota,
      no_pinjaman: no_pinjaman,
      plafon_pinjaman: loan.jumlah_pinjaman,
      angsuran_ke: targetRow.cicilan_ke,
      tenor_bulan: loan.jumlah_cicilan_kali,
      jalur_pembayaran: 'Potong Gaji [I5]',
      jumlah_dibayar: totalBayar,
      terbilang: terbilang(totalBayar),
      sisa_jumlah_cicilan: remFinal.sisa_jumlah_cicilan,
      sisa_pokok_pinjaman: remFinal.sisa_pokok_pinjaman,
      status_pinjaman: nextLoanRow.status_pinjaman === 'Lunas' ? 'LUNAS' : 'BELUM LUNAS',
    },
  });
});

// Batch monthly payroll deduction preview & confirm [I5] (Petugas only)
function buildCicilanBatch(parsed: ParsedPeriod) {
  const periode = parsed.slash;
  const ym = parsed.ym;
  const batchRef = `DPC-${parsed.compact}`;

  const activeLoans = db
    .prepare(`
      SELECT pj.*, a.nip, pg.nama AS nama_anggota, pg.gaji_bersih, pg.potongan_berjalan
      FROM pinjaman pj
      JOIN anggota a ON a.no_anggota = pj.no_anggota
      JOIN pegawai pg ON pg.nip = a.nip
      WHERE pj.status_pinjaman = 'Aktif/Dicairkan' AND pg.status_pegawai = 'Aktif'
      ORDER BY pj.no_pinjaman ASC
    `)
    .all() as Array<{
    no_pinjaman: string;
    no_anggota: string;
    nip: string;
    nama_anggota: string;
    jumlah_pinjaman: number;
    jumlah_cicilan_kali: number;
    nilai_cicilan: number;
    bunga_persen: number;
    gaji_bersih: number;
    potongan_berjalan: number;
  }>;

  const usedSalaryByMember = new Map<string, number>();
  const existingDeducted = db
    .prepare(`
      SELECT pj.no_anggota, COALESCE(SUM(c.jumlah_dibayar), 0) AS used
      FROM cicilan c
      JOIN pinjaman pj ON pj.no_pinjaman = c.no_pinjaman
      WHERE c.status_potong_gaji = 'Terkonfirmasi' AND c.no_daftar_cicilan = ?
      GROUP BY pj.no_anggota
    `)
    .all(batchRef) as Array<{ no_anggota: string; used: number }>;
  for (const r of existingDeducted) {
    usedSalaryByMember.set(r.no_anggota, Number(r.used || 0));
  }

  const items: Array<{
    no_pinjaman: string;
    no_anggota: string;
    nama_anggota: string;
    cicilan_ke: number;
    tgl_jatuh_tempo: string;
    tagihan: number;
    gaji_tersedia: number;
    cukup: boolean;
  }> = [];

  for (const loan of activeLoans) {
    const firstUnpaid = db
      .prepare(`
        SELECT cicilan_ke, tgl_jatuh_tempo, status_verifikasi
        FROM cicilan
        WHERE no_pinjaman = ? AND status_cicilan = 'Belum Bayar'
        ORDER BY cicilan_ke ASC LIMIT 1
      `)
      .get(loan.no_pinjaman) as
      | { cicilan_ke: number; tgl_jatuh_tempo: string; status_verifikasi: string }
      | undefined;

    if (!firstUnpaid) continue;
    if (firstUnpaid.status_verifikasi === 'Menunggu Verifikasi') continue;
    if (firstUnpaid.tgl_jatuh_tempo.slice(0, 7) > ym) continue;

    const alreadyUsed = usedSalaryByMember.get(loan.no_anggota) || 0;
    const gajiTersedia = Math.max(0, Number(loan.gaji_bersih) - Number(loan.potongan_berjalan) - alreadyUsed);
    const remBefore = getLoanRemaining(loan.no_pinjaman)!;
    const jasa = Math.round((Number(loan.jumlah_pinjaman) * Number(loan.bunga_persen)) / 100);
    const pokok =
      remBefore.sisa_jumlah_cicilan <= 1
        ? remBefore.sisa_pokok_pinjaman
        : Math.min(remBefore.sisa_pokok_pinjaman, Math.max(0, Number(loan.nilai_cicilan) - jasa));
    const tagihan = pokok + jasa;
    const cukup = gajiTersedia >= tagihan;
    if (cukup) {
      usedSalaryByMember.set(loan.no_anggota, alreadyUsed + tagihan);
    }

    items.push({
      no_pinjaman: loan.no_pinjaman,
      no_anggota: loan.no_anggota,
      nama_anggota: loan.nama_anggota,
      cicilan_ke: firstUnpaid.cicilan_ke,
      tgl_jatuh_tempo: firstUnpaid.tgl_jatuh_tempo,
      tagihan,
      gaji_tersedia: gajiTersedia,
      cukup,
    });
  }

  return { periode, no_daftar_cicilan: batchRef, items };
}

router.get('/batch/preview', requireAuth, requireRole('Petugas'), (req: AuthedRequest, res) => {
  const periode = String(req.query.periode || '').trim();
  const parsed = /^\d{2}\/\d{4}$/.test(periode) ? parsePeriodStrict(periode) : null;
  if (!parsed) {
    res.status(400).json({ error: 'Format Periode wajib MM/YYYY yang valid (contoh: 12/2026).' });
    return;
  }
  res.json(buildCicilanBatch(parsed));
});

router.post('/batch/confirm', requireAuth, requireRole('Petugas'), (req: AuthedRequest, res) => {
  const { periode, tgl_bayar } = req.body as { periode?: string; tgl_bayar?: string };
  const rawPeriode = (periode || '').trim();
  const parsed = /^\d{2}\/\d{4}$/.test(rawPeriode) ? parsePeriodStrict(rawPeriode) : null;
  if (!parsed) {
    res.status(400).json({ error: 'Format Periode wajib MM/YYYY yang valid (contoh: 12/2026).' });
    return;
  }
  const cleanPeriode = parsed.slash;

  const payDate = (tgl_bayar || new Date().toISOString().slice(0, 10)).trim();
  const idPetugas = resolveOperatorPetugasId(req.user!);
  let confirmedCount = 0;
  let delayedCount = 0;
  let totalTerpotong = 0;
  let batchRefNo = `DPC-${parsed.compact}`;
  const batchNotifyItems: Array<{
    no_anggota: string;
    no_pinjaman: string;
    cicilan_ke: number;
    status: 'Terkonfirmasi' | 'Tertunda';
    nominal: number;
  }> = [];

  runInTransaction(() => {
    const batch = buildCicilanBatch(parsed);
    batchRefNo = batch.no_daftar_cicilan;
    if (batch.items.length === 0) {
      throw Object.assign(new Error(`Tidak ada tagihan cicilan jatuh tempo hingga periode ${cleanPeriode}.`), { status: 400 });
    }

    for (const item of batch.items) {
      if (!item.cukup) {
        db.prepare(`
          UPDATE cicilan
          SET status_potong_gaji = 'Belum Terlaksana', no_daftar_cicilan = ?, id_petugas = ?
          WHERE no_pinjaman = ? AND cicilan_ke = ?
        `).run(batch.no_daftar_cicilan, idPetugas, item.no_pinjaman, item.cicilan_ke);
        batchNotifyItems.push({
          no_anggota: item.no_anggota,
          no_pinjaman: item.no_pinjaman,
          cicilan_ke: item.cicilan_ke,
          status: 'Tertunda',
          nominal: item.tagihan,
        });
        delayedCount += 1;
        continue;
      }

      const loan = db
        .prepare(`SELECT jumlah_pinjaman, bunga_persen, nilai_cicilan FROM pinjaman WHERE no_pinjaman = ?`)
        .get(item.no_pinjaman) as { jumlah_pinjaman: number; bunga_persen: number; nilai_cicilan: number };
      const remBefore = getLoanRemaining(item.no_pinjaman)!;
      const jasa = Math.round((Number(loan.jumlah_pinjaman) * Number(loan.bunga_persen)) / 100);
      const pokok =
        remBefore.sisa_jumlah_cicilan <= 1
          ? remBefore.sisa_pokok_pinjaman
          : Math.min(remBefore.sisa_pokok_pinjaman, Math.max(0, Number(loan.nilai_cicilan) - jasa));
      const totalBayar = pokok + jasa;
      const noKuitansi = nextKuitansiNumber();

      db.prepare(`
        UPDATE cicilan
        SET tgl_bayar = ?, jumlah_dibayar = ?, status_cicilan = 'Lunas', cara_bayar = 'Potong Gaji',
            no_kuitansi = ?, no_daftar_cicilan = ?, pokok_dibayar = ?, jasa_dibayar = ?,
            status_potong_gaji = 'Terkonfirmasi', status_verifikasi = 'Terverifikasi', id_petugas = ?
        WHERE no_pinjaman = ? AND cicilan_ke = ?
      `).run(payDate, totalBayar, noKuitansi, batch.no_daftar_cicilan, pokok, jasa, idPetugas, item.no_pinjaman, item.cicilan_ke);

      const remCheck = getLoanRemaining(item.no_pinjaman)!;
      if (remCheck.sisa_pokok_pinjaman <= 0) {
        db.prepare(`
          UPDATE cicilan
          SET status_cicilan = 'Lunas', tgl_bayar = COALESCE(tgl_bayar, ?), cara_bayar = COALESCE(cara_bayar, 'Pelunasan Dipercepat'),
              status_potong_gaji = CASE WHEN status_potong_gaji = 'Menunggu' THEN 'Manual' ELSE status_potong_gaji END,
              status_verifikasi = 'Terverifikasi'
          WHERE no_pinjaman = ? AND status_cicilan = 'Belum Bayar'
        `).run(payDate, item.no_pinjaman);
      }
      const remAfter = getLoanRemaining(item.no_pinjaman)!;
      if (remAfter.sisa_jumlah_cicilan === 0 && remAfter.sisa_pokok_pinjaman <= 0) {
        db.prepare(`UPDATE pinjaman SET status_pinjaman = 'Lunas' WHERE no_pinjaman = ?`).run(item.no_pinjaman);
      }

      batchNotifyItems.push({
        no_anggota: item.no_anggota,
        no_pinjaman: item.no_pinjaman,
        cicilan_ke: item.cicilan_ke,
        status: 'Terkonfirmasi',
        nominal: totalBayar,
      });
      confirmedCount += 1;
      totalTerpotong += totalBayar;
    }

    recordLog({
      id_user: req.user!.id_user,
      aktivitas: 'Batch Potong Gaji Cicilan [I5 -> O6/O7]',
      keterangan: `Batch ${batch.no_daftar_cicilan} periode ${cleanPeriode}: ${confirmedCount} terkonfirmasi (Rp ${totalTerpotong.toLocaleString('id-ID')}), ${delayedCount} tertunda.`,
      kategori: 'SI_PENGGAJIAN',
      referensi_id: batch.no_daftar_cicilan,
      nominal_perubahan: totalTerpotong,
    });
  });

  for (const it of batchNotifyItems) {
    if (it.status === 'Terkonfirmasi') {
      notifyMember(it.no_anggota, {
        judul: 'Gaji Terpotong untuk Cicilan',
        pesan: `Gaji periode ${cleanPeriode} terpotong Rp ${it.nominal.toLocaleString('id-ID')} untuk cicilan ke-${it.cicilan_ke} pinjaman ${it.no_pinjaman}.`,
        tipe: 'success',
        kategori: 'CICILAN',
        target_nav: 'cicilan',
        referensi_id: it.no_pinjaman,
      });
    } else {
      notifyMember(it.no_anggota, {
        judul: 'Potong Gaji Cicilan Tertunda',
        pesan: `Potong gaji cicilan ke-${it.cicilan_ke} (${it.no_pinjaman}) periode ${cleanPeriode} tertunda karena sisa gaji tidak mencukupi. Silakan bayar manual [I6].`,
        tipe: 'warning',
        kategori: 'CICILAN',
        target_nav: 'cicilan',
        referensi_id: it.no_pinjaman,
      });
    }
  }
  notifyRole('Pimpinan', {
    judul: 'Batch Potong Gaji Cicilan Diproses',
    pesan: `Batch potong gaji cicilan periode ${cleanPeriode} (${confirmedCount} lunas, ${delayedCount} tertunda, total Rp ${totalTerpotong.toLocaleString('id-ID')}) selesai diproses Petugas.`,
    tipe: 'info',
    kategori: 'LAPORAN',
    target_nav: 'laporan',
    referensi_id: batchRefNo,
  });

  res.json({
    message: `Batch potong gaji periode ${cleanPeriode} selesai: ${confirmedCount} lunas, ${delayedCount} tertunda.`,
    confirmed_count: confirmedCount,
    delayed_count: delayedCount,
    total_terpotong: totalTerpotong,
  });
});

// Manual installment follow-up / early payoff [I6] -> [O7] (Petugas & Anggota)
router.post('/manual', requireAuth, requireRole('Petugas', 'Anggota'), upload.single('bukti_bayar'), verifyUploadedMagicBytes, (req: AuthedRequest, res) => {
  const user = req.user!;
  const body = req.body as {
    no_pinjaman?: string;
    angsuran_ke?: string | number;
    pokok_dibayar?: string | number;
    jasa_dibayar?: string | number;
    cara_bayar?: string;
    tgl_bayar?: string;
  };

  const fail = (status: number, error: string) => {
    cleanupUploadedFiles([req.file]);
    res.status(status).json({ error });
  };

  const noPinjaman = (body.no_pinjaman || '').trim();
  const angsuranKe = Number(body.angsuran_ke || 0);
  const pokok = Number(body.pokok_dibayar ?? 0);
  const jasa = Number(body.jasa_dibayar ?? 0);
  const totalBayar = pokok + jasa;
  const caraBayar = (body.cara_bayar || 'Tunai').trim();
  const payDate = (body.tgl_bayar || new Date().toISOString().slice(0, 10)).trim();
  const buktiFilename = req.file?.filename;

  if (!noPinjaman || !Number.isInteger(angsuranKe) || angsuranKe < 1) {
    fail(400, 'Nomor Pinjaman dan Angsuran Ke- wajib dipilih.');
    return;
  }
  if (!['Tunai', 'Transfer', 'Pelunasan Dipercepat'].includes(caraBayar)) {
    fail(400, 'Cara pembayaran wajib Tunai, Transfer, atau Pelunasan Dipercepat.');
    return;
  }
  if (!Number.isFinite(pokok) || pokok < 0 || !Number.isFinite(jasa) || jasa < 0) {
    fail(400, 'Nominal pokok dan jasa/bunga harus berupa angka non-negatif.');
    return;
  }
  if (!Number.isFinite(totalBayar) || totalBayar <= 0) {
    fail(400, 'Total pembayaran (pokok + jasa) harus lebih besar dari Rp 0.');
    return;
  }
  if (!buktiFilename) {
    fail(400, 'Unggah bukti pembayaran manual [I6] wajib dilakukan.');
    return;
  }

  const loan = db
    .prepare(`
      SELECT pj.*, pg.nama AS nama_anggota
      FROM pinjaman pj
      JOIN anggota a ON a.no_anggota = pj.no_anggota
      JOIN pegawai pg ON pg.nip = a.nip
      WHERE pj.no_pinjaman = ?
    `)
    .get(noPinjaman) as
    | {
        no_pinjaman: string;
        no_anggota: string;
        nama_anggota: string;
        jumlah_pinjaman: number;
        jumlah_cicilan_kali: number;
        status_pinjaman: string;
      }
    | undefined;

  if (!loan) {
    fail(404, 'Data pinjaman tidak ditemukan.');
    return;
  }
  if (user.role === 'Anggota' && user.no_anggota !== loan.no_anggota) {
    fail(403, 'Anda hanya dapat membayar cicilan pinjaman Anda sendiri.');
    return;
  }
  if (loan.status_pinjaman !== 'Aktif/Dicairkan') {
    fail(400, `Pinjaman ${noPinjaman} berstatus '${loan.status_pinjaman}'.`);
    return;
  }

  const cicilanRow = db
    .prepare(`SELECT status_cicilan, status_verifikasi FROM cicilan WHERE no_pinjaman = ? AND cicilan_ke = ?`)
    .get(noPinjaman, angsuranKe) as { status_cicilan: string; status_verifikasi: string } | undefined;

  if (!cicilanRow) {
    fail(404, `Jadwal cicilan ke-${angsuranKe} tidak ditemukan.`);
    return;
  }
  if (cicilanRow.status_cicilan === 'Lunas') {
    fail(400, `Cicilan ke-${angsuranKe} sudah Lunas.`);
    return;
  }
  if (cicilanRow.status_verifikasi === 'Menunggu Verifikasi') {
    fail(400, `Cicilan ke-${angsuranKe} sudah diajukan dan sedang menunggu verifikasi Petugas.`);
    return;
  }

  const firstUnpaid = db
    .prepare(`SELECT MIN(cicilan_ke) AS first_ke FROM cicilan WHERE no_pinjaman = ? AND status_cicilan = 'Belum Bayar'`)
    .get(noPinjaman) as { first_ke: number | null } | undefined;

  if (firstUnpaid?.first_ke && angsuranKe > firstUnpaid.first_ke) {
    fail(400, `Harap selesaikan cicilan ke-${firstUnpaid.first_ke} terlebih dahulu secara berurutan.`);
    return;
  }

  const remBefore = getLoanRemaining(noPinjaman)!;
  if (pokok > remBefore.sisa_pokok_pinjaman) {
    fail(
      400,
      `Pokok dibayar (Rp ${pokok.toLocaleString('id-ID')}) melebihi sisa pokok pinjaman (Rp ${remBefore.sisa_pokok_pinjaman.toLocaleString('id-ID')}).`
    );
    return;
  }
  if (caraBayar === 'Pelunasan Dipercepat' && pokok !== remBefore.sisa_pokok_pinjaman) {
    fail(
      400,
      `Pelunasan Dipercepat wajib melunasi seluruh sisa pokok pinjaman (Rp ${remBefore.sisa_pokok_pinjaman.toLocaleString('id-ID')}).`
    );
    return;
  }
  if (remBefore.sisa_jumlah_cicilan <= 1 && pokok !== remBefore.sisa_pokok_pinjaman) {
    fail(
      400,
      `Pada angsuran terakhir, nominal pokok dibayar wajib melunasi seluruh sisa pokok pinjaman (Rp ${remBefore.sisa_pokok_pinjaman.toLocaleString('id-ID')}).`
    );
    return;
  }

  const isMemberSelfService = user.role === 'Anggota';
  const idPetugas = resolveOperatorPetugasId(user);
  let noKuitansi = '';

  try {
    runInTransaction(() => {
      if (isMemberSelfService) {
        db.prepare(`
          UPDATE cicilan
          SET tgl_bayar = ?, jumlah_dibayar = ?, status_cicilan = 'Belum Bayar', cara_bayar = ?,
              pokok_dibayar = ?, jasa_dibayar = ?,
              status_verifikasi = 'Menunggu Verifikasi', bukti_bayar = ?, id_petugas = ?
          WHERE no_pinjaman = ? AND cicilan_ke = ?
        `).run(payDate, totalBayar, caraBayar, pokok, jasa, buktiFilename, idPetugas, noPinjaman, angsuranKe);

        recordLog({
          id_user: user.id_user,
          aktivitas: 'Pengajuan Pembayaran Cicilan Manual [I6]',
          keterangan: `${loan.nama_anggota} mengajukan pembayaran manual (${caraBayar}) cicilan ke-${angsuranKe} ${noPinjaman} sebesar Rp ${totalBayar.toLocaleString('id-ID')}. Menunggu verifikasi Petugas.`,
          kategori: 'SISTEM',
          referensi_id: noPinjaman,
          nominal_perubahan: 0,
        });
        return;
      }

      noKuitansi = nextKuitansiNumber();
      db.prepare(`
        UPDATE cicilan
        SET tgl_bayar = ?, jumlah_dibayar = ?, status_cicilan = 'Lunas', cara_bayar = ?,
            no_kuitansi = ?, pokok_dibayar = ?, jasa_dibayar = ?,
            status_potong_gaji = 'Manual', status_verifikasi = 'Terverifikasi', bukti_bayar = ?, id_petugas = ?
        WHERE no_pinjaman = ? AND cicilan_ke = ?
      `).run(payDate, totalBayar, caraBayar, noKuitansi, pokok, jasa, buktiFilename, idPetugas, noPinjaman, angsuranKe);

      const remCheck = getLoanRemaining(noPinjaman)!;
      if (caraBayar === 'Pelunasan Dipercepat' || remCheck.sisa_pokok_pinjaman <= 0 || remCheck.sisa_jumlah_cicilan === 0) {
        if (remCheck.sisa_pokok_pinjaman <= 0) {
          db.prepare(`
            UPDATE cicilan
            SET status_cicilan = 'Lunas', tgl_bayar = COALESCE(tgl_bayar, ?), cara_bayar = COALESCE(cara_bayar, 'Pelunasan Dipercepat'),
                status_potong_gaji = CASE WHEN status_potong_gaji = 'Menunggu' THEN 'Manual' ELSE status_potong_gaji END,
                status_verifikasi = 'Terverifikasi'
            WHERE no_pinjaman = ? AND status_cicilan = 'Belum Bayar'
          `).run(payDate, noPinjaman);
        }
        const remAfterClose = getLoanRemaining(noPinjaman)!;
        if (remAfterClose.sisa_jumlah_cicilan === 0 && remAfterClose.sisa_pokok_pinjaman <= 0) {
          db.prepare(`UPDATE pinjaman SET status_pinjaman = 'Lunas' WHERE no_pinjaman = ?`).run(noPinjaman);
        }
      }

      const remAfter = getLoanRemaining(noPinjaman)!;
      recordLog({
        id_user: user.id_user,
        aktivitas: 'Pembayaran Cicilan Manual [I6 -> O7]',
        keterangan: `Cicilan ke-${angsuranKe} ${noPinjaman} (${loan.nama_anggota}) dibayar manual (${caraBayar}) Rp ${totalBayar.toLocaleString('id-ID')}. Sisa cicilan: ${remAfter.sisa_jumlah_cicilan}, sisa pokok: Rp ${remAfter.sisa_pokok_pinjaman.toLocaleString('id-ID')}.`,
        kategori: 'RIWAYAT_SALDO',
        referensi_id: noPinjaman,
        nominal_perubahan: totalBayar,
      });
    });
  } catch (err) {
    cleanupUploadedFiles([req.file]);
    throw err;
  }

  if (isMemberSelfService) {
    notifyRole('Petugas', {
      judul: 'Verifikasi Pembayaran Cicilan Manual',
      pesan: `${loan.nama_anggota} (${loan.no_anggota}) mengunggah bukti bayar manual cicilan ke-${angsuranKe} (${noPinjaman}) sebesar Rp ${totalBayar.toLocaleString('id-ID')}. Menunggu verifikasi Petugas.`,
      tipe: 'warning',
      kategori: 'VERIFIKASI',
      target_nav: 'cicilan',
      referensi_id: noPinjaman,
    });

    res.status(201).json({
      message: `Bukti pembayaran manual cicilan ke-${angsuranKe} berhasil diunggah dan menunggu verifikasi Petugas Koperasi.`,
      status_verifikasi: 'Menunggu Verifikasi',
      o7: null,
    });
    return;
  }

  notifyMember(loan.no_anggota, {
    judul: 'Pembayaran Cicilan Anda Dicatat',
    pesan: `Pembayaran manual cicilan ke-${angsuranKe} (${noPinjaman}) sebesar Rp ${totalBayar.toLocaleString('id-ID')} via ${caraBayar} telah tercatat lunas.`,
    tipe: 'success',
    kategori: 'CICILAN',
    target_nav: 'cicilan',
    referensi_id: noPinjaman,
  });

  const remFinal = getLoanRemaining(noPinjaman)!;
  const nextLoanRow = db.prepare(`SELECT status_pinjaman FROM pinjaman WHERE no_pinjaman = ?`).get(noPinjaman) as {
    status_pinjaman: string;
  };

  res.status(201).json({
    message: `Pembayaran cicilan manual ke-${angsuranKe} berhasil diverifikasi. Kuitansi [O7] diterbitkan.`,
    status_verifikasi: 'Terverifikasi',
    o7: {
      no_kuitansi: noKuitansi,
      tanggal_bayar: payDate,
      no_anggota: loan.no_anggota,
      nama_anggota: loan.nama_anggota,
      no_pinjaman: noPinjaman,
      plafon_pinjaman: loan.jumlah_pinjaman,
      angsuran_ke: angsuranKe,
      tenor_bulan: loan.jumlah_cicilan_kali,
      jalur_pembayaran: `Manual [I6] (${caraBayar})`,
      jumlah_dibayar: totalBayar,
      terbilang: terbilang(totalBayar),
      sisa_jumlah_cicilan: remFinal.sisa_jumlah_cicilan,
      sisa_pokok_pinjaman: remFinal.sisa_pokok_pinjaman,
      status_pinjaman: nextLoanRow.status_pinjaman === 'Lunas' ? 'LUNAS' : 'BELUM LUNAS',
    },
  });
});

// Verify or reject member-submitted manual installment payment (Petugas only)
router.post('/:no_pinjaman/:cicilan_ke/verifikasi', requireAuth, requireRole('Petugas'), (req: AuthedRequest, res) => {
  const noPinjaman = String(req.params.no_pinjaman);
  const cicilanKe = Number(req.params.cicilan_ke);
  const { aksi, catatan } = req.body as { aksi?: 'Setujui' | 'Tolak'; catatan?: string };

  if (!aksi || !['Setujui', 'Tolak'].includes(aksi)) {
    res.status(400).json({ error: 'Aksi verifikasi wajib Setujui atau Tolak.' });
    return;
  }

  const row = db
    .prepare(`
      SELECT c.*, pj.no_anggota, pj.jumlah_pinjaman, pj.jumlah_cicilan_kali, pj.status_pinjaman, pg.nama AS nama_anggota
      FROM cicilan c
      JOIN pinjaman pj ON pj.no_pinjaman = c.no_pinjaman
      JOIN anggota a ON a.no_anggota = pj.no_anggota
      JOIN pegawai pg ON pg.nip = a.nip
      WHERE c.no_pinjaman = ? AND c.cicilan_ke = ?
    `)
    .get(noPinjaman, cicilanKe) as
    | {
        no_pinjaman: string;
        cicilan_ke: number;
        no_anggota: string;
        nama_anggota: string;
        jumlah_pinjaman: number;
        jumlah_cicilan_kali: number;
        tgl_bayar: string | null;
        jumlah_dibayar: number;
        pokok_dibayar: number;
        cara_bayar: string | null;
        bukti_bayar: string | null;
        status_verifikasi: string;
        status_cicilan: string;
      }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Data cicilan tidak ditemukan.' });
    return;
  }
  if (row.status_verifikasi !== 'Menunggu Verifikasi') {
    res.status(400).json({ error: `Cicilan ke-${cicilanKe} tidak dalam status Menunggu Verifikasi.` });
    return;
  }

  const idPetugas = resolveOperatorPetugasId(req.user!);

  if (aksi === 'Tolak') {
    runInTransaction(() => {
      db.prepare(`
        UPDATE cicilan
        SET tgl_bayar = NULL, jumlah_dibayar = 0, pokok_dibayar = 0, jasa_dibayar = 0,
            cara_bayar = NULL, bukti_bayar = NULL, status_cicilan = 'Belum Bayar',
            status_verifikasi = 'Ditolak', id_petugas = ?
        WHERE no_pinjaman = ? AND cicilan_ke = ?
      `).run(idPetugas, noPinjaman, cicilanKe);

      recordLog({
        id_user: req.user!.id_user,
        aktivitas: 'Penolakan Pembayaran Cicilan Manual [I6]',
        keterangan: `Petugas menolak bukti bayar manual cicilan ke-${cicilanKe} ${noPinjaman} (${row.nama_anggota})${row.bukti_bayar ? ` [arsip ditolak: ${row.bukti_bayar}]` : ''}${catatan ? ` (${catatan})` : ''}.`,
        kategori: 'SISTEM',
        referensi_id: noPinjaman,
      });
    });

    notifyMember(row.no_anggota, {
      judul: 'Pembayaran Cicilan Anda Ditolak',
      pesan: `Bukti pembayaran manual cicilan ke-${cicilanKe} (${noPinjaman}) ditolak oleh Petugas.${catatan ? ` Catatan: ${catatan}` : ''} Silakan unggah ulang bukti pembayaran yang valid.`,
      tipe: 'danger',
      kategori: 'CICILAN',
      target_nav: 'cicilan',
      referensi_id: noPinjaman,
    });

    res.json({ message: `Pembayaran manual cicilan ke-${cicilanKe} ditolak.` });
    return;
  }

  const remBefore = getLoanRemaining(noPinjaman)!;
  if (Number(row.pokok_dibayar) > remBefore.sisa_pokok_pinjaman) {
    res.status(400).json({
      error: `Pokok dibayar melebihi sisa pokok pinjaman saat ini (Rp ${remBefore.sisa_pokok_pinjaman.toLocaleString('id-ID')}). Tolak pengajuan dan minta input ulang.`,
    });
    return;
  }
  if (remBefore.sisa_jumlah_cicilan <= 1 && Number(row.pokok_dibayar) !== remBefore.sisa_pokok_pinjaman) {
    res.status(400).json({
      error: `Pada angsuran terakhir, pokok dibayar wajib melunasi seluruh sisa pokok pinjaman (Rp ${remBefore.sisa_pokok_pinjaman.toLocaleString('id-ID')}). Tolak pengajuan dan minta input ulang.`,
    });
    return;
  }

  let noKuitansi = '';
  const payDate = row.tgl_bayar || new Date().toISOString().slice(0, 10);

  runInTransaction(() => {
    noKuitansi = nextKuitansiNumber();
    db.prepare(`
      UPDATE cicilan
      SET status_cicilan = 'Lunas', status_potong_gaji = 'Manual', status_verifikasi = 'Terverifikasi', no_kuitansi = ?, id_petugas = ?
      WHERE no_pinjaman = ? AND cicilan_ke = ?
    `).run(noKuitansi, idPetugas, noPinjaman, cicilanKe);

    const remCheck = getLoanRemaining(noPinjaman)!;
    if (row.cara_bayar === 'Pelunasan Dipercepat' || remCheck.sisa_pokok_pinjaman <= 0 || remCheck.sisa_jumlah_cicilan === 0) {
      if (remCheck.sisa_pokok_pinjaman <= 0) {
        db.prepare(`
          UPDATE cicilan
          SET status_cicilan = 'Lunas', tgl_bayar = COALESCE(tgl_bayar, ?), cara_bayar = COALESCE(cara_bayar, 'Pelunasan Dipercepat'),
              status_potong_gaji = CASE WHEN status_potong_gaji = 'Menunggu' THEN 'Manual' ELSE status_potong_gaji END,
              status_verifikasi = 'Terverifikasi'
          WHERE no_pinjaman = ? AND status_cicilan = 'Belum Bayar'
        `).run(payDate, noPinjaman);
      }
      const remAfterClose = getLoanRemaining(noPinjaman)!;
      if (remAfterClose.sisa_jumlah_cicilan === 0 && remAfterClose.sisa_pokok_pinjaman <= 0) {
        db.prepare(`UPDATE pinjaman SET status_pinjaman = 'Lunas' WHERE no_pinjaman = ?`).run(noPinjaman);
      }
    }

    const remAfter = getLoanRemaining(noPinjaman)!;
    recordLog({
      id_user: req.user!.id_user,
      aktivitas: 'Verifikasi Pembayaran Cicilan Manual [I6 -> O7]',
      keterangan: `Petugas menyetujui cicilan ke-${cicilanKe} ${noPinjaman} (${row.nama_anggota}) Rp ${Number(row.jumlah_dibayar).toLocaleString('id-ID')}. Sisa cicilan: ${remAfter.sisa_jumlah_cicilan}.`,
      kategori: 'RIWAYAT_SALDO',
      referensi_id: noPinjaman,
      nominal_perubahan: Number(row.jumlah_dibayar),
    });
  });

  const remFinal = getLoanRemaining(noPinjaman)!;
  const nextLoanRow = db.prepare(`SELECT status_pinjaman FROM pinjaman WHERE no_pinjaman = ?`).get(noPinjaman) as {
    status_pinjaman: string;
  };

  notifyMember(row.no_anggota, {
    judul: 'Pembayaran Cicilan Anda Diterima',
    pesan: `Pembayaran manual cicilan ke-${cicilanKe} (${noPinjaman}) sebesar Rp ${Number(row.jumlah_dibayar).toLocaleString('id-ID')} telah diverifikasi lunas (${noKuitansi}).`,
    tipe: 'success',
    kategori: 'CICILAN',
    target_nav: 'cicilan',
    referensi_id: noPinjaman,
  });

  res.json({
    message: `Pembayaran cicilan ke-${cicilanKe} disetujui. Kuitansi [O7] diterbitkan.`,
    o7: {
      no_kuitansi: noKuitansi,
      tanggal_bayar: payDate,
      no_anggota: row.no_anggota,
      nama_anggota: row.nama_anggota,
      no_pinjaman: noPinjaman,
      plafon_pinjaman: row.jumlah_pinjaman,
      angsuran_ke: cicilanKe,
      tenor_bulan: row.jumlah_cicilan_kali,
      jalur_pembayaran: `Manual [I6] (${row.cara_bayar || 'Transfer'})`,
      jumlah_dibayar: Number(row.jumlah_dibayar),
      terbilang: terbilang(Number(row.jumlah_dibayar)),
      sisa_jumlah_cicilan: remFinal.sisa_jumlah_cicilan,
      sisa_pokok_pinjaman: remFinal.sisa_pokok_pinjaman,
      status_pinjaman: nextLoanRow.status_pinjaman === 'Lunas' ? 'LUNAS' : 'BELUM LUNAS',
    },
  });
});

export default router;
