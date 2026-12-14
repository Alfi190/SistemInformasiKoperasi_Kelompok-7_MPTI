import { Router } from 'express';
import { db, runInTransaction } from '../db/database.js';
import { requireAuth, requireRole, resolveOperatorPetugasId, type AuthedRequest } from '../middleware/auth.js';
import { upload, cleanupUploadedFiles, verifyUploadedMagicBytes } from '../middleware/upload.js';
import { getCooperativeSummary, getLoanRemaining, getMemberBalances } from '../services/balanceService.js';
import { recordLog } from '../services/logService.js';
import { notifyMember, notifyRole } from '../services/notificationService.js';
import { getPolicy } from '../services/policyService.js';

const router = Router();

function formatPlafonMul(persen: number): string {
  const mul = persen / 100;
  return Number.isInteger(mul) ? `${mul}x` : `${mul.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}x`;
}

function parseIsoDateStrict(raw: string): Date | null {
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() + 1 !== month || d.getDate() !== day) {
    return null;
  }
  return d;
}

function nextPinjamanNumber(): string {
  const year = String(new Date().getFullYear());
  const row = db
    .prepare(`SELECT MAX(CAST(substr(no_pinjaman, -4) AS INTEGER)) AS max_seq FROM pinjaman WHERE no_pinjaman LIKE ?`)
    .get(`PJ-${year}-%`) as { max_seq: number | null } | undefined;
  const seq = Number(row?.max_seq || 0) + 1;
  return `PJ-${year}-${String(seq).padStart(4, '0')}`;
}

function buildPrefillData(noAnggota: string, excludeNoPinjaman?: string) {
  const policy = getPolicy();
  const member = db
    .prepare(`
      SELECT a.no_anggota, a.nip, a.status_anggota, p.nama, p.kode_dept, d.nama_dept, p.jabatan,
             p.status_pegawai, p.gaji_bersih, p.potongan_berjalan
      FROM anggota a
      JOIN pegawai p ON p.nip = a.nip
      JOIN departemen d ON d.kode_dept = p.kode_dept
      WHERE a.no_anggota = ?
    `)
    .get(noAnggota) as
    | {
        no_anggota: string;
        nip: string;
        status_anggota: string;
        nama: string;
        kode_dept: string;
        nama_dept: string;
        jabatan: string;
        status_pegawai: string;
        gaji_bersih: number;
        potongan_berjalan: number;
      }
    | undefined;

  if (!member) return null;

  const bal = getMemberBalances({ no_anggota: noAnggota })[0];
  const coop = getCooperativeSummary();
  const gajiBersih = Number(member.gaji_bersih || 0);
  const potonganBerjalan = Number(member.potongan_berjalan || 0);
  const kapasitasMaks35 = Math.floor(gajiBersih * (policy.rasio_gaji_maks_persen / 100));
  const sisaGajiBersih = Math.max(0, gajiBersih - potonganBerjalan);

  const pendingRow = excludeNoPinjaman
    ? (db
        .prepare(
          `SELECT COALESCE(SUM(jumlah_diajukan), 0) AS pending_sum,
                  COALESCE(SUM(nilai_cicilan), 0) AS pending_cicilan
           FROM pinjaman
           WHERE no_anggota = ? AND status_pinjaman = 'Diajukan' AND no_pinjaman != ?`
        )
        .get(noAnggota, excludeNoPinjaman) as { pending_sum: number; pending_cicilan: number })
    : (db
        .prepare(
          `SELECT COALESCE(SUM(jumlah_diajukan), 0) AS pending_sum,
                  COALESCE(SUM(nilai_cicilan), 0) AS pending_cicilan
           FROM pinjaman
           WHERE no_anggota = ? AND status_pinjaman = 'Diajukan'`
        )
        .get(noAnggota) as { pending_sum: number; pending_cicilan: number });

  const activeInstallmentRow = db
    .prepare(
      `SELECT COALESCE(SUM(nilai_cicilan), 0) AS active_cicilan
       FROM pinjaman
       WHERE no_anggota = ? AND status_pinjaman = 'Aktif/Dicairkan'`
    )
    .get(noAnggota) as { active_cicilan: number };

  const plafonMaksimal = bal?.plafon_maksimal || 0;
  const sisaPinjamanAktif = bal?.sisa_pinjaman || 0;
  const totalDiajukanPending = Number(pendingRow?.pending_sum || 0);
  const sisaPlafonTersedia = Math.max(0, plafonMaksimal - sisaPinjamanAktif - totalDiajukanPending);

  const angsuranAktifBerjalan = Number(activeInstallmentRow?.active_cicilan || 0) + Number(pendingRow?.pending_cicilan || 0);
  const kapasitasAngsuranTersisa = Math.max(
    0,
    Math.min(kapasitasMaks35 - angsuranAktifBerjalan, sisaGajiBersih - angsuranAktifBerjalan)
  );

  return {
    no_anggota: member.no_anggota,
    nip: member.nip,
    nama_anggota: member.nama,
    nama_dept: member.nama_dept,
    jabatan: member.jabatan,
    status_anggota: member.status_anggota,
    status_pegawai: member.status_pegawai,
    saldo_simpanan: bal?.saldo_simpanan || 0,
    plafon_maksimal: plafonMaksimal,
    sisa_pinjaman_aktif: sisaPinjamanAktif,
    total_diajukan_pending: totalDiajukanPending,
    sisa_plafon_tersedia: sisaPlafonTersedia,
    saldo_kas_koperasi: coop.saldo_kas_koperasi,
    gaji_bersih: gajiBersih,
    potongan_berjalan: potonganBerjalan,
    kapasitas_angsuran_maks: kapasitasMaks35,
    angsuran_aktif_berjalan: angsuranAktifBerjalan,
    kapasitas_angsuran_tersisa: kapasitasAngsuranTersisa,
    sisa_gaji_tersedia: sisaGajiBersih,
    policy,
  };
}

