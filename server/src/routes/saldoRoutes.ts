import { Router } from 'express';
import { requireAuth, requireRole, type AuthedRequest } from '../middleware/auth.js';
import { getCooperativeSummary, getMemberBalances } from '../services/balanceService.js';

const router = Router();

router.get('/', requireAuth, requireRole('Petugas', 'Pengurus', 'Anggota'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const kodeDept = typeof req.query.kode_dept === 'string' ? req.query.kode_dept : undefined;
  const isAnggota = user.role === 'Anggota';

  const members = getMemberBalances(
    isAnggota
      ? { no_anggota: user.no_anggota || '__NONE__' }
      : kodeDept && kodeDept !== 'ALL'
      ? { kode_dept: kodeDept }
      : undefined
  );

  const summary = isAnggota ? null : getCooperativeSummary();

  res.json({
    no_laporan_saldo: `LSD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
    tanggal_rekap: new Date().toISOString().slice(0, 10),
    role: user.role,
    anggota_balances: members,
    koperasi_summary: summary,
  });
});

export default router;
