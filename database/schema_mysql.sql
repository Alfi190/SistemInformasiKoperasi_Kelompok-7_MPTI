-- Referensi Skema MySQL 8+ (Konversi dari database/rancangan_database_sistem_informasi_koperasi_karyawan_pt_abc.md)
-- Basis data operasional aplikasi tetap SQLite 3 (database/gaji.db)

CREATE TABLE IF NOT EXISTS anggota (
    id_anggota INT AUTO_INCREMENT PRIMARY KEY,
    no_anggota VARCHAR(20) NOT NULL UNIQUE,
    nip VARCHAR(20) NOT NULL UNIQUE,
    nik CHAR(16) NOT NULL UNIQUE,
    nama_lengkap VARCHAR(120) NOT NULL,
    tempat_lahir VARCHAR(80),
    tgl_lahir DATE,
    jenis_kelamin ENUM('L','P'),
    unit_kerja VARCHAR(100),
    jabatan VARCHAR(100),
    alamat VARCHAR(255),
    no_hp VARCHAR(20),
    email VARCHAR(100),
    status_anggota ENUM('Aktif','Nonaktif') NOT NULL DEFAULT 'Aktif',
    tgl_daftar DATE NOT NULL,
    tgl_aktif DATE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS transaksi_kas (
    id_transaksi_kas INT AUTO_INCREMENT PRIMARY KEY,
    no_transaksi VARCHAR(30) NOT NULL UNIQUE,
    tgl_transaksi DATE NOT NULL,
    jenis_transaksi ENUM('Penerimaan','Pengeluaran') NOT NULL,
    kategori VARCHAR(60) NOT NULL,
    nominal DECIMAL(15,2) NOT NULL,
    keterangan TEXT,
    bukti_transaksi VARCHAR(255),
    status_verifikasi ENUM('Menunggu','Terverifikasi','Ditolak') NOT NULL DEFAULT 'Menunggu',
    id_transaksi_asal INT,
    idempotency_key VARCHAR(64) UNIQUE,
    petugas VARCHAR(100) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_transaksi_asal) REFERENCES transaksi_kas(id_transaksi_kas)
);

CREATE TABLE IF NOT EXISTS pendaftaran_anggota (
    id_pendaftaran INT AUTO_INCREMENT PRIMARY KEY,
    no_formulir VARCHAR(25) NOT NULL UNIQUE,
    id_anggota INT UNIQUE,
    tgl_daftar DATE NOT NULL,
    berkas_ktp TINYINT(1) NOT NULL DEFAULT 0,
    pas_foto TINYINT(1) NOT NULL DEFAULT 0,
    setuju_potong_gaji TINYINT(1) NOT NULL DEFAULT 0,
    status_verifikasi ENUM('Menunggu','Diverifikasi','Ditolak') NOT NULL DEFAULT 'Menunggu',
    tgl_verifikasi DATE,
    petugas_verifikasi VARCHAR(100),
    catatan_verifikasi TEXT,
    FOREIGN KEY (id_anggota) REFERENCES anggota(id_anggota)
);

CREATE TABLE IF NOT EXISTS perubahan_data_anggota (
    id_perubahan INT AUTO_INCREMENT PRIMARY KEY,
    no_perubahan VARCHAR(25) NOT NULL UNIQUE,
    id_anggota INT NOT NULL,
    tgl_perubahan DATE NOT NULL,
    data_diubah VARCHAR(100) NOT NULL,
    data_lama VARCHAR(255),
    data_baru VARCHAR(255) NOT NULL,
    alasan_perubahan VARCHAR(255),
    dokumen_pendukung VARCHAR(255),
    status_verifikasi ENUM('Menunggu','Terverifikasi','Ditolak') NOT NULL DEFAULT 'Menunggu',
    petugas_verifikasi VARCHAR(100),
    tgl_verifikasi DATE,
    idempotency_key VARCHAR(64) UNIQUE,
    FOREIGN KEY (id_anggota) REFERENCES anggota(id_anggota)
);

CREATE TABLE IF NOT EXISTS batch_potongan_gaji (
    id_batch INT AUTO_INCREMENT PRIMARY KEY,
    no_daftar VARCHAR(25) NOT NULL UNIQUE,
    periode CHAR(7) NOT NULL,
    tgl_terbit DATE NOT NULL,
    sumber VARCHAR(100) NOT NULL DEFAULT 'Divisi Penggajian',
    status_batch ENUM('Menunggu','Diverifikasi','Ditolak') NOT NULL DEFAULT 'Menunggu',
    petugas_verifikasi VARCHAR(100),
    tgl_verifikasi DATE,
    UNIQUE KEY uq_batch_periode (periode, no_daftar)
);

