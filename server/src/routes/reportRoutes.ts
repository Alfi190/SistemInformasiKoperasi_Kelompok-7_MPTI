import { Router } from 'express';
import ExcelJS from 'exceljs';
import { db, getTodayIso, isValidIsoDate, nextDocNumber, round2, runInTransaction } from '../db/database.js';
import { requireAuth, requireRole, type AuthedRequest } from '../middleware/auth.js';
import {
  computeOperationalReport,
  getLoanBalance,
  getMemberBalances,
  getMemberSavingsByType,
  terbilang,
} from '../services/balanceService.js';
import { getWithdrawalMeta } from '../services/fileMetaService.js';
import { broadcastRefresh } from '../services/notificationService.js';
import { getPolicy } from '../services/policyService.js';

const router = Router();

function safeExcelCell(val: unknown): unknown {
  if (typeof val === 'string' && /^[=+\-@\t\r]/.test(val)) {
    return `'${val}`;
  }
  return val ?? '';
}

function normalizeCode(raw: string): string {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^O[1-8]$/.test(c)) return `O-${c[1]}`;
  return raw.toUpperCase();
}

function formatPeriodeLabel(awal: string, akhir: string): string {
  const months = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];
  const parse = (iso: string) => {
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return iso;
    return `${Number(m[3])} ${months[Number(m[2]) - 1] || m[2]} ${m[1]}`;
  };
  return `${parse(awal)} s.d. ${parse(akhir)}`;
}

function getOfficialNames() {
  const pengurus = db.prepare(`SELECT nama FROM users WHERE role = 'Pengurus' AND status_user = 'Aktif' ORDER BY id_user ASC LIMIT 1`).get() as { nama: string } | undefined;
  const manajer = db.prepare(`SELECT nama FROM users WHERE role = 'Manajer' AND status_user = 'Aktif' ORDER BY id_user ASC LIMIT 1`).get() as { nama: string } | undefined;
  return {
    pengurusName: pengurus?.nama || 'Rina Kusuma',
    manajerName: manajer?.nama || 'Hendra Wijaya',
  };
}

