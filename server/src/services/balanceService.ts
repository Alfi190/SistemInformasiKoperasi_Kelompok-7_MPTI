import { db, getTodayIso, nextDocNumber, round2 } from '../db/database.js';
import { getPolicy } from './policyService.js';

export interface MemberBalance {
  id_anggota: number;
  no_anggota: string;
  nip: string;
  nama_lengkap: string;
  unit_kerja: string | null;
  jabatan: string | null;
  status_anggota: string;
  tgl_daftar: string;
  simpanan_pokok: number;
  simpanan_wajib: number;
  simpanan_sukarela: number;
  saldo_simpanan: number;
  plafon_maksimal: number;
  total_pinjaman_dicairkan: number;
  sisa_pokok_pinjaman: number;
  sisa_plafon_tersedia: number;
  jumlah_pinjaman_aktif: number;
}

export interface CashSummary {
  saldo_kas_awal: number;
  total_penerimaan: number;
  total_pengeluaran: number;
  saldo_kas: number;
}

export interface LoanBalance {
  id_pinjaman: number;
  no_pinjaman: string;
  jumlah_disetujui: number;
  tenor_bulan: number;
  total_jasa_disetujui: number;
  status_pencairan: string;
  status_pinjaman: string;
  pokok_terbayar: number;
  jasa_terbayar: number;
  total_terbayar: number;
  sisa_pokok: number;
  sisa_jasa: number;
  sisa_tagihan: number;
  sisa_angsuran: number;
  angsuran_tertunda: number;
  angsuran_parsial: number;
  jatuh_tempo_berikutnya: string | null;
}

export function getMemberSavingsByType(
  idAnggota: number,
  jenis: 'Pokok' | 'Wajib' | 'Sukarela',
  asOfDate?: string
): number {
  const params: Array<string | number> = [idAnggota, jenis];
  let dateClause = '';
  if (asOfDate) {
    dateClause = ' AND date(tgl_transaksi) <= date(?)';
    params.push(asOfDate);
  }
  const row = db
    .prepare(`
      SELECT COALESCE(SUM(
        CASE WHEN jenis_transaksi = 'Setoran' THEN nominal ELSE -nominal END
      ), 0) AS saldo
      FROM transaksi_simpanan
      WHERE id_anggota = ? AND jenis_simpanan = ? AND status_verifikasi = 'Terverifikasi'${dateClause}
    `)
    .get(...params) as { saldo: number };
  return round2(Number(row?.saldo || 0));
}