CREATE TABLE IF NOT EXISTS detail_potongan_gaji (
    id_detail INT AUTO_INCREMENT PRIMARY KEY,
    id_batch INT NOT NULL,
    id_anggota INT NOT NULL,
    gaji_bersih DECIMAL(15,2) NOT NULL DEFAULT 0,
    simpanan_pokok DECIMAL(15,2) NOT NULL DEFAULT 0,
    simpanan_wajib DECIMAL(15,2) NOT NULL DEFAULT 0,
    jml_potongan DECIMAL(15,2) NOT NULL DEFAULT 0,
    nilai_ditagihkan DECIMAL(15,2) NOT NULL DEFAULT 0,
    nilai_diterima DECIMAL(15,2) NOT NULL DEFAULT 0,
    status_potongan ENUM('Terlaksana','Parsial','Belum Terlaksana') NOT NULL DEFAULT 'Belum Terlaksana',
    status_penerimaan ENUM('Belum Diterima','Parsial','Diterima') NOT NULL DEFAULT 'Belum Diterima',
    tgl_transfer_kas DATE,
    no_transaksi_penggajian VARCHAR(40) UNIQUE,
    id_transaksi_kas INT,
    UNIQUE KEY uq_detail_batch_anggota (id_batch, id_anggota),
    FOREIGN KEY (id_batch) REFERENCES batch_potongan_gaji(id_batch),
    FOREIGN KEY (id_anggota) REFERENCES anggota(id_anggota),
    FOREIGN KEY (id_transaksi_kas) REFERENCES transaksi_kas(id_transaksi_kas)
);

CREATE TABLE IF NOT EXISTS transaksi_simpanan (
    id_transaksi INT AUTO_INCREMENT PRIMARY KEY,
    no_transaksi VARCHAR(30) NOT NULL UNIQUE,
    id_anggota INT NOT NULL,
    id_detail_potongan INT,
    tgl_transaksi DATE NOT NULL,
    jenis_simpanan ENUM('Pokok','Wajib','Sukarela') NOT NULL,
    jenis_transaksi ENUM('Setoran','Penarikan') NOT NULL,
    nominal DECIMAL(15,2) NOT NULL,
    cara_bayar ENUM('Tunai','Transfer'),
    bank_asal VARCHAR(80),
    no_referensi VARCHAR(60),
    tgl_transfer DATE,
    status_verifikasi ENUM('Menunggu','Terverifikasi','Ditolak') NOT NULL DEFAULT 'Menunggu',
    id_transaksi_kas INT,
    idempotency_key VARCHAR(64) UNIQUE,
    petugas_verifikasi VARCHAR(100),
    tgl_verifikasi DATE,
    FOREIGN KEY (id_anggota) REFERENCES anggota(id_anggota),
    FOREIGN KEY (id_detail_potongan) REFERENCES detail_potongan_gaji(id_detail),
    FOREIGN KEY (id_transaksi_kas) REFERENCES transaksi_kas(id_transaksi_kas)
);

CREATE TABLE IF NOT EXISTS pengajuan_pinjaman (
    id_pengajuan INT AUTO_INCREMENT PRIMARY KEY,
    no_pengajuan VARCHAR(25) NOT NULL UNIQUE,
    id_anggota INT NOT NULL,
    tgl_pengajuan DATE NOT NULL,
    saldo_simpanan DECIMAL(15,2) NOT NULL DEFAULT 0,
    saldo_kas DECIMAL(15,2) NOT NULL DEFAULT 0,
    plafon DECIMAL(15,2) NOT NULL DEFAULT 0,
    gaji_bersih DECIMAL(15,2) NOT NULL DEFAULT 0,
    nominal_diajukan DECIMAL(15,2) NOT NULL,
    tenor_bulan INT NOT NULL,
    tujuan VARCHAR(255),
    angsuran_estimasi DECIMAL(15,2) NOT NULL DEFAULT 0,
    dokumen_pendukung TEXT,
    status_pengajuan ENUM('Diajukan','Dalam Pemeriksaan','Disetujui','Ditolak','Dibatalkan') NOT NULL DEFAULT 'Diajukan',
    petugas_verifikasi VARCHAR(100),
    tgl_verifikasi DATE,
    alasan_penolakan TEXT,
    FOREIGN KEY (id_anggota) REFERENCES anggota(id_anggota)
);