function buildReportData(
  codeRaw: string,
  user: NonNullable<AuthedRequest['user']>,
  filters: { periode_awal?: string; periode_akhir?: string; id_anggota?: string; id_pinjaman?: string; no_transaksi?: string }
) {
  const code = normalizeCode(codeRaw);
  const isAnggota = user.role === 'Anggota';
  const targetMember = isAnggota ? user.id_anggota || -1 : filters.id_anggota && filters.id_anggota !== 'ALL' ? Number(filters.id_anggota) : undefined;
  const policy = getPolicy();
  const { pengurusName, manajerName } = getOfficialNames();

  const today = getTodayIso();
  const hasDateRange = Boolean(filters.periode_awal && filters.periode_akhir && isValidIsoDate(filters.periode_awal) && isValidIsoDate(filters.periode_akhir));
  const periodeAwal = filters.periode_awal && isValidIsoDate(filters.periode_awal) ? filters.periode_awal : `${today.slice(0, 7)}-01`;
  const periodeAkhir = filters.periode_akhir && isValidIsoDate(filters.periode_akhir) ? filters.periode_akhir : today;

  if (code === 'O-1') {
    const conds: string[] = [];
    const params: Array<string | number> = [];
    if (targetMember) {
      conds.push(`id_anggota = ?`);
      params.push(targetMember);
    }
    if (hasDateRange) {
      conds.push(`date(tgl_daftar) BETWEEN date(?) AND date(?)`);
      params.push(periodeAwal, periodeAkhir);
    }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const rows = db.prepare(`SELECT * FROM anggota ${where} ORDER BY no_anggota ASC`).all(...params) as Array<Record<string, unknown>>;
    const items: Array<Record<string, unknown>> = rows.map((m) => ({
      ...m,
      no_bukti: `KTA-${String(m.no_anggota)}`,
      tgl_terbit: String(m.tgl_aktif || m.tgl_daftar || today),
    }));
    return {
      status: 200,
      data: {
        code: 'O-1',
        title: 'Kartu dan Dokumen Keanggotaan',
        tanggal_cetak: today,
        policy,
        items,
        signatories: {
          left_label: 'Anggota',
          left_name: items.length === 1 ? String(items[0].nama_lengkap) : '-',
          right_label: 'Pengurus Koperasi',
          right_name: pengurusName,
        },
      },
    };
  }

  if (code === 'O-2') {
    let q = `
      SELECT d.*, b.no_daftar, b.periode, b.tgl_terbit, b.tgl_verifikasi, b.status_batch,
             a.no_anggota, a.nip, a.nama_lengkap, tk.no_transaksi AS no_kas
      FROM detail_potongan_gaji d
      JOIN batch_potongan_gaji b ON b.id_batch = d.id_batch
      JOIN anggota a ON a.id_anggota = d.id_anggota
      LEFT JOIN transaksi_kas tk ON tk.id_transaksi_kas = d.id_transaksi_kas
      WHERE b.status_batch = 'Diverifikasi'
    `;
    const params: Array<string | number> = [];
    if (targetMember) {
      q += ` AND d.id_anggota = ?`;
      params.push(targetMember);
    }
    if (hasDateRange) {
      q += ` AND date(COALESCE(d.tgl_transfer_kas, b.tgl_terbit)) BETWEEN date(?) AND date(?)`;
      params.push(periodeAwal, periodeAkhir);
    }
    q += ` ORDER BY b.periode DESC, a.no_anggota ASC`;
    const rows = db.prepare(q).all(...params) as Array<Record<string, unknown>>;
    const batchItems: Array<Record<string, unknown>> = rows.map((r) => {
      const asOf = String(r.tgl_transfer_kas || r.tgl_terbit || today);
      const idAgt = Number(r.id_anggota);
      const akum_pokok = getMemberSavingsByType(idAgt, 'Pokok', asOf);
      const akum_wajib = getMemberSavingsByType(idAgt, 'Wajib', asOf);
      const akum_sukarela = getMemberSavingsByType(idAgt, 'Sukarela', asOf);
      const angsuran_pinjaman = Math.max(
        0,
        round2(Number(r.jml_potongan || 0) - Number(r.simpanan_pokok || 0) - Number(r.simpanan_wajib || 0))
      );
      return {
        ...r,
        no_bukti: `BP-${String(r.no_daftar)}-${String(r.no_anggota)}`,
        tgl_catat: String(r.tgl_verifikasi || r.tgl_transfer_kas || r.tgl_terbit || today),
        status_verifikasi: String(r.status_batch === 'Diverifikasi' ? 'Terverifikasi' : r.status_batch),
        angsuran_pinjaman,
        akum_pokok,
        akum_wajib,
        saldo_simpanan: akum_pokok + akum_wajib + akum_sukarela,
      };
    });

    // Sertakan setoran Simpanan Pokok Tunai saat pendaftaran [I-1] (tidak lewat batch [I-2])
    let qDirectSp = `
      SELECT ts.*, a.no_anggota, a.nip, a.nama_lengkap, tk.no_transaksi AS no_kas
      FROM transaksi_simpanan ts
      JOIN anggota a ON a.id_anggota = ts.id_anggota
      LEFT JOIN transaksi_kas tk ON tk.id_transaksi_kas = ts.id_transaksi_kas
      WHERE ts.jenis_simpanan = 'Pokok'
        AND ts.jenis_transaksi = 'Setoran'
        AND ts.status_verifikasi = 'Terverifikasi'
        AND ts.id_detail_potongan IS NULL
    `;
    const directSpParams: Array<string | number> = [];
    if (targetMember) {
      qDirectSp += ` AND ts.id_anggota = ?`;
      directSpParams.push(targetMember);
    }
    if (hasDateRange) {
      qDirectSp += ` AND date(ts.tgl_transaksi) BETWEEN date(?) AND date(?)`;
      directSpParams.push(periodeAwal, periodeAkhir);
    }
    qDirectSp += ` ORDER BY ts.tgl_transaksi DESC, a.no_anggota ASC`;
    const directSpRows = db.prepare(qDirectSp).all(...directSpParams) as Array<Record<string, unknown>>;
    const directSpItems: Array<Record<string, unknown>> = directSpRows.map((r) => {
      const asOf = String(r.tgl_transaksi || today);
      const idAgt = Number(r.id_anggota);
      const akum_pokok = getMemberSavingsByType(idAgt, 'Pokok', asOf);
      const akum_wajib = getMemberSavingsByType(idAgt, 'Wajib', asOf);
      const akum_sukarela = getMemberSavingsByType(idAgt, 'Sukarela', asOf);
      const nominal = Number(r.nominal || 0);
      return {
        id_detail: null,
        id_anggota: idAgt,
        no_anggota: r.no_anggota,
        nip: r.nip,
        nama_lengkap: r.nama_lengkap,
        no_bukti: String(r.no_transaksi),
        no_daftar: String(r.no_referensi || 'Pendaftaran [I-1]'),
        periode: asOf.slice(0, 7),
        tgl_terbit: asOf,
        tgl_catat: String(r.tgl_verifikasi || asOf),
        simpanan_pokok: nominal,
        simpanan_wajib: 0,
        nilai_ditagihkan: nominal,
        nilai_diterima: nominal,
        status_potongan: 'Terlaksana',
        status_penerimaan: 'Diterima',
        status_verifikasi: `Terverifikasi (${String(r.cara_bayar || 'Tunai')} [I-1])`,
        no_kas: r.no_kas,
        akum_pokok,
        akum_wajib,
        saldo_simpanan: akum_pokok + akum_wajib + akum_sukarela,
      };
    });

    const items = [...batchItems, ...directSpItems].sort((a, b) => {
      const pCmp = String(b.periode || '').localeCompare(String(a.periode || ''));
      if (pCmp !== 0) return pCmp;
      const tCmp = String(b.tgl_catat || '').localeCompare(String(a.tgl_catat || ''));
      if (tCmp !== 0) return tCmp;
      return String(a.no_anggota || '').localeCompare(String(b.no_anggota || ''));
    });

    return {
      status: 200,
      data: {
        code: 'O-2',
        title: 'Bukti Potongan Simpanan Pokok dan Wajib',
        tanggal_cetak: today,
        policy,
        items,
        signatories: {
          left_label: 'Anggota',
          left_name: items.length === 1 ? String(items[0].nama_lengkap) : '-',
          right_label: 'Pengurus Koperasi',
          right_name: pengurusName,
        },
      },
    };
  }

  if (code === 'O-3') {
    let q = `
      SELECT ts.*, a.no_anggota, a.nip, a.nama_lengkap, tk.no_transaksi AS no_kas
      FROM transaksi_simpanan ts
      JOIN anggota a ON a.id_anggota = ts.id_anggota
      LEFT JOIN transaksi_kas tk ON tk.id_transaksi_kas = ts.id_transaksi_kas
      WHERE ts.jenis_simpanan = 'Sukarela' AND ts.jenis_transaksi = 'Setoran' AND ts.status_verifikasi = 'Terverifikasi'
    `;
    const params: Array<string | number> = [];
    if (targetMember) {
      q += ` AND ts.id_anggota = ?`;
      params.push(targetMember);
    }
    if (filters.no_transaksi) {
      q += ` AND ts.no_transaksi = ?`;
      params.push(filters.no_transaksi);
    } else if (hasDateRange) {
      q += ` AND date(ts.tgl_transaksi) BETWEEN date(?) AND date(?)`;
      params.push(periodeAwal, periodeAkhir);
    }
    q += ` ORDER BY ts.tgl_transaksi DESC, ts.id_transaksi DESC`;
    const rows = db.prepare(q).all(...params) as Array<Record<string, unknown>>;
    const items: Array<Record<string, unknown>> = rows.map((r) => {
      const asOf = String(r.tgl_transaksi);
      const idAgt = Number(r.id_anggota);
      const akum_sukarela = getMemberSavingsByType(idAgt, 'Sukarela', asOf);
      const saldo_total =
        getMemberSavingsByType(idAgt, 'Pokok', asOf) +
        getMemberSavingsByType(idAgt, 'Wajib', asOf) +
        akum_sukarela;
      return {
        ...r,
        no_kuitansi: `KWT-${String(r.no_transaksi)}`,
        tgl_kuitansi: asOf,
        terbilang: terbilang(Number(r.nominal)),
        akum_sukarela,
        saldo_total,
      };
    });
    return {
      status: 200,
      data: {
        code: 'O-3',
        title: 'Kuitansi Simpanan Sukarela',
        tanggal_cetak: today,
        policy,
        items,
        signatories: {
          left_label: 'Anggota (Penyetor)',
          left_name: items.length === 1 ? String(items[0].nama_lengkap) : '-',
          right_label: 'Pengurus Koperasi',
          right_name: pengurusName,
        },
      },
    };
  }

  if (code === 'O-4') {
    let q = `
      SELECT pj.*, pp.no_pengajuan, pp.id_anggota, pp.nominal_diajukan, pp.saldo_simpanan, pp.plafon, pp.gaji_bersih,
             pp.petugas_verifikasi AS petugas_pemeriksa, pp.tgl_verifikasi AS tgl_pemeriksaan, pp.tujuan,
             a.no_anggota, a.nama_lengkap, tk.no_transaksi AS no_kas
      FROM pinjaman pj
      JOIN pengajuan_pinjaman pp ON pp.id_pengajuan = pj.id_pengajuan
      JOIN anggota a ON a.id_anggota = pp.id_anggota
      LEFT JOIN transaksi_kas tk ON tk.id_transaksi_kas = pj.id_transaksi_kas
      WHERE 1=1
    `;
    const params: Array<string | number> = [];
    if (targetMember) {
      q += ` AND pp.id_anggota = ?`;
      params.push(targetMember);
    }
    if (filters.id_pinjaman) {
      q += ` AND pj.id_pinjaman = ?`;
      params.push(Number(filters.id_pinjaman));
    } else if (hasDateRange) {
      q += ` AND date(pj.tgl_keputusan) BETWEEN date(?) AND date(?)`;
      params.push(periodeAwal, periodeAkhir);
    }
    q += ` ORDER BY pj.id_pinjaman DESC`;
    const rows = db.prepare(q).all(...params) as Array<Record<string, unknown>>;
    const items: Array<Record<string, unknown>> = rows.map((p) => {
      const cntRow = db
        .prepare(`SELECT COUNT(*) AS cnt FROM jadwal_angsuran WHERE id_pinjaman = ?`)
        .get(Number(p.id_pinjaman)) as { cnt: number };
      return {
        ...p,
        id_jadwal_pinjaman: Number(cntRow.cnt) > 0 ? `JDW-${String(p.no_pinjaman)}` : null,
        jumlah_jadwal: Number(cntRow.cnt),
      };
    });
    return {
      status: 200,
      data: {
        code: 'O-4',
        title: 'Surat Keputusan Pinjaman',
        tanggal_cetak: today,
        policy,
        items,
        signatories: {
          left_label: 'Anggota (Penerima Dana)',
          left_name: items.length === 1 ? String(items[0].nama_lengkap) : '-',
          right_label: 'Manajer Koperasi',
          right_name: manajerName,
        },
      },
    };
  }

  if (code === 'O-5') {
    let q = `
      SELECT pa.*, pj.no_pinjaman, pj.jumlah_disetujui, pj.tenor_bulan, pj.status_pinjaman,
             a.no_anggota, a.nama_lengkap, tk.no_transaksi AS no_kas
      FROM pembayaran_angsuran pa
      JOIN pinjaman pj ON pj.id_pinjaman = pa.id_pinjaman
      JOIN anggota a ON a.id_anggota = pa.id_anggota
      LEFT JOIN transaksi_kas tk ON tk.id_transaksi_kas = pa.id_transaksi_kas
      WHERE pa.status_verifikasi = 'Terverifikasi'
    `;
    const params: Array<string | number> = [];
    if (targetMember) {
      q += ` AND pa.id_anggota = ?`;
      params.push(targetMember);
    }
    if (filters.no_transaksi) {
      q += ` AND pa.no_bukti = ?`;
      params.push(filters.no_transaksi);
    } else if (hasDateRange) {
      q += ` AND date(pa.tgl_bayar) BETWEEN date(?) AND date(?)`;
      params.push(periodeAwal, periodeAkhir);
    }
    q += ` ORDER BY pa.tgl_bayar DESC, pa.id_pembayaran DESC`;
    const rows = db.prepare(q).all(...params) as Array<Record<string, unknown>>;
    const items: Array<Record<string, unknown>> = rows.map((r) => {
      const rem = getLoanBalance(Number(r.id_pinjaman), String(r.tgl_bayar));
      const alokasi = db
        .prepare(`
          SELECT al.*, j.angsuran_ke, j.sisa_tagihan, j.status_realisasi
          FROM alokasi_pembayaran al
          JOIN jadwal_angsuran j ON j.id_jadwal = al.id_jadwal
          WHERE al.id_pembayaran = ?
          ORDER BY j.angsuran_ke ASC
        `)
        .all(Number(r.id_pembayaran));
      return {
        ...r,
        no_kuitansi: `KWT-${String(r.no_bukti)}`,
        jumlah_dibayar: Number(r.total_dibayar),
        id_transaksi_sumber: String(r.no_referensi || r.no_bukti),
        terbilang: terbilang(Number(r.total_dibayar)),
        alokasi,
        sisa_angsuran: rem?.sisa_angsuran ?? 0,
        sisa_pokok: rem?.sisa_pokok ?? 0,
        sisa_jasa: rem?.sisa_jasa ?? 0,
        jatuh_tempo_berikutnya: rem?.jatuh_tempo_berikutnya ?? null,
      };
    });
    return {
      status: 200,
      data: {
        code: 'O-5',
        title: 'Kuitansi Angsuran',
        tanggal_cetak: today,
        policy,
        items,
        signatories: {
          left_label: 'Anggota',
          left_name: items.length === 1 ? String(items[0].nama_lengkap) : '-',
          right_label: 'Pengurus Koperasi',
          right_name: pengurusName,
        },
      },
    };
  }

  if (code === 'O-6') {
    let q = `
      SELECT ts.*, a.no_anggota, a.nama_lengkap, tk.no_transaksi AS no_kas
      FROM transaksi_simpanan ts
      JOIN anggota a ON a.id_anggota = ts.id_anggota
      LEFT JOIN transaksi_kas tk ON tk.id_transaksi_kas = ts.id_transaksi_kas
      WHERE ts.jenis_transaksi = 'Penarikan' AND ts.status_verifikasi = 'Terverifikasi'
    `;
    const params: Array<string | number> = [];
    if (targetMember) {
      q += ` AND ts.id_anggota = ?`;
      params.push(targetMember);
    }
    if (filters.no_transaksi) {
      q += ` AND ts.no_transaksi = ?`;
      params.push(filters.no_transaksi);
    } else if (hasDateRange) {
      q += ` AND date(ts.tgl_transaksi) BETWEEN date(?) AND date(?)`;
      params.push(periodeAwal, periodeAkhir);
    }
    q += ` ORDER BY ts.tgl_transaksi DESC, ts.id_transaksi DESC`;
    const rows = db.prepare(q).all(...params) as Array<Record<string, unknown>>;
    const items: Array<Record<string, unknown>> = rows.map((r) => {
      const asOf = String(r.tgl_transaksi);
      const idAgt = Number(r.id_anggota);
      const jenis = String(r.jenis_simpanan) as 'Pokok' | 'Wajib' | 'Sukarela';
      const saldo_simpanan = getMemberSavingsByType(idAgt, jenis, asOf);
      const saldo_total =
        getMemberSavingsByType(idAgt, 'Pokok', asOf) +
        getMemberSavingsByType(idAgt, 'Wajib', asOf) +
        getMemberSavingsByType(idAgt, 'Sukarela', asOf);
      return {
        ...r,
        no_bukti: `BTR-${String(r.no_transaksi)}`,
        tgl_penarikan: asOf,
        cara_terima: String(r.cara_bayar),
        bank_tujuan: r.bank_asal ? String(r.bank_asal) : null,
        no_rekening_tujuan: r.no_referensi ? String(r.no_referensi) : null,
        keperluan: getWithdrawalMeta(String(r.no_transaksi))?.keperluan || null,
        terbilang: terbilang(Number(r.nominal)),
        saldo_simpanan,
        saldo_total,
      };
    });
    return {
      status: 200,
      data: {
        code: 'O-6',
        title: 'Dana dan Bukti Penarikan Simpanan',
        tanggal_cetak: today,
        policy,
        items,
        signatories: {
          left_label: 'Anggota (Penarik)',
          left_name: items.length === 1 ? String(items[0].nama_lengkap) : '-',
          right_label: 'Pengurus Koperasi',
          right_name: pengurusName,
        },
      },
    };
  }

  if (code === 'O-7') {
    let q = `
      SELECT p.*, a.no_anggota, a.nip, a.nama_lengkap
      FROM perubahan_data_anggota p
      JOIN anggota a ON a.id_anggota = p.id_anggota
      WHERE p.status_verifikasi IN ('Terverifikasi', 'Ditolak')
    `;
    const params: Array<string | number> = [];
    if (targetMember) {
      q += ` AND p.id_anggota = ?`;
      params.push(targetMember);
    }
    if (hasDateRange) {
      q += ` AND date(p.tgl_perubahan) BETWEEN date(?) AND date(?)`;
      params.push(periodeAwal, periodeAkhir);
    }
    q += ` ORDER BY p.id_perubahan DESC`;
    const rows = db.prepare(q).all(...params) as Array<Record<string, unknown>>;
    const items: Array<Record<string, unknown>> = rows.map((p) => ({
      ...p,
      no_konfirmasi: `KNF-${String(p.no_perubahan)}`,
      tgl_konfirmasi: String(p.tgl_verifikasi || p.tgl_perubahan || today),
    }));
    return {
      status: 200,
      data: {
        code: 'O-7',
        title: 'Formulir Konfirmasi Perubahan Data',
        tanggal_cetak: today,
        policy,
        items,
        signatories: {
          left_label: 'Anggota',
          left_name: items.length === 1 ? String(items[0].nama_lengkap) : '-',
          right_label: 'Pengurus Koperasi',
          right_name: pengurusName,
        },
      },
    };
  }

  if (code === 'O-8') {
    if (isAnggota) {
      return { status: 403, error: 'Laporan Operasional [O-8] hanya untuk Manajer dan Pengurus.' };
    }
    const summary = computeOperationalReport(periodeAwal, periodeAkhir);
    const label_periode = formatPeriodeLabel(periodeAwal, periodeAkhir);
    const no_laporan = `LOK-${periodeAwal.slice(0, 4)}-PREVIEW`;
    return {
      status: 200,
      data: {
        code: 'O-8',
        title: 'Laporan Operasional Koperasi',
        no_laporan,
        label_periode,
        tanggal_cetak: today,
        policy,
        summary: { ...summary, no_laporan, label_periode, tgl_cetak: today },
        items: [],
        signatories: {
          left_label: 'Pengurus Koperasi',
          left_name: pengurusName,
          right_label: 'Manajer Koperasi',
          right_name: manajerName,
        },
      },
    };
  }

  return { status: 400, error: `Kode dokumen '${codeRaw}' tidak dikenali (gunakan O-1 s.d. O-8).` };
}

