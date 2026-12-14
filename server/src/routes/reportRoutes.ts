import { Router } from 'express';
import ExcelJS from 'exceljs';
import { db } from '../db/database.js';
import { requireAuth, requireRole, type AuthedRequest, type UserRole } from '../middleware/auth.js';
import { getCooperativeSummary, getLoanRemaining, getMemberBalances, parsePeriodStrict, terbilang } from '../services/balanceService.js';
import { recordLog } from '../services/logService.js';
import { notifyRole } from '../services/notificationService.js';
import { getPolicy } from '../services/policyService.js';

const router = Router();

const ALLOWED_REPORTS_BY_ROLE: Record<UserRole, string[]> = {
  Petugas: ['O1', 'O2', 'O3', 'O2-O3', 'O4', 'O5', 'O6', 'O7', 'O8'],
  Pimpinan: ['O1', 'O2', 'O3', 'O2-O3', 'O4', 'O5', 'O6', 'O7', 'O8', 'O9', 'AUDIT'],
  Anggota: ['O1', 'O2', 'O3', 'O2-O3', 'O4', 'O5', 'O6', 'O7', 'O8'],
};

function getCurrentPeriodeStr(): string {
  const now = new Date();
  return `${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
}
function getOfficialStaffNames(): { petugasName: string; pimpinanName: string } {
  const petugasRow = db
    .prepare(`SELECT nama_petugas FROM petugas WHERE peran = 'Petugas' ORDER BY id_petugas ASC LIMIT 1`)
    .get() as { nama_petugas: string } | undefined;
  const pimpinanRow = db
    .prepare(`SELECT nama_petugas FROM petugas WHERE peran = 'Pimpinan' ORDER BY id_petugas ASC LIMIT 1`)
    .get() as { nama_petugas: string } | undefined;

  return {
    petugasName: petugasRow?.nama_petugas || 'Rina Kusuma',
    pimpinanName: pimpinanRow?.nama_petugas || 'Hendra Wijaya',
  };
}

function buildReportPayload(
  code: string,
  user: NonNullable<AuthedRequest['user']>,
  filters: {
    periode?: string;
    kode_dept?: string;
    no_anggota?: string;
    no_pinjaman?: string;
    no_transaksi?: string;
  }
) {
  const policy = getPolicy();
  const isAnggota = user.role === 'Anggota';
  const scopedAnggota = isAnggota ? user.no_anggota || '__NONE__' : filters.no_anggota;
  const upperCode = code.toUpperCase();

  const allowed = ALLOWED_REPORTS_BY_ROLE[user.role] || [];
  if (!allowed.includes(upperCode)) {
    return {
      status: 403,
      error: `Akses ditolak. Peran '${user.role}' tidak memiliki hak akses untuk dokumen/laporan [${upperCode}].`,
    };
  }

  const { petugasName, pimpinanName } = getOfficialStaffNames();
  const rawPeriode = (filters.periode || '').trim();
  const parsedPeriode = rawPeriode ? parsePeriodStrict(rawPeriode) : null;
  if (rawPeriode && !parsedPeriode) {
    return {
      status: 400,
      error: 'Format Periode tidak valid. Gunakan MM/YYYY (contoh: 12/2026) atau YYYY-MM (contoh: 2026-12).',
    };
  }
  const ymFilter = parsedPeriode?.ym ?? null;

  if (upperCode === 'O1') {
    let q = `
      SELECT a.*, p.nama, p.tempat_lahir, p.tgl_lahir, p.jenis_kelamin, p.alamat,
             p.kode_dept, p.jabatan, d.nama_dept
      FROM anggota a
      JOIN pegawai p ON p.nip = a.nip
      JOIN departemen d ON d.kode_dept = p.kode_dept
      WHERE 1=1
    `;
    const params: string[] = [];
    if (scopedAnggota && scopedAnggota !== 'ALL') {
      q += ' AND a.no_anggota = ?';
      params.push(scopedAnggota);
    }
    if (filters.kode_dept && filters.kode_dept !== 'ALL') {
      q += ' AND p.kode_dept = ?';
      params.push(filters.kode_dept);
    }
    if (ymFilter) {
      q += ' AND substr(a.tgl_daftar, 1, 7) = ?';
      params.push(ymFilter);
    }
    q += ' ORDER BY a.no_anggota ASC';
    const rawItems = db.prepare(q).all(...params) as Array<Record<string, unknown>>;
    const spRows = db
      .prepare(
        `SELECT no_anggota, no_transaksi, jumlah_setoran, cara_bayar, tgl_transaksi, status_verifikasi
         FROM simpanan
         WHERE kode_jenis = 'SP' AND status_verifikasi != 'Ditolak'`
      )
      .all() as Array<{
      no_anggota: string;
      no_transaksi: string;
      jumlah_setoran: number;
      cara_bayar: string;
      tgl_transaksi: string;
      status_verifikasi: string;
    }>;
    const spMap = new Map(spRows.map((sp) => [sp.no_anggota, sp]));
    const items: Array<Record<string, unknown>> = rawItems.map((m) => {
      const sp = spMap.get(String(m.no_anggota));
      return {
        ...m,
        simpok_no_transaksi: sp?.no_transaksi || null,
        simpok_nominal: sp ? Number(sp.jumlah_setoran) : 0,
        simpok_cara_bayar: sp?.cara_bayar || null,
        simpok_status: sp ? (sp.status_verifikasi === 'Terverifikasi' ? 'Lunas' : sp.status_verifikasi) : 'Belum Setor',
      };
    });

    const single = items.length === 1;
    const signatories = single
      ? {
          left_label: 'Penerima (Anggota)',
          left_name: String(items[0].nama || '-'),
          right_label: 'Pimpinan Koperasi (Arsip Cetak Kode: N)',
          right_name: pimpinanName,
        }
      : {
          left_label: 'Disusun oleh, Petugas Koperasi',
          left_name: user.role === 'Petugas' ? user.nama : petugasName,
          right_label: 'Mengetahui, Pimpinan Koperasi',
          right_name: pimpinanName,
        };

    return {
      status: 200,
      data: { code: 'O1', title: 'Bukti Pendaftaran & Kartu Keanggotaan Aktif', policy, items, signatories },
    };
  }

  if (upperCode === 'O2' || upperCode === 'O3' || upperCode === 'O2-O3') {
    let q = `
      SELECT s.*, p.nama AS nama_anggota, p.nip, p.kode_dept, d.nama_dept, js.nama_jenis, pt.nama_petugas
      FROM simpanan s
      JOIN anggota a ON a.no_anggota = s.no_anggota
      JOIN pegawai p ON p.nip = a.nip
      JOIN departemen d ON d.kode_dept = p.kode_dept
      JOIN jenis_simpanan js ON js.kode_jenis = s.kode_jenis
      JOIN petugas pt ON pt.id_petugas = s.id_petugas
      WHERE s.status_verifikasi = 'Terverifikasi'
    `;
    const params: string[] = [];
    if (upperCode === 'O2') q += ` AND s.kode_jenis IN ('SP', 'SW')`;
    if (upperCode === 'O3') q += ` AND s.kode_jenis = 'SS'`;
    if (scopedAnggota && scopedAnggota !== 'ALL') {
      q += ' AND s.no_anggota = ?';
      params.push(scopedAnggota);
    }
    if (filters.kode_dept && filters.kode_dept !== 'ALL') {
      q += ' AND p.kode_dept = ?';
      params.push(filters.kode_dept);
    }
    if (parsedPeriode) {
      q += ` AND (s.periode_simpanan = ? OR substr(s.tgl_transaksi, 1, 7) = ?)`;
      params.push(parsedPeriode.slash, parsedPeriode.ym);
    }
    if (filters.no_transaksi) {
      q += ' AND s.no_transaksi = ?';
      params.push(filters.no_transaksi);
    }
    q += ' ORDER BY s.tgl_transaksi DESC, s.no_transaksi DESC';
    const rows = db.prepare(q).all(...params) as Array<Record<string, unknown>>;
    const balMap = new Map(getMemberBalances().map((b) => [b.no_anggota, b]));
    const items: Array<Record<string, unknown>> = rows.map((r) => {
      const b = balMap.get(String(r.no_anggota));
      return {
        ...r,
        terbilang: terbilang(Number(r.jumlah_setoran || 0)),
        simpok: b?.simpok || 0,
        tot_simwaj: b?.tot_simwaj || 0,
        tot_simsuk: b?.tot_simsuk || 0,
        saldo_simpanan: b?.saldo_simpanan || 0,
      };
    });

    const single = items.length === 1;
    const signatories = single
      ? {
          left_label: items[0].kode_jenis === 'SS' ? 'Penyetor (Anggota)' : 'Penerima (Anggota)',
          left_name: String(items[0].nama_anggota || '-'),
          right_label: 'Petugas / Pimpinan Koperasi (Arsip Cetak: D)',
          right_name: String(items[0].nama_petugas || petugasName),
        }
      : {
          left_label: 'Disusun oleh, Petugas Koperasi',
          left_name: user.role === 'Petugas' ? user.nama : petugasName,
          right_label: 'Mengetahui, Pimpinan Koperasi (Arsip Cetak: D)',
          right_name: pimpinanName,
        };

    return {
      status: 200,
      data: {
        code: upperCode,
        title:
          upperCode === 'O2'
            ? 'Bukti Potongan Simpanan Pokok & Simpanan Wajib'
            : upperCode === 'O3'
            ? 'Kuitansi Simpanan Sukarela'
            : 'Bukti Potongan Pokok-Wajib & Kuitansi Sukarela',
        policy,
        items,
        signatories,
      },
    };
  }

  if (upperCode === 'O4') {
    const members = getMemberBalances({
      ...(scopedAnggota && scopedAnggota !== 'ALL' ? { no_anggota: scopedAnggota } : {}),
      ...(filters.kode_dept && filters.kode_dept !== 'ALL' ? { kode_dept: filters.kode_dept } : {}),
      ...(parsedPeriode ? { periode: parsedPeriode.slash } : {}),
    });
    const summary = getCooperativeSummary(parsedPeriode ? parsedPeriode.slash : undefined);
    const signatories = {
      left_label: isAnggota ? 'Diterima oleh, Anggota' : 'Disusun oleh, Petugas / Pimpinan Koperasi',
      left_name: isAnggota ? (members[0]?.nama || user.nama) : user.role === 'Petugas' ? user.nama : petugasName,
      right_label: 'Mengetahui, Pimpinan Koperasi',
      right_name: pimpinanName,
    };

    return {
      status: 200,
      data: {
        code: 'O4',
        title: 'Laporan Saldo Anggota & Saldo Koperasi',
        no_laporan_saldo: `LSD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
        tanggal_rekap: new Date().toISOString().slice(0, 10),
        policy,
        items: members,
        summary: isAnggota ? null : summary,
        signatories,
      },
    };
  }

  if (upperCode === 'O5') {
    let q = `
      SELECT pj.*, p.nama AS nama_anggota, p.nip, p.kode_dept, d.nama_dept, p.gaji_bersih, p.potongan_berjalan, pt.nama_petugas
      FROM pinjaman pj
      JOIN anggota a ON a.no_anggota = pj.no_anggota
      JOIN pegawai p ON p.nip = a.nip
      JOIN departemen d ON d.kode_dept = p.kode_dept
      JOIN petugas pt ON pt.id_petugas = pj.id_petugas
      WHERE pj.status_pinjaman IN ('Aktif/Dicairkan', 'Lunas', 'Ditolak')
    `;
    const params: string[] = [];
    if (scopedAnggota && scopedAnggota !== 'ALL') {
      q += ' AND pj.no_anggota = ?';
      params.push(scopedAnggota);
    }
    if (filters.no_pinjaman) {
      q += ' AND pj.no_pinjaman = ?';
      params.push(filters.no_pinjaman);
    }
    if (filters.kode_dept && filters.kode_dept !== 'ALL') {
      q += ' AND p.kode_dept = ?';
      params.push(filters.kode_dept);
    }
    if (ymFilter) {
      q += ` AND (substr(COALESCE(pj.tgl_pencairan, pj.tgl_pengajuan), 1, 7) = ? OR substr(pj.tgl_pengajuan, 1, 7) = ?)`;
      params.push(ymFilter, ymFilter);
    }
    q += ' ORDER BY pj.no_pinjaman DESC';
    const rawItems = db.prepare(q).all(...params) as Array<Record<string, unknown>>;
    const items: Array<Record<string, unknown>> = isAnggota
      ? rawItems.map((r) => ({ ...r, saldo_kas_snapshot: null }))
      : rawItems;
    const first = items[0];
    const signatories = {
      left_label: 'Penerima Dana (Anggota)',
      left_name: first ? String(first.nama_anggota || '-') : '-',
      right_label: 'Mengesahkan, Pimpinan Koperasi',
      right_name: first ? String(first.nama_petugas || pimpinanName) : pimpinanName,
    };

    return {
      status: 200,
      data: { code: 'O5', title: 'Surat Persetujuan & Bukti Pencairan Pinjaman', policy, items, signatories },
    };
  }

  if (upperCode === 'O6') {
    let q = `
      SELECT c.*, pj.no_anggota, pj.nilai_cicilan, pj.jumlah_cicilan_kali, pj.jumlah_pinjaman,
             p.nama AS nama_anggota, p.nip, p.kode_dept, d.nama_dept, pt.nama_petugas
      FROM cicilan c
      JOIN pinjaman pj ON pj.no_pinjaman = c.no_pinjaman
      JOIN anggota a ON a.no_anggota = pj.no_anggota
      JOIN pegawai p ON p.nip = a.nip
      JOIN departemen d ON d.kode_dept = p.kode_dept
      JOIN petugas pt ON pt.id_petugas = c.id_petugas
      WHERE c.status_potong_gaji IN ('Terkonfirmasi', 'Belum Terlaksana')
    `;
    const params: string[] = [];
    if (scopedAnggota && scopedAnggota !== 'ALL') {
      q += ' AND pj.no_anggota = ?';
      params.push(scopedAnggota);
    }
    if (filters.no_pinjaman) {
      q += ' AND c.no_pinjaman = ?';
      params.push(filters.no_pinjaman);
    }
    if (filters.kode_dept && filters.kode_dept !== 'ALL') {
      q += ' AND p.kode_dept = ?';
      params.push(filters.kode_dept);
    }
    if (ymFilter) {
      q += ' AND substr(c.tgl_jatuh_tempo, 1, 7) = ?';
      params.push(ymFilter);
    }
    q += ' ORDER BY c.tgl_jatuh_tempo DESC, c.no_pinjaman DESC';
    const items = db.prepare(q).all(...params) as Array<Record<string, unknown>>;

    const singleMember = items.length > 0 && new Set(items.map((x) => x.no_anggota)).size === 1;
    const signatories = singleMember
      ? {
          left_label: 'Penerima (Anggota)',
          left_name: String(items[0].nama_anggota || '-'),
          right_label: 'Petugas / Pimpinan Koperasi (Arsip Cetak: D)',
          right_name: String(items[0].nama_petugas || petugasName),
        }
      : {
          left_label: 'Dibuat oleh, Petugas Koperasi',
          left_name: user.role === 'Petugas' ? user.nama : petugasName,
          right_label: 'Mengetahui, Pimpinan Koperasi (Arsip Cetak: D)',
          right_name: pimpinanName,
        };

    return {
      status: 200,
      data: { code: 'O6', title: 'Bukti Potongan Gaji / Pemberitahuan Potongan Tertunda', policy, items, signatories },
    };
  }

  if (upperCode === 'O7') {
    let q = `
      SELECT c.*, pj.no_anggota, pj.jumlah_pinjaman, pj.jumlah_cicilan_kali, pj.status_pinjaman,
             p.nama AS nama_anggota, p.nip, p.kode_dept, d.nama_dept, pt.nama_petugas
      FROM cicilan c
      JOIN pinjaman pj ON pj.no_pinjaman = c.no_pinjaman
      JOIN anggota a ON a.no_anggota = pj.no_anggota
      JOIN pegawai p ON p.nip = a.nip
      JOIN departemen d ON d.kode_dept = p.kode_dept
      JOIN petugas pt ON pt.id_petugas = c.id_petugas
      WHERE c.status_cicilan = 'Lunas' AND c.jumlah_dibayar > 0
    `;
    const params: string[] = [];
    if (scopedAnggota && scopedAnggota !== 'ALL') {
      q += ' AND pj.no_anggota = ?';
      params.push(scopedAnggota);
    }
    if (filters.no_pinjaman) {
      q += ' AND c.no_pinjaman = ?';
      params.push(filters.no_pinjaman);
    }
    if (filters.kode_dept && filters.kode_dept !== 'ALL') {
      q += ' AND p.kode_dept = ?';
      params.push(filters.kode_dept);
    }
    if (ymFilter) {
      q += ' AND substr(c.tgl_bayar, 1, 7) = ?';
      params.push(ymFilter);
    }
    q += ' ORDER BY c.tgl_bayar DESC, c.no_pinjaman DESC, c.cicilan_ke DESC';
    const rows = db.prepare(q).all(...params) as Array<Record<string, unknown>>;
    const items: Array<Record<string, unknown>> = rows.map((r) => {
      const rem = getLoanRemaining(String(r.no_pinjaman));
      return {
        ...r,
        terbilang: terbilang(Number(r.jumlah_dibayar || 0)),
        sisa_jumlah_cicilan: rem?.sisa_jumlah_cicilan ?? 0,
        sisa_pokok_pinjaman: rem?.sisa_pokok_pinjaman ?? 0,
      };
    });

    const singleMember = items.length > 0 && new Set(items.map((x) => x.no_anggota)).size === 1;
    const signatories = singleMember
      ? {
          left_label: 'Pembayar (Anggota)',
          left_name: String(items[0].nama_anggota || '-'),
          right_label: 'Petugas / Pimpinan Koperasi (Arsip Cetak: N)',
          right_name: String(items[0].nama_petugas || petugasName),
        }
      : {
          left_label: 'Disusun oleh, Petugas Koperasi',
          left_name: user.role === 'Petugas' ? user.nama : petugasName,
          right_label: 'Mengetahui, Pimpinan Koperasi (Arsip Cetak: N)',
          right_name: pimpinanName,
        };

    return {
      status: 200,
      data: { code: 'O7', title: 'Kuitansi Pembayaran Cicilan & Informasi Sisa Pinjaman', policy, items, signatories },
    };
  }

  if (upperCode === 'O8') {
    let q = `
      SELECT pj.*, p.nama AS nama_anggota, p.nip, d.nama_dept, pt.nama_petugas
      FROM pinjaman pj
      JOIN anggota a ON a.no_anggota = pj.no_anggota
      JOIN pegawai p ON p.nip = a.nip
      JOIN departemen d ON d.kode_dept = p.kode_dept
      JOIN petugas pt ON pt.id_petugas = pj.id_petugas
      WHERE pj.status_pinjaman IN ('Aktif/Dicairkan', 'Lunas')
    `;
    const params: string[] = [];
    if (scopedAnggota && scopedAnggota !== 'ALL') {
      q += ' AND pj.no_anggota = ?';
      params.push(scopedAnggota);
    }
    if (filters.no_pinjaman) {
      q += ' AND pj.no_pinjaman = ?';
      params.push(filters.no_pinjaman);
    }
    if (filters.kode_dept && filters.kode_dept !== 'ALL') {
      q += ' AND p.kode_dept = ?';
      params.push(filters.kode_dept);
    }
    if (ymFilter) {
      q += ' AND substr(pj.tgl_pengajuan, 1, 7) = ?';
      params.push(ymFilter);
    }
    q += ' ORDER BY pj.no_pinjaman DESC';
    const loans = db.prepare(q).all(...params) as Array<Record<string, unknown>>;
    const items: Array<Record<string, unknown>> = loans.map((l) => {
      const schedule = db
        .prepare(`SELECT * FROM cicilan WHERE no_pinjaman = ? ORDER BY cicilan_ke ASC`)
        .all(String(l.no_pinjaman)) as Array<Record<string, unknown>>;
      const rem = getLoanRemaining(String(l.no_pinjaman));
      return {
        ...l,
        saldo_kas_snapshot: isAnggota ? null : l.saldo_kas_snapshot,
        schedule,
        remaining: rem,
      };
    });

    const first = items[0];
    const signatories = {
      left_label: 'Diterima oleh, Anggota',
      left_name: first ? String(first.nama_anggota || '-') : '-',
      right_label: 'Disusun oleh, Pimpinan Koperasi',
      right_name: first ? String(first.nama_petugas || pimpinanName) : pimpinanName,
    };

    return {
      status: 200,
      data: { code: 'O8', title: 'Laporan Pinjaman & Cicilan Anggota', policy, items, signatories },
    };
  }

  if (upperCode === 'O9') {
    const activePeriode = parsedPeriode ? parsedPeriode.slash : getCurrentPeriodeStr();
    const lokRef = `LOK-${activePeriode.replace('/', '')}`;
    const summary = getCooperativeSummary(parsedPeriode ? parsedPeriode.slash : undefined);
    const recentLogs = ymFilter
      ? db
          .prepare(`
            SELECT l.*, u.username, u.role
            FROM log_aktivitas l
            JOIN user u ON u.id_user = l.id_user
            WHERE l.kategori IN ('SI_PERSONALIA', 'SI_PENGGAJIAN', 'RIWAYAT_SALDO')
              AND substr(l.waktu_aktivitas, 1, 7) = ?
            ORDER BY l.waktu_aktivitas DESC
            LIMIT 15
          `)
          .all(ymFilter)
      : db
          .prepare(`
            SELECT l.*, u.username, u.role
            FROM log_aktivitas l
            JOIN user u ON u.id_user = l.id_user
            WHERE l.kategori IN ('SI_PERSONALIA', 'SI_PENGGAJIAN', 'RIWAYAT_SALDO')
            ORDER BY l.waktu_aktivitas DESC
            LIMIT 15
          `)
          .all();

    const lastApproval = db
      .prepare(`
        SELECT * FROM log_aktivitas
        WHERE aktivitas LIKE 'Pengesahan Laporan Operasional [O9]%'
          AND referensi_id = ?
        ORDER BY id_log DESC LIMIT 1
      `)
      .get(lokRef) as { keterangan: string; waktu_aktivitas: string } | undefined;

    const signatories = {
      left_label: 'Disusun oleh, Petugas Koperasi',
      left_name: petugasName,
      right_label: 'Diperiksa & Disahkan oleh, Pimpinan Koperasi',
      right_name: user.role === 'Pimpinan' ? user.nama : pimpinanName,
    };

    return {
      status: 200,
      data: {
        code: 'O9',
        title: 'Laporan Operasional & Rekapitulasi Koperasi',
        no_laporan: lokRef,
        periode_laporan: activePeriode,
        tanggal_cetak: new Date().toISOString().slice(0, 10),
        status_pengesahan: lastApproval?.keterangan.includes('dinyatakan Perlu Perbaikan')
          ? 'Perlu Perbaikan'
          : lastApproval
          ? 'Disahkan'
          : 'Menunggu Pengesahan',
        policy,
        summary,
        integration_logs: recentLogs,
        signatories,
      },
    };
  }

  if (upperCode === 'AUDIT') {
    let q = `
      SELECT l.id_log, l.id_user, l.aktivitas, l.waktu_aktivitas, l.keterangan, l.kategori, l.referensi_id,
             l.nominal_perubahan,
             u.username, u.role
      FROM log_aktivitas l
      JOIN user u ON u.id_user = l.id_user
      WHERE 1=1
    `;
    const params: string[] = [];
    if (ymFilter) {
      q += ` AND substr(l.waktu_aktivitas, 1, 7) = ?`;
      params.push(ymFilter);
    }
    q += ` ORDER BY l.waktu_aktivitas DESC, l.id_log DESC LIMIT 200`;
    const logs = db.prepare(q).all(...params);
    const signatories = {
      left_label: `Dicetak oleh, ${user.role}`,
      left_name: user.nama,
      right_label: 'Mengetahui, Pimpinan Koperasi',
      right_name: pimpinanName,
    };
    return {
      status: 200,
      data: {
        code: 'AUDIT',
        title: 'Riwayat Perubahan Saldo & Log Pertukaran Data Antarsistem',
        policy,
        items: logs,
        signatories,
      },
    };
  }

  return { status: 400, error: `Kode output laporan '${code}' tidak dikenali.` };
}

