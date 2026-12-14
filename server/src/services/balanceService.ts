import { db } from '../db/database.js';
import { getPolicy } from './policyService.js';

export interface MemberBalance {
  no_anggota: string;
  nip: string;
  nama: string;
  kode_dept: string;
  nama_dept: string;
  jabatan: string;
  status_anggota: string;
  tgl_daftar: string;
  simpok: number;
  tot_simwaj: number;
  tot_simsuk: number;
  saldo_simpanan: number;
  plafon_maksimal: number;
  total_pinjaman_aktif: number;
  sisa_pinjaman: number;
}

export interface CooperativeBalanceSummary {
  total_simpok: number;
  total_simwaj: number;
  total_simsuk: number;
  total_simpanan: number;
  total_cicilan_masuk: number;
  total_pinjaman_dicairkan: number;
  saldo_kas_koperasi: number;
  total_sisa_piutang: number;
  jumlah_anggota_aktif: number;
  jumlah_pinjaman_aktif: number;
  total_sisa_cicilan_aktif: number;
  periode_simpanan_masuk?: number;
  periode_cicilan_masuk?: number;
  periode_pinjaman_dicairkan?: number;
}

export function terbilang(nilai: number): string {
  if (!Number.isFinite(nilai)) return 'Nol Rupiah';
  const n = Math.floor(Math.abs(nilai));
  if (n === 0) return 'Nol Rupiah';
  if (n > Number.MAX_SAFE_INTEGER) return 'Nominal Melebihi Batas';
  const satuan = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas'];

  const convert = (x: number): string => {
    if (x < 12) return satuan[x];
    if (x < 20) return `${convert(x - 10)} Belas`;
    if (x < 100) return `${convert(Math.floor(x / 10))} Puluh${x % 10 ? ' ' + convert(x % 10) : ''}`;
    if (x < 200) return `Seratus${x % 100 ? ' ' + convert(x % 100) : ''}`;
    if (x < 1000) return `${convert(Math.floor(x / 100))} Ratus${x % 100 ? ' ' + convert(x % 100) : ''}`;
    if (x < 2000) return `Seribu${x % 1000 ? ' ' + convert(x % 1000) : ''}`;
    if (x < 1000000) return `${convert(Math.floor(x / 1000))} Ribu${x % 1000 ? ' ' + convert(x % 1000) : ''}`;
    if (x < 1000000000) return `${convert(Math.floor(x / 1000000))} Juta${x % 1000000 ? ' ' + convert(x % 1000000) : ''}`;
    if (x < 1000000000000) return `${convert(Math.floor(x / 1000000000))} Miliar${x % 1000000000 ? ' ' + convert(x % 1000000000) : ''}`;
    return `${convert(Math.floor(x / 1000000000000))} Triliun${x % 1000000000000 ? ' ' + convert(x % 1000000000000) : ''}`;
  };

  return `${nilai < 0 ? 'Minus ' : ''}${convert(n).trim()} Rupiah`;
}