export function getCashSummary(periodeAwal?: string, periodeAkhir?: string): CashSummary {
  let saldo_kas_awal = 0;
  if (periodeAwal) {
    const beforeRow = db
      .prepare(`
        SELECT COALESCE(SUM(
          CASE WHEN jenis_transaksi = 'Penerimaan' THEN nominal ELSE -nominal END
        ), 0) AS saldo
        FROM transaksi_kas
        WHERE status_verifikasi = 'Terverifikasi' AND date(tgl_transaksi) < date(?)
      `)
      .get(periodeAwal) as { saldo: number };
    saldo_kas_awal = round2(Number(beforeRow?.saldo || 0));
  }

  const params: string[] = [];
  let where = `WHERE status_verifikasi = 'Terverifikasi'`;
  if (periodeAwal && periodeAkhir) {
    where += ` AND date(tgl_transaksi) BETWEEN date(?) AND date(?)`;
    params.push(periodeAwal, periodeAkhir);
  } else if (periodeAkhir) {
    where += ` AND date(tgl_transaksi) <= date(?)`;
    params.push(periodeAkhir);
  }

  const periodRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN jenis_transaksi = 'Penerimaan' THEN nominal ELSE 0 END), 0) AS masuk,
        COALESCE(SUM(CASE WHEN jenis_transaksi = 'Pengeluaran' THEN nominal ELSE 0 END), 0) AS keluar
      FROM transaksi_kas
      ${where}
    `)
    .get(...params) as { masuk: number; keluar: number };

  const total_penerimaan = round2(Number(periodRow?.masuk || 0));
  const total_pengeluaran = round2(Number(periodRow?.keluar || 0));
  const saldo_kas = round2(saldo_kas_awal + total_penerimaan - total_pengeluaran);
  return { saldo_kas_awal, total_penerimaan, total_pengeluaran, saldo_kas };
}

export function getCurrentCashBalance(): number {
  return getCashSummary().saldo_kas;
}

export function getLoanBalance(idPinjaman: number, asOfDate?: string): LoanBalance | null {
  const loan = db
    .prepare(`
      SELECT id_pinjaman, no_pinjaman, jumlah_disetujui, tenor_bulan, total_jasa_disetujui,
             status_pencairan, status_pinjaman
      FROM pinjaman
      WHERE id_pinjaman = ?
    `)
    .get(idPinjaman) as
    | {
        id_pinjaman: number;
        no_pinjaman: string;
        jumlah_disetujui: number;
        tenor_bulan: number;
        total_jasa_disetujui: number;
        status_pencairan: string;
        status_pinjaman: string;
      }
    | undefined;
  if (!loan) return null;

  const allocParams: Array<string | number> = [idPinjaman];
  let allocDateClause = '';
  if (asOfDate) {
    allocDateClause = ' AND date(pa.tgl_bayar) <= date(?)';
    allocParams.push(asOfDate);
  }
  const alloc = db
    .prepare(`
      SELECT
        COALESCE(SUM(al.pokok_dibayar), 0) AS pokok_terbayar,
        COALESCE(SUM(al.jasa_dibayar), 0) AS jasa_terbayar,
        COALESCE(SUM(al.total_dialokasikan), 0) AS total_terbayar
      FROM alokasi_pembayaran al
      JOIN pembayaran_angsuran pa ON pa.id_pembayaran = al.id_pembayaran
      WHERE pa.id_pinjaman = ? AND pa.status_verifikasi = 'Terverifikasi'${allocDateClause}
    `)
    .get(...allocParams) as { pokok_terbayar: number; jasa_terbayar: number; total_terbayar: number };

  let sisa_angsuran = 0;
  let angsuran_tertunda = 0;
  let angsuran_parsial = 0;
  let sisa_tagihan = 0;
  let next_due: string | null = null;

  if (asOfDate) {
    const rows = db
      .prepare(`
        SELECT j.id_jadwal, j.tgl_jatuh_tempo, j.total_tagihan,
               COALESCE(SUM(CASE WHEN pa.status_verifikasi = 'Terverifikasi' AND date(pa.tgl_bayar) <= date(?) THEN al.total_dialokasikan ELSE 0 END), 0) AS paid_asof
        FROM jadwal_angsuran j
        LEFT JOIN alokasi_pembayaran al ON al.id_jadwal = j.id_jadwal
        LEFT JOIN pembayaran_angsuran pa ON pa.id_pembayaran = al.id_pembayaran
        WHERE j.id_pinjaman = ?
        GROUP BY j.id_jadwal
        ORDER BY j.angsuran_ke ASC
      `)
      .all(asOfDate, idPinjaman) as Array<{ id_jadwal: number; tgl_jatuh_tempo: string; total_tagihan: number; paid_asof: number }>;

    for (const r of rows) {
      const rem = Math.max(0, round2(Number(r.total_tagihan) - Number(r.paid_asof)));
      if (rem > 0.005) {
        sisa_angsuran += 1;
        sisa_tagihan = round2(sisa_tagihan + rem);
        if (Number(r.paid_asof) > 0.005) angsuran_parsial += 1;
        else angsuran_tertunda += 1;
        if (!next_due) next_due = r.tgl_jatuh_tempo;
      }
    }
  } else {
    const sched = db
      .prepare(`
        SELECT
          COUNT(CASE WHEN sisa_tagihan > 0.005 THEN 1 END) AS sisa_angsuran,
          COUNT(CASE WHEN status_realisasi = 'Belum Terlaksana' AND sisa_tagihan > 0.005 THEN 1 END) AS angsuran_tertunda,
          COUNT(CASE WHEN status_realisasi = 'Parsial' AND sisa_tagihan > 0.005 THEN 1 END) AS angsuran_parsial,
          COALESCE(SUM(CASE WHEN sisa_tagihan > 0.005 THEN sisa_tagihan ELSE 0 END), 0) AS sisa_tagihan,
          MIN(CASE WHEN sisa_tagihan > 0.005 THEN tgl_jatuh_tempo END) AS next_due
        FROM jadwal_angsuran
        WHERE id_pinjaman = ?
      `)
      .get(idPinjaman) as {
      sisa_angsuran: number;
      angsuran_tertunda: number;
      angsuran_parsial: number;
      sisa_tagihan: number;
      next_due: string | null;
    };
    sisa_angsuran = Number(sched?.sisa_angsuran || 0);
    angsuran_tertunda = Number(sched?.angsuran_tertunda || 0);
    angsuran_parsial = Number(sched?.angsuran_parsial || 0);
    sisa_tagihan = round2(Number(sched?.sisa_tagihan || 0));
    next_due = sched?.next_due || null;
  }

  const pokok_terbayar = round2(Number(alloc?.pokok_terbayar || 0));
  const jasa_terbayar = round2(Number(alloc?.jasa_terbayar || 0));
  const total_terbayar = round2(Number(alloc?.total_terbayar || 0));
  const sisa_pokok = Math.max(0, round2(Number(loan.jumlah_disetujui) - pokok_terbayar));
  const sisa_jasa = Math.max(0, round2(Number(loan.total_jasa_disetujui) - jasa_terbayar));

  return {
    id_pinjaman: loan.id_pinjaman,
    no_pinjaman: loan.no_pinjaman,
    jumlah_disetujui: round2(Number(loan.jumlah_disetujui)),
    tenor_bulan: Number(loan.tenor_bulan),
    total_jasa_disetujui: round2(Number(loan.total_jasa_disetujui)),
    status_pencairan: loan.status_pencairan,
    status_pinjaman: sisa_pokok <= 0.005 && loan.status_pencairan === 'Dicairkan' ? 'Lunas' : loan.status_pinjaman,
    pokok_terbayar,
    jasa_terbayar,
    total_terbayar,
    sisa_pokok,
    sisa_jasa,
    sisa_tagihan,
    sisa_angsuran,
    angsuran_tertunda,
    angsuran_parsial,
    jatuh_tempo_berikutnya: next_due,
  };
}

export function getMemberBalances(filter?: {
  id_anggota?: number;
  unit_kerja?: string;
  asOfDate?: string;
}): MemberBalance[] {
  const policy = getPolicy();
  let query = `SELECT * FROM anggota WHERE 1=1`;
  const params: Array<string | number> = [];

  if (filter?.id_anggota) {
    query += ` AND id_anggota = ?`;
    params.push(filter.id_anggota);
  }
  if (filter?.unit_kerja && filter.unit_kerja !== 'ALL') {
    query += ` AND unit_kerja = ?`;
    params.push(filter.unit_kerja);
  }
  query += ` ORDER BY no_anggota ASC`;

  const members = db.prepare(query).all(...params) as Array<{
    id_anggota: number;
    no_anggota: string;
    nip: string;
    nama_lengkap: string;
    unit_kerja: string | null;
    jabatan: string | null;
    status_anggota: string;
    tgl_daftar: string;
  }>;

  return members.map((m) => {
    const simpanan_pokok = getMemberSavingsByType(m.id_anggota, 'Pokok', filter?.asOfDate);
    const simpanan_wajib = getMemberSavingsByType(m.id_anggota, 'Wajib', filter?.asOfDate);
    const simpanan_sukarela = getMemberSavingsByType(m.id_anggota, 'Sukarela', filter?.asOfDate);
    const saldo_simpanan = round2(simpanan_pokok + simpanan_wajib + simpanan_sukarela);
    const plafon_maksimal = round2((policy.plafon_persen / 100) * Math.max(0, saldo_simpanan));

    const loanParams: Array<string | number> = [m.id_anggota];
    let loanDateClause = '';
    if (filter?.asOfDate) {
      loanDateClause = ' AND date(pj.tgl_pencairan) <= date(?)';
      loanParams.push(filter.asOfDate);
    }
    const loans = db
      .prepare(`
        SELECT pj.id_pinjaman, pj.jumlah_disetujui, pj.status_pencairan
        FROM pinjaman pj
        JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan
        WHERE pp.id_anggota = ? AND pj.keputusan = 'Disetujui' AND pj.status_pencairan = 'Dicairkan'${loanDateClause}
      `)
      .all(...loanParams) as Array<{ id_pinjaman: number; jumlah_disetujui: number; status_pencairan: string }>;

    let total_pinjaman_dicairkan = 0;
    let sisa_pokok_pinjaman = 0;
    let jumlah_pinjaman_aktif = 0;
    for (const l of loans) {
      total_pinjaman_dicairkan += Number(l.jumlah_disetujui);
      const lb = getLoanBalance(l.id_pinjaman, filter?.asOfDate);
      if (lb && lb.sisa_pokok > 0.005) {
        sisa_pokok_pinjaman += lb.sisa_pokok;
        jumlah_pinjaman_aktif += 1;
      }
    }

    const pendParams: Array<string | number> = [m.id_anggota];
    let pendDateClause = '';
    if (filter?.asOfDate) {
      pendDateClause = ' AND date(tgl_pengajuan) <= date(?)';
      pendParams.push(filter.asOfDate);
    }
    const pendingPengajuan = db
      .prepare(`
        SELECT COALESCE(SUM(nominal_diajukan), 0) AS total
        FROM pengajuan_pinjaman
        WHERE id_anggota = ? AND status_pengajuan IN ('Diajukan', 'Dalam Pemeriksaan')${pendDateClause}
      `)
      .get(...pendParams) as { total: number };

    const appParams: Array<string | number> = [m.id_anggota];
    let appDateClause = '';
    if (filter?.asOfDate) {
      appDateClause = ' AND date(pj.tgl_keputusan) <= date(?)';
      appParams.push(filter.asOfDate);
    }
    const approvedNotDisbursed = db
      .prepare(`
        SELECT COALESCE(SUM(pj.jumlah_disetujui), 0) AS total
        FROM pinjaman pj
        JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan
        WHERE pp.id_anggota = ? AND pj.keputusan = 'Disetujui' AND pj.status_pencairan = 'Belum Dicairkan'${appDateClause}
      `)
      .get(...appParams) as { total: number };

    const sisa_plafon_tersedia = Math.max(
      0,
      round2(plafon_maksimal - sisa_pokok_pinjaman - Number(pendingPengajuan?.total || 0) - Number(approvedNotDisbursed?.total || 0))
    );

    return {
      id_anggota: m.id_anggota,
      no_anggota: m.no_anggota,
      nip: m.nip,
      nama_lengkap: m.nama_lengkap,
      unit_kerja: m.unit_kerja,
      jabatan: m.jabatan,
      status_anggota: m.status_anggota,
      tgl_daftar: m.tgl_daftar,
      simpanan_pokok,
      simpanan_wajib,
      simpanan_sukarela,
      saldo_simpanan,
      plafon_maksimal,
      total_pinjaman_dicairkan: round2(total_pinjaman_dicairkan),
      sisa_pokok_pinjaman: round2(sisa_pokok_pinjaman),
      sisa_plafon_tersedia,
      jumlah_pinjaman_aktif,
    };
  });
}

// Hitung sisa plafon mentah (TANPA clamp ke 0) dengan mengecualikan pengajuan/pinjaman tertentu
// agar validasi ulang saat keputusan & pencairan tidak menjadi dead code.
export function getRawPlafonRemaining(
  idAnggota: number,
  opts?: { excludePengajuanId?: number; excludePinjamanId?: number }
): { saldo_simpanan: number; plafon_maksimal: number; sisa_plafon_tersedia: number } {
  const policy = getPolicy();
  const simpanan_pokok = getMemberSavingsByType(idAnggota, 'Pokok');
  const simpanan_wajib = getMemberSavingsByType(idAnggota, 'Wajib');
  const simpanan_sukarela = getMemberSavingsByType(idAnggota, 'Sukarela');
  const saldo_simpanan = round2(simpanan_pokok + simpanan_wajib + simpanan_sukarela);
  const plafon_maksimal = round2((policy.plafon_persen / 100) * saldo_simpanan);

  const loans = db
    .prepare(`
      SELECT pj.id_pinjaman
      FROM pinjaman pj
      JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan
      WHERE pp.id_anggota = ? AND pj.status_pencairan = 'Dicairkan'
    `)
    .all(idAnggota) as Array<{ id_pinjaman: number }>;

  let sisaPokok = 0;
  for (const l of loans) {
    if (opts?.excludePinjamanId && l.id_pinjaman === opts.excludePinjamanId) continue;
    const lb = getLoanBalance(l.id_pinjaman);
    if (lb && lb.sisa_pokok > 0.005) sisaPokok += lb.sisa_pokok;
  }

  const pendParams: Array<number> = [idAnggota];
  let pendExcl = '';
  if (opts?.excludePengajuanId) {
    pendExcl = ' AND id_pengajuan != ?';
    pendParams.push(opts.excludePengajuanId);
  }
  const pendingPengajuan = db
    .prepare(`
      SELECT COALESCE(SUM(nominal_diajukan), 0) AS total
      FROM pengajuan_pinjaman
      WHERE id_anggota = ? AND status_pengajuan IN ('Diajukan', 'Dalam Pemeriksaan')${pendExcl}
    `)
    .get(...pendParams) as { total: number };

  const appParams: Array<number> = [idAnggota];
  let appExcl = '';
  if (opts?.excludePinjamanId) {
    appExcl = ' AND pj.id_pinjaman != ?';
    appParams.push(opts.excludePinjamanId);
  }
  const approvedNotDisbursed = db
    .prepare(`
      SELECT COALESCE(SUM(pj.jumlah_disetujui), 0) AS total
      FROM pinjaman pj
      JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan
      WHERE pp.id_anggota = ? AND pj.keputusan = 'Disetujui' AND pj.status_pencairan = 'Belum Dicairkan'${appExcl}
    `)
    .get(...appParams) as { total: number };

  const rawRemaining = round2(
    plafon_maksimal - sisaPokok - Number(pendingPengajuan.total || 0) - Number(approvedNotDisbursed.total || 0)
  );
  return { saldo_simpanan, plafon_maksimal, sisa_plafon_tersedia: rawRemaining };
}

export function getLatestMemberSalary(idAnggota: number): number {
  const row = db
    .prepare(`
      SELECT d.gaji_bersih
      FROM detail_potongan_gaji d
      JOIN batch_potongan_gaji b ON b.id_batch = d.id_batch
      WHERE d.id_anggota = ? AND d.gaji_bersih > 0
      ORDER BY b.periode DESC, d.id_detail DESC
      LIMIT 1
    `)
    .get(idAnggota) as { gaji_bersih: number } | undefined;
  return round2(Number(row?.gaji_bersih || 0));
}

export function createCashTransaction(input: {
  tgl_transaksi: string;
  jenis_transaksi: 'Penerimaan' | 'Pengeluaran';
  kategori: string;
  nominal: number;
  keterangan: string;
  bukti_transaksi?: string | null;
  status_verifikasi?: 'Menunggu' | 'Terverifikasi' | 'Ditolak';
  id_transaksi_asal?: number | null;
  idempotency_key?: string | null;
  petugas: string;
}): number {
  if (input.idempotency_key) {
    const existing = db
      .prepare(`SELECT id_transaksi_kas FROM transaksi_kas WHERE idempotency_key = ?`)
      .get(input.idempotency_key) as { id_transaksi_kas: number } | undefined;
    if (existing) return existing.id_transaksi_kas;
  }

  const ym = (input.tgl_transaksi || getTodayIso()).slice(0, 7).replace('-', '');
  const noTx = nextDocNumber('transaksi_kas', 'no_transaksi', `KAS-${ym}-`, 4);
  const res = db
    .prepare(`
      INSERT INTO transaksi_kas (
        no_transaksi, tgl_transaksi, jenis_transaksi, kategori, nominal,
        keterangan, bukti_transaksi, status_verifikasi, id_transaksi_asal, idempotency_key, petugas
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      noTx,
      input.tgl_transaksi,
      input.jenis_transaksi,
      input.kategori,
      round2(input.nominal),
      input.keterangan,
      input.bukti_transaksi ?? null,
      input.status_verifikasi ?? 'Terverifikasi',
      input.id_transaksi_asal ?? null,
      input.idempotency_key ?? null,
      input.petugas
    );
  return Number(res.lastInsertRowid);
}

