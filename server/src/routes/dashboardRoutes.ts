import { Router } from 'express';
import { db, getTodayIso } from '../db/database.js';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { computeOperationalReport, getLoanBalance, getMemberBalances } from '../services/balanceService.js';
import { getPolicy } from '../services/policyService.js';

const router = Router();

router.get('/', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const policy = getPolicy();
  const today = getTodayIso();
  const yearStart = `${today.slice(0, 4)}-01-01`;

  if (user.role === 'Anggota') {
    const bal = user.id_anggota ? getMemberBalances({ id_anggota: user.id_anggota })[0] : null;
    const myLoans = user.id_anggota
      ? (db
          .prepare(`
            SELECT pj.id_pinjaman, pj.no_pinjaman, pj.jumlah_disetujui, pj.tenor_bulan,
                   pj.angsuran_bulanan, pj.keputusan, pj.status_pencairan, pj.status_pinjaman,
                   pj.tgl_keputusan, pj.tgl_pencairan
            FROM pinjaman pj
            JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan
            WHERE pp.id_anggota = ?
            ORDER BY pj.id_pinjaman DESC
          `)
          .all(user.id_anggota) as Array<Record<string, unknown>>).map((l) => ({
            ...l,
            balance: getLoanBalance(Number(l.id_pinjaman)),
          }))
      : [];

    const recentSimpanan = user.id_anggota
      ? db
          .prepare(`
            SELECT no_transaksi, tgl_transaksi, jenis_simpanan, jenis_transaksi, nominal, cara_bayar, status_verifikasi
            FROM transaksi_simpanan
            WHERE id_anggota = ?
            ORDER BY tgl_transaksi DESC, id_transaksi DESC
            LIMIT 8
          `)
          .all(user.id_anggota)
      : [];

    res.json({
      role: user.role,
      policy,
      member_balance: bal,
      loans: myLoans,
      recent_simpanan: recentSimpanan,
    });
    return;
  }

  const report = computeOperationalReport(yearStart, today);
  const queues = {
    pendaftaran_menunggu: Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM pendaftaran_anggota WHERE status_verifikasi = 'Menunggu'`).get() as { cnt: number }).cnt
    ),
    perubahan_data_menunggu: Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM perubahan_data_anggota WHERE status_verifikasi = 'Menunggu'`).get() as { cnt: number }).cnt
    ),
    simpanan_menunggu: Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM transaksi_simpanan WHERE status_verifikasi = 'Menunggu'`).get() as { cnt: number }).cnt
    ),
    pengajuan_pinjaman: Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM pengajuan_pinjaman WHERE status_pengajuan IN ('Diajukan','Dalam Pemeriksaan')`).get() as { cnt: number }).cnt
    ),
    menunggu_pencairan: Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM pinjaman WHERE keputusan = 'Disetujui' AND status_pencairan = 'Belum Dicairkan'`).get() as { cnt: number }).cnt
    ),
    angsuran_menunggu: Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM pembayaran_angsuran WHERE status_verifikasi = 'Menunggu'`).get() as { cnt: number }).cnt
    ),
    laporan_belum_sah: Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM laporan_operasional WHERE status_pengesahan != 'Disahkan'`).get() as { cnt: number }).cnt
    ),
  };

  const recentKas = db
    .prepare(`
      SELECT id_transaksi_kas, no_transaksi, tgl_transaksi, jenis_transaksi, kategori, nominal, status_verifikasi, petugas
      FROM transaksi_kas
      ORDER BY tgl_transaksi DESC, id_transaksi_kas DESC
      LIMIT 8
    `)
    .all();

  res.json({
    role: user.role,
    policy,
    summary: report,
    queues,
    recent_kas: recentKas,
  });
});

export default router;