export function getMemberBalances(filter?: { no_anggota?: string; kode_dept?: string; periode?: string }): MemberBalance[] {
  const policy = getPolicy();
  const bounds = resolvePeriodBounds(filter?.periode);

  let query = `
    SELECT a.no_anggota, a.nip, a.tgl_daftar, a.status_anggota,
           p.nama, p.kode_dept, p.jabatan, d.nama_dept
    FROM anggota a
    JOIN pegawai p ON p.nip = a.nip
    JOIN departemen d ON d.kode_dept = p.kode_dept
    WHERE 1=1
  `;
  const params: string[] = [];
  if (filter?.no_anggota) {
    query += ' AND a.no_anggota = ?';
    params.push(filter.no_anggota);
  }
  if (filter?.kode_dept && filter.kode_dept !== 'ALL') {
    query += ' AND p.kode_dept = ?';
    params.push(filter.kode_dept);
  }
  if (bounds) {
    query += ' AND substr(a.tgl_daftar, 1, 10) <= ?';
    params.push(bounds.endDate);
  }
  query += ' ORDER BY a.no_anggota ASC';

  const members = db.prepare(query).all(...params) as Array<{
    no_anggota: string;
    nip: string;
    tgl_daftar: string;
    status_anggota: string;
    nama: string;
    kode_dept: string;
    jabatan: string;
    nama_dept: string;
  }>;

  const simpananRows = bounds
    ? (db
        .prepare(
          `SELECT no_anggota, kode_jenis, jumlah_setoran
           FROM simpanan
           WHERE status_verifikasi = 'Terverifikasi' AND substr(tgl_transaksi, 1, 10) <= ?`
        )
        .all(bounds.endDate) as Array<{
        no_anggota: string;
        kode_jenis: 'SP' | 'SW' | 'SS';
        jumlah_setoran: number;
      }>)
    : (db
        .prepare(`SELECT no_anggota, kode_jenis, jumlah_setoran FROM simpanan WHERE status_verifikasi = 'Terverifikasi'`)
        .all() as Array<{
        no_anggota: string;
        kode_jenis: 'SP' | 'SW' | 'SS';
        jumlah_setoran: number;
      }>);

  const pinjamanRows = bounds
    ? (db
        .prepare(`
          SELECT no_pinjaman, no_anggota, jumlah_pinjaman, status_pinjaman
          FROM pinjaman
          WHERE status_pinjaman IN ('Aktif/Dicairkan', 'Lunas')
            AND substr(COALESCE(tgl_pencairan, tgl_pengajuan), 1, 10) <= ?
        `)
        .all(bounds.endDate) as Array<{
        no_pinjaman: string;
        no_anggota: string;
        jumlah_pinjaman: number;
        status_pinjaman: string;
      }>)
    : (db
        .prepare(`
          SELECT no_pinjaman, no_anggota, jumlah_pinjaman, status_pinjaman
          FROM pinjaman
          WHERE status_pinjaman = 'Aktif/Dicairkan'
        `)
        .all() as Array<{
        no_pinjaman: string;
        no_anggota: string;
        jumlah_pinjaman: number;
        status_pinjaman: string;
      }>);

  const cicilanRows = bounds
    ? (db
        .prepare(`
          SELECT c.no_pinjaman, c.pokok_dibayar
          FROM cicilan c
          JOIN pinjaman p ON p.no_pinjaman = c.no_pinjaman
          WHERE c.status_cicilan = 'Lunas'
            AND p.status_pinjaman IN ('Aktif/Dicairkan', 'Lunas')
            AND substr(COALESCE(c.tgl_bayar, c.tgl_jatuh_tempo), 1, 10) <= ?
        `)
        .all(bounds.endDate) as Array<{
        no_pinjaman: string;
        pokok_dibayar: number;
      }>)
    : (db
        .prepare(`
          SELECT c.no_pinjaman, c.pokok_dibayar
          FROM cicilan c
          JOIN pinjaman p ON p.no_pinjaman = c.no_pinjaman
          WHERE c.status_cicilan = 'Lunas' AND p.status_pinjaman = 'Aktif/Dicairkan'
        `)
        .all() as Array<{
        no_pinjaman: string;
        pokok_dibayar: number;
      }>);

  const paidByLoan = new Map<string, number>();
  for (const c of cicilanRows) {
    paidByLoan.set(c.no_pinjaman, (paidByLoan.get(c.no_pinjaman) || 0) + Number(c.pokok_dibayar || 0));
  }

  return members.map((m) => {
    let simpok = 0;
    let tot_simwaj = 0;
    let tot_simsuk = 0;
    for (const s of simpananRows) {
      if (s.no_anggota !== m.no_anggota) continue;
      if (s.kode_jenis === 'SP') simpok += Number(s.jumlah_setoran);
      else if (s.kode_jenis === 'SW') tot_simwaj += Number(s.jumlah_setoran);
      else if (s.kode_jenis === 'SS') tot_simsuk += Number(s.jumlah_setoran);
    }
    const saldo_simpanan = simpok + tot_simwaj + tot_simsuk;
    const plafon_maksimal = Math.floor(saldo_simpanan * (policy.plafon_persen / 100));

    let total_pinjaman_aktif = 0;
    let sisa_pinjaman = 0;
    for (const pj of pinjamanRows) {
      if (pj.no_anggota !== m.no_anggota) continue;
      const paidPokok = paidByLoan.get(pj.no_pinjaman) || 0;
      const rem = Math.max(0, Number(pj.jumlah_pinjaman) - paidPokok);
      if (!bounds || rem > 0) {
        total_pinjaman_aktif += Number(pj.jumlah_pinjaman);
        sisa_pinjaman += rem;
      }
    }

    return {
      no_anggota: m.no_anggota,
      nip: m.nip,
      nama: m.nama,
      kode_dept: m.kode_dept,
      nama_dept: m.nama_dept,
      jabatan: m.jabatan,
      status_anggota: m.status_anggota,
      tgl_daftar: m.tgl_daftar,
      simpok,
      tot_simwaj,
      tot_simsuk,
      saldo_simpanan,
      plafon_maksimal,
      total_pinjaman_aktif,
      sisa_pinjaman,
    };
  });
}