router.get('/data/:code', requireAuth, (req: AuthedRequest, res) => {
  const { periode_awal, periode_akhir, id_anggota, id_pinjaman, no_transaksi } = req.query as Record<string, string | undefined>;
  const result = buildReportData(String(req.params.code), req.user!, {
    periode_awal,
    periode_akhir,
    id_anggota,
    id_pinjaman,
    no_transaksi,
  });
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result.data);
});

// [O-8] List saved snapshots
router.get('/o8/history', requireAuth, requireRole('Pengurus', 'Manajer'), (_req, res) => {
  const rows = db.prepare(`SELECT * FROM laporan_operasional ORDER BY id_laporan DESC`).all();
  res.json({ laporan: rows });
});

// [O-8] View a specific saved snapshot in DocumentModal / PDF
router.get('/o8/:id', requireAuth, requireRole('Pengurus', 'Manajer'), (req, res) => {
  const idLaporan = Number(req.params.id);
  const lap = db.prepare(`SELECT * FROM laporan_operasional WHERE id_laporan = ?`).get(idLaporan) as
    | Record<string, unknown>
    | undefined;
  if (!lap) {
    res.status(404).json({ error: 'Snapshot laporan operasional tidak ditemukan.' });
    return;
  }
  const label_periode = formatPeriodeLabel(String(lap.periode_awal), String(lap.periode_akhir));
  const { pengurusName, manajerName } = getOfficialNames();
  res.json({
    code: 'O-8',
    title: 'Laporan Operasional Koperasi',
    no_laporan: String(lap.no_laporan),
    label_periode,
    tanggal_cetak: String(lap.tgl_cetak || getTodayIso()),
    policy: getPolicy(),
    summary: { ...lap, label_periode },
    items: [],
    signatories: {
      left_label: 'Pengurus Koperasi',
      left_name: String(lap.dibuat_oleh || pengurusName),
      right_label: 'Manajer Koperasi',
      right_name: String(lap.disahkan_oleh || manajerName),
    },
  });
});