// List loans (Petugas/Pimpinan/Anggota)
router.get('/', requireAuth, requireRole('Petugas', 'Pimpinan', 'Anggota'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : undefined;

  let query = `
    SELECT pj.*, p.nama AS nama_anggota, p.nip, d.nama_dept, p.gaji_bersih, p.potongan_berjalan,
           pt.nama_petugas
    FROM pinjaman pj
    JOIN anggota a ON a.no_anggota = pj.no_anggota
    JOIN pegawai p ON p.nip = a.nip
    JOIN departemen d ON d.kode_dept = p.kode_dept
    JOIN petugas pt ON pt.id_petugas = pj.id_petugas
    WHERE 1=1
  `;
  const params: string[] = [];

  if (user.role === 'Anggota') {
    query += ' AND pj.no_anggota = ?';
    params.push(user.no_anggota || '__NONE__');
  }
  if (statusFilter && statusFilter !== 'ALL') {
    query += ' AND pj.status_pinjaman = ?';
    params.push(statusFilter);
  }
  query += ' ORDER BY pj.tgl_pengajuan DESC, pj.no_pinjaman DESC';

  const rows = db.prepare(query).all(...params) as Array<Record<string, unknown>>;
  const enriched = rows.map((r) => {
    const rem = getLoanRemaining(String(r.no_pinjaman));
    const bal = getMemberBalances({ no_anggota: String(r.no_anggota) })[0];
    const pf = buildPrefillData(String(r.no_anggota), String(r.no_pinjaman));
    return {
      ...r,
      saldo_kas_snapshot: user.role === 'Anggota' ? null : r.saldo_kas_snapshot,
      sisa_jumlah_cicilan: rem?.sisa_jumlah_cicilan ?? 0,
      sisa_pokok_pinjaman: rem?.sisa_pokok_pinjaman ?? 0,
      total_terbayar: rem?.total_terbayar ?? 0,
      saldo_simpanan_terkini: bal?.saldo_simpanan ?? 0,
      plafon_maksimal_terkini: bal?.plafon_maksimal ?? 0,
      sisa_plafon_tersedia: pf?.sisa_plafon_tersedia ?? bal?.plafon_maksimal ?? 0,
      kapasitas_angsuran_tersisa: pf?.kapasitas_angsuran_tersisa ?? 0,
    };
  });

  res.json({ pinjaman: enriched });
});