export function addMonthsIso(isoDate: string, addMonths: number): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const base = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : new Date();
  const day = base.getUTCDate();
  const target = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + addMonths, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

export function estimateLoanTerms(
  nominal: number,
  tenorBulan: number,
  metode?: 'Flat' | 'Tanpa Jasa',
  jasaPersenPerBulan?: number
): {
  metode_perhitungan: 'Flat' | 'Tanpa Jasa';
  pokok_per_bulan: number;
  jasa_per_bulan: number;
  angsuran_bulanan: number;
  total_jasa: number;
} {
  const policy = getPolicy();
  const method = metode || policy.metode_perhitungan_default || 'Flat';
  const rate = method === 'Tanpa Jasa' ? 0 : Number(jasaPersenPerBulan ?? policy.bunga_default_persen);
  const pokok_per_bulan = round2(Math.floor(nominal / tenorBulan));
  const total_jasa = round2((nominal * rate * tenorBulan) / 100);
  const jasa_per_bulan = round2(Math.floor(total_jasa / tenorBulan));
  const angsuran_bulanan = round2(pokok_per_bulan + jasa_per_bulan);
  return {
    metode_perhitungan: method,
    pokok_per_bulan,
    jasa_per_bulan,
    angsuran_bulanan,
    total_jasa,
  };
}