// [O-8] Pengurus saves snapshot
router.post('/o8/simpan', requireAuth, requireRole('Pengurus'), (req: AuthedRequest, res) => {
  const { periode_awal, periode_akhir } = (req.body || {}) as { periode_awal?: string; periode_akhir?: string };
  const today = getTodayIso();
  const awal = (periode_awal || `${today.slice(0, 7)}-01`).trim();
  const akhir = (periode_akhir || today).trim();

  if (!isValidIsoDate(awal) || !isValidIsoDate(akhir)) {
    res.status(400).json({ error: 'Format tanggal periode wajib YYYY-MM-DD.' });
    return;
  }
  if (akhir < awal) {
    res.status(400).json({ error: 'Tanggal periode akhir tidak boleh lebih awal dari periode awal.' });
    return;
  }

  let r: ReturnType<typeof computeOperationalReport> | null = null;
  let noLaporan = '';
  let idLaporan = 0;
  const year = String(new Date().getFullYear());

  runInTransaction(() => {
    r = computeOperationalReport(awal, akhir);
    noLaporan = nextDocNumber('laporan_operasional', 'no_laporan', `LOK-${year}-`, 4);

    const info = db
      .prepare(`
        INSERT INTO laporan_operasional (
          no_laporan, periode_awal, periode_akhir, jml_anggota_aktif,
          total_simpanan_pokok, total_simpanan_wajib, total_simpanan_sukarela, total_simpanan,
          pinjaman_dicairkan_periode, piutang_akhir, total_angsuran_masuk,
          angsuran_tertunda, angsuran_parsial, nilai_sisa_tagihan,
          saldo_kas_awal, total_penerimaan, total_pengeluaran, saldo_kas, total_penarikan,
          status_rekonsiliasi, status_pengesahan, dibuat_oleh
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Perlu Perbaikan', ?)
      `)
      .run(
        noLaporan,
        r.periode_awal,
        r.periode_akhir,
        r.jml_anggota_aktif,
        r.total_simpanan_pokok,
        r.total_simpanan_wajib,
        r.total_simpanan_sukarela,
        r.total_simpanan,
        r.pinjaman_dicairkan_periode,
        r.piutang_akhir,
        r.total_angsuran_masuk,
        r.angsuran_tertunda,
        r.angsuran_parsial,
        r.nilai_sisa_tagihan,
        r.saldo_kas_awal,
        r.total_penerimaan,
        r.total_pengeluaran,
        r.saldo_kas,
        r.total_penarikan,
        r.status_rekonsiliasi,
        req.user!.nama
      );
    idLaporan = Number(info.lastInsertRowid);
  });

  broadcastRefresh({
    judul: 'Snapshot Laporan [O-8] Dibuat',
    pesan: `${noLaporan} (${awal} s.d. ${akhir}) siap diperiksa Manajer. Rekonsiliasi: ${r!.status_rekonsiliasi}.`,
    tipe: r!.status_rekonsiliasi === 'Seimbang' ? 'info' : 'warning',
    kategori: 'LAPORAN',
    target_nav: 'laporan',
    referensi_id: noLaporan,
    roles: ['Manajer'],
  });

  res.status(201).json({
    message: `Laporan operasional ${noLaporan} disimpan (Status rekonsiliasi: ${r!.status_rekonsiliasi}).`,
    id_laporan: idLaporan,
    no_laporan: noLaporan,
    summary: r,
  });
});

