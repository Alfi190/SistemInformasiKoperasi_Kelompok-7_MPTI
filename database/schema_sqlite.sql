PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS departemen (
  kode_dept TEXT PRIMARY KEY,
  nama_dept TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pegawai (
  nip TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  tempat_lahir TEXT NOT NULL,
  tgl_lahir TEXT NOT NULL,
  jenis_kelamin TEXT NOT NULL,
  alamat TEXT NOT NULL,
  no_telp TEXT NOT NULL,
  kode_dept TEXT NOT NULL,
  jabatan TEXT NOT NULL,
  status_pegawai TEXT NOT NULL DEFAULT 'Aktif' CHECK (status_pegawai IN ('Aktif', 'Non-Aktif')),
  gaji_bersih REAL NOT NULL DEFAULT 0,
  potongan_berjalan REAL NOT NULL DEFAULT 0,
  email TEXT,
  FOREIGN KEY (kode_dept) REFERENCES departemen(kode_dept) ON UPDATE CASCADE ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS anggota (
  no_anggota TEXT PRIMARY KEY,
  nip TEXT NOT NULL UNIQUE,
  tgl_daftar TEXT NOT NULL,
  status_anggota TEXT NOT NULL DEFAULT 'Aktif' CHECK (status_anggota IN ('Aktif', 'Non-Aktif')),
  no_formulir TEXT UNIQUE,
  nik_ktp TEXT NOT NULL UNIQUE CHECK (length(nik_ktp) = 16),
  no_telp TEXT NOT NULL,
  email TEXT,
  lampiran_ktp TEXT,
  FOREIGN KEY (nip) REFERENCES pegawai(nip) ON UPDATE CASCADE ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS petugas (
  id_petugas INTEGER PRIMARY KEY AUTOINCREMENT,
  nama_petugas TEXT NOT NULL,
  nip TEXT,
  peran TEXT NOT NULL,
  FOREIGN KEY (nip) REFERENCES pegawai(nip) ON UPDATE CASCADE ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS user (
  id_user INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('Petugas', 'Pengurus', 'Anggota')),
  status_akun TEXT NOT NULL DEFAULT 'Aktif' CHECK (status_akun IN ('Aktif', 'Non-Aktif')),
  id_petugas INTEGER UNIQUE,
  no_anggota TEXT UNIQUE,
  FOREIGN KEY (id_petugas) REFERENCES petugas(id_petugas) ON UPDATE CASCADE ON DELETE SET NULL,
  FOREIGN KEY (no_anggota) REFERENCES anggota(no_anggota) ON UPDATE CASCADE ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS jenis_simpanan (
  kode_jenis TEXT PRIMARY KEY CHECK (kode_jenis IN ('SP', 'SW', 'SS')),
  nama_jenis TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS simpanan (
  no_transaksi TEXT PRIMARY KEY,
  no_anggota TEXT NOT NULL,
  kode_jenis TEXT NOT NULL,
  id_petugas INTEGER NOT NULL,
  tgl_transaksi TEXT NOT NULL,
  periode_simpanan TEXT,
  jumlah_setoran REAL NOT NULL CHECK (jumlah_setoran > 0),
  cara_bayar TEXT NOT NULL CHECK (cara_bayar IN ('Potong Gaji', 'Tunai', 'Transfer')),
  no_referensi TEXT,
  bank_asal TEXT,
  bukti_lampiran TEXT,
  keterangan TEXT,
  status_verifikasi TEXT NOT NULL DEFAULT 'Terverifikasi' CHECK (status_verifikasi IN ('Menunggu Verifikasi', 'Terverifikasi', 'Ditolak')),
  FOREIGN KEY (no_anggota) REFERENCES anggota(no_anggota) ON UPDATE CASCADE ON DELETE RESTRICT,
  FOREIGN KEY (kode_jenis) REFERENCES jenis_simpanan(kode_jenis) ON UPDATE CASCADE ON DELETE RESTRICT,
  FOREIGN KEY (id_petugas) REFERENCES petugas(id_petugas) ON UPDATE CASCADE ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS pinjaman (
  no_pinjaman TEXT PRIMARY KEY,
  no_anggota TEXT NOT NULL,
  id_petugas INTEGER NOT NULL,
  tgl_pengajuan TEXT NOT NULL,
  tgl_pencairan TEXT,
  jumlah_pinjaman REAL NOT NULL DEFAULT 0,
  jumlah_cicilan_kali INTEGER NOT NULL,
  nilai_cicilan REAL NOT NULL DEFAULT 0,
  status_pinjaman TEXT NOT NULL CHECK (status_pinjaman IN ('Diajukan', 'Aktif/Dicairkan', 'Lunas', 'Ditolak')),
  jumlah_diajukan REAL NOT NULL,
  bunga_persen REAL NOT NULL DEFAULT 0,
  tgl_jatuh_tempo_hari INTEGER NOT NULL DEFAULT 25,
  tujuan_pinjaman TEXT,
  dokumen_pendukung TEXT,
  alasan_penolakan TEXT,
  gaji_bersih_snapshot REAL,
  potongan_berjalan_snapshot REAL,
  saldo_simpanan_snapshot REAL,
  saldo_kas_snapshot REAL,
  FOREIGN KEY (no_anggota) REFERENCES anggota(no_anggota) ON UPDATE CASCADE ON DELETE RESTRICT,
  FOREIGN KEY (id_petugas) REFERENCES petugas(id_petugas) ON UPDATE CASCADE ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS cicilan (
  no_pinjaman TEXT NOT NULL,
  cicilan_ke INTEGER NOT NULL,
  id_petugas INTEGER NOT NULL,
  tgl_jatuh_tempo TEXT NOT NULL,
  tgl_bayar TEXT,
  jumlah_dibayar REAL NOT NULL DEFAULT 0,
  status_cicilan TEXT NOT NULL DEFAULT 'Belum Bayar' CHECK (status_cicilan IN ('Belum Bayar', 'Lunas')),
  cara_bayar TEXT,
  no_kuitansi TEXT,
  no_daftar_cicilan TEXT,
  pokok_dibayar REAL NOT NULL DEFAULT 0,
  jasa_dibayar REAL NOT NULL DEFAULT 0,
  status_potong_gaji TEXT NOT NULL DEFAULT 'Menunggu' CHECK (status_potong_gaji IN ('Menunggu', 'Terkonfirmasi', 'Belum Terlaksana', 'Manual')),
  bukti_bayar TEXT,
  status_verifikasi TEXT NOT NULL DEFAULT 'Terverifikasi' CHECK (status_verifikasi IN ('Menunggu Verifikasi', 'Terverifikasi', 'Ditolak')),
  PRIMARY KEY (no_pinjaman, cicilan_ke),
  FOREIGN KEY (no_pinjaman) REFERENCES pinjaman(no_pinjaman) ON UPDATE CASCADE ON DELETE CASCADE,
  FOREIGN KEY (id_petugas) REFERENCES petugas(id_petugas) ON UPDATE CASCADE ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS log_aktivitas (
  id_log INTEGER PRIMARY KEY AUTOINCREMENT,
  id_user INTEGER NOT NULL,
  aktivitas TEXT NOT NULL,
  waktu_aktivitas TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  keterangan TEXT,
  kategori TEXT NOT NULL DEFAULT 'SISTEM' CHECK (kategori IN ('SISTEM', 'SI_PERSONALIA', 'SI_PENGGAJIAN', 'RIWAYAT_SALDO')),
  referensi_id TEXT,
  nominal_perubahan REAL DEFAULT 0,
  FOREIGN KEY (id_user) REFERENCES user(id_user) ON UPDATE CASCADE ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_simpanan_anggota_jenis ON simpanan(no_anggota, kode_jenis);
CREATE INDEX IF NOT EXISTS idx_simpanan_tgl ON simpanan(tgl_transaksi);
CREATE INDEX IF NOT EXISTS idx_pinjaman_anggota_status ON pinjaman(no_anggota, status_pinjaman);
CREATE INDEX IF NOT EXISTS idx_cicilan_status ON cicilan(status_cicilan, status_potong_gaji);
CREATE INDEX IF NOT EXISTS idx_log_kategori_waktu ON log_aktivitas(kategori, waktu_aktivitas);

CREATE TABLE IF NOT EXISTS notifikasi (
  id_notifikasi INTEGER PRIMARY KEY AUTOINCREMENT,
  id_user INTEGER NOT NULL,
  judul TEXT NOT NULL,
  pesan TEXT NOT NULL,
  tipe TEXT NOT NULL DEFAULT 'info' CHECK (tipe IN ('info', 'success', 'warning', 'danger')),
  kategori TEXT NOT NULL DEFAULT 'SISTEM',
  target_nav TEXT NOT NULL DEFAULT 'dashboard',
  referensi_id TEXT,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  FOREIGN KEY (id_user) REFERENCES user(id_user) ON UPDATE CASCADE ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_notifikasi_user_read ON notifikasi(id_user, is_read, id_notifikasi DESC);
