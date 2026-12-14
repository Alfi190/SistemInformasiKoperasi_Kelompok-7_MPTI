import { Router } from 'express';
import { db, runInTransaction } from '../db/database.js';
import { requireAuth, requireRole, resolveOperatorPetugasId, type AuthedRequest } from '../middleware/auth.js';
import { upload, cleanupUploadedFiles, verifyUploadedMagicBytes } from '../middleware/upload.js';
import { getMemberBalances, parsePeriodStrict, terbilang } from '../services/balanceService.js';
import { recordLog } from '../services/logService.js';
import { notifyMember, notifyRole } from '../services/notificationService.js';
import { getPolicy } from '../services/policyService.js';

const router = Router();

function nextSimpananTxNumber(kodeJenis: 'SP' | 'SW' | 'SS'): string {
  const year = String(new Date().getFullYear());
  const row = db
    .prepare(`SELECT MAX(CAST(substr(no_transaksi, -4) AS INTEGER)) AS max_seq FROM simpanan WHERE kode_jenis = ? AND no_transaksi LIKE ?`)
    .get(kodeJenis, `${kodeJenis}-${year}-%`) as { max_seq: number | null } | undefined;
  const seq = Number(row?.max_seq || 0) + 1;
  return `${kodeJenis}-${year}-${String(seq).padStart(4, '0')}`;
}

function buildBatchItems(periode: string) {
  const policy = getPolicy();
  const activeMembers = db
    .prepare(`
      SELECT a.no_anggota, a.nip, p.nama, p.gaji_bersih, p.potongan_berjalan
      FROM anggota a
      JOIN pegawai p ON p.nip = a.nip
      WHERE a.status_anggota = 'Aktif' AND p.status_pegawai = 'Aktif'
      ORDER BY a.no_anggota ASC
    `)
    .all() as Array<{
      no_anggota: string;
      nip: string;
      nama: string;
      gaji_bersih: number;
      potongan_berjalan: number;
    }>;

  let tot_simpok = 0;
  let tot_simwaj = 0;

  const items = activeMembers.map((m) => {
    const hasSp = db
      .prepare(`SELECT 1 FROM simpanan WHERE no_anggota = ? AND kode_jenis = 'SP' AND status_verifikasi != 'Ditolak' LIMIT 1`)
      .get(m.no_anggota);
    const hasSwPeriode = db
      .prepare(`SELECT 1 FROM simpanan WHERE no_anggota = ? AND kode_jenis = 'SW' AND periode_simpanan = ? AND status_verifikasi != 'Ditolak' LIMIT 1`)
      .get(m.no_anggota, periode);

    const simpok = hasSp ? 0 : policy.simpanan_pokok;
    const simwaj = hasSwPeriode ? 0 : policy.simpanan_wajib;
    const total_potongan = simpok + simwaj;
    const gaji_tersedia = Math.max(0, Number(m.gaji_bersih || 0) - Number(m.potongan_berjalan || 0));
    const cukup_gaji = total_potongan === 0 || gaji_tersedia >= total_potongan;

    if (cukup_gaji) {
      tot_simpok += simpok;
      tot_simwaj += simwaj;
    }

    return {
      no_anggota: m.no_anggota,
      nip_pegawai: m.nip,
      nama_anggota: m.nama,
      gaji_bersih: Number(m.gaji_bersih),
      gaji_tersedia,
      cukup_gaji,
      simpok,
      simwaj,
      total_potongan,
      already_processed: simpok === 0 && simwaj === 0,
    };
  });

  return {
    periode,
    no_daftar_potongan: `DPG-${periode.replace('/', '')}`,
    sumber_dokumen: 'Divisi Penggajian PT ABC (SI Penggajian)',
    items,
    tot_simpok,
    tot_simwaj,
    total_akumulasi: tot_simpok + tot_simwaj,
  };
}

