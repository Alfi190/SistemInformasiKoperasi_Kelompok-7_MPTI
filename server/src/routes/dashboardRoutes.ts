import { Router } from 'express';
import { db } from '../db/database.js';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { getCooperativeSummary, getMemberBalances, getSixMonthChartSeries } from '../services/balanceService.js';

const router = Router();

router.get('/', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;

  // 1. ANGGOTA: Data Pribadi Saja (Tanpa Ringkasan Kas Global Koperasi atau Data Anggota Lain)
  if (user.role === 'Anggota') {
    const myNoAnggota = user.no_anggota || '__NONE__';
    const memberBalance = user.no_anggota ? getMemberBalances({ no_anggota: user.no_anggota })[0] || null : null;

    const myCicilanStats = db
      .prepare(`
        SELECT
          COUNT(*) AS total_pg,
          SUM(CASE WHEN c.status_potong_gaji = 'Terkonfirmasi' THEN 1 ELSE 0 END) AS confirmed_pg
        FROM cicilan c
        JOIN pinjaman pj ON pj.no_pinjaman = c.no_pinjaman
        WHERE pj.no_anggota = ? AND c.status_potong_gaji IN ('Terkonfirmasi', 'Belum Terlaksana')
      `)
      .get(myNoAnggota) as { total_pg: number; confirmed_pg: number };

    const myTotalPg = Number(myCicilanStats?.total_pg || 0);
    const myConfirmedPg = Number(myCicilanStats?.confirmed_pg || 0);
    const myRealisasiPersen = myTotalPg > 0 ? Number(((myConfirmedPg / myTotalPg) * 100).toFixed(1)) : 0;

    const myPendingLoans = db
      .prepare(`SELECT COUNT(*) AS cnt FROM pinjaman WHERE no_anggota = ? AND status_pinjaman = 'Diajukan'`)
      .get(myNoAnggota) as { cnt: number };

    const myDelayed = db
      .prepare(`
        SELECT COUNT(*) AS cnt
        FROM cicilan c
        JOIN pinjaman pj ON pj.no_pinjaman = c.no_pinjaman
        WHERE pj.no_anggota = ? AND c.status_potong_gaji = 'Belum Terlaksana' AND c.status_cicilan = 'Belum Bayar'
      `)
      .get(myNoAnggota) as { cnt: number };

    const chart = getSixMonthChartSeries(myNoAnggota);
    const recent_activities = db
      .prepare(`
        SELECT l.*, u.username, u.role
        FROM log_aktivitas l
        JOIN user u ON u.id_user = l.id_user
        WHERE l.id_user = ?
           OR l.referensi_id = ?
           OR l.referensi_id IN (SELECT no_transaksi FROM simpanan WHERE no_anggota = ?)
           OR l.referensi_id IN (SELECT no_pinjaman FROM pinjaman WHERE no_anggota = ?)
        ORDER BY l.waktu_aktivitas DESC, l.id_log DESC
        LIMIT 6
      `)
      .all(user.id_user, myNoAnggota, myNoAnggota, myNoAnggota) as Array<Record<string, unknown>>;

    res.json({
      role: user.role,
      summary: null,
      admin_summary: null,
      admin_chart: [],
      realisasi_potong_gaji_persen: myRealisasiPersen,
      pending_loans_count: Number(myPendingLoans?.cnt || 0),
      delayed_installments_count: Number(myDelayed?.cnt || 0),
      member_balance: memberBalance,
      chart,
      recent_activities,
    });
    return;
  }

  // 3. PETUGAS & PENGURUS: Ringkasan Finansial & Operasional Koperasi
  const summary = getCooperativeSummary();

  const cicilanStats = db
    .prepare(`
      SELECT
        COUNT(*) AS total_pg,
        SUM(CASE WHEN status_potong_gaji = 'Terkonfirmasi' THEN 1 ELSE 0 END) AS confirmed_pg
      FROM cicilan
      WHERE status_potong_gaji IN ('Terkonfirmasi', 'Belum Terlaksana')
    `)
    .get() as { total_pg: number; confirmed_pg: number };

  const totalPg = Number(cicilanStats?.total_pg || 0);
  const confirmedPg = Number(cicilanStats?.confirmed_pg || 0);
  const realisasiPersen = totalPg > 0 ? Number(((confirmedPg / totalPg) * 100).toFixed(1)) : 0;

  const chart = getSixMonthChartSeries(undefined);

  // Petugas melihat log operasional transaksi & integrasi; Pengurus melihat seluruh log termasuk SISTEM
  const logs =
    user.role === 'Petugas'
      ? (db
          .prepare(`
            SELECT l.*, u.username, u.role
            FROM log_aktivitas l
            JOIN user u ON u.id_user = l.id_user
            WHERE l.kategori IN ('SI_PERSONALIA', 'SI_PENGGAJIAN', 'RIWAYAT_SALDO')
            ORDER BY l.waktu_aktivitas DESC, l.id_log DESC
            LIMIT 6
          `)
          .all() as Array<Record<string, unknown>>)
      : (db
          .prepare(`
            SELECT l.*, u.username, u.role
            FROM log_aktivitas l
            JOIN user u ON u.id_user = l.id_user
            ORDER BY l.waktu_aktivitas DESC, l.id_log DESC
            LIMIT 6
          `)
          .all() as Array<Record<string, unknown>>);

  const pendingLoans = db
    .prepare(`SELECT COUNT(*) AS cnt FROM pinjaman WHERE status_pinjaman = 'Diajukan'`)
    .get() as { cnt: number };

  const delayedInstallments = db
    .prepare(`SELECT COUNT(*) AS cnt FROM cicilan WHERE status_potong_gaji = 'Belum Terlaksana' AND status_cicilan = 'Belum Bayar'`)
    .get() as { cnt: number };

  res.json({
    role: user.role,
    summary,
    admin_summary: null,
    admin_chart: [],
    realisasi_potong_gaji_persen: realisasiPersen,
    pending_loans_count: Number(pendingLoans.cnt || 0),
    delayed_installments_count: Number(delayedInstallments.cnt || 0),
    member_balance: null,
    chart,
    recent_activities: logs,
  });
});

export default router;