export interface ParsedPeriod {
  ym: string;
  slash: string;
  compact: string;
  endDate: string;
}

export function parsePeriodStrict(periode?: string): ParsedPeriod | null {
  const clean = (periode || '').trim();
  if (!clean) return null;
  let year: number;
  let month: number;
  const slashMatch = clean.match(/^(\d{2})\/(\d{4})$/);
  const dashMatch = clean.match(/^(\d{4})-(\d{2})$/);
  if (slashMatch) {
    month = Number(slashMatch[1]);
    year = Number(slashMatch[2]);
  } else if (dashMatch) {
    year = Number(dashMatch[1]);
    month = Number(dashMatch[2]);
  } else {
    return null;
  }
  if (month < 1 || month > 12 || year < 2000) return null;
  const lastDay = new Date(year, month, 0).getDate();
  const mm = String(month).padStart(2, '0');
  return {
    ym: `${year}-${mm}`,
    slash: `${mm}/${year}`,
    compact: `${mm}${year}`,
    endDate: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

function resolvePeriodBounds(periode?: string): ParsedPeriod | null {
  return parsePeriodStrict(periode);
}

export function getCooperativeSummary(periode?: string): CooperativeBalanceSummary {
  const bounds = resolvePeriodBounds(periode);

  const simpananRows = bounds
    ? (db
        .prepare(
          `SELECT kode_jenis, jumlah_setoran, tgl_transaksi, periode_simpanan
           FROM simpanan
           WHERE status_verifikasi = 'Terverifikasi' AND substr(tgl_transaksi, 1, 10) <= ?`
        )
        .all(bounds.endDate) as Array<{
        kode_jenis: 'SP' | 'SW' | 'SS';
        jumlah_setoran: number;
        tgl_transaksi: string;
        periode_simpanan: string | null;
      }>)
    : (db
        .prepare(
          `SELECT kode_jenis, jumlah_setoran, tgl_transaksi, periode_simpanan
           FROM simpanan
           WHERE status_verifikasi = 'Terverifikasi'`
        )
        .all() as Array<{
        kode_jenis: 'SP' | 'SW' | 'SS';
        jumlah_setoran: number;
        tgl_transaksi: string;
        periode_simpanan: string | null;
      }>);

  let total_simpok = 0;
  let total_simwaj = 0;
  let total_simsuk = 0;
  let periode_simpanan_masuk = 0;
  for (const s of simpananRows) {
    const val = Number(s.jumlah_setoran);
    if (s.kode_jenis === 'SP') total_simpok += val;
    else if (s.kode_jenis === 'SW') total_simwaj += val;
    else if (s.kode_jenis === 'SS') total_simsuk += val;

    if (bounds && (s.tgl_transaksi?.slice(0, 7) === bounds.ym || s.periode_simpanan === bounds.slash)) {
      periode_simpanan_masuk += val;
    }
  }
  const total_simpanan = total_simpok + total_simwaj + total_simsuk;

  const cicilanPaid = bounds
    ? (db
        .prepare(`
          SELECT COALESCE(SUM(jumlah_dibayar), 0) AS total_masuk
          FROM cicilan
          WHERE status_cicilan = 'Lunas' AND substr(COALESCE(tgl_bayar, tgl_jatuh_tempo), 1, 10) <= ?
        `)
        .get(bounds.endDate) as { total_masuk: number })
    : (db
        .prepare(`
          SELECT COALESCE(SUM(jumlah_dibayar), 0) AS total_masuk
          FROM cicilan
          WHERE status_cicilan = 'Lunas'
        `)
        .get() as { total_masuk: number });

  const pinjamanDisbursed = bounds
    ? (db
        .prepare(`
          SELECT COALESCE(SUM(jumlah_pinjaman), 0) AS total_dicairkan
          FROM pinjaman
          WHERE status_pinjaman IN ('Aktif/Dicairkan', 'Lunas')
            AND substr(COALESCE(tgl_pencairan, tgl_pengajuan), 1, 10) <= ?
        `)
        .get(bounds.endDate) as { total_dicairkan: number })
    : (db
        .prepare(`
          SELECT COALESCE(SUM(jumlah_pinjaman), 0) AS total_dicairkan
          FROM pinjaman
          WHERE status_pinjaman IN ('Aktif/Dicairkan', 'Lunas')
        `)
        .get() as { total_dicairkan: number });

  const activeLoans = bounds
    ? (db
        .prepare(`
          SELECT no_pinjaman, jumlah_pinjaman, jumlah_cicilan_kali
          FROM pinjaman
          WHERE status_pinjaman IN ('Aktif/Dicairkan', 'Lunas')
            AND substr(COALESCE(tgl_pencairan, tgl_pengajuan), 1, 10) <= ?
        `)
        .all(bounds.endDate) as Array<{
        no_pinjaman: string;
        jumlah_pinjaman: number;
        jumlah_cicilan_kali: number;
      }>)
    : (db
        .prepare(`
          SELECT no_pinjaman, jumlah_pinjaman, jumlah_cicilan_kali
          FROM pinjaman
          WHERE status_pinjaman = 'Aktif/Dicairkan'
        `)
        .all() as Array<{
        no_pinjaman: string;
        jumlah_pinjaman: number;
        jumlah_cicilan_kali: number;
      }>);

  let total_sisa_piutang = 0;
  let total_sisa_cicilan_aktif = 0;
  let activeCountAtPeriod = 0;
  for (const loan of activeLoans) {
    const agg = bounds
      ? (db
          .prepare(`
            SELECT COALESCE(SUM(pokok_dibayar), 0) AS pokok_masuk,
                   COUNT(*) AS lunas_count
            FROM cicilan
            WHERE no_pinjaman = ? AND status_cicilan = 'Lunas'
              AND substr(COALESCE(tgl_bayar, tgl_jatuh_tempo), 1, 10) <= ?
          `)
          .get(loan.no_pinjaman, bounds.endDate) as { pokok_masuk: number; lunas_count: number })
      : (db
          .prepare(`
            SELECT COALESCE(SUM(pokok_dibayar), 0) AS pokok_masuk,
                   COUNT(*) AS lunas_count
            FROM cicilan
            WHERE no_pinjaman = ? AND status_cicilan = 'Lunas'
          `)
          .get(loan.no_pinjaman) as { pokok_masuk: number; lunas_count: number });

    const remPokok = Math.max(0, Number(loan.jumlah_pinjaman) - Number(agg.pokok_masuk));
    const remCount = Math.max(0, Number(loan.jumlah_cicilan_kali) - Number(agg.lunas_count));
    if (!bounds || (remPokok > 0 && remCount > 0)) {
      activeCountAtPeriod += 1;
      total_sisa_piutang += remPokok;
      total_sisa_cicilan_aktif += remCount;
    }
  }

  const anggotaAktif = bounds
    ? (db
        .prepare(`SELECT COUNT(*) AS cnt FROM anggota WHERE status_anggota = 'Aktif' AND substr(tgl_daftar, 1, 10) <= ?`)
        .get(bounds.endDate) as { cnt: number })
    : (db.prepare(`SELECT COUNT(*) AS cnt FROM anggota WHERE status_anggota = 'Aktif'`).get() as { cnt: number });

  const total_cicilan_masuk = Number(cicilanPaid.total_masuk || 0);
  const total_pinjaman_dicairkan = Number(pinjamanDisbursed.total_dicairkan || 0);
  const saldo_kas_koperasi = total_simpanan + total_cicilan_masuk - total_pinjaman_dicairkan;

  let periode_cicilan_masuk: number | undefined;
  let periode_pinjaman_dicairkan: number | undefined;
  if (bounds) {
    const pCic = db
      .prepare(`SELECT COALESCE(SUM(jumlah_dibayar), 0) AS v FROM cicilan WHERE status_cicilan = 'Lunas' AND substr(tgl_bayar, 1, 7) = ?`)
      .get(bounds.ym) as { v: number };
    const pPinj = db
      .prepare(`SELECT COALESCE(SUM(jumlah_pinjaman), 0) AS v FROM pinjaman WHERE status_pinjaman IN ('Aktif/Dicairkan', 'Lunas') AND substr(COALESCE(tgl_pencairan, tgl_pengajuan), 1, 7) = ?`)
      .get(bounds.ym) as { v: number };
    periode_cicilan_masuk = Number(pCic.v || 0);
    periode_pinjaman_dicairkan = Number(pPinj.v || 0);
  }

  return {
    total_simpok,
    total_simwaj,
    total_simsuk,
    total_simpanan,
    total_cicilan_masuk,
    total_pinjaman_dicairkan,
    saldo_kas_koperasi,
    total_sisa_piutang,
    jumlah_anggota_aktif: Number(anggotaAktif.cnt || 0),
    jumlah_pinjaman_aktif: bounds ? activeCountAtPeriod : activeLoans.length,
    total_sisa_cicilan_aktif,
    ...(bounds ? { periode_simpanan_masuk, periode_cicilan_masuk, periode_pinjaman_dicairkan } : {}),
  };
}

export function getLoanRemaining(no_pinjaman: string): {
  no_pinjaman: string;
  jumlah_pinjaman: number;
  tenor_bulan: number;
  nilai_cicilan: number;
  jumlah_cicilan_terbayar: number;
  sisa_jumlah_cicilan: number;
  pokok_terbayar: number;
  total_terbayar: number;
  sisa_pokok_pinjaman: number;
} | null {
  const loan = db.prepare(`
    SELECT no_pinjaman, jumlah_pinjaman, jumlah_cicilan_kali, nilai_cicilan
    FROM pinjaman WHERE no_pinjaman = ?
  `).get(no_pinjaman) as {
    no_pinjaman: string;
    jumlah_pinjaman: number;
    jumlah_cicilan_kali: number;
    nilai_cicilan: number;
  } | undefined;

  if (!loan) return null;

  const agg = db.prepare(`
    SELECT COUNT(*) AS paid_cnt,
           COALESCE(SUM(pokok_dibayar), 0) AS pokok_paid,
           COALESCE(SUM(jumlah_dibayar), 0) AS total_paid
    FROM cicilan
    WHERE no_pinjaman = ? AND status_cicilan = 'Lunas'
  `).get(no_pinjaman) as { paid_cnt: number; pokok_paid: number; total_paid: number };

  const paidCnt = Number(agg.paid_cnt || 0);
  const pokokPaid = Number(agg.pokok_paid || 0);
  const totalPaid = Number(agg.total_paid || 0);

  return {
    no_pinjaman: loan.no_pinjaman,
    jumlah_pinjaman: Number(loan.jumlah_pinjaman),
    tenor_bulan: Number(loan.jumlah_cicilan_kali),
    nilai_cicilan: Number(loan.nilai_cicilan),
    jumlah_cicilan_terbayar: paidCnt,
    sisa_jumlah_cicilan: Math.max(0, Number(loan.jumlah_cicilan_kali) - paidCnt),
    pokok_terbayar: pokokPaid,
    total_terbayar: totalPaid,
    sisa_pokok_pinjaman: Math.max(0, Number(loan.jumlah_pinjaman) - pokokPaid),
  };
}

export function getSixMonthChartSeries(no_anggota?: string): Array<{
  bulan: string;
  ym: string;
  simpanan: number;
  cicilan: number;
}> {
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const now = new Date();
  const months: Array<{ ym: string; bulan: string }> = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    months.push({ ym, bulan: monthNames[d.getMonth()] });
  }

  return months.map((m) => {
    const simpRow = no_anggota
      ? (db
          .prepare(
            `SELECT COALESCE(SUM(jumlah_setoran), 0) AS total
             FROM simpanan
             WHERE status_verifikasi = 'Terverifikasi' AND no_anggota = ? AND substr(tgl_transaksi, 1, 7) = ?`
          )
          .get(no_anggota, m.ym) as { total: number })
      : (db
          .prepare(
            `SELECT COALESCE(SUM(jumlah_setoran), 0) AS total
             FROM simpanan
             WHERE status_verifikasi = 'Terverifikasi' AND substr(tgl_transaksi, 1, 7) = ?`
          )
          .get(m.ym) as { total: number });

    const cicRow = no_anggota
      ? (db
          .prepare(`
            SELECT COALESCE(SUM(c.jumlah_dibayar), 0) AS total
            FROM cicilan c
            JOIN pinjaman p ON p.no_pinjaman = c.no_pinjaman
            WHERE p.no_anggota = ? AND c.status_cicilan = 'Lunas' AND substr(c.tgl_bayar, 1, 7) = ?
          `)
          .get(no_anggota, m.ym) as { total: number })
      : (db
          .prepare(`
            SELECT COALESCE(SUM(jumlah_dibayar), 0) AS total
            FROM cicilan
            WHERE status_cicilan = 'Lunas' AND substr(tgl_bayar, 1, 7) = ?
          `)
          .get(m.ym) as { total: number });

    return {
      bulan: m.bulan,
      ym: m.ym,
      simpanan: Number(simpRow?.total || 0),
      cicilan: Number(cicRow?.total || 0),
    };
  });
}
