import bcrypt from 'bcryptjs';
import { db, runInTransaction } from './database.js';

export function seedIfEmpty(): void {
  const existingDept = db.prepare(`SELECT COUNT(*) AS cnt FROM departemen`).get() as { cnt: number };
  if (Number(existingDept.cnt) > 0) return;

  const passwordHash = bcrypt.hashSync('password123', 10);

  runInTransaction(() => {
    // 1. Departemen (5 Departemen Resmi PT ABC)
    const insertDept = db.prepare(`INSERT INTO departemen (kode_dept, nama_dept) VALUES (?, ?)`);
    const depts = [
      ['DEPT-IT', 'Teknologi Informasi'],
      ['DEPT-FIN', 'Keuangan & Akuntansi'],
      ['DEPT-HRD', 'Personalia & Umum'],
      ['DEPT-OPS', 'Operasional & Produksi'],
      ['DEPT-MKT', 'Pemasaran & Penjualan'],
    ];
    for (const d of depts) insertDept.run(...d);

    // 2. Pegawai SI Personalia & SI Penggajian (45 Karyawan PT ABC: 40 Aktif, 3 Non-Aktif, 2 Staff Pengelola)
    // Catatan: 5 pegawai aktif pertama sudah terdaftar menjadi anggota koperasi dengan total simpanan Rp 10.000.000,
    // sedangkan 35 pegawai aktif lainnya + 3 non-aktif tersedia untuk pendaftaran baru [I1] -> [O1].
    const insertPegawai = db.prepare(`
      INSERT INTO pegawai (nip, nama, tempat_lahir, tgl_lahir, jenis_kelamin, alamat, no_telp, kode_dept, jabatan, status_pegawai, gaji_bersih, potongan_berjalan, email)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const employees: Array<[string, string, string, string, string, string, string, string, string, 'Aktif' | 'Non-Aktif', number, number, string]> = [
      // 40 Pegawai Aktif PT ABC siap mendaftar menjadi anggota koperasi
      ['19980412001', 'Andi Pratama', 'Padang', '1998-04-12', 'Laki-laki', 'Jl. Khatib Sulaiman No. 14, Padang Utara, Padang', '081234567801', 'DEPT-IT', 'Senior Software Engineer', 'Aktif', 9500000, 500000, 'andi.pratama@ptabc.co.id'],
      ['19960811002', 'Siti Nurhaliza', 'Bandung', '1996-08-11', 'Perempuan', 'Jl. Prof. Dr. Hamka No. 23, Padang Utara, Padang', '081234567802', 'DEPT-FIN', 'Staff Akuntansi', 'Aktif', 8200000, 400000, 'siti.nurhaliza@ptabc.co.id'],
      ['19950325003', 'Rahmat Hidayat', 'Jakarta', '1995-03-25', 'Laki-laki', 'Perum Griya Indah Jl. Kenanga 8, Kuranji, Padang', '081234567803', 'DEPT-OPS', 'Supervisor Produksi', 'Aktif', 11000000, 750000, 'rahmat.hidayat@ptabc.co.id'],
      // Budi Santoso: sisa gaji ketat (6.000.000 - 4.800.000 = 1.200.000) untuk uji skenario potong gaji tertunda [O6]
      ['19940718004', 'Budi Santoso', 'Semarang', '1994-07-18', 'Laki-laki', 'Jl. Bypass KM 9 No. 22, Lubuk Begalung, Padang', '081234567804', 'DEPT-OPS', 'Operator Mesin Senior', 'Aktif', 6000000, 4800000, 'budi.santoso@ptabc.co.id'],
      ['19971209005', 'Dewi Lestari', 'Yogyakarta', '1997-12-09', 'Perempuan', 'Jl. Jend. Sudirman No. 17, Padang Barat, Padang', '081234567805', 'DEPT-MKT', 'Account Executive', 'Aktif', 8800000, 300000, 'dewi.lestari@ptabc.co.id'],
      ['19920130006', 'Agus Setiawan', 'Surabaya', '1992-01-30', 'Laki-laki', 'Jl. S. Parman No. 45, Padang Utara, Padang', '081234567806', 'DEPT-HRD', 'Analis SDM', 'Aktif', 9200000, 350000, 'agus.setiawan@ptabc.co.id'],
      ['19990515007', 'Citra Dewi', 'Bogor', '1999-05-15', 'Perempuan', 'Jl. Ahmad Yani No. 19, Padang Barat, Padang', '081234567807', 'DEPT-MKT', 'Digital Marketing Specialist', 'Aktif', 7800000, 200000, 'citra.dewi@ptabc.co.id'],
      ['20000120008', 'Dimas Wijaya', 'Tangerang', '2000-01-20', 'Laki-laki', 'Jl. Dr. Sutomo No. 11, Padang Timur, Padang', '081234567808', 'DEPT-IT', 'IT Support Engineer', 'Aktif', 7500000, 150000, 'dimas.wijaya@ptabc.co.id'],
      ['19961103009', 'Fitri Handayani', 'Depok', '1996-11-03', 'Perempuan', 'Jl. Andalas No. 88, Padang Timur, Padang', '081234567809', 'DEPT-FIN', 'Analis Anggaran', 'Aktif', 9100000, 250000, 'fitri.handayani@ptabc.co.id'],
      ['19910822010', 'Gunawan Saputra', 'Medan', '1991-08-22', 'Laki-laki', 'Perum Lubuk Gading Blok D4, Koto Tangah, Padang', '081234567810', 'DEPT-OPS', 'Kepala Regu Gudang', 'Aktif', 10200000, 600000, 'gunawan.saputra@ptabc.co.id'],
      ['19980914011', 'Hana Pertiwi', 'Malang', '1998-09-14', 'Perempuan', 'Jl. Mawar Indah No. 7, Nanggalo, Padang', '081234567811', 'DEPT-HRD', 'Staff Rekrutmen', 'Aktif', 7600000, 0, 'hana.pertiwi@ptabc.co.id'],
      ['19930405012', 'Irwan Kurniawan', 'Palembang', '1993-04-05', 'Laki-laki', 'Jl. Bagindo Aziz Chan No. 32, Padang Timur, Padang', '081234567812', 'DEPT-IT', 'Database Administrator', 'Aktif', 12500000, 800000, 'irwan.kurniawan@ptabc.co.id'],
      ['19970627013', 'Joko Susilo', 'Klaten', '1997-06-27', 'Laki-laki', 'Jl. Raya Indarung No. 18, Lubuk Kilangan, Padang', '081234567813', 'DEPT-OPS', 'Teknisi Mesin CNC', 'Aktif', 6800000, 4100000, 'joko.susilo@ptabc.co.id'],
      ['19991019014', 'Kartika Sari', 'Denpasar', '1999-10-19', 'Perempuan', 'Jl. Veteran No. 5, Padang Barat, Padang', '081234567814', 'DEPT-MKT', 'Brand Coordinator', 'Aktif', 8400000, 200000, 'kartika.sari@ptabc.co.id'],
      ['19900211015', 'Lukman Hakim', 'Makassar', '1990-02-11', 'Laki-laki', 'Jl. Pemuda No. 9, Padang Barat, Padang', '081234567815', 'DEPT-FIN', 'Senior Auditor Internal', 'Aktif', 13800000, 1000000, 'lukman.hakim@ptabc.co.id'],
      ['19950708016', 'Maya Puspita', 'Bandung', '1995-07-08', 'Perempuan', 'Jl. Teratai Blok A2, Pauh, Padang', '081234567816', 'DEPT-HRD', 'Payroll Specialist', 'Aktif', 8900000, 300000, 'maya.puspita@ptabc.co.id'],
      ['20010316017', 'Nanda Pratama', 'Bukittinggi', '2001-03-16', 'Laki-laki', 'Perum Taruko Permai Blok E9, Kuranji, Padang', '081234567817', 'DEPT-IT', 'Junior Frontend Developer', 'Aktif', 7200000, 0, 'nanda.pratama@ptabc.co.id'],
      ['19891224018', 'Oki Prasetya', 'Purwokerto', '1989-12-24', 'Laki-laki', 'Jl. Raya Siteba No. 19, Nanggalo, Padang', '081234567818', 'DEPT-OPS', 'Manajer Kontrol Kualitas', 'Aktif', 15500000, 1200000, 'oki.prasetya@ptabc.co.id'],
      ['19960502019', 'Putri Maharani', 'Jakarta', '1996-05-02', 'Perempuan', 'Jl. Rasuna Said No. 12, Padang Barat, Padang', '081234567819', 'DEPT-MKT', 'Key Account Manager', 'Aktif', 11200000, 500000, 'putri.maharani@ptabc.co.id'],
      ['19940113020', 'Qori Ramadhan', 'Padang', '1994-01-13', 'Laki-laki', 'Jl. Sawahan Dalam No. 25, Padang Timur, Padang', '081234567820', 'DEPT-FIN', 'Staff Perpajakan', 'Aktif', 8600000, 250000, 'qori.ramadhan@ptabc.co.id'],
      ['19980729021', 'Rizky Maulana', 'Cirebon', '1998-07-29', 'Laki-laki', 'Jl. Adinegoro No. 40, Koto Tangah, Padang', '081234567821', 'DEPT-OPS', 'Operator Logistik', 'Aktif', 6200000, 200000, 'rizky.maulana@ptabc.co.id'],
      ['19970314022', 'Sinta Wulandari', 'Solo', '1997-03-14', 'Perempuan', 'Perum Vila Mutiara Blok F3, Pauh, Padang', '081234567822', 'DEPT-HRD', 'Staff Administrasi Umum', 'Aktif', 7100000, 100000, 'sinta.wulandari@ptabc.co.id'],
      ['19920906023', 'Taufik Hidayat', 'Garut', '1992-09-06', 'Laki-laki', 'Jl. Gajah Mada No. 15, Nanggalo, Padang', '081234567823', 'DEPT-IT', 'Network & Security Engineer', 'Aktif', 11800000, 600000, 'taufik.hidayat@ptabc.co.id'],
      ['20000621024', 'Umar Faruq', 'Serang', '2000-06-21', 'Laki-laki', 'Jl. Diponegoro No. 17, Padang Barat, Padang', '081234567824', 'DEPT-OPS', 'Staff Pemeliharaan Mesin', 'Aktif', 6900000, 300000, 'umar.faruq@ptabc.co.id'],
      ['19951117025', 'Vina Oktaviani', 'Pariaman', '1995-11-17', 'Perempuan', 'Perum Belimbing Indah Blok H2, Kuranji, Padang', '081234567825', 'DEPT-FIN', 'Treasury Officer', 'Aktif', 9400000, 400000, 'vina.oktaviani@ptabc.co.id'],
      ['19930828026', 'Wahyu Nugraha', 'Yogyakarta', '1993-08-28', 'Laki-laki', 'Jl. Nipah No. 55, Padang Selatan, Padang', '081234567826', 'DEPT-MKT', 'Regional Sales Supervisor', 'Aktif', 10800000, 500000, 'wahyu.nugraha@ptabc.co.id'],
      ['20020815027', 'Xena Larasati', 'Jakarta', '2002-08-15', 'Perempuan', 'Jl. Jhoni Anwar No. 6, Padang Utara, Padang', '081234567827', 'DEPT-IT', 'QA Automation Engineer', 'Aktif', 8000000, 0, 'xena.larasati@ptabc.co.id'],
      ['19910410028', 'Yudi Hartono', 'Magelang', '1991-04-10', 'Laki-laki', 'Jl. Bandar Buat No. 9, Lubuk Kilangan, Padang', '081234567828', 'DEPT-OPS', 'Koordinator K3 Pabrik', 'Aktif', 9600000, 450000, 'yudi.hartono@ptabc.co.id'],
      ['19961201029', 'Zahra Aulia', 'Bogor', '1996-12-01', 'Perempuan', 'Jl. Dr. M. Hatta No. 21, Pauh, Padang', '081234567829', 'DEPT-HRD', 'Training & Development Officer', 'Aktif', 8700000, 200000, 'zahra.aulia@ptabc.co.id'],
      ['19990204030', 'Bagas Adriansyah', 'Bandung', '1999-02-04', 'Laki-laki', 'Jl. Proklamasi No. 31, Padang Selatan, Padang', '081234567830', 'DEPT-MKT', 'Sales Operations Analyst', 'Aktif', 8300000, 150000, 'bagas.adriansyah@ptabc.co.id'],
      ['19970512034', 'Fadli Rahman', 'Padang', '1997-05-12', 'Laki-laki', 'Jl. Khatib Sulaiman No. 28, Padang Utara, Padang', '081234567834', 'DEPT-IT', 'Backend Developer', 'Aktif', 9400000, 300000, 'fadli.rahman@ptabc.co.id'],
      ['19980823035', 'Aulia Rahmi', 'Bukittinggi', '1998-08-23', 'Perempuan', 'Jl. Prof. Dr. Hamka No. 41, Padang Utara, Padang', '081234567835', 'DEPT-FIN', 'Staff Keuangan', 'Aktif', 8100000, 200000, 'aulia.rahmi@ptabc.co.id'],
      ['19951004036', 'Rendi Saputra', 'Solok', '1995-10-04', 'Laki-laki', 'Jl. Bypass KM 11 No. 16, Kuranji, Padang', '081234567836', 'DEPT-OPS', 'Supervisor Gudang', 'Aktif', 10500000, 500000, 'rendi.saputra@ptabc.co.id'],
      ['19990319037', 'Nadia Putri', 'Pariaman', '1999-03-19', 'Perempuan', 'Jl. S. Parman No. 62, Padang Utara, Padang', '081234567837', 'DEPT-HRD', 'HR Generalist', 'Aktif', 7900000, 150000, 'nadia.putri@ptabc.co.id'],
      ['19960728038', 'Ilham Maulana', 'Payakumbuh', '1996-07-28', 'Laki-laki', 'Jl. Ahmad Yani No. 34, Padang Barat, Padang', '081234567838', 'DEPT-MKT', 'Sales Executive', 'Aktif', 8700000, 250000, 'ilham.maulana@ptabc.co.id'],
      ['20000411039', 'Salsabila Azzahra', 'Padang Panjang', '2000-04-11', 'Perempuan', 'Jl. Dr. Sutomo No. 27, Padang Timur, Padang', '081234567839', 'DEPT-IT', 'UI/UX Designer', 'Aktif', 8300000, 0, 'salsabila.azzahra@ptabc.co.id'],
      ['19941215040', 'Dedi Kurniawan', 'Batusangkar', '1994-12-15', 'Laki-laki', 'Jl. Raya Indarung No. 44, Lubuk Kilangan, Padang', '081234567840', 'DEPT-OPS', 'Teknisi Produksi', 'Aktif', 7400000, 350000, 'dedi.kurniawan@ptabc.co.id'],
      ['19970907041', 'Mutiara Sari', 'Padang', '1997-09-07', 'Perempuan', 'Jl. Andalas No. 52, Padang Timur, Padang', '081234567841', 'DEPT-FIN', 'Staff Akuntansi Pajak', 'Aktif', 8900000, 300000, 'mutiara.sari@ptabc.co.id'],
      ['19930620042', 'Hendri Pratama', 'Painan', '1993-06-20', 'Laki-laki', 'Jl. Raya Siteba No. 38, Nanggalo, Padang', '081234567842', 'DEPT-MKT', 'Koordinator Distribusi', 'Aktif', 9800000, 400000, 'hendri.pratama@ptabc.co.id'],
      ['20010126043', 'Tiara Wulandari', 'Sawahlunto', '2001-01-26', 'Perempuan', 'Jl. Adinegoro No. 18, Koto Tangah, Padang', '081234567843', 'DEPT-HRD', 'Staff Administrasi Personalia', 'Aktif', 7300000, 0, 'tiara.wulandari@ptabc.co.id'],

      // 3 Pegawai Non-Aktif PT ABC (untuk uji penolakan otomatis RB-01)
      ['19950210031', 'Eko Prasetyo', 'Solo', '1995-02-10', 'Laki-laki', 'Jl. Merpati No. 5, Bungus Teluk Kabung, Padang', '081234567831', 'DEPT-OPS', 'Eks Operator Lini 2', 'Non-Aktif', 0, 0, 'eko.prasetyo@ptabc.co.id'],
      ['19931105032', 'Fajar Nugroho', 'Cirebon', '1993-11-05', 'Laki-laki', 'Jl. Rajawali No. 3, Padang Utara, Padang', '081234567832', 'DEPT-FIN', 'Eks Staff Pajak', 'Non-Aktif', 0, 0, 'fajar.nugroho@ptabc.co.id'],
      ['19910719033', 'Surya Darmawan', 'Tegal', '1991-07-19', 'Laki-laki', 'Jl. Arau No. 8, Padang Selatan, Padang', '081234567833', 'DEPT-MKT', 'Eks Sales Lapangan', 'Non-Aktif', 0, 0, 'surya.darmawan@ptabc.co.id'],

      // 2 Pegawai Staff Pengelola Koperasi (Petugas & Pimpinan)
      ['19900614091', 'Rina Kusuma', 'Jakarta', '1990-06-14', 'Perempuan', 'Jl. Koperasi No. 1, Padang Timur, Padang', '081234567891', 'DEPT-HRD', 'Petugas Administrasi Koperasi', 'Aktif', 8500000, 0, 'rina.kusuma@ptabc.co.id'],
      ['19850902092', 'Hendra Wijaya', 'Jakarta', '1985-09-02', 'Laki-laki', 'Jl. Khatib Sulaiman Blok A1, Padang Utara, Padang', '081234567892', 'DEPT-FIN', 'Ketua / Pimpinan Koperasi', 'Aktif', 16000000, 0, 'hendra.wijaya@ptabc.co.id'],
    ];

    for (const e of employees) insertPegawai.run(...e);

    // 3. Petugas & Pengurus Sistem
    const insertPetugas = db.prepare(`INSERT INTO petugas (nama_petugas, nip, peran) VALUES (?, ?, ?)`);
    const petugasId = Number(insertPetugas.run('Rina Kusuma', '19900614091', 'Petugas').lastInsertRowid);
    const pengurusId = Number(insertPetugas.run('Hendra Wijaya', '19850902092', 'Pengurus').lastInsertRowid);
    insertPetugas.run('Sistem Layanan Mandiri', null, 'Sistem');

    // 4. Akun Login Awal Pengelola (Petugas & Pengurus)
    // Catatan: Akun Anggota akan otomatis dibuat saat karyawan mendaftar melalui alur [I1] -> [O1].
    const insertUser = db.prepare(`
      INSERT INTO user (username, password_hash, role, status_akun, id_petugas, no_anggota)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const petugasUserId = Number(insertUser.run('petugas01', passwordHash, 'Petugas', 'Aktif', petugasId, null).lastInsertRowid);
    insertUser.run('pengurus01', passwordHash, 'Pengurus', 'Aktif', pengurusId, null);

    // 5. Referensi Jenis Simpanan (SP, SW, SS)
    const insertJenis = db.prepare(`INSERT INTO jenis_simpanan (kode_jenis, nama_jenis) VALUES (?, ?)`);
    insertJenis.run('SP', 'Simpanan Pokok');
    insertJenis.run('SW', 'Simpanan Wajib');
    insertJenis.run('SS', 'Simpanan Sukarela');

    // 6. Data Awal Real 5 Anggota Aktif PT ABC (agar Saldo Kas Koperasi mencapai tepat Rp 10.000.000)
    // Pinjaman & Cicilan dibiarkan 0 agar siap untuk pengajuan pinjaman nyata [I4].
    const initialMembers: Array<{
      no_anggota: string;
      nip: string;
      nama: string;
      no_formulir: string;
      nik_ktp: string;
      no_telp: string;
      email: string;
      lampiran_ktp: string;
      sp_tx: string;
      sp_ref: string;
      bank: string;
      sw_tx: string;
      ss_tx: string;
      ss_ref: string;
      ss_nominal: number;
    }> = [
      {
        no_anggota: 'AGT-2026-0001',
        nip: '19980412001',
        nama: 'Andi Pratama',
        no_formulir: 'FORM-2026-0001',
        nik_ktp: '3216011204980001',
        no_telp: '081234567801',
        email: 'andi.pratama@ptabc.co.id',
        lampiran_ktp: 'ktp_19980412001.pdf',
        sp_tx: 'SP-2026-0001',
        sp_ref: 'TRF-SP-20261102-01',
        bank: 'Bank Mandiri',
        sw_tx: 'SW-2026-0001',
        ss_tx: 'SS-2026-0001',
        ss_ref: 'TRF-SS-20261128-01',
        ss_nominal: 2350000, // Total Andi: 100.000 + 50.000 + 2.350.000 = 2.500.000
      },
      {
        no_anggota: 'AGT-2026-0002',
        nip: '19960811002',
        nama: 'Siti Nurhaliza',
        no_formulir: 'FORM-2026-0002',
        nik_ktp: '3216025108960002',
        no_telp: '081234567802',
        email: 'siti.nurhaliza@ptabc.co.id',
        lampiran_ktp: 'ktp_19960811002.pdf',
        sp_tx: 'SP-2026-0002',
        sp_ref: 'TRF-SP-20261102-02',
        bank: 'Bank BCA',
        sw_tx: 'SW-2026-0002',
        ss_tx: 'SS-2026-0002',
        ss_ref: 'TRF-SS-20261128-02',
        ss_nominal: 1850000, // Total Siti: 100.000 + 50.000 + 1.850.000 = 2.000.000
      },
      {
        no_anggota: 'AGT-2026-0003',
        nip: '19950325003',
        nama: 'Rahmat Hidayat',
        no_formulir: 'FORM-2026-0003',
        nik_ktp: '3216032503950003',
        no_telp: '081234567803',
        email: 'rahmat.hidayat@ptabc.co.id',
        lampiran_ktp: 'ktp_19950325003.pdf',
        sp_tx: 'SP-2026-0003',
        sp_ref: 'TRF-SP-20261102-03',
        bank: 'Bank Mandiri',
        sw_tx: 'SW-2026-0003',
        ss_tx: 'SS-2026-0003',
        ss_ref: 'TRF-SS-20261128-03',
        ss_nominal: 2350000, // Total Rahmat: 100.000 + 50.000 + 2.350.000 = 2.500.000
      },
      {
        no_anggota: 'AGT-2026-0004',
        nip: '19940718004',
        nama: 'Budi Santoso',
        no_formulir: 'FORM-2026-0004',
        nik_ktp: '3216041807940004',
        no_telp: '081234567804',
        email: 'budi.santoso@ptabc.co.id',
        lampiran_ktp: 'ktp_19940718004.pdf',
        sp_tx: 'SP-2026-0004',
        sp_ref: 'TRF-SP-20261102-04',
        bank: 'Bank BRI',
        sw_tx: 'SW-2026-0004',
        ss_tx: 'SS-2026-0004',
        ss_ref: 'TRF-SS-20261128-04',
        ss_nominal: 1350000, // Total Budi: 100.000 + 50.000 + 1.350.000 = 1.500.000
      },
      {
        no_anggota: 'AGT-2026-0005',
        nip: '19971209005',
        nama: 'Dewi Lestari',
        no_formulir: 'FORM-2026-0005',
        nik_ktp: '3216054912970005',
        no_telp: '081234567805',
        email: 'dewi.lestari@ptabc.co.id',
        lampiran_ktp: 'ktp_19971209005.pdf',
        sp_tx: 'SP-2026-0005',
        sp_ref: 'TRF-SP-20261102-05',
        bank: 'Bank BNI',
        sw_tx: 'SW-2026-0005',
        ss_tx: 'SS-2026-0005',
        ss_ref: 'TRF-SS-20261128-05',
        ss_nominal: 1350000, // Total Dewi: 100.000 + 50.000 + 1.350.000 = 1.500.000
      },
    ];

    const insertAnggota = db.prepare(`
      INSERT INTO anggota (no_anggota, nip, tgl_daftar, status_anggota, no_formulir, nik_ktp, no_telp, email, lampiran_ktp)
      VALUES (?, ?, '2026-11-02', 'Aktif', ?, ?, ?, ?, ?)
    `);

    const insertSimpanan = db.prepare(`
      INSERT INTO simpanan (
        no_transaksi, no_anggota, kode_jenis, id_petugas, tgl_transaksi,
        periode_simpanan, jumlah_setoran, cara_bayar, no_referensi, bank_asal, bukti_lampiran, keterangan
      ) VALUES (?, ?, ?, ${petugasId}, ?, '11/2026', ?, ?, ?, ?, ?, ?)
    `);

    const insertLog = db.prepare(`
      INSERT INTO log_aktivitas (id_user, aktivitas, waktu_aktivitas, keterangan, kategori, referensi_id, nominal_perubahan)
      VALUES (${petugasUserId}, ?, ?, ?, ?, ?, ?)
    `);

    for (const m of initialMembers) {
      insertAnggota.run(m.no_anggota, m.nip, m.no_formulir, m.nik_ktp, m.no_telp, m.email, null);
      insertUser.run(m.nip, passwordHash, 'Anggota', 'Aktif', null, m.no_anggota);

      // Simpanan Pokok awal saat pendaftaran [I1] (Rp 100.000)
      insertSimpanan.run(
        m.sp_tx,
        m.no_anggota,
        'SP',
        '2026-11-02',
        100000,
        'Transfer',
        m.sp_ref,
        m.bank,
        null,
        'Setoran Awal Simpanan Pokok saat pendaftaran anggota baru [I1]'
      );

      // Simpanan Wajib periode 11/2026 [I2] (Rp 50.000) — periode 12/2026 terbuka untuk batch potong gaji baru
      insertSimpanan.run(
        m.sw_tx,
        m.no_anggota,
        'SW',
        '2026-11-25',
        50000,
        'Potong Gaji',
        'PG-202611',
        null,
        null,
        'Potong Gaji Simpanan Wajib periode 11/2026 [I2]'
      );

      // Simpanan Sukarela [I3] (Total seluruh anggota = Rp 9.250.000 -> total kas tepat Rp 10.000.000)
      insertSimpanan.run(
        m.ss_tx,
        m.no_anggota,
        'SS',
        '2026-11-28',
        m.ss_nominal,
        'Transfer',
        m.ss_ref,
        m.bank,
        null,
        `Setoran Simpanan Sukarela awal anggota ${m.nama} [I3]`
      );

      insertLog.run(
        'Pendaftaran Anggota Baru [I1 -> O1]',
        '2026-11-02 09:00:00',
        `Anggota ${m.nama} (NIP ${m.nip}) terdaftar dengan No. Anggota ${m.no_anggota} & Setoran Awal Simpanan Pokok Rp 100.000 Lunas [${m.sp_tx}].`,
        'SI_PERSONALIA',
        m.no_anggota,
        0
      );

      insertLog.run(
        'Setoran Awal Simpanan Pokok [I1 -> SP]',
        '2026-11-02 09:01:00',
        `Setoran awal Simpanan Pokok ${m.no_anggota} (${m.nama}) via Transfer (${m.bank}).`,
        'RIWAYAT_SALDO',
        m.sp_tx,
        100000
      );

      insertLog.run(
        'Setoran Simpanan Sukarela [I3 -> O3]',
        '2026-11-28 10:30:00',
        `Setoran Simpanan Sukarela ${m.no_anggota} (${m.nama}) via Transfer (${m.bank}).`,
        'RIWAYAT_SALDO',
        m.ss_tx,
        m.ss_nominal
      );
    }

    insertLog.run(
      'Batch Potong Gaji Simpanan Wajib [I2 -> O2]',
      '2026-11-25 14:00:00',
      'Proses potong gaji Simpanan Wajib periode 11/2026 untuk 5 anggota aktif (Rp 250.000).',
      'RIWAYAT_SALDO',
      '11/2026',
      250000
    );
  });
}