// List savings transactions (Petugas/Pimpinan/Anggota)
router.get('/', requireAuth, requireRole('Petugas', 'Pimpinan', 'Anggota'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { kode_jenis, periode, no_anggota } = req.query as {
    kode_jenis?: string;
    periode?: string;
    no_anggota?: string;
  };

  let query = `
    SELECT s.*, p.nama AS nama_anggota, p.nip, js.nama_jenis, pt.nama_petugas
    FROM simpanan s
    JOIN anggota a ON a.no_anggota = s.no_anggota
    JOIN pegawai p ON p.nip = a.nip
    JOIN jenis_simpanan js ON js.kode_jenis = s.kode_jenis
    JOIN petugas pt ON pt.id_petugas = s.id_petugas
    WHERE 1=1
  `;
  const params: string[] = [];

  if (user.role === 'Anggota') {
    query += ' AND s.no_anggota = ?';
    params.push(user.no_anggota || '__NONE__');
  } else if (no_anggota && no_anggota !== 'ALL') {
    query += ' AND s.no_anggota = ?';
    params.push(no_anggota);
  }

  if (kode_jenis && kode_jenis !== 'ALL') {
    query += ' AND s.kode_jenis = ?';
    params.push(kode_jenis);
  }
  if (periode) {
    query += ' AND s.periode_simpanan = ?';
    params.push(periode);
  }

  query += ' ORDER BY s.tgl_transaksi DESC, s.no_transaksi DESC';

  const rows = db.prepare(query).all(...params);
  res.json({ simpanan: rows });
});

// Preview [I2] Potong Gaji Simpanan Pokok & Wajib (Petugas only)
router.get('/potong-gaji/preview', requireAuth, requireRole('Petugas'), (req: AuthedRequest, res) => {
  const periode = String(req.query.periode || '').trim();
  const parsed = /^\d{2}\/\d{4}$/.test(periode) ? parsePeriodStrict(periode) : null;
  if (!parsed) {
    res.status(400).json({ error: 'Format Periode Gaji wajib MM/YYYY yang valid (contoh: 12/2026).' });
    return;
  }

  const batch = buildBatchItems(parsed.slash);
  res.json(batch);
});