// Prefill info BEFORE loan application [I4] (Anggota does not receive global cash balance)
router.get('/prefill/:no_anggota', requireAuth, requireRole('Petugas', 'Pimpinan', 'Anggota'), (req: AuthedRequest, res) => {
  const noAnggota = String(req.params.no_anggota);
  const isAnggota = req.user!.role === 'Anggota';
  if (isAnggota && req.user!.no_anggota !== noAnggota) {
    res.status(403).json({ error: 'Anda hanya dapat melihat informasi pinjaman Anda sendiri.' });
    return;
  }

  const data = buildPrefillData(noAnggota);
  if (!data) {
    res.status(404).json({ error: 'Anggota tidak ditemukan.' });
    return;
  }

  if (req.query.audit === '1') {
    recordLog({
      id_user: req.user!.id_user,
      aktivitas: 'Cek Slip Gaji & Saldo Pra-Pinjaman [I4]',
      keterangan: isAnggota
        ? `Menampilkan saldo pribadi (${data.saldo_simpanan.toLocaleString('id-ID')}) dan slip gaji SI Penggajian untuk ${data.nama_anggota}.`
        : `Menampilkan saldo anggota (${data.saldo_simpanan.toLocaleString('id-ID')}), saldo kas (${data.saldo_kas_koperasi.toLocaleString('id-ID')}), dan slip gaji SI Penggajian untuk ${data.nama_anggota}.`,
      kategori: 'SI_PENGGAJIAN',
      referensi_id: noAnggota,
    });
  }

  res.json({
    ...data,
    saldo_kas_koperasi: isAnggota ? null : data.saldo_kas_koperasi,
  });
});