export function generateInstallmentSchedule(
  idPinjaman: number,
  jumlahDisetujui: number,
  tenorBulan: number,
  totalJasa: number,
  tglJatuhTempoPertama: string
): void {
  const exists = db
    .prepare(`SELECT COUNT(*) AS cnt FROM jadwal_angsuran WHERE id_pinjaman = ?`)
    .get(idPinjaman) as { cnt: number };
  if (Number(exists.cnt) > 0) return;

  const pokokBase = Math.floor(jumlahDisetujui / tenorBulan);
  const jasaBase = Math.floor(totalJasa / tenorBulan);

  const stmt = db.prepare(`
    INSERT INTO jadwal_angsuran (
      id_pinjaman, angsuran_ke, tgl_jatuh_tempo, pokok_tagihan, jasa_tagihan,
      total_tagihan, pokok_dibayar, jasa_dibayar, sisa_tagihan, status_realisasi
    ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, 'Belum Terlaksana')
  `);

  let pokokAcc = 0;
  let jasaAcc = 0;
  for (let ke = 1; ke <= tenorBulan; ke += 1) {
    const isLast = ke === tenorBulan;
    const pokok = isLast ? round2(jumlahDisetujui - pokokAcc) : round2(pokokBase);
    const jasa = isLast ? round2(totalJasa - jasaAcc) : round2(jasaBase);
    pokokAcc = round2(pokokAcc + pokok);
    jasaAcc = round2(jasaAcc + jasa);
    const total = round2(pokok + jasa);
    const due = addMonthsIso(tglJatuhTempoPertama, ke - 1);
    stmt.run(idPinjaman, ke, due, pokok, jasa, total, total);
  }
}

