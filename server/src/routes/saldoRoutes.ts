import { Router } from 'express';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { getCashSummary, getMemberBalances } from '../services/balanceService.js';
import { getPolicy } from '../services/policyService.js';

const router = Router();

router.get('/', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const isAnggota = user.role === 'Anggota';
  const { unit_kerja, as_of_date } = req.query as { unit_kerja?: string; as_of_date?: string };

  const balances = getMemberBalances({
    ...(isAnggota ? { id_anggota: user.id_anggota || -1 } : {}),
    ...(unit_kerja && unit_kerja !== 'ALL' ? { unit_kerja } : {}),
    ...(as_of_date ? { asOfDate: as_of_date } : {}),
  });

  const summary = isAnggota ? null : getCashSummary(undefined, as_of_date);
  const totalSimpanan = balances.reduce((acc, b) => acc + b.saldo_simpanan, 0);
  const totalPiutang = balances.reduce((acc, b) => acc + b.sisa_pokok_pinjaman, 0);

  res.json({
    policy: getPolicy(),
    anggota_balances: balances,
    totals: isAnggota
      ? null
      : {
          total_simpanan: Math.round(totalSimpanan * 100) / 100,
          total_piutang: Math.round(totalPiutang * 100) / 100,
        },
    cash_summary: summary,
  });
});

export default router;