CREATE TABLE IF NOT EXISTS pinjaman (
    id_pinjaman INT AUTO_INCREMENT PRIMARY KEY,
    no_pinjaman VARCHAR(25) NOT NULL UNIQUE,
    id_pengajuan INT NOT NULL UNIQUE,
    no_sk VARCHAR(30) UNIQUE,
    keputusan ENUM('Disetujui','Ditolak') NOT NULL,
    jumlah_disetujui DECIMAL(15,2) NOT NULL DEFAULT 0,
    tenor_bulan INT NOT NULL,
    angsuran_bulanan DECIMAL(15,2) NOT NULL DEFAULT 0,
    metode_perhitungan VARCHAR(40),
    total_jasa_disetujui DECIMAL(15,2) NOT NULL DEFAULT 0,
    tgl_keputusan DATE NOT NULL,
    tgl_pencairan DATE,
    tgl_jatuh_tempo_pertama DATE,
    status_pencairan ENUM('Belum Dicairkan','Dicairkan','Dibatalkan') NOT NULL DEFAULT 'Belum Dicairkan',
    status_pinjaman ENUM('Belum Lunas','Lunas') NOT NULL DEFAULT 'Belum Lunas',
    bukti_pencairan VARCHAR(255),
    id_transaksi_kas INT,
    alasan_penolakan TEXT,
    FOREIGN KEY (id_pengajuan) REFERENCES pengajuan_pinjaman(id_pengajuan),
    FOREIGN KEY (id_transaksi_kas) REFERENCES transaksi_kas(id_transaksi_kas)
);

CREATE TABLE IF NOT EXISTS jadwal_angsuran (
    id_jadwal INT AUTO_INCREMENT PRIMARY KEY,
    id_pinjaman INT NOT NULL,
    angsuran_ke INT NOT NULL,
    tgl_jatuh_tempo DATE NOT NULL,
    pokok_tagihan DECIMAL(15,2) NOT NULL,
    jasa_tagihan DECIMAL(15,2) NOT NULL,
    total_tagihan DECIMAL(15,2) NOT NULL,
    pokok_dibayar DECIMAL(15,2) NOT NULL DEFAULT 0,
    jasa_dibayar DECIMAL(15,2) NOT NULL DEFAULT 0,
    sisa_tagihan DECIMAL(15,2) NOT NULL DEFAULT 0,
    status_realisasi ENUM('Belum Terlaksana','Parsial','Terlaksana') NOT NULL DEFAULT 'Belum Terlaksana',
    UNIQUE KEY uq_jadwal_pinjaman_ke (id_pinjaman, angsuran_ke),
    FOREIGN KEY (id_pinjaman) REFERENCES pinjaman(id_pinjaman)
);

CREATE TABLE IF NOT EXISTS pembayaran_angsuran (
    id_pembayaran INT AUTO_INCREMENT PRIMARY KEY,
    no_bukti VARCHAR(30) NOT NULL UNIQUE,
    id_pinjaman INT NOT NULL,
    id_anggota INT NOT NULL,
    tgl_bayar DATE NOT NULL,
    total_dibayar DECIMAL(15,2) NOT NULL,
    cara_bayar ENUM('Tunai','Transfer','Pelunasan') NOT NULL,
    no_referensi VARCHAR(60),
    bukti_transfer VARCHAR(255),
    jenis_pembayaran ENUM('Angsuran Berjalan','Kekurangan Parsial','Pelunasan Dipercepat') NOT NULL DEFAULT 'Angsuran Berjalan',
    status_verifikasi ENUM('Menunggu','Terverifikasi','Ditolak') NOT NULL DEFAULT 'Menunggu',
    id_transaksi_kas INT,
    idempotency_key VARCHAR(64) UNIQUE,
    petugas_verifikasi VARCHAR(100),
    tgl_verifikasi DATE,
    FOREIGN KEY (id_pinjaman) REFERENCES pinjaman(id_pinjaman),
    FOREIGN KEY (id_anggota) REFERENCES anggota(id_anggota),
    FOREIGN KEY (id_transaksi_kas) REFERENCES transaksi_kas(id_transaksi_kas)
);