export function computeOperationalReport(periodeAwal: string, periodeAkhir: string) {
  const activeMembersRow = db
    .prepare(`
      SELECT COUNT(*) AS cnt
      FROM anggota
      WHERE date(tgl_daftar) <= date(?)
        AND (status_anggota = 'Aktif' OR (updated_at IS NOT NULL AND date(updated_at) > date(?)))
    `)
    .get(periodeAkhir, periodeAkhir) as { cnt: number };

  const simpByType = (jenis: 'Pokok' | 'Wajib' | 'Sukarela') => {
    const r = db
      .prepare(`
        SELECT COALESCE(SUM(
          CASE WHEN jenis_transaksi = 'Setoran' THEN nominal ELSE -nominal END
        ), 0) AS total
        FROM transaksi_simpanan
        WHERE jenis_simpanan = ? AND status_verifikasi = 'Terverifikasi' AND date(tgl_transaksi) <= date(?)
      `)
      .get(jenis, periodeAkhir) as { total: number };
    return round2(Number(r?.total || 0));
  };

  const total_simpanan_pokok = simpByType('Pokok');
  const total_simpanan_wajib = simpByType('Wajib');
  const total_simpanan_sukarela = simpByType('Sukarela');
  const total_simpanan = round2(total_simpanan_pokok + total_simpanan_wajib + total_simpanan_sukarela);

  const disbursedRow = db
    .prepare(`
      SELECT COALESCE(SUM(jumlah_disetujui), 0) AS total
      FROM pinjaman
      WHERE status_pencairan = 'Dicairkan' AND date(tgl_pencairan) BETWEEN date(?) AND date(?)
    `)
    .get(periodeAwal, periodeAkhir) as { total: number };
  const pinjaman_dicairkan_periode = round2(Number(disbursedRow?.total || 0));

  const allDisbursedLoans = db
    .prepare(`
      SELECT id_pinjaman, jumlah_disetujui
      FROM pinjaman
      WHERE status_pencairan = 'Dicairkan' AND date(tgl_pencairan) <= date(?)
    `)
    .all(periodeAkhir) as Array<{ id_pinjaman: number; jumlah_disetujui: number }>;

  let piutang_akhir = 0;
  for (const l of allDisbursedLoans) {
    const paid = db
      .prepare(`
        SELECT COALESCE(SUM(al.pokok_dibayar), 0) AS p
        FROM alokasi_pembayaran al
        JOIN pembayaran_angsuran pa ON pa.id_pembayaran = al.id_pembayaran
        WHERE pa.id_pinjaman = ? AND pa.status_verifikasi = 'Terverifikasi' AND date(pa.tgl_bayar) <= date(?)
      `)
      .get(l.id_pinjaman, periodeAkhir) as { p: number };
    piutang_akhir = round2(piutang_akhir + Math.max(0, Number(l.jumlah_disetujui) - Number(paid?.p || 0)));
  }

  const angsuranMasukRow = db
    .prepare(`
      SELECT COALESCE(SUM(total_dibayar), 0) AS total
      FROM pembayaran_angsuran
      WHERE status_verifikasi = 'Terverifikasi' AND date(tgl_bayar) BETWEEN date(?) AND date(?)
    `)
    .get(periodeAwal, periodeAkhir) as { total: number };
  const total_angsuran_masuk = round2(Number(angsuranMasukRow?.total || 0));

  // Hitung status jadwal angsuran secara historis per periodeAkhir (bukan status live!)
  const schedRows = db
    .prepare(`
      SELECT j.id_jadwal, j.total_tagihan,
             COALESCE(SUM(CASE WHEN pa.status_verifikasi = 'Terverifikasi' AND date(pa.tgl_bayar) <= date(?) THEN al.total_dialokasikan ELSE 0 END), 0) AS paid_asof
      FROM jadwal_angsuran j
      JOIN pinjaman pj ON pj.id_pinjaman = j.id_pinjaman
      LEFT JOIN alokasi_pembayaran al ON al.id_jadwal = j.id_jadwal
      LEFT JOIN pembayaran_angsuran pa ON pa.id_pembayaran = al.id_pembayaran
      WHERE pj.status_pencairan = 'Dicairkan'
        AND date(pj.tgl_pencairan) <= date(?)
        AND date(j.tgl_jatuh_tempo) <= date(?)
      GROUP BY j.id_jadwal
    `)
    .all(periodeAkhir, periodeAkhir, periodeAkhir) as Array<{ id_jadwal: number; total_tagihan: number; paid_asof: number }>;

  let tertunda = 0;
  let parsial = 0;
  let sisa_total = 0;
  for (const sr of schedRows) {
    const rem = Math.max(0, round2(Number(sr.total_tagihan) - Number(sr.paid_asof)));
    if (rem > 0.005) {
      sisa_total = round2(sisa_total + rem);
      if (Number(sr.paid_asof) > 0.005) parsial += 1;
      else tertunda += 1;
    }
  }

  const penarikanRow = db
    .prepare(`
      SELECT COALESCE(SUM(nominal), 0) AS total
      FROM transaksi_simpanan
      WHERE jenis_transaksi = 'Penarikan' AND status_verifikasi = 'Terverifikasi'
        AND date(tgl_transaksi) BETWEEN date(?) AND date(?)
    `)
    .get(periodeAwal, periodeAkhir) as { total: number };
  const total_penarikan = round2(Number(penarikanRow?.total || 0));

  const cash = getCashSummary(periodeAwal, periodeAkhir);

  // Rekonsiliasi menyeluruh:
  // 1) Saldo kas akhir == kas awal + penerimaan - pengeluaran
  // 2) Seluruh transaksi simpanan, angsuran, & pencairan terverifikasi memiliki id_transaksi_kas
  //    yang benar-benar Terverifikasi, belum dibalik, dan nominalnya cocok!
  const badSimp = db
    .prepare(`
      SELECT COUNT(*) AS cnt
      FROM (
        SELECT ts.id_transaksi_kas,
               SUM(ts.nominal) AS total_src,
               MIN(ts.jenis_transaksi) AS min_jenis,
               MAX(ts.jenis_transaksi) AS max_jenis
        FROM transaksi_simpanan ts
        WHERE ts.status_verifikasi = 'Terverifikasi' AND date(ts.tgl_transaksi) <= date(?)
        GROUP BY ts.id_transaksi_kas
      ) grp
      LEFT JOIN transaksi_kas tk ON tk.id_transaksi_kas = grp.id_transaksi_kas
      WHERE grp.id_transaksi_kas IS NULL
         OR tk.id_transaksi_kas IS NULL
         OR tk.status_verifikasi != 'Terverifikasi'
         OR grp.min_jenis != grp.max_jenis
         OR (grp.min_jenis = 'Setoran' AND tk.jenis_transaksi != 'Penerimaan')
         OR (grp.min_jenis = 'Penarikan' AND tk.jenis_transaksi != 'Pengeluaran')
         OR ABS(tk.nominal - grp.total_src) > 0.01
         OR EXISTS (SELECT 1 FROM transaksi_kas rev WHERE rev.id_transaksi_asal = tk.id_transaksi_kas)
    `)
    .get(periodeAkhir) as { cnt: number };

  const badPay = db
    .prepare(`
      SELECT COUNT(*) AS cnt
      FROM pembayaran_angsuran pa
      LEFT JOIN transaksi_kas tk ON tk.id_transaksi_kas = pa.id_transaksi_kas
      WHERE pa.status_verifikasi = 'Terverifikasi' AND date(pa.tgl_bayar) <= date(?)
        AND (
          pa.id_transaksi_kas IS NULL
          OR tk.id_transaksi_kas IS NULL
          OR tk.status_verifikasi != 'Terverifikasi'
          OR tk.jenis_transaksi != 'Penerimaan'
          OR ABS(tk.nominal - pa.total_dibayar) > 0.01
          OR EXISTS (SELECT 1 FROM transaksi_kas rev WHERE rev.id_transaksi_asal = tk.id_transaksi_kas)
        )
    `)
    .get(periodeAkhir) as { cnt: number };

  const badLoan = db
    .prepare(`
      SELECT COUNT(*) AS cnt
      FROM pinjaman pj
      LEFT JOIN transaksi_kas tk ON tk.id_transaksi_kas = pj.id_transaksi_kas
      WHERE pj.status_pencairan = 'Dicairkan' AND date(pj.tgl_pencairan) <= date(?)
        AND (
          pj.id_transaksi_kas IS NULL
          OR tk.id_transaksi_kas IS NULL
          OR tk.status_verifikasi != 'Terverifikasi'
          OR tk.jenis_transaksi != 'Pengeluaran'
          OR ABS(tk.nominal - pj.jumlah_disetujui) > 0.01
          OR EXISTS (SELECT 1 FROM transaksi_kas rev WHERE rev.id_transaksi_asal = tk.id_transaksi_kas)
        )
    `)
    .get(periodeAkhir) as { cnt: number };

  const mathBalanced =
    Math.abs(cash.saldo_kas - (cash.saldo_kas_awal + cash.total_penerimaan - cash.total_pengeluaran)) < 0.01;
  const allLinked =
    Number(badSimp.cnt) === 0 && Number(badPay.cnt) === 0 && Number(badLoan.cnt) === 0;
  const status_rekonsiliasi: 'Seimbang' | 'Perlu Pemeriksaan' =
    mathBalanced && allLinked ? 'Seimbang' : 'Perlu Pemeriksaan';

  return {
    periode_awal: periodeAwal,
    periode_akhir: periodeAkhir,
    jml_anggota_aktif: Number(activeMembersRow?.cnt || 0),
    total_simpanan_pokok,
    total_simpanan_wajib,
    total_simpanan_sukarela,
    total_simpanan,
    pinjaman_dicairkan_periode,
    piutang_akhir,
    total_angsuran_masuk,
    angsuran_tertunda: tertunda,
    angsuran_parsial: parsial,
    nilai_sisa_tagihan: sisa_total,
    saldo_kas_awal: cash.saldo_kas_awal,
    total_penerimaan: cash.total_penerimaan,
    total_pengeluaran: cash.total_pengeluaran,
    saldo_kas: cash.saldo_kas,
    total_penarikan,
    status_rekonsiliasi,
    unlinked_counts: {
      simpanan: Number(badSimp.cnt),
      pembayaran: Number(badPay.cnt),
      pencairan: Number(badLoan.cnt),
    },
  };
}