// [O-8] Manajer approves / marks perlu perbaikan (STRICT: recompute live reconciliation & never reopen Disahkan!)
router.post('/o8/:id/pengesahan', requireAuth, requireRole('Manajer'), (req: AuthedRequest, res) => {
  const idLaporan = Number(req.params.id);
  const { status_pengesahan } = req.body as { status_pengesahan?: 'Disahkan' | 'Perlu Perbaikan' };
  if (!status_pengesahan || !['Disahkan', 'Perlu Perbaikan'].includes(status_pengesahan)) {
    res.status(400).json({ error: 'Status pengesahan wajib Disahkan atau Perlu Perbaikan.' });
    return;
  }

  const today = getTodayIso();
  let noLaporan = '';

  runInTransaction(() => {
    const lap = db.prepare(`SELECT * FROM laporan_operasional WHERE id_laporan = ?`).get(idLaporan) as
      | {
          id_laporan: number;
          no_laporan: string;
          periode_awal: string;
          periode_akhir: string;
          status_rekonsiliasi: string;
          status_pengesahan: string;
        }
      | undefined;
    if (!lap) {
      throw Object.assign(new Error('Laporan operasional tidak ditemukan.'), { status: 404 });
    }
    noLaporan = lap.no_laporan;

    if (lap.status_pengesahan === 'Disahkan' && status_pengesahan === 'Perlu Perbaikan') {
      throw Object.assign(
        new Error(`Laporan ${lap.no_laporan} sudah Disahkan dan mengunci periode tersebut; tidak dapat dibuka kembali.`),
        { status: 400 }
      );
    }

    if (status_pengesahan === 'Disahkan') {
      const live = computeOperationalReport(lap.periode_awal, lap.periode_akhir);
      if (live.status_rekonsiliasi !== 'Seimbang') {
        throw Object.assign(
          new Error(
            `Laporan ${lap.no_laporan} tidak dapat Disahkan karena hasil rekonsiliasi terkini masih '${live.status_rekonsiliasi}'.`
          ),
          { status: 400 }
        );
      }

      const upd = db
        .prepare(`
          UPDATE laporan_operasional
          SET jml_anggota_aktif = ?,
              total_simpanan_pokok = ?,
              total_simpanan_wajib = ?,
              total_simpanan_sukarela = ?,
              total_simpanan = ?,
              pinjaman_dicairkan_periode = ?,
              piutang_akhir = ?,
              total_angsuran_masuk = ?,
              angsuran_tertunda = ?,
              angsuran_parsial = ?,
              nilai_sisa_tagihan = ?,
              saldo_kas_awal = ?,
              total_penerimaan = ?,
              total_pengeluaran = ?,
              saldo_kas = ?,
              total_penarikan = ?,
              status_rekonsiliasi = ?,
              status_pengesahan = 'Disahkan',
              tgl_pengesahan = ?,
              disahkan_oleh = ?
          WHERE id_laporan = ? AND status_pengesahan != 'Disahkan'
        `)
        .run(
          live.jml_anggota_aktif,
          live.total_simpanan_pokok,
          live.total_simpanan_wajib,
          live.total_simpanan_sukarela,
          live.total_simpanan,
          live.pinjaman_dicairkan_periode,
          live.piutang_akhir,
          live.total_angsuran_masuk,
          live.angsuran_tertunda,
          live.angsuran_parsial,
          live.nilai_sisa_tagihan,
          live.saldo_kas_awal,
          live.total_penerimaan,
          live.total_pengeluaran,
          live.saldo_kas,
          live.total_penarikan,
          live.status_rekonsiliasi,
          today,
          req.user!.nama,
          idLaporan
        );
      if (Number(upd.changes) !== 1) {
        throw Object.assign(new Error(`Laporan ${lap.no_laporan} sudah Disahkan oleh permintaan lain.`), { status: 409 });
      }
      return;
    }

    db.prepare(`
      UPDATE laporan_operasional
      SET status_pengesahan = 'Perlu Perbaikan', tgl_pengesahan = NULL, disahkan_oleh = NULL
      WHERE id_laporan = ? AND status_pengesahan != 'Disahkan'
    `).run(idLaporan);
  });

  broadcastRefresh({
    judul: status_pengesahan === 'Disahkan' ? 'Laporan [O-8] Disahkan' : 'Laporan [O-8] Perlu Perbaikan',
    pesan: `${noLaporan} dinyatakan ${status_pengesahan} oleh Manajer.`,
    tipe: status_pengesahan === 'Disahkan' ? 'success' : 'warning',
    kategori: 'LAPORAN',
    target_nav: 'laporan',
    referensi_id: noLaporan,
    roles: ['Pengurus'],
  });

  res.json({ message: `Status laporan ${noLaporan} diperbarui menjadi '${status_pengesahan}'.` });
});