router.get('/data/:code', requireAuth, (req: AuthedRequest, res) => {
  const code = String(req.params.code);
  const { periode, kode_dept, no_anggota, no_pinjaman, no_transaksi } = req.query as {
    periode?: string;
    kode_dept?: string;
    no_anggota?: string;
    no_pinjaman?: string;
    no_transaksi?: string;
  };

  const result = buildReportPayload(code, req.user!, {
    periode,
    kode_dept,
    no_anggota,
    no_pinjaman,
    no_transaksi,
  });

  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.json(result.data);
});

router.post('/o9/pengesahan', requireAuth, requireRole('Pimpinan'), (req: AuthedRequest, res) => {
  const { periode_laporan, status_pengesahan, catatan } = req.body as {
    periode_laporan?: string;
    status_pengesahan?: 'Disahkan' | 'Perlu Perbaikan';
    catatan?: string;
  };

  if (!status_pengesahan || !['Disahkan', 'Perlu Perbaikan'].includes(status_pengesahan)) {
    res.status(400).json({ error: 'Status pengesahan wajib Disahkan atau Perlu Perbaikan.' });
    return;
  }

  const rawPeriode = (periode_laporan || '').trim();
  const parsedPeriode = rawPeriode ? parsePeriodStrict(rawPeriode) : parsePeriodStrict(getCurrentPeriodeStr())!;
  if (!parsedPeriode) {
    res.status(400).json({ error: 'Format Periode Laporan tidak valid. Gunakan MM/YYYY (contoh: 12/2026) atau YYYY-MM.' });
    return;
  }
  const activePeriode = parsedPeriode.slash;
  const lokRef = `LOK-${parsedPeriode.compact}`;
  recordLog({
    id_user: req.user!.id_user,
    aktivitas: 'Pengesahan Laporan Operasional [O9]',
    keterangan: `Laporan Operasional periode ${activePeriode} dinyatakan ${status_pengesahan}${catatan ? ` (${catatan})` : ''}.`,
    kategori: 'SISTEM',
    referensi_id: lokRef,
  });

  notifyRole('Petugas', {
    judul: status_pengesahan === 'Disahkan' ? 'Laporan [O9] Disahkan Pimpinan' : 'Laporan [O9] Perlu Perbaikan',
    pesan: `Laporan Operasional periode ${activePeriode} dinyatakan ${status_pengesahan} oleh Pimpinan.${catatan ? ` Catatan: ${catatan}` : ''}`,
    tipe: status_pengesahan === 'Disahkan' ? 'success' : 'warning',
    kategori: 'LAPORAN',
    target_nav: 'laporan',
    referensi_id: lokRef,
  });

  res.json({ message: `Status pengesahan [O9] periode ${activePeriode} disimpan sebagai '${status_pengesahan}'.` });
});