// Submit loan application [I4] (Petugas & Anggota)
router.post('/', requireAuth, requireRole('Petugas', 'Anggota'), upload.single('dokumen_pendukung'), verifyUploadedMagicBytes, (req: AuthedRequest, res) => {
  const user = req.user!;
  const body = req.body as {
    no_anggota?: string;
    jumlah_diajukan?: string | number;
    tenor_bulan?: string | number;
    tgl_pengajuan?: string;
    tujuan_pinjaman?: string;
  };

  const fail = (status: number, error: string) => {
    cleanupUploadedFiles([req.file]);
    res.status(status).json({ error });
  };

  const noAnggota = user.role === 'Anggota' ? user.no_anggota || '' : (body.no_anggota || '').trim();
  const jumlahDiajukan = Number(body.jumlah_diajukan || 0);
  const tenor = Number(body.tenor_bulan || 0);
  const tglPengajuan = (body.tgl_pengajuan || new Date().toISOString().slice(0, 10)).trim();
  const tujuan = (body.tujuan_pinjaman || '').trim();
  const dokFilename = req.file?.filename;

  if (!noAnggota) {
    fail(400, 'Nomor Anggota wajib dipilih.');
    return;
  }
  const prefill = buildPrefillData(noAnggota);
  if (!prefill || prefill.status_anggota !== 'Aktif') {
    fail(400, 'Anggota tidak ditemukan atau tidak berstatus Aktif.');
    return;
  }
  if (prefill.status_pegawai !== 'Aktif') {
    fail(
      400,
      'Pengajuan ditolak: status pegawai di SI Personalia adalah Non-Aktif (resign/berhenti) sehingga tidak memenuhi syarat potong gaji otomatis.'
    );
    return;
  }
  if (!dokFilename) {
    fail(400, 'Dokumen pendukung (slip gaji & KTA) wajib diunggah.');
    return;
  }
  if (!Number.isFinite(jumlahDiajukan) || jumlahDiajukan <= 0) {
    fail(400, 'Nominal pinjaman yang diajukan harus lebih besar dari Rp 0.');
    return;
  }
  if (!parseIsoDateStrict(tglPengajuan)) {
    fail(400, 'Format Tanggal Pengajuan wajib tanggal valid YYYY-MM-DD.');
    return;
  }
  if (!Number.isInteger(tenor) || tenor < 1 || tenor > 60) {
    fail(400, 'Jangka waktu / tenor harus antara 1 sampai 60 bulan.');
    return;
  }

  // Validate against net Plafon Maksimal (kelipatan simpanan, after active + pending loans) and Saldo Kas Koperasi
  if (jumlahDiajukan > prefill.sisa_plafon_tersedia) {
    fail(
      400,
      `Nominal diajukan (Rp ${jumlahDiajukan.toLocaleString('id-ID')}) melebihi Sisa Plafon Tersedia (Rp ${prefill.sisa_plafon_tersedia.toLocaleString('id-ID')} dari Plafon ${prefill.policy.plafon_persen}% / ${formatPlafonMul(prefill.policy.plafon_persen)} simpanan sebesar Rp ${prefill.plafon_maksimal.toLocaleString('id-ID')}).`
    );
    return;
  }
  if (jumlahDiajukan > prefill.saldo_kas_koperasi) {
    fail(
      400,
      user.role === 'Anggota'
        ? 'Nominal diajukan melebihi kapasitas kas koperasi yang tersedia saat ini. Silakan kurangi nominal atau hubungi Petugas Koperasi.'
        : `Nominal diajukan melebihi Saldo Kas Koperasi tersedia saat ini (Rp ${prefill.saldo_kas_koperasi.toLocaleString('id-ID')}).`
    );
    return;
  }

  const bungaPersen = prefill.policy.bunga_default_persen;
  const estPokok = Math.round(jumlahDiajukan / tenor);
  const estJasa = Math.round((jumlahDiajukan * bungaPersen) / 100);
  const estCicilan = estPokok + estJasa;

  if (estCicilan > prefill.kapasitas_angsuran_tersisa) {
    fail(
      400,
      `Estimasi angsuran (Rp ${estCicilan.toLocaleString('id-ID')}/bln) melebihi sisa kapasitas angsuran (${prefill.policy.rasio_gaji_maks_persen}% gaji bersih: Rp ${prefill.kapasitas_angsuran_tersisa.toLocaleString('id-ID')}/bln). Coba perpanjang tenor atau kurangi nominal.`
    );
    return;
  }

  const idPetugas = resolveOperatorPetugasId(user);
  let noPinjaman = '';

  try {
    runInTransaction(() => {
      noPinjaman = nextPinjamanNumber();
      db.prepare(`
        INSERT INTO pinjaman (
          no_pinjaman, no_anggota, id_petugas, tgl_pengajuan, tgl_pencairan,
          jumlah_pinjaman, jumlah_cicilan_kali, nilai_cicilan, status_pinjaman,
          jumlah_diajukan, bunga_persen, tgl_jatuh_tempo_hari, tujuan_pinjaman,
          dokumen_pendukung, gaji_bersih_snapshot, potongan_berjalan_snapshot,
          saldo_simpanan_snapshot, saldo_kas_snapshot
        ) VALUES (?, ?, ?, ?, NULL, 0, ?, ?, 'Diajukan', ?, ?, 25, ?, ?, ?, ?, ?, ?)
      `).run(
        noPinjaman,
        noAnggota,
        idPetugas,
        tglPengajuan,
        tenor,
        estCicilan,
        jumlahDiajukan,
        bungaPersen,
        tujuan || 'Keperluan karyawan',
        dokFilename,
        prefill.gaji_bersih,
        prefill.potongan_berjalan,
        prefill.saldo_simpanan,
        prefill.saldo_kas_koperasi
      );

      recordLog({
        id_user: user.id_user,
        aktivitas: 'Pengajuan Permohonan Pinjaman [I4]',
        keterangan: `${prefill.nama_anggota} (${noAnggota}) mengajukan pinjaman ${noPinjaman} sebesar Rp ${jumlahDiajukan.toLocaleString('id-ID')} (${tenor} bulan, metode wajib potong gaji langsung).`,
        kategori: 'SISTEM',
        referensi_id: noPinjaman,
      });
    });
  } catch (err) {
    cleanupUploadedFiles([req.file]);
    throw err;
  }

  notifyRole('Pimpinan', {
    judul: 'Permohonan Pinjaman Butuh Keputusan',
    pesan: `${prefill.nama_anggota} (${noAnggota}) mengajukan pinjaman ${noPinjaman} sebesar Rp ${jumlahDiajukan.toLocaleString('id-ID')} (${tenor} bulan). Menunggu keputusan Pimpinan.`,
    tipe: 'warning',
    kategori: 'VERIFIKASI',
    target_nav: 'keputusan',
    referensi_id: noPinjaman,
  });

  res.status(201).json({
    message: `Permohonan pinjaman ${noPinjaman} berhasil diajukan dan menunggu keputusan Pimpinan.`,
    no_pinjaman: noPinjaman,
  });
});