// Confirm [I2] -> [O2] (Petugas only)
router.post('/potong-gaji/confirm', requireAuth, requireRole('Petugas'), (req: AuthedRequest, res) => {
  const { periode, tgl_transaksi } = req.body as { periode?: string; tgl_transaksi?: string };
  const rawPeriode = (periode || '').trim();
  const parsed = /^\d{2}\/\d{4}$/.test(rawPeriode) ? parsePeriodStrict(rawPeriode) : null;
  if (!parsed) {
    res.status(400).json({ error: 'Format Periode Gaji wajib MM/YYYY yang valid (RB-02).' });
    return;
  }
  const cleanPeriode = parsed.slash;

  const txDate = (tgl_transaksi || new Date().toISOString().slice(0, 10)).trim();
  const idPetugas = resolveOperatorPetugasId(req.user!);
  const createdReceipts: Array<Record<string, unknown>> = [];
  let batch!: ReturnType<typeof buildBatchItems>;
  let pendingItems: ReturnType<typeof buildBatchItems>['items'] = [];
  let skippedInsufficient = 0;

  runInTransaction(() => {
    batch = buildBatchItems(cleanPeriode);
    const needDeduction = batch.items.filter((i) => i.total_potongan > 0);
    if (needDeduction.length === 0) {
      throw Object.assign(
        new Error(`Seluruh anggota aktif untuk periode ${cleanPeriode} sudah tercatat potongan simpanannya.`),
        { status: 400 }
      );
    }
    pendingItems = needDeduction.filter((i) => i.cukup_gaji);
    skippedInsufficient = needDeduction.length - pendingItems.length;
    if (pendingItems.length === 0) {
      throw Object.assign(
        new Error(`Tidak ada anggota yang memenuhi kecukupan sisa gaji bersih untuk potongan periode ${cleanPeriode}.`),
        { status: 400 }
      );
    }

    const insertStmt = db.prepare(`
      INSERT INTO simpanan (
        no_transaksi, no_anggota, kode_jenis, id_petugas, tgl_transaksi,
        periode_simpanan, jumlah_setoran, cara_bayar, no_referensi, keterangan, status_verifikasi
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Potong Gaji', ?, ?, 'Terverifikasi')
    `);

    for (const item of pendingItems) {
      if (item.simpok > 0) {
        const noTxSp = nextSimpananTxNumber('SP');
        insertStmt.run(
          noTxSp,
          item.no_anggota,
          'SP',
          idPetugas,
          txDate,
          cleanPeriode,
          item.simpok,
          batch.no_daftar_potongan,
          `Simpanan Pokok (1x saat daftar) via SI Penggajian [${batch.no_daftar_potongan}]`
        );
      }
      if (item.simwaj > 0) {
        const noTxSw = nextSimpananTxNumber('SW');
        insertStmt.run(
          noTxSw,
          item.no_anggota,
          'SW',
          idPetugas,
          txDate,
          cleanPeriode,
          item.simwaj,
          batch.no_daftar_potongan,
          `Potongan Gaji Simpanan Wajib periode ${cleanPeriode} [${batch.no_daftar_potongan}]`
        );
      }

      const bal = getMemberBalances({ no_anggota: item.no_anggota })[0];
      createdReceipts.push({
        no_bukti_potong: `BPG-${cleanPeriode.replace('/', '')}-${item.no_anggota.slice(-4)}`,
        tanggal_catat: txDate,
        no_anggota: item.no_anggota,
        nip_pegawai: item.nip_pegawai,
        nama_anggota: item.nama_anggota,
        periode: cleanPeriode,
        no_referensi_i2: batch.no_daftar_potongan,
        simpok: item.simpok,
        simwaj: item.simwaj,
        total_potongan: item.total_potongan,
        saldo_simpok: bal?.simpok || item.simpok,
        tot_simwaj: bal?.tot_simwaj || item.simwaj,
        tot_simsuk: bal?.tot_simsuk || 0,
        saldo_simpanan: bal?.saldo_simpanan || item.total_potongan,
      });
    }

    recordLog({
      id_user: req.user!.id_user,
      aktivitas: 'Potong Gaji Simp. Pokok & Wajib [I2 -> O2]',
      keterangan: `Konfirmasi batch ${batch.no_daftar_potongan} periode ${cleanPeriode} untuk ${pendingItems.length} anggota${skippedInsufficient ? ` (${skippedInsufficient} dilewati karena gaji tidak cukup)` : ''}. Total SP: Rp ${batch.tot_simpok.toLocaleString('id-ID')}, Total SW: Rp ${batch.tot_simwaj.toLocaleString('id-ID')}.`,
      kategori: 'SI_PENGGAJIAN',
      referensi_id: batch.no_daftar_potongan,
      nominal_perubahan: batch.total_akumulasi,
    });
  });

  for (const item of pendingItems) {
    const jenisText =
      item.simpok > 0 && item.simwaj > 0
        ? 'Simpanan Pokok & Wajib'
        : item.simpok > 0
        ? 'Simpanan Pokok'
        : 'Simpanan Wajib';
    notifyMember(item.no_anggota, {
      judul: 'Gaji Terpotong untuk Simpanan',
      pesan: `Gaji periode ${cleanPeriode} terpotong Rp ${item.total_potongan.toLocaleString('id-ID')} untuk ${jenisText}. Saldo simpanan Anda telah bertambah.`,
      tipe: 'info',
      kategori: 'SIMPANAN',
      target_nav: 'simpanan',
      referensi_id: batch.no_daftar_potongan,
    });
  }
  notifyRole('Pimpinan', {
    judul: 'Potong Gaji Simpanan Periode Diproses',
    pesan: `Potong gaji simpanan periode ${cleanPeriode} (${pendingItems.length} anggota, total Rp ${batch.total_akumulasi.toLocaleString('id-ID')}) telah dikonfirmasi Petugas dan siap ditinjau di Laporan [O9].`,
    tipe: 'info',
    kategori: 'LAPORAN',
    target_nav: 'laporan',
    referensi_id: batch.no_daftar_potongan,
  });

  res.status(201).json({
    message: `Berhasil mengonfirmasi ${pendingItems.length} potongan gaji simpanan periode ${cleanPeriode}${skippedInsufficient ? ` (${skippedInsufficient} anggota dilewati karena sisa gaji tidak cukup)` : ''}. Bukti Potongan [O2] diterbitkan.`,
    no_daftar_potongan: batch.no_daftar_potongan,
    tot_simpok: batch.tot_simpok,
    tot_simwaj: batch.tot_simwaj,
    total_akumulasi: batch.total_akumulasi,
    skipped_insufficient: skippedInsufficient,
    o2_list: createdReceipts,
  });
});

