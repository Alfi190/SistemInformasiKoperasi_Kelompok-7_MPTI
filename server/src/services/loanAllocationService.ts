import { db, round2 } from '../db/database.js';
import { getLoanBalance } from './balanceService.js';

export interface AllocatedScheduleRow {
  id_jadwal: number;
  angsuran_ke: number;
  pokok: number;
  jasa: number;
  total: number;
  status_realisasi: string;
  sisa_tagihan: number;
}

export function allocatePaymentToSchedules(
  idPembayaran: number,
  idPinjaman: number,
  totalDibayar: number,
  jenisPembayaran: 'Angsuran Berjalan' | 'Kekurangan Parsial' | 'Pelunasan Dipercepat',
  targetIdJadwal?: number | null
): { allocatedRows: AllocatedScheduleRow[] } {
  const unpaidSchedules = db
    .prepare(`
      SELECT *
      FROM jadwal_angsuran
      WHERE id_pinjaman = ? AND sisa_tagihan > 0.005
      ORDER BY angsuran_ke ASC
    `)
    .all(idPinjaman) as Array<{
    id_jadwal: number;
    angsuran_ke: number;
    pokok_tagihan: number;
    jasa_tagihan: number;
    total_tagihan: number;
    pokok_dibayar: number;
    jasa_dibayar: number;
    sisa_tagihan: number;
    status_realisasi: string;
  }>;

  if (unpaidSchedules.length === 0) {
    throw Object.assign(new Error('Seluruh jadwal angsuran pada pinjaman ini sudah lunas.'), { status: 400 });
  }

  let totalRemainingObligation = 0;
  for (const s of unpaidSchedules) {
    totalRemainingObligation = round2(totalRemainingObligation + Number(s.sisa_tagihan));
  }

  if (totalDibayar > totalRemainingObligation + 0.01) {
    throw Object.assign(
      new Error(`Nominal pembayaran (Rp ${totalDibayar.toLocaleString('id-ID')}) melebihi total sisa kewajiban (Rp ${totalRemainingObligation.toLocaleString('id-ID')}).`),
      { status: 400 }
    );
  }
  if (jenisPembayaran === 'Pelunasan Dipercepat' && Math.abs(totalDibayar - totalRemainingObligation) > 0.01) {
    throw Object.assign(
      new Error(
        `Pelunasan Dipercepat wajib melunasi seluruh sisa kewajiban sebesar Rp ${totalRemainingObligation.toLocaleString('id-ID')}.`
      ),
      { status: 400 }
    );
  }

  let orderedTargets = unpaidSchedules;
  if (jenisPembayaran !== 'Pelunasan Dipercepat' && targetIdJadwal) {
    const picked = unpaidSchedules.find((s) => s.id_jadwal === targetIdJadwal);
    if (!picked) {
      throw Object.assign(new Error('Jadwal angsuran yang dipilih sudah lunas atau tidak ditemukan.'), { status: 400 });
    }
    orderedTargets = [picked, ...unpaidSchedules.filter((s) => s.id_jadwal !== targetIdJadwal)];
  }

  let remaining = round2(totalDibayar);
  const allocatedRows: AllocatedScheduleRow[] = [];

  const insAlloc = db.prepare(`
    INSERT INTO alokasi_pembayaran (id_pembayaran, id_jadwal, pokok_dibayar, jasa_dibayar, total_dialokasikan)
    VALUES (?, ?, ?, ?, ?)
  `);
  const updSched = db.prepare(`
    UPDATE jadwal_angsuran
    SET pokok_dibayar = ?, jasa_dibayar = ?, sisa_tagihan = ?, status_realisasi = ?
    WHERE id_jadwal = ?
  `);

  for (const sched of orderedTargets) {
    if (remaining <= 0.005) break;

    const jasaSisa = Math.max(0, round2(Number(sched.jasa_tagihan) - Number(sched.jasa_dibayar)));
    const pokokSisa = Math.max(0, round2(Number(sched.pokok_tagihan) - Number(sched.pokok_dibayar)));
    const totalSisa = round2(jasaSisa + pokokSisa);
    if (totalSisa <= 0.005) continue;

    // Alokasi prioritas: jasa terutang lalu pokok terutang (standar akuntansi koperasi)
    const payJasa = round2(Math.min(remaining, jasaSisa));
    const afterJasa = round2(remaining - payJasa);
    const payPokok = round2(Math.min(afterJasa, pokokSisa));
    const payTotal = round2(payJasa + payPokok);
    if (payTotal <= 0) continue;

    const newJasaPaid = round2(Number(sched.jasa_dibayar) + payJasa);
    const newPokokPaid = round2(Number(sched.pokok_dibayar) + payPokok);
    const newSisa = Math.max(0, round2(Number(sched.total_tagihan) - (newPokokPaid + newJasaPaid)));
    const newStatus: 'Terlaksana' | 'Parsial' | 'Belum Terlaksana' =
      newSisa <= 0.005 ? 'Terlaksana' : newPokokPaid + newJasaPaid > 0 ? 'Parsial' : 'Belum Terlaksana';

    insAlloc.run(idPembayaran, sched.id_jadwal, payPokok, payJasa, payTotal);
    updSched.run(newPokokPaid, newJasaPaid, newSisa <= 0.005 ? 0 : newSisa, newStatus, sched.id_jadwal);

    allocatedRows.push({
      id_jadwal: sched.id_jadwal,
      angsuran_ke: sched.angsuran_ke,
      pokok: payPokok,
      jasa: payJasa,
      total: payTotal,
      status_realisasi: newStatus,
      sisa_tagihan: newSisa <= 0.005 ? 0 : newSisa,
    });

    remaining = round2(remaining - payTotal);
  }

  // Update status pinjaman: Lunas HANYA jika sisa pokok = 0.00!
  const loanBal = getLoanBalance(idPinjaman);
  const nextLoanStatus = loanBal && loanBal.sisa_pokok <= 0.005 ? 'Lunas' : 'Belum Lunas';
  db.prepare(`UPDATE pinjaman SET status_pinjaman = ? WHERE id_pinjaman = ?`).run(nextLoanStatus, idPinjaman);

  return { allocatedRows };
}
