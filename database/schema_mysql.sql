-- Schema Basis Data Relasional (3NF) MySQL 8.0
-- Sistem Informasi Subsistem Koperasi Karyawan PT ABC
-- Mengacu pada 10 Tabel ERD & Template Dokumen ASI [I1-I6] / [O1-O9]

CREATE DATABASE IF NOT EXISTS koperasi_pt_abc CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE koperasi_pt_abc;

CREATE TABLE departemen (
  kode_dept VARCHAR(20) PRIMARY KEY,
  nama_dept VARCHAR(100) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE pegawai (
  nip VARCHAR(20) PRIMARY KEY,
  nama VARCHAR(100) NOT NULL,
  tempat_lahir VARCHAR(80) NOT NULL,
  tgl_lahir DATE NOT NULL,
  jenis_kelamin VARCHAR(20) NOT NULL,
  alamat TEXT NOT NULL,
  no_telp VARCHAR(15) NOT NULL,
  kode_dept VARCHAR(20) NOT NULL,
  jabatan VARCHAR(100) NOT NULL,
  status_pegawai ENUM('Aktif', 'Non-Aktif') NOT NULL DEFAULT 'Aktif',
  gaji_bersih DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  potongan_berjalan DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  email VARCHAR(100),
  CONSTRAINT fk_pegawai_dept FOREIGN KEY (kode_dept) REFERENCES departemen(kode_dept)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE anggota (
  no_anggota VARCHAR(15) PRIMARY KEY,
  nip VARCHAR(20) NOT NULL UNIQUE,
  tgl_daftar DATE NOT NULL,
  status_anggota ENUM('Aktif', 'Non-Aktif') NOT NULL DEFAULT 'Aktif',
  no_formulir VARCHAR(20) UNIQUE,
  nik_ktp CHAR(16) NOT NULL UNIQUE CHECK (CHAR_LENGTH(nik_ktp) = 16),
  no_telp VARCHAR(15) NOT NULL,
  email VARCHAR(100),
  lampiran_ktp VARCHAR(255),
  CONSTRAINT fk_anggota_pegawai FOREIGN KEY (nip) REFERENCES pegawai(nip)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE petugas (
  id_petugas INT AUTO_INCREMENT PRIMARY KEY,
  nama_petugas VARCHAR(100) NOT NULL,
  nip VARCHAR(20),
  peran VARCHAR(50) NOT NULL,
  CONSTRAINT fk_petugas_pegawai FOREIGN KEY (nip) REFERENCES pegawai(nip)
    ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE `user` (
  id_user INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('Admin', 'Petugas', 'Pengurus', 'Anggota') NOT NULL,
  status_akun ENUM('Aktif', 'Non-Aktif') NOT NULL DEFAULT 'Aktif',
  id_petugas INT UNIQUE,
  no_anggota VARCHAR(15) UNIQUE,
  CONSTRAINT fk_user_petugas FOREIGN KEY (id_petugas) REFERENCES petugas(id_petugas)
    ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_user_anggota FOREIGN KEY (no_anggota) REFERENCES anggota(no_anggota)
    ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE jenis_simpanan (
  kode_jenis ENUM('SP', 'SW', 'SS') PRIMARY KEY,
  nama_jenis VARCHAR(60) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE simpanan (
  no_transaksi VARCHAR(25) PRIMARY KEY,
  no_anggota VARCHAR(15) NOT NULL,
  kode_jenis ENUM('SP', 'SW', 'SS') NOT NULL,
  id_petugas INT NOT NULL,
  tgl_transaksi DATE NOT NULL,
  periode_simpanan CHAR(7),
  jumlah_setoran DECIMAL(15,2) NOT NULL CHECK (jumlah_setoran > 0),
  cara_bayar ENUM('Potong Gaji', 'Tunai', 'Transfer') NOT NULL,
  no_referensi VARCHAR(50),
  bank_asal VARCHAR(80),
  bukti_lampiran VARCHAR(255),
  keterangan TEXT,
  status_verifikasi ENUM('Menunggu Verifikasi', 'Terverifikasi', 'Ditolak') NOT NULL DEFAULT 'Terverifikasi',
  CONSTRAINT fk_simpanan_anggota FOREIGN KEY (no_anggota) REFERENCES anggota(no_anggota)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_simpanan_jenis FOREIGN KEY (kode_jenis) REFERENCES jenis_simpanan(kode_jenis)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_simpanan_petugas FOREIGN KEY (id_petugas) REFERENCES petugas(id_petugas)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE pinjaman (
  no_pinjaman VARCHAR(20) PRIMARY KEY,
  no_anggota VARCHAR(15) NOT NULL,
  id_petugas INT NOT NULL,
  tgl_pengajuan DATE NOT NULL,
  tgl_pencairan DATE,
  jumlah_pinjaman DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  jumlah_cicilan_kali INT NOT NULL,
  nilai_cicilan DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  status_pinjaman ENUM('Diajukan', 'Aktif/Dicairkan', 'Lunas', 'Ditolak') NOT NULL,
  jumlah_diajukan DECIMAL(15,2) NOT NULL,
  bunga_persen DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  tgl_jatuh_tempo_hari INT NOT NULL DEFAULT 25,
  tujuan_pinjaman VARCHAR(255),
  dokumen_pendukung VARCHAR(255),
  alasan_penolakan TEXT,
  gaji_bersih_snapshot DECIMAL(15,2),
  potongan_berjalan_snapshot DECIMAL(15,2),
  saldo_simpanan_snapshot DECIMAL(15,2),
  saldo_kas_snapshot DECIMAL(15,2),
  CONSTRAINT fk_pinjaman_anggota FOREIGN KEY (no_anggota) REFERENCES anggota(no_anggota)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_pinjaman_petugas FOREIGN KEY (id_petugas) REFERENCES petugas(id_petugas)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE cicilan (
  no_pinjaman VARCHAR(20) NOT NULL,
  cicilan_ke INT NOT NULL,
  id_petugas INT NOT NULL,
  tgl_jatuh_tempo DATE NOT NULL,
  tgl_bayar DATE,
  jumlah_dibayar DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  status_cicilan ENUM('Belum Bayar', 'Lunas') NOT NULL DEFAULT 'Belum Bayar',
  cara_bayar VARCHAR(30),
  no_kuitansi VARCHAR(25),
  no_daftar_cicilan VARCHAR(25),
  pokok_dibayar DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  jasa_dibayar DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  status_potong_gaji ENUM('Menunggu', 'Terkonfirmasi', 'Belum Terlaksana', 'Manual') NOT NULL DEFAULT 'Menunggu',
  bukti_bayar VARCHAR(255),
  status_verifikasi ENUM('Menunggu Verifikasi', 'Terverifikasi', 'Ditolak') NOT NULL DEFAULT 'Terverifikasi',
  PRIMARY KEY (no_pinjaman, cicilan_ke),
  CONSTRAINT fk_cicilan_pinjaman FOREIGN KEY (no_pinjaman) REFERENCES pinjaman(no_pinjaman)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_cicilan_petugas FOREIGN KEY (id_petugas) REFERENCES petugas(id_petugas)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE log_aktivitas (
  id_log INT AUTO_INCREMENT PRIMARY KEY,
  id_user INT NOT NULL,
  aktivitas VARCHAR(255) NOT NULL,
  waktu_aktivitas DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  keterangan TEXT,
  kategori ENUM('SISTEM', 'SI_PERSONALIA', 'SI_PENGGAJIAN', 'RIWAYAT_SALDO') NOT NULL DEFAULT 'SISTEM',
  referensi_id VARCHAR(50),
  nominal_perubahan DECIMAL(15,2) DEFAULT 0.00,
  CONSTRAINT fk_log_user FOREIGN KEY (id_user) REFERENCES `user`(id_user)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE INDEX idx_simpanan_anggota_jenis ON simpanan(no_anggota, kode_jenis);
CREATE INDEX idx_simpanan_tgl ON simpanan(tgl_transaksi);
CREATE INDEX idx_pinjaman_anggota_status ON pinjaman(no_anggota, status_pinjaman);
CREATE INDEX idx_cicilan_status ON cicilan(status_cicilan, status_potong_gaji);
CREATE INDEX idx_log_kategori_waktu ON log_aktivitas(kategori, waktu_aktivitas);
