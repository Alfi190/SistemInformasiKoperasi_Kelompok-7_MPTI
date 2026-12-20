import bcrypt from 'bcryptjs';
import { db, runInTransaction } from './database.js';
import { createCashTransaction, generateInstallmentSchedule } from '../services/balanceService.js';

export function seedIfEmpty(): void {
  const existingUsers = db.prepare(`SELECT COUNT(*) AS cnt FROM users`).get() as { cnt: number };
  if (Number(existingUsers.cnt) > 0) return;

  const passwordHash = bcrypt.hashSync('password123', 10);

  runInTransaction(() => {
    // 1. Users Pengelola (strictly 3 roles: Pengurus, Manajer, Anggota)
    const insertUser = db.prepare(`
      INSERT INTO users (id_anggota, nama, username, password_hash, role, status_user)
      VALUES (?, ?, ?, ?, ?, 'Aktif')
    `);
    insertUser.run(null, 'Rina Kusuma', 'pengurus01', passwordHash, 'Pengurus');
    insertUser.run(null, 'Hendra Wijaya', 'manajer01', passwordHash, 'Manajer');

    // 2. Modal / Saldo Kas Awal Koperasi (seimbang & terpisah dari saldo simpanan anggota)
    createCashTransaction({
      tgl_transaksi: '2026-10-31',
      jenis_transaksi: 'Penerimaan',
      kategori: 'Modal Awal Kas',
      nominal: 5000000,
      keterangan: 'Saldo kas awal operasional Koperasi Karyawan PT ABC Padang',
      status_verifikasi: 'Terverifikasi',
      idempotency_key: 'SEED-KAS-AWAL-20261031',
      petugas: 'Rina Kusuma',
    });

    // 3. 5 Anggota Aktif Awal + Pendaftaran [I-1 -> O-1]
    const membersData = [
      {
        no_anggota: 'AGT-2026-0001',
        no_formulir: 'FORM-2026-0001',
        nip: '19980412001',
        nik: '1371011204980001',
        nama_lengkap: 'Andi Pratama',
        tempat_lahir: 'Padang',
        tgl_lahir: '1998-04-12',
        jenis_kelamin: 'L',
        unit_kerja: 'Teknologi Informasi',
        jabatan: 'Senior Software Engineer',
        alamat: 'Jl. Khatib Sulaiman No. 14, Padang Utara, Padang',
        no_hp: '081234567801',
        email: 'andi.pratama@ptabc.co.id',
        gaji_bersih: 9500000,
        bank: 'Bank Mandiri',
        ss_nominal: 2350000,
      },
      {
        no_anggota: 'AGT-2026-0002',
        no_formulir: 'FORM-2026-0002',
        nip: '19960811002',
        nik: '1371025108960002',
        nama_lengkap: 'Siti Nurhaliza',
        tempat_lahir: 'Bandung',
        tgl_lahir: '1996-08-11',
        jenis_kelamin: 'P',
        unit_kerja: 'Keuangan & Akuntansi',
        jabatan: 'Staff Akuntansi',
        alamat: 'Jl. Prof. Dr. Hamka No. 23, Padang Utara, Padang',
        no_hp: '081234567802',
        email: 'siti.nurhaliza@ptabc.co.id',
        gaji_bersih: 8200000,
        bank: 'Bank BCA',
        ss_nominal: 1850000,
      },
      {
        no_anggota: 'AGT-2026-0003',
        no_formulir: 'FORM-2026-0003',
        nip: '19950325003',
        nik: '1371032503950003',
        nama_lengkap: 'Rahmat Hidayat',
        tempat_lahir: 'Jakarta',
        tgl_lahir: '1995-03-25',
        jenis_kelamin: 'L',
        unit_kerja: 'Operasional & Produksi',
        jabatan: 'Supervisor Produksi',
        alamat: 'Perum Griya Indah Jl. Kenanga 8, Kuranji, Padang',
        no_hp: '081234567803',
        email: 'rahmat.hidayat@ptabc.co.id',
        gaji_bersih: 11000000,
        bank: 'Bank Mandiri',
        ss_nominal: 2350000,
      },
      {
        no_anggota: 'AGT-2026-0004',
        no_formulir: 'FORM-2026-0004',
        nip: '19940718004',
        nik: '1371041807940004',
        nama_lengkap: 'Budi Santoso',
        tempat_lahir: 'Semarang',
        tgl_lahir: '1994-07-18',
        jenis_kelamin: 'L',
        unit_kerja: 'Operasional & Produksi',
        jabatan: 'Operator Mesin Senior',
        alamat: 'Jl. Bypass KM 9 No. 22, Lubuk Begalung, Padang',
        no_hp: '081234567804',
        email: 'budi.santoso@ptabc.co.id',
        gaji_bersih: 6000000,
        bank: 'Bank BRI',
        ss_nominal: 1350000,
      },
      {
        no_anggota: 'AGT-2026-0005',
        no_formulir: 'FORM-2026-0005',
        nip: '19971209005',
        nik: '1371054912970005',
        nama_lengkap: 'Dewi Lestari',
        tempat_lahir: 'Yogyakarta',
        tgl_lahir: '1997-12-09',
        jenis_kelamin: 'P',
        unit_kerja: 'Pemasaran & Penjualan',
        jabatan: 'Account Executive',
        alamat: 'Jl. Jend. Sudirman No. 17, Padang Barat, Padang',
        no_hp: '081234567805',
        email: 'dewi.lestari@ptabc.co.id',
        gaji_bersih: 8800000,
        bank: 'Bank BNI',
        ss_nominal: 1350000,
      },
    ];

    const insertAnggota = db.prepare(`
      INSERT INTO anggota (
        no_anggota, nip, nik, nama_lengkap, tempat_lahir, tgl_lahir, jenis_kelamin,
        unit_kerja, jabatan, alamat, no_hp, email, status_anggota, tgl_daftar, tgl_aktif
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Aktif', '2026-11-02', '2026-11-02')
    `);

    const insertPendaftaran = db.prepare(`
      INSERT INTO pendaftaran_anggota (
        no_formulir, id_anggota, tgl_daftar, berkas_ktp, pas_foto, setuju_potong_gaji,
        status_verifikasi, tgl_verifikasi, petugas_verifikasi, catatan_verifikasi
      ) VALUES (?, ?, '2026-11-02', 1, 1, 1, 'Diverifikasi', '2026-11-02', 'Rina Kusuma', 'Data identitas lengkap dan aktif.')
    `);

    const insertBatch = db.prepare(`
      INSERT INTO batch_potongan_gaji (
        no_daftar, periode, tgl_terbit, sumber, status_batch, petugas_verifikasi, tgl_verifikasi
      ) VALUES ('DPG-2026-11', '2026-11', '2026-11-25', 'Divisi Penggajian PT ABC', 'Diverifikasi', 'Rina Kusuma', '2026-11-25')
    `);
    const idBatch = Number(insertBatch.run().lastInsertRowid);

    const insertDetail = db.prepare(`
      INSERT INTO detail_potongan_gaji (
        id_batch, id_anggota, gaji_bersih, simpanan_pokok, simpanan_wajib,
        jml_potongan, nilai_ditagihkan, nilai_diterima, status_potongan,
        status_penerimaan, tgl_transfer_kas, no_transaksi_penggajian, id_transaksi_kas
      ) VALUES (?, ?, ?, 100000, 50000, 150000, 150000, 150000, 'Terlaksana', 'Diterima', '2026-11-25', ?, ?)
    `);

    const insertSimpanan = db.prepare(`
      INSERT INTO transaksi_simpanan (
        no_transaksi, id_anggota, id_detail_potongan, tgl_transaksi, jenis_simpanan,
        jenis_transaksi, nominal, cara_bayar, bank_asal, no_referensi, tgl_transfer,
        status_verifikasi, id_transaksi_kas, idempotency_key, petugas_verifikasi, tgl_verifikasi
      ) VALUES (?, ?, ?, ?, ?, 'Setoran', ?, ?, ?, ?, ?, 'Terverifikasi', ?, ?, 'Rina Kusuma', ?)
    `);

    let andiId = 0;
    membersData.forEach((m, idx) => {
      const seq = String(idx + 1).padStart(4, '0');
      const idAnggota = Number(
        insertAnggota.run(
          m.no_anggota,
          m.nip,
          m.nik,
          m.nama_lengkap,
          m.tempat_lahir,
          m.tgl_lahir,
          m.jenis_kelamin,
          m.unit_kerja,
          m.jabatan,
          m.alamat,
          m.no_hp,
          m.email
        ).lastInsertRowid
      );
      if (idx === 0) andiId = idAnggota;

      insertPendaftaran.run(m.no_formulir, idAnggota);
      insertUser.run(idAnggota, m.nama_lengkap, m.nip, passwordHash, 'Anggota');

      // [I-2 -> O-2] Potongan Gaji SP (100.000) + SW (50.000) periode 2026-11
      const idKasPotong = createCashTransaction({
        tgl_transaksi: '2026-11-25',
        jenis_transaksi: 'Penerimaan',
        kategori: 'Potongan Gaji Simpanan',
        nominal: 150000,
        keterangan: `Potongan gaji SP & SW periode 2026-11 — ${m.nama_lengkap} (${m.no_anggota})`,
        status_verifikasi: 'Terverifikasi',
        idempotency_key: `SEED-PG-202611-${m.no_anggota}`,
        petugas: 'Rina Kusuma',
      });

      const idDetail = Number(
        insertDetail.run(idBatch, idAnggota, m.gaji_bersih, `PG-202611-${seq}`, idKasPotong).lastInsertRowid
      );

      insertSimpanan.run(
        `SP-2026-${seq}`,
        idAnggota,
        idDetail,
        '2026-11-25',
        'Pokok',
        100000,
        'Transfer',
        null,
        `DPG-2026-11`,
        '2026-11-25',
        idKasPotong,
        `SEED-SP-${m.no_anggota}`,
        '2026-11-25'
      );

      insertSimpanan.run(
        `SW-2026-${seq}`,
        idAnggota,
        idDetail,
        '2026-11-25',
        'Wajib',
        50000,
        'Transfer',
        null,
        `DPG-2026-11`,
        '2026-11-25',
        idKasPotong,
        `SEED-SW-${m.no_anggota}`,
        '2026-11-25'
      );

      // [I-3 -> O-3] Setoran Simpanan Sukarela awal anggota
      const idKasSs = createCashTransaction({
        tgl_transaksi: '2026-11-28',
        jenis_transaksi: 'Penerimaan',
        kategori: 'Simpanan Sukarela',
        nominal: m.ss_nominal,
        keterangan: `Setoran Simpanan Sukarela ${m.nama_lengkap} (${m.no_anggota})`,
        status_verifikasi: 'Terverifikasi',
        idempotency_key: `SEED-SS-${m.no_anggota}`,
        petugas: 'Rina Kusuma',
      });

      insertSimpanan.run(
        `SS-2026-${seq}`,
        idAnggota,
        null,
        '2026-11-28',
        'Sukarela',
        m.ss_nominal,
        'Transfer',
        m.bank,
        `TRF-SS-20261128-${idx + 1}`,
        '2026-11-28',
        idKasSs,
        `SEED-SS-TX-${m.no_anggota}`,
        '2026-11-28'
      );
    });

    // 4. Contoh 1 Pinjaman Dicairkan milik Andi Pratama (saldo Rp 2.500.000 -> plafon 80% = Rp 2.000.000)
    // Mengajukan Rp 1.800.000, tenor 6 bulan, jasa flat 1%/bln = Rp 18.000/bln (total jasa Rp 108.000)
    const idPengajuan = Number(
      db
        .prepare(`
          INSERT INTO pengajuan_pinjaman (
            no_pengajuan, id_anggota, tgl_pengajuan, saldo_simpanan, saldo_kas, plafon,
            gaji_bersih, nominal_diajukan, tenor_bulan, tujuan, angsuran_estimasi,
            dokumen_pendukung, status_pengajuan, petugas_verifikasi, tgl_verifikasi
          ) VALUES (
            'PJN-2026-0001', ?, '2026-12-01', 2500000, 15000000, 2000000,
            9500000, 1800000, 6, 'Renovasi rumah keluarga', 318000,
            'Slip gaji & KTA O-1 terlampir', 'Disetujui', 'Hendra Wijaya', '2026-12-02'
          )
        `)
        .run(andiId).lastInsertRowid
    );

    const idKasCair = createCashTransaction({
      tgl_transaksi: '2026-12-03',
      jenis_transaksi: 'Pengeluaran',
      kategori: 'Pencairan Pinjaman',
      nominal: 1800000,
      keterangan: 'Pencairan pinjaman PJ-2026-0001 a.n. Andi Pratama (SK-PJ-2026-0001)',
      status_verifikasi: 'Terverifikasi',
      idempotency_key: 'SEED-CAIR-PJ-2026-0001',
      petugas: 'Rina Kusuma',
    });

    const idPinjaman = Number(
      db
        .prepare(`
          INSERT INTO pinjaman (
            no_pinjaman, id_pengajuan, no_sk, keputusan, jumlah_disetujui, tenor_bulan,
            angsuran_bulanan, metode_perhitungan, total_jasa_disetujui, tgl_keputusan,
            tgl_pencairan, tgl_jatuh_tempo_pertama, status_pencairan, status_pinjaman,
            bukti_pencairan, id_transaksi_kas
          ) VALUES (
            'PJ-2026-0001', ?, 'SK-PJ-2026-0001', 'Disetujui', 1800000, 6,
            318000, 'Flat', 108000, '2026-12-02',
            '2026-12-03', '2026-12-10', 'Dicairkan', 'Belum Lunas',
            'TRF-CAIR-20261203-01', ?
          )
        `)
        .run(idPengajuan, idKasCair).lastInsertRowid
    );

    generateInstallmentSchedule(idPinjaman, 1800000, 6, 108000, '2026-12-10');

    // Pembayaran angsuran ke-1 lunas penuh (Rp 318.000 = pokok 300.000 + jasa 18.000)
    const idKasAng1 = createCashTransaction({
      tgl_transaksi: '2026-12-10',
      jenis_transaksi: 'Penerimaan',
      kategori: 'Pembayaran Angsuran',
      nominal: 318000,
      keterangan: 'Pembayaran angsuran ke-1 PJ-2026-0001 a.n. Andi Pratama',
      status_verifikasi: 'Terverifikasi',
      idempotency_key: 'SEED-ANG-1-PJ-2026-0001',
      petugas: 'Rina Kusuma',
    });

    const idPay1 = Number(
      db
        .prepare(`
          INSERT INTO pembayaran_angsuran (
            no_bukti, id_pinjaman, id_anggota, tgl_bayar, total_dibayar, cara_bayar,
            no_referensi, jenis_pembayaran, status_verifikasi, id_transaksi_kas,
            idempotency_key, petugas_verifikasi, tgl_verifikasi
          ) VALUES (
            'ANG-2026-0001', ?, ?, '2026-12-10', 318000, 'Transfer',
            'TRF-ANG-001', 'Angsuran Berjalan', 'Terverifikasi', ?,
            'SEED-PAY-ANG-0001', 'Rina Kusuma', '2026-12-10'
          )
        `)
        .run(idPinjaman, andiId, idKasAng1).lastInsertRowid
    );

    const jadwal1 = db
      .prepare(`SELECT id_jadwal FROM jadwal_angsuran WHERE id_pinjaman = ? AND angsuran_ke = 1`)
      .get(idPinjaman) as { id_jadwal: number };

    db.prepare(`
      INSERT INTO alokasi_pembayaran (id_pembayaran, id_jadwal, pokok_dibayar, jasa_dibayar, total_dialokasikan)
      VALUES (?, ?, 300000, 18000, 318000)
    `).run(idPay1, jadwal1.id_jadwal);

    db.prepare(`
      UPDATE jadwal_angsuran
      SET pokok_dibayar = 300000, jasa_dibayar = 18000, sisa_tagihan = 0, status_realisasi = 'Terlaksana'
      WHERE id_jadwal = ?
    `).run(jadwal1.id_jadwal);
  });
}