// Excel export
router.get('/export/excel', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const rawCode = String(req.query.code || 'O-8');
    const code = normalizeCode(rawCode);
    const result = buildReportData(code, req.user!, {
      periode_awal: req.query.periode_awal as string | undefined,
      periode_akhir: req.query.periode_akhir as string | undefined,
      id_anggota: req.query.id_anggota as string | undefined,
    });
    if (result.status !== 200 || !result.data) {
      res.status(result.status).json({ error: result.error || 'Gagal ekspor Excel.' });
      return;
    }

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(code);
    const payload = result.data as Record<string, unknown>;
    const policy = getPolicy();

    ws.addRow([safeExcelCell(policy.kop_surat.nama_koperasi)]);
    ws.addRow([safeExcelCell(`[${code}] ${String(payload.title || '')}`)]);
    ws.addRow([`Tanggal Cetak: ${getTodayIso()}`]);
    ws.addRow([]);

    if (code === 'O-8') {
      const s = payload.summary as Record<string, unknown>;
      ws.addRow(['Bagian', 'Komponen', 'Nilai']);
      ws.addRow(['A', 'Anggota Aktif', s.jml_anggota_aktif]);
      ws.addRow(['B', 'Total Simpanan Pokok', s.total_simpanan_pokok]);
      ws.addRow(['B', 'Total Simpanan Wajib', s.total_simpanan_wajib]);
      ws.addRow(['B', 'Total Simpanan Sukarela', s.total_simpanan_sukarela]);
      ws.addRow(['B', 'Total Simpanan Anggota', s.total_simpanan]);
      ws.addRow(['C', 'Pinjaman Dicairkan Periode', s.pinjaman_dicairkan_periode]);
      ws.addRow(['C', 'Piutang Pinjaman Akhir', s.piutang_akhir]);
      ws.addRow(['D', 'Angsuran Masuk Periode', s.total_angsuran_masuk]);
      ws.addRow(['D', 'Angsuran Belum Terlaksana', s.angsuran_tertunda]);
      ws.addRow(['D', 'Angsuran Parsial', s.angsuran_parsial]);
      ws.addRow(['D', 'Nilai Sisa Tagihan', s.nilai_sisa_tagihan]);
      ws.addRow(['E', 'Total Penarikan Simpanan', s.total_penarikan]);
      ws.addRow(['F', 'Saldo Kas Awal', s.saldo_kas_awal]);
      ws.addRow(['F', 'Total Penerimaan Kas', s.total_penerimaan]);
      ws.addRow(['F', 'Total Pengeluaran Kas', s.total_pengeluaran]);
      ws.addRow(['F', 'Saldo Kas Akhir', s.saldo_kas]);
      ws.addRow(['Audit', 'Status Rekonsiliasi', s.status_rekonsiliasi]);
    } else {
      const items = (payload.items as Array<Record<string, unknown>>) || [];
      if (items.length > 0) {
        const keys = Object.keys(items[0]).filter((k) => typeof items[0][k] !== 'object');
        ws.addRow(keys);
        for (const r of items) ws.addRow(keys.map((k) => safeExcelCell(r[k])));
      } else {
        ws.addRow(['Tidak ada data untuk filter ini.']);
      }
    }

    ws.columns.forEach((col) => {
      col.width = 22;
    });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Laporan_${code}_Koperasi_PT_ABC.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    if (!res.headersSent) next(err);
    else res.end();
  }
});

export default router;