export function terbilang(n: number): string {
  const num = Math.floor(Math.abs(n));
  if (num === 0) return 'Nol Rupiah';
  const words = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas'];
  const convert = (x: number): string => {
    if (x < 12) return words[x];
    if (x < 20) return `${convert(x - 10)} Belas`;
    if (x < 100) return `${convert(Math.floor(x / 10))} Puluh${x % 10 ? ` ${convert(x % 10)}` : ''}`;
    if (x < 200) return `Seratus${x % 100 ? ` ${convert(x % 100)}` : ''}`;
    if (x < 1000) return `${convert(Math.floor(x / 100))} Ratus${x % 100 ? ` ${convert(x % 100)}` : ''}`;
    if (x < 2000) return `Seribu${x % 1000 ? ` ${convert(x % 1000)}` : ''}`;
    if (x < 1000000) return `${convert(Math.floor(x / 1000))} Ribu${x % 1000 ? ` ${convert(x % 1000)}` : ''}`;
    if (x < 1000000000) return `${convert(Math.floor(x / 1000000))} Juta${x % 1000000 ? ` ${convert(x % 1000000)}` : ''}`;
    return `${convert(Math.floor(x / 1000000000))} Miliar${x % 1000000000 ? ` ${convert(x % 1000000000)}` : ''}`;
  };
  return `${convert(num).trim()} Rupiah`;
}