CREATE TABLE IF NOT EXISTS alokasi_pembayaran (
    id_alokasi INT AUTO_INCREMENT PRIMARY KEY,
    id_pembayaran INT NOT NULL,
    id_jadwal INT NOT NULL,
    pokok_dibayar DECIMAL(15,2) NOT NULL DEFAULT 0,
    jasa_dibayar DECIMAL(15,2) NOT NULL DEFAULT 0,
    total_dialokasikan DECIMAL(15,2) NOT NULL,
    UNIQUE KEY uq_alokasi_bayar_jadwal (id_pembayaran, id_jadwal),
    FOREIGN KEY (id_pembayaran) REFERENCES pembayaran_angsuran(id_pembayaran),
    FOREIGN KEY (id_jadwal) REFERENCES jadwal_angsuran(id_jadwal)
);

CREATE TABLE IF NOT EXISTS laporan_operasional (
    id_laporan INT AUTO_INCREMENT PRIMARY KEY,
    no_laporan VARCHAR(30) NOT NULL UNIQUE,
    periode_awal DATE NOT NULL,
    periode_akhir DATE NOT NULL,
    jml_anggota_aktif INT NOT NULL DEFAULT 0,
    total_simpanan_pokok DECIMAL(15,2) NOT NULL DEFAULT 0,
    total_simpanan_wajib DECIMAL(15,2) NOT NULL DEFAULT 0,
    total_simpanan_sukarela DECIMAL(15,2) NOT NULL DEFAULT 0,
    total_simpanan DECIMAL(15,2) NOT NULL DEFAULT 0,
    pinjaman_dicairkan_periode DECIMAL(15,2) NOT NULL DEFAULT 0,
    piutang_akhir DECIMAL(15,2) NOT NULL DEFAULT 0,
    total_angsuran_masuk DECIMAL(15,2) NOT NULL DEFAULT 0,
    angsuran_tertunda INT NOT NULL DEFAULT 0,
    angsuran_parsial INT NOT NULL DEFAULT 0,
    nilai_sisa_tagihan DECIMAL(15,2) NOT NULL DEFAULT 0,
    saldo_kas_awal DECIMAL(15,2) NOT NULL DEFAULT 0,
    total_penerimaan DECIMAL(15,2) NOT NULL DEFAULT 0,
    total_pengeluaran DECIMAL(15,2) NOT NULL DEFAULT 0,
    saldo_kas DECIMAL(15,2) NOT NULL DEFAULT 0,
    total_penarikan DECIMAL(15,2) NOT NULL DEFAULT 0,
    status_rekonsiliasi ENUM('Seimbang','Perlu Pemeriksaan') NOT NULL DEFAULT 'Perlu Pemeriksaan',
    status_pengesahan ENUM('Disahkan','Perlu Perbaikan') NOT NULL DEFAULT 'Perlu Perbaikan',
    tgl_pengesahan DATE,
    disahkan_oleh VARCHAR(100),
    dibuat_oleh VARCHAR(100) NOT NULL,
    tgl_cetak TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
    id_user INT AUTO_INCREMENT PRIMARY KEY,
    id_anggota INT,
    nama VARCHAR(120) NOT NULL,
    username VARCHAR(60) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('Pengurus','Manajer','Anggota') NOT NULL,
    status_user ENUM('Aktif','Nonaktif') NOT NULL DEFAULT 'Aktif',
    last_login TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_anggota) REFERENCES anggota(id_anggota)
);

CREATE INDEX idx_anggota_status ON anggota(status_anggota);
CREATE INDEX idx_perubahan_anggota ON perubahan_data_anggota(id_anggota, status_verifikasi);
CREATE INDEX idx_detail_batch ON detail_potongan_gaji(id_batch);
CREATE INDEX idx_simpanan_anggota_tanggal ON transaksi_simpanan(id_anggota, tgl_transaksi);
CREATE INDEX idx_simpanan_status ON transaksi_simpanan(status_verifikasi);
CREATE INDEX idx_pengajuan_anggota ON pengajuan_pinjaman(id_anggota, tgl_pengajuan);
CREATE INDEX idx_jadwal_jatuh_tempo ON jadwal_angsuran(tgl_jatuh_tempo, status_realisasi);
CREATE INDEX idx_pembayaran_pinjaman ON pembayaran_angsuran(id_pinjaman, tgl_bayar);
CREATE INDEX idx_kas_tanggal_status ON transaksi_kas(tgl_transaksi, status_verifikasi);
CREATE INDEX idx_laporan_periode ON laporan_operasional(periode_awal, periode_akhir);