// Input [I3] Setoran Simpanan Sukarela -> [O3] (Petugas & Anggota)
router.post('/sukarela', requireAuth, requireRole('Petugas', 'Anggota'), upload.single('bukti_lampiran'), verifyUploadedMagicBytes, (req: AuthedRequest, res) => {
  const user = req.user!;
  const body = req.body as {
    no_anggota?: string;
    jumlah_setoran?: string | number;
    cara_bayar?: 'Tunai' | 'Transfer';
    tgl_transaksi?: string;
    no_referensi?: string;
    bank_asal?: string;
  };

  const fail = (status: number, error: string) => {
    cleanupUploadedFiles([req.file]);
    res.status(status).json({ error });
  };

  const targetAnggota = user.role === 'Anggota' ? user.no_anggota || '' : (body.no_anggota || '').trim();
  const nominal = Number(body.jumlah_setoran || 0);
  const caraBayar = body.cara_bayar || 'Tunai';
  const txDate = (body.tgl_transaksi || new Date().toISOString().slice(0, 10)).trim();
  const noReferensi = (body.no_referensi || '').trim();
  const bankAsal = (body.bank_asal || '').trim();
  const file = req.file;
  const buktiFilename = file ? file.filename : null;

  if (!targetAnggota) {
    fail(400, 'Nomor Anggota wajib dipilih.');
    return;
  }
  if (!Number.isFinite(nominal) || nominal <= 0) {
    fail(400, 'Nominal setoran sukarela harus lebih besar dari Rp 0.');
    return;
  }
  if (!['Tunai', 'Transfer'].includes(caraBayar)) {
    fail(400, 'Cara pembayaran wajib Tunai atau Transfer.');
    return;
  }
  if (caraBayar === 'Transfer' && !noReferensi) {
    fail(400, 'Nomor referensi transfer wajib diisi untuk metode Transfer Bank.');
    return;
  }
  if (user.role === 'Anggota' && !buktiFilename) {
    fail(400, 'Unggah bukti setoran / transfer wajib dilakukan oleh Anggota.');
    return;
  }

  const member = db
    .prepare(`
      SELECT a.no_anggota, a.status_anggota, p.nip, p.nama
      FROM anggota a
      JOIN pegawai p ON p.nip = a.nip
      WHERE a.no_anggota = ?
    `)
    .get(targetAnggota) as { no_anggota: string; status_anggota: string; nip: string; nama: string } | undefined;

  if (!member || member.status_anggota !== 'Aktif') {
    fail(400, 'Anggota tidak ditemukan atau berstatus Non-Aktif.');
    return;
  }

  const isMemberSelfService = user.role === 'Anggota';
  const verifStatus = isMemberSelfService ? 'Menunggu Verifikasi' : 'Terverifikasi';
  const idPetugas = resolveOperatorPetugasId(user);
  let noTransaksi = '';

  try {
    runInTransaction(() => {
      noTransaksi = nextSimpananTxNumber('SS');
      db.prepare(`
        INSERT INTO simpanan (
          no_transaksi, no_anggota, kode_jenis, id_petugas, tgl_transaksi,
          periode_simpanan, jumlah_setoran, cara_bayar, no_referensi, bank_asal, bukti_lampiran, keterangan, status_verifikasi
        ) VALUES (?, ?, 'SS', ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        noTransaksi,
        targetAnggota,
        idPetugas,
        txDate,
        nominal,
        caraBayar,
        noReferensi || noTransaksi,
        bankAsal || null,
        buktiFilename,
        isMemberSelfService ? `Pengajuan Setoran Simpanan Sukarela (${caraBayar})` : `Setoran Simpanan Sukarela (${caraBayar})`,
        verifStatus
      );

      recordLog({
        id_user: user.id_user,
        aktivitas: isMemberSelfService
          ? 'Pengajuan Setoran Simpanan Sukarela [I3]'
          : 'Setoran Simpanan Sukarela [I3 -> O3]',
        keterangan: isMemberSelfService
          ? `${member.nama} (${targetAnggota}) mengajukan setoran Simpanan Sukarela Rp ${nominal.toLocaleString('id-ID')} via ${caraBayar}. Menunggu verifikasi Petugas.`
          : `${member.nama} (${targetAnggota}) menyetor Simpanan Sukarela Rp ${nominal.toLocaleString('id-ID')} via ${caraBayar}.`,
        kategori: isMemberSelfService ? 'SISTEM' : 'RIWAYAT_SALDO',
        referensi_id: noTransaksi,
        nominal_perubahan: isMemberSelfService ? 0 : nominal,
      });
    });
  } catch (err) {
    cleanupUploadedFiles([req.file]);
    throw err;
  }

  const updatedBalance = getMemberBalances({ no_anggota: targetAnggota })[0];

  if (isMemberSelfService) {
    notifyRole('Petugas', {
      judul: 'Verifikasi Setoran Simpanan Sukarela',
      pesan: `${member.nama} (${targetAnggota}) mengajukan setoran Simpanan Sukarela Rp ${nominal.toLocaleString('id-ID')} via ${caraBayar} (${noTransaksi}). Menunggu verifikasi Petugas.`,
      tipe: 'warning',
      kategori: 'VERIFIKASI',
      target_nav: 'simpanan',
      referensi_id: noTransaksi,
    });
  } else {
    notifyMember(targetAnggota, {
      judul: 'Setoran Simpanan Sukarela Dicatat',
      pesan: `Setoran Simpanan Sukarela sebesar Rp ${nominal.toLocaleString('id-ID')} (${noTransaksi}) telah dicatat dan terverifikasi pada saldo Anda.`,
      tipe: 'success',
      kategori: 'SIMPANAN',
      target_nav: 'simpanan',
      referensi_id: noTransaksi,
    });
  }

  res.status(201).json({
    message: isMemberSelfService
      ? `Pengajuan setoran sukarela ${noTransaksi} diterima dan menunggu verifikasi Petugas Koperasi.`
      : `Setoran Simpanan Sukarela ${noTransaksi} berhasil disimpan. Kuitansi [O3] diterbitkan.`,
    no_transaksi: noTransaksi,
    status_verifikasi: verifStatus,
    o3: isMemberSelfService
      ? null
      : {
          no_kuitansi: `KWT-${noTransaksi}`,
          no_referensi_i3: noTransaksi,
          tanggal_bayar: txDate,
          no_anggota: member.no_anggota,
          nip: member.nip,
          nama_anggota: member.nama,
          jumlah_bayar: nominal,
          cara_bayar: caraBayar,
          terbilang: terbilang(nominal),
          tot_simsuk: updatedBalance?.tot_simsuk || nominal,
          saldo_total: updatedBalance?.saldo_simpanan || nominal,
        },
  });
});

// Verify or reject member-submitted savings deposit (Petugas only)
router.post('/:no_transaksi/verifikasi', requireAuth, requireRole('Petugas'), (req: AuthedRequest, res) => {
  const noTransaksi = String(req.params.no_transaksi);
  const { aksi, catatan } = req.body as { aksi?: 'Setujui' | 'Tolak'; catatan?: string };

  if (!aksi || !['Setujui', 'Tolak'].includes(aksi)) {
    res.status(400).json({ error: 'Aksi verifikasi wajib Setujui atau Tolak.' });
    return;
  }

  const tx = db
    .prepare(`
      SELECT s.*, p.nama AS nama_anggota
      FROM simpanan s
      JOIN anggota a ON a.no_anggota = s.no_anggota
      JOIN pegawai p ON p.nip = a.nip
      WHERE s.no_transaksi = ?
    `)
    .get(noTransaksi) as
      | {
        no_transaksi: string;
        no_anggota: string;
        kode_jenis: 'SP' | 'SW' | 'SS';
        nama_anggota: string;
        jumlah_setoran: number;
        cara_bayar: string;
        status_verifikasi: string;
      }
    | undefined;

  if (!tx) {
    res.status(404).json({ error: 'Transaksi simpanan tidak ditemukan.' });
    return;
  }
  if (tx.status_verifikasi !== 'Menunggu Verifikasi') {
    res.status(400).json({ error: `Transaksi ${noTransaksi} sudah berstatus '${tx.status_verifikasi}'.` });
    return;
  }

  const nextStatus = aksi === 'Setujui' ? 'Terverifikasi' : 'Ditolak';
  const idPetugas = resolveOperatorPetugasId(req.user!);
  const isSp = tx.kode_jenis === 'SP';
  const jenisLabel = isSp ? 'Simpanan Pokok' : tx.kode_jenis === 'SW' ? 'Simpanan Wajib' : 'Simpanan Sukarela';
  let activatedMember = false;

  runInTransaction(() => {
    db.prepare(`UPDATE simpanan SET status_verifikasi = ?, id_petugas = ? WHERE no_transaksi = ?`).run(
      nextStatus,
      idPetugas,
      noTransaksi
    );

    if (isSp && aksi === 'Setujui') {
      const mRow = db.prepare(`SELECT status_anggota FROM anggota WHERE no_anggota = ?`).get(tx.no_anggota) as
        | { status_anggota: string }
        | undefined;
      if (mRow && mRow.status_anggota !== 'Aktif') {
        db.prepare(`UPDATE anggota SET status_anggota = 'Aktif' WHERE no_anggota = ?`).run(tx.no_anggota);
        db.prepare(`UPDATE user SET status_akun = 'Aktif' WHERE no_anggota = ?`).run(tx.no_anggota);
        activatedMember = true;
      }
    }

    recordLog({
      id_user: req.user!.id_user,
      aktivitas:
        aksi === 'Setujui'
          ? isSp
            ? 'Verifikasi Setoran Awal Simpanan Pokok [I1 -> SP]'
            : `Verifikasi Setoran ${jenisLabel} [I3 -> O3]`
          : isSp
          ? 'Penolakan Setoran Awal Simpanan Pokok [I1]'
          : `Penolakan Setoran ${jenisLabel} [I3]`,
      keterangan: `${aksi === 'Setujui' ? 'Menyetujui' : 'Menolak'} setoran ${jenisLabel} ${noTransaksi} (${tx.nama_anggota}) sebesar Rp ${Number(tx.jumlah_setoran).toLocaleString('id-ID')}${activatedMember ? ' dan mengaktifkan keanggotaan' : ''}${catatan ? ` (${catatan})` : ''}.`,
      kategori: aksi === 'Setujui' ? 'RIWAYAT_SALDO' : 'SISTEM',
      referensi_id: noTransaksi,
      nominal_perubahan: aksi === 'Setujui' ? Number(tx.jumlah_setoran) : 0,
    });
  });

  if (aksi === 'Setujui') {
    notifyMember(tx.no_anggota, {
      judul: activatedMember ? 'Pendaftaran Anggota & Simpanan Pokok Diterima' : 'Setoran Simpanan Anda Diterima',
      pesan: activatedMember
        ? `Setoran ${jenisLabel} ${noTransaksi} sebesar Rp ${Number(tx.jumlah_setoran).toLocaleString('id-ID')} telah diverifikasi dan keanggotaan Anda (${tx.no_anggota}) kini aktif.`
        : `Setoran ${jenisLabel} ${noTransaksi} sebesar Rp ${Number(tx.jumlah_setoran).toLocaleString('id-ID')} telah diverifikasi dan masuk ke saldo Anda.`,
      tipe: 'success',
      kategori: activatedMember ? 'KEANGGOTAAN' : 'SIMPANAN',
      target_nav: activatedMember ? 'anggota' : 'simpanan',
      referensi_id: activatedMember ? tx.no_anggota : noTransaksi,
    });
  } else {
    notifyMember(tx.no_anggota, {
      judul: 'Setoran Simpanan Anda Ditolak',
      pesan: `Pengajuan setoran ${jenisLabel} ${noTransaksi} sebesar Rp ${Number(tx.jumlah_setoran).toLocaleString('id-ID')} ditolak oleh Petugas.${catatan ? ` Catatan: ${catatan}` : ''}`,
      tipe: 'danger',
      kategori: 'SIMPANAN',
      target_nav: 'simpanan',
      referensi_id: noTransaksi,
    });
  }

  res.json({
    message:
      aksi === 'Setujui'
        ? activatedMember
          ? `Setoran ${jenisLabel} ${noTransaksi} diverifikasi dan keanggotaan ${tx.no_anggota} berhasil diaktifkan.`
          : `Setoran ${noTransaksi} telah diverifikasi dan ditambahkan ke saldo anggota.`
        : `Setoran ${noTransaksi} ditolak.`,
    status_verifikasi: nextStatus,
  });
});

export default router;