router.get('/export/excel', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
  const code = String(req.query.code || 'O4');
  const { periode, kode_dept, no_anggota, no_pinjaman } = req.query as {
    periode?: string;
    kode_dept?: string;
    no_anggota?: string;
    no_pinjaman?: string;
  };

  const result = buildReportPayload(code, req.user!, { periode, kode_dept, no_anggota, no_pinjaman });
  if (result.status !== 200 || !result.data) {
    res.status(result.status).json({ error: result.error || 'Gagal membuat Excel.' });
    return;
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Laporan ${code.toUpperCase()}`);
  const payload = result.data as Record<string, unknown>;
  const policy = getPolicy();

  ws.addRow([policy.kop_surat.nama_koperasi]);
  ws.addRow([String(payload.title || `Laporan ${code}`)]);
  ws.addRow([`Tanggal Cetak: ${new Date().toISOString().slice(0, 10)} | Periode: ${periode || 'Semua'}`]);
  ws.addRow([]);

  ws.getRow(1).font = { bold: true, size: 14 };
  ws.getRow(2).font = { bold: true, size: 12 };

  const upper = code.toUpperCase();
  if (upper === 'O4') {
    ws.addRow(['No. Anggota', 'NIP', 'Nama Anggota', 'Departemen', 'Simp. Pokok', 'Simp. Wajib', 'Simp. Sukarela', 'Total Simpanan', 'Sisa Pinjaman']);
    const items = (payload.items as Array<Record<string, unknown>>) || [];
    for (const m of items) {
      ws.addRow([m.no_anggota, m.nip, m.nama, m.nama_dept, m.simpok, m.tot_simwaj, m.tot_simsuk, m.saldo_simpanan, m.sisa_pinjaman]);
    }
    const summary = payload.summary as Record<string, unknown> | null;
    if (summary) {
      ws.addRow([]);
      ws.addRow(['Ringkasan Kas Koperasi', 'Nilai (Rp)']);
      ws.addRow(['Total Simpanan (SP+SW+SS)', summary.total_simpanan]);
      ws.addRow(['Total Cicilan Masuk', summary.total_cicilan_masuk]);
      ws.addRow(['Total Pinjaman Dicairkan', summary.total_pinjaman_dicairkan]);
      ws.addRow(['Saldo Kas Tersedia', summary.saldo_kas_koperasi]);
    }
  } else if (upper === 'O9') {
    const summary = payload.summary as Record<string, unknown>;
    ws.addRow(['Bagian', 'Komponen Operasional', 'Nilai / Total']);
    ws.addRow(['A. Keanggotaan', 'Jumlah Anggota Aktif', summary.jumlah_anggota_aktif]);
    ws.addRow(['B. Simpanan', 'Total Simpanan Pokok', summary.total_simpok]);
    ws.addRow(['B. Simpanan', 'Total Simpanan Wajib', summary.total_simwaj]);
    ws.addRow(['B. Simpanan', 'Total Simpanan Sukarela', summary.total_simsuk]);
    ws.addRow(['B. Simpanan', 'Total Saldo Simpanan Koperasi', summary.total_simpanan]);
    ws.addRow(['C. Pinjaman', 'Total Pinjaman Dicairkan', summary.total_pinjaman_dicairkan]);
    ws.addRow(['C. Pinjaman', 'Total Sisa Piutang Beredar', summary.total_sisa_piutang]);
    ws.addRow(['D. Cicilan', 'Total Cicilan Masuk', summary.total_cicilan_masuk]);
    ws.addRow(['D. Cicilan', 'Total Sisa Cicilan Aktif (Kali)', summary.total_sisa_cicilan_aktif]);
    ws.addRow(['F. Saldo & Audit', 'Saldo Kas Tersedia', summary.saldo_kas_koperasi]);
    if (summary.periode_simpanan_masuk !== undefined) {
      ws.addRow([]);
      ws.addRow(['Arus Khusus Periode Terpilih', 'Komponen', 'Nilai (Rp)']);
      ws.addRow(['Periode', 'Simpanan Masuk Periode Ini', summary.periode_simpanan_masuk]);
      ws.addRow(['Periode', 'Cicilan Masuk Periode Ini', summary.periode_cicilan_masuk || 0]);
      ws.addRow(['Periode', 'Pinjaman Dicairkan Periode Ini', summary.periode_pinjaman_dicairkan || 0]);
    }
  } else if (upper === 'O8') {
    const loans = (payload.items as Array<Record<string, unknown>>) || [];
    if (loans.length === 0) {
      ws.addRow(['Tidak ada data pinjaman untuk filter yang dipilih.']);
    } else {
      for (const l of loans) {
        const rem = (l.remaining as Record<string, unknown>) || {};
        ws.addRow([
          `Pinjaman: ${l.no_pinjaman}`,
          `${l.no_anggota} - ${l.nama_anggota}`,
          `Plafon: Rp ${Number(l.jumlah_pinjaman || 0).toLocaleString('id-ID')}`,
          `Tenor: ${l.jumlah_cicilan_kali} bln`,
          `Status: ${l.status_pinjaman}`,
          `Sisa Cicilan: ${rem.sisa_jumlah_cicilan ?? 0} kali`,
          `Sisa Pokok: Rp ${Number(rem.sisa_pokok_pinjaman ?? 0).toLocaleString('id-ID')}`,
        ]);
        ws.addRow(['Cicil Ke', 'Jatuh Tempo', 'Tgl Bayar', 'Pokok (Rp)', 'Jasa/Bunga (Rp)', 'Total Dibayar (Rp)', 'Status Cicilan', 'Jalur Pembayaran']);
        const schedule = (l.schedule as Array<Record<string, unknown>>) || [];
        for (const s of schedule) {
          ws.addRow([
            s.cicilan_ke,
            s.tgl_jatuh_tempo,
            s.tgl_bayar || '-',
            s.pokok_dibayar || 0,
            s.jasa_dibayar || 0,
            s.jumlah_dibayar || 0,
            s.status_cicilan,
            s.cara_bayar || s.status_potong_gaji || '-',
          ]);
        }
        ws.addRow([]);
      }
    }
  } else if (upper === 'O1') {
    const items = (payload.items as Array<Record<string, unknown>>) || [];
    ws.addRow(['No. Anggota', 'NIP', 'Nama Lengkap', 'Departemen', 'Jabatan', 'Tanggal Daftar', 'Status Keanggotaan', 'Status Simp. Pokok']);
    for (const m of items) {
      ws.addRow([m.no_anggota, m.nip, m.nama, m.nama_dept, m.jabatan, m.tgl_daftar, m.status_anggota, m.simpok_status]);
    }
  } else if (upper === 'O2' || upper === 'O3' || upper === 'O2-O3') {
    const items = (payload.items as Array<Record<string, unknown>>) || [];
    ws.addRow(['No. Transaksi', 'Tanggal', 'No. Anggota', 'Nama Anggota', 'Departemen', 'Jenis Simpanan', 'Periode', 'Cara Bayar', 'Nominal (Rp)']);
    for (const s of items) {
      ws.addRow([s.no_transaksi, s.tgl_transaksi, s.no_anggota, s.nama_anggota, s.nama_dept, s.nama_jenis, s.periode_simpanan || '-', s.cara_bayar, s.jumlah_setoran]);
    }
  } else if (upper === 'O5') {
    const items = (payload.items as Array<Record<string, unknown>>) || [];
    ws.addRow(['No. SK', 'No. Pinjaman', 'No. Anggota', 'Nama Anggota', 'Diajukan (Rp)', 'Disetujui (Rp)', 'Tenor (Bln)', 'Cicilan/Bln (Rp)', 'Tgl Pencairan', 'Status', 'Alasan Penolakan']);
    for (const p of items) {
      ws.addRow([`SK-${p.no_pinjaman}`, p.no_pinjaman, p.no_anggota, p.nama_anggota, p.jumlah_diajukan, p.jumlah_pinjaman, p.jumlah_cicilan_kali, p.nilai_cicilan, p.tgl_pencairan || '-', p.status_pinjaman, p.alasan_penolakan || '-']);
    }
  } else if (upper === 'O6') {
    const items = (payload.items as Array<Record<string, unknown>>) || [];
    ws.addRow(['No. Pinjaman', 'No. Anggota', 'Nama Anggota', 'Cicilan Ke', 'Jatuh Tempo', 'Tagihan (Rp)', 'Terpotong (Rp)', 'Status Realisasi']);
    for (const c of items) {
      ws.addRow([c.no_pinjaman, c.no_anggota, c.nama_anggota, c.cicilan_ke, c.tgl_jatuh_tempo, c.nilai_cicilan, c.jumlah_dibayar, c.status_potong_gaji]);
    }
  } else if (upper === 'O7') {
    const items = (payload.items as Array<Record<string, unknown>>) || [];
    ws.addRow(['No. Kuitansi', 'Tgl Bayar', 'No. Pinjaman', 'No. Anggota', 'Nama Anggota', 'Angsuran Ke', 'Jalur Pembayaran', 'Dibayar (Rp)', 'Sisa Cicilan', 'Sisa Pokok (Rp)', 'Status Pinjaman']);
    for (const c of items) {
      ws.addRow([c.no_kuitansi || '-', c.tgl_bayar || '-', c.no_pinjaman, c.no_anggota, c.nama_anggota, `${c.cicilan_ke}/${c.jumlah_cicilan_kali}`, c.cara_bayar || '-', c.jumlah_dibayar, c.sisa_jumlah_cicilan, c.sisa_pokok_pinjaman, c.status_pinjaman]);
    }
  } else if (upper === 'AUDIT') {
    const items = (payload.items as Array<Record<string, unknown>>) || [];
    ws.addRow(['Waktu', 'Kategori', 'Username', 'Peran', 'Aktivitas', 'Keterangan', 'Referensi']);
    for (const l of items) {
      ws.addRow([l.waktu_aktivitas, l.kategori, l.username, l.role, l.aktivitas, l.keterangan, l.referensi_id || '-']);
    }
  } else {
    const items = (payload.items as Array<Record<string, unknown>>) || [];
    if (items.length > 0) {
      const keys = Object.keys(items[0]).filter((k) => typeof items[0][k] !== 'object');
      ws.addRow(keys);
      for (const row of items) {
        ws.addRow(keys.map((k) => row[k] ?? ''));
      }
    } else {
      ws.addRow(['Tidak ada data untuk filter yang dipilih.']);
    }
  }

  ws.columns.forEach((col) => {
    col.width = 22;
  });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="Laporan_${upper}_Koperasi_PT_ABC.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
  } catch (err) {
    if (!res.headersSent) {
      next(err);
    } else {
      res.end();
    }
  }
});

export default router;