// Decision by Pimpinan [O5] (Pimpinan only)
router.post('/:no_pinjaman/keputusan', requireAuth, requireRole('Pimpinan'), (req: AuthedRequest, res) => {
  const noPinjaman = String(req.params.no_pinjaman);
  const {
    keputusan,
    jumlah_disetujui,
    tenor_bulan,
    bunga_persen,
    nilai_cicilan,
    tgl_pencairan,
    tgl_jatuh_tempo_hari,
    alasan_penolakan,
  } = req.body as {
    keputusan?: 'Disetujui' | 'Ditolak';
    jumlah_disetujui?: number;
    tenor_bulan?: number;
    bunga_persen?: number;
    nilai_cicilan?: number;
    tgl_pencairan?: string;
    tgl_jatuh_tempo_hari?: number;
    alasan_penolakan?: string;
  };

  if (!keputusan || !['Disetujui', 'Ditolak'].includes(keputusan)) {
    res.status(400).json({ error: 'Keputusan wajib Disetujui atau Ditolak.' });
    return;
  }

  const loan = db.prepare(`SELECT * FROM pinjaman WHERE no_pinjaman = ?`).get(noPinjaman) as
    | {
        no_pinjaman: string;
        no_anggota: string;
        status_pinjaman: string;
        jumlah_diajukan: number;
        jumlah_cicilan_kali: number;
        bunga_persen: number;
      }
    | undefined;

  if (!loan) {
    res.status(404).json({ error: 'Data permohonan pinjaman tidak ditemukan.' });
    return;
  }
  if (loan.status_pinjaman !== 'Diajukan') {
    res.status(400).json({ error: `Pinjaman ${noPinjaman} sudah berstatus '${loan.status_pinjaman}'.` });
    return;
  }

  const prefill = buildPrefillData(loan.no_anggota, noPinjaman);
  if (!prefill) {
    res.status(404).json({ error: 'Data anggota pemohon tidak ditemukan.' });
    return;
  }

  const idPetugas = resolveOperatorPetugasId(req.user!);
  const tglKeputusan = (tgl_pencairan || new Date().toISOString().slice(0, 10)).trim();
  const baseDate = parseIsoDateStrict(tglKeputusan);
  if (!baseDate) {
    res.status(400).json({ error: 'Format Tanggal Pencairan wajib tanggal kalender valid YYYY-MM-DD.' });
    return;
  }

  if (keputusan === 'Ditolak') {
    const alasan = (alasan_penolakan || '').trim();
    if (!alasan) {
      res.status(400).json({ error: 'Alasan penolakan wajib diisi apabila keputusan DITOLAK [O5].' });
      return;
    }

    runInTransaction(() => {
      db.prepare(`
        UPDATE pinjaman
        SET status_pinjaman = 'Ditolak', alasan_penolakan = ?, id_petugas = ?
        WHERE no_pinjaman = ?
      `).run(alasan, idPetugas, noPinjaman);

      recordLog({
        id_user: req.user!.id_user,
        aktivitas: 'Penolakan Pinjaman [O5]',
        keterangan: `Permohonan pinjaman ${noPinjaman} (${prefill.nama_anggota}) DITOLAK oleh Pimpinan. Alasan: ${alasan}`,
        kategori: 'SISTEM',
        referensi_id: noPinjaman,
      });
    });

    notifyMember(loan.no_anggota, {
      judul: 'Permohonan Pinjaman Anda Ditolak',
      pesan: `Permohonan pinjaman ${noPinjaman} sebesar Rp ${Number(loan.jumlah_diajukan).toLocaleString('id-ID')} ditolak oleh Pimpinan. Alasan: ${alasan}`,
      tipe: 'danger',
      kategori: 'PINJAMAN',
      target_nav: 'pinjaman',
      referensi_id: noPinjaman,
    });

    res.json({
      message: `Permohonan pinjaman ${noPinjaman} ditolak.`,
      o5: {
        no_sk_pencairan: `SK-${noPinjaman}`,
        no_pinjaman: noPinjaman,
        status_keputusan: 'Ditolak',
        tanggal_keputusan: tglKeputusan,
        no_anggota: prefill.no_anggota,
        nama_anggota: prefill.nama_anggota,
        nominal_diajukan: loan.jumlah_diajukan,
        alasan_penolakan: alasan,
      },
    });
    return;
  }

  // Disetujui
  if ((alasan_penolakan || '').trim()) {
    res.status(400).json({
      error: 'Keputusan ambigu: Alasan Penolakan sedang terisi saat memilih Disetujui. Kosongkan Alasan Penolakan untuk menyetujui, atau klik Tolak untuk menolak pinjaman.',
    });
    return;
  }
  if (prefill.status_anggota !== 'Aktif') {
    res.status(400).json({ error: `Tidak dapat menyetujui pinjaman karena anggota ${prefill.nama_anggota} berstatus Non-Aktif.` });
    return;
  }
  if (prefill.status_pegawai !== 'Aktif') {
    res.status(400).json({
      error: `Tidak dapat menyetujui pinjaman karena status pegawai ${prefill.nama_anggota} di SI Personalia adalah Non-Aktif (resign/berhenti).`,
    });
    return;
  }

  const approvedAmount = Number(jumlah_disetujui ?? loan.jumlah_diajukan);
  const approvedTenor = Number(tenor_bulan ?? loan.jumlah_cicilan_kali);
  const approvedBunga = Number(bunga_persen ?? loan.bunga_persen);
  const rawDueDay = Number(tgl_jatuh_tempo_hari ?? 25);

  if (!Number.isFinite(approvedAmount) || approvedAmount <= 0) {
    res.status(400).json({ error: 'Jumlah disetujui wajib berupa angka lebih besar dari Rp 0.' });
    return;
  }
  if (!Number.isInteger(approvedTenor) || approvedTenor < 1 || approvedTenor > 60) {
    res.status(400).json({ error: 'Tenor bulan wajib bilangan bulat antara 1 sampai 60 bulan.' });
    return;
  }
  if (!Number.isFinite(approvedBunga) || approvedBunga < 0 || approvedBunga > 100) {
    res.status(400).json({ error: 'Persentase jasa/bunga harus antara 0% sampai 100%.' });
    return;
  }
  if (!Number.isInteger(rawDueDay) || rawDueDay < 1 || rawDueDay > 28) {
    res.status(400).json({ error: 'Tanggal jatuh tempo bulanan harus antara 1 sampai 28.' });
    return;
  }
  const dueDay = rawDueDay;

  if (approvedAmount > prefill.sisa_plafon_tersedia) {
    res.status(400).json({
      error: `Jumlah disetujui (Rp ${approvedAmount.toLocaleString('id-ID')}) melebihi sisa plafon tersedia kebijakan ${prefill.policy.plafon_persen}% / ${formatPlafonMul(prefill.policy.plafon_persen)} simpanan (Rp ${prefill.sisa_plafon_tersedia.toLocaleString('id-ID')}).`,
    });
    return;
  }
  if (approvedAmount > prefill.saldo_kas_koperasi) {
    res.status(400).json({
      error: `Jumlah disetujui melebihi Saldo Kas Koperasi tersedia (Rp ${prefill.saldo_kas_koperasi.toLocaleString('id-ID')}).`,
    });
    return;
  }

  const defaultPokok = Math.ceil(approvedAmount / approvedTenor);
  const defaultJasa = Math.round((approvedAmount * approvedBunga) / 100);
  const rawNilaiCicilan = nilai_cicilan !== undefined ? Number(nilai_cicilan) : defaultPokok + defaultJasa;
  if (!Number.isFinite(rawNilaiCicilan) || rawNilaiCicilan <= 0) {
    res.status(400).json({ error: 'Nilai cicilan per bulan wajib berupa angka lebih besar dari Rp 0.' });
    return;
  }
  const finalNilaiCicilan = rawNilaiCicilan;

  if (finalNilaiCicilan <= defaultJasa) {
    res.status(400).json({
      error: `Nilai cicilan per bulan (Rp ${finalNilaiCicilan.toLocaleString('id-ID')}) harus lebih besar dari komponen jasa/bunga bulanan (Rp ${defaultJasa.toLocaleString('id-ID')}).`,
    });
    return;
  }
  if ((finalNilaiCicilan - defaultJasa) * approvedTenor + Math.floor(approvedTenor / 2) < approvedAmount) {
    res.status(400).json({
      error: 'Total porsi pokok cicilan selama tenor tidak boleh lebih kecil dari pokok pinjaman yang disetujui.',
    });
    return;
  }

  if (finalNilaiCicilan > prefill.kapasitas_angsuran_tersisa) {
    res.status(400).json({
      error: `Nilai cicilan (Rp ${finalNilaiCicilan.toLocaleString('id-ID')}) melebihi sisa kapasitas ${prefill.policy.rasio_gaji_maks_persen}% gaji bersih (Rp ${prefill.kapasitas_angsuran_tersisa.toLocaleString('id-ID')}).`,
    });
    return;
  }

  runInTransaction(() => {
    db.prepare(`
      UPDATE pinjaman
      SET status_pinjaman = 'Aktif/Dicairkan',
          tgl_pencairan = ?,
          jumlah_pinjaman = ?,
          jumlah_cicilan_kali = ?,
          bunga_persen = ?,
          nilai_cicilan = ?,
          tgl_jatuh_tempo_hari = ?,
          id_petugas = ?,
          alasan_penolakan = NULL
      WHERE no_pinjaman = ?
    `).run(tglKeputusan, approvedAmount, approvedTenor, approvedBunga, finalNilaiCicilan, dueDay, idPetugas, noPinjaman);

    const insertCicilan = db.prepare(`
      INSERT INTO cicilan (
        no_pinjaman, cicilan_ke, id_petugas, tgl_jatuh_tempo, tgl_bayar,
        jumlah_dibayar, status_cicilan, cara_bayar, pokok_dibayar, jasa_dibayar, status_potong_gaji
      ) VALUES (?, ?, ?, ?, NULL, 0, 'Belum Bayar', NULL, 0, 0, 'Menunggu')
    `);

    for (let i = 1; i <= approvedTenor; i++) {
      const due = new Date(baseDate.getFullYear(), baseDate.getMonth() + i, dueDay);
      const dueStr = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`;
      insertCicilan.run(noPinjaman, i, idPetugas, dueStr);
    }

    recordLog({
      id_user: req.user!.id_user,
      aktivitas: 'Persetujuan & Pencairan Pinjaman [O5]',
      keterangan: `Pinjaman ${noPinjaman} (${prefill.nama_anggota}) DISETUJUI sebesar Rp ${approvedAmount.toLocaleString('id-ID')} (${approvedTenor} bulan, cicilan Rp ${finalNilaiCicilan.toLocaleString('id-ID')}/bln wajib potong gaji). Jadwal cicilan terbentuk otomatis.`,
      kategori: 'RIWAYAT_SALDO',
      referensi_id: noPinjaman,
      nominal_perubahan: -approvedAmount,
    });
  });

  notifyMember(loan.no_anggota, {
    judul: 'Permohonan Pinjaman Anda Disetujui',
    pesan: `Selamat! Pinjaman ${noPinjaman} sebesar Rp ${approvedAmount.toLocaleString('id-ID')} (${approvedTenor} bulan, cicilan Rp ${finalNilaiCicilan.toLocaleString('id-ID')}/bln) telah disetujui dan dicairkan.`,
    tipe: 'success',
    kategori: 'PINJAMAN',
    target_nav: 'pinjaman',
    referensi_id: noPinjaman,
  });
  notifyRole('Petugas', {
    judul: 'Pinjaman Baru Disetujui Pimpinan',
    pesan: `Pinjaman ${noPinjaman} atas nama ${prefill.nama_anggota} (Rp ${approvedAmount.toLocaleString('id-ID')}, ${approvedTenor} bln) telah disetujui Pimpinan dan jadwal cicilan telah aktif.`,
    tipe: 'info',
    kategori: 'PINJAMAN',
    target_nav: 'cicilan',
    referensi_id: noPinjaman,
  });

  res.json({
    message: `Pinjaman ${noPinjaman} disetujui & dicairkan. Surat Persetujuan [O5] dan ${approvedTenor} jadwal cicilan terbentuk.`,
    o5: {
      no_sk_pencairan: `SK-${noPinjaman}`,
      no_pinjaman: noPinjaman,
      status_keputusan: 'Disetujui',
      tanggal_keputusan: tglKeputusan,
      tanggal_pencairan: tglKeputusan,
      no_anggota: prefill.no_anggota,
      nama_anggota: prefill.nama_anggota,
      nominal_diajukan: loan.jumlah_diajukan,
      jumlah_disetujui: approvedAmount,
      tenor_bulan: approvedTenor,
      nilai_cicilan: finalNilaiCicilan,
      tgl_jatuh_tempo_hari: dueDay,
      metode_pembayaran: 'WAJIB POTONG GAJI LANGSUNG',
    },
  });
});

export default router;
