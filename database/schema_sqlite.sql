PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS anggota (
    id_anggota INTEGER PRIMARY KEY AUTOINCREMENT,
    no_anggota TEXT NOT NULL UNIQUE,
    nip TEXT NOT NULL UNIQUE,
    nik TEXT NOT NULL UNIQUE CHECK(length(nik) = 16 AND nik NOT GLOB '*[^0-9]*'),
    nama_lengkap TEXT NOT NULL,
    tempat_lahir TEXT,
    tgl_lahir TEXT,
    jenis_kelamin TEXT CHECK(jenis_kelamin IN ('L','P')),
    unit_kerja TEXT,
    jabatan TEXT,
    alamat TEXT,
    no_hp TEXT,
    email TEXT,
    status_anggota TEXT NOT NULL DEFAULT 'Aktif'
        CHECK(status_anggota IN ('Aktif','Nonaktif')),
    tgl_daftar TEXT NOT NULL,
    tgl_aktif TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT
);

CREATE TABLE IF NOT EXISTS transaksi_kas (
    id_transaksi_kas INTEGER PRIMARY KEY AUTOINCREMENT,
    no_transaksi TEXT NOT NULL UNIQUE,
    tgl_transaksi TEXT NOT NULL,
    jenis_transaksi TEXT NOT NULL CHECK(jenis_transaksi IN ('Penerimaan','Pengeluaran')),
    kategori TEXT NOT NULL,
    nominal NUMERIC NOT NULL CHECK(nominal > 0),
    keterangan TEXT,
    bukti_transaksi TEXT,
    status_verifikasi TEXT NOT NULL DEFAULT 'Menunggu'
        CHECK(status_verifikasi IN ('Menunggu','Terverifikasi','Ditolak')),
    id_transaksi_asal INTEGER,
    idempotency_key TEXT UNIQUE,
    petugas TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_transaksi_asal) REFERENCES transaksi_kas(id_transaksi_kas)
);

CREATE TABLE IF NOT EXISTS pendaftaran_anggota (
    id_pendaftaran INTEGER PRIMARY KEY AUTOINCREMENT,
    no_formulir TEXT NOT NULL UNIQUE,
    id_anggota INTEGER UNIQUE,
    tgl_daftar TEXT NOT NULL,
    berkas_ktp INTEGER NOT NULL DEFAULT 0 CHECK(berkas_ktp IN (0,1)),
    pas_foto INTEGER NOT NULL DEFAULT 0 CHECK(pas_foto IN (0,1)),
    setuju_potong_gaji INTEGER NOT NULL DEFAULT 0 CHECK(setuju_potong_gaji IN (0,1)),
    status_verifikasi TEXT NOT NULL DEFAULT 'Menunggu'
        CHECK(status_verifikasi IN ('Menunggu','Diverifikasi','Ditolak')),
    tgl_verifikasi TEXT,
    petugas_verifikasi TEXT,
    catatan_verifikasi TEXT,
    FOREIGN KEY (id_anggota) REFERENCES anggota(id_anggota)
);

CREATE TABLE IF NOT EXISTS perubahan_data_anggota (
    id_perubahan INTEGER PRIMARY KEY AUTOINCREMENT,
    no_perubahan TEXT NOT NULL UNIQUE,
    id_anggota INTEGER NOT NULL,
    tgl_perubahan TEXT NOT NULL,
    data_diubah TEXT NOT NULL,
    data_lama TEXT,
    data_baru TEXT NOT NULL,
    alasan_perubahan TEXT,
    dokumen_pendukung TEXT,
    status_verifikasi TEXT NOT NULL DEFAULT 'Menunggu'
        CHECK(status_verifikasi IN ('Menunggu','Terverifikasi','Ditolak')),
    petugas_verifikasi TEXT,
    tgl_verifikasi TEXT,
    idempotency_key TEXT UNIQUE,
    FOREIGN KEY (id_anggota) REFERENCES anggota(id_anggota)
);

CREATE TABLE IF NOT EXISTS batch_potongan_gaji (
    id_batch INTEGER PRIMARY KEY AUTOINCREMENT,
    no_daftar TEXT NOT NULL UNIQUE,
    periode TEXT NOT NULL CHECK(length(periode) = 7),
    tgl_terbit TEXT NOT NULL,
    sumber TEXT NOT NULL DEFAULT 'Divisi Penggajian',
    status_batch TEXT NOT NULL DEFAULT 'Menunggu'
        CHECK(status_batch IN ('Menunggu','Diverifikasi','Ditolak')),
    petugas_verifikasi TEXT,
    tgl_verifikasi TEXT,
    UNIQUE(periode, no_daftar)
);

CREATE TABLE IF NOT EXISTS detail_potongan_gaji (
    id_detail INTEGER PRIMARY KEY AUTOINCREMENT,
    id_batch INTEGER NOT NULL,
    id_anggota INTEGER NOT NULL,
    gaji_bersih NUMERIC NOT NULL DEFAULT 0 CHECK(gaji_bersih >= 0),
    simpanan_pokok NUMERIC NOT NULL DEFAULT 0 CHECK(simpanan_pokok >= 0),
    simpanan_wajib NUMERIC NOT NULL DEFAULT 0 CHECK(simpanan_wajib >= 0),
    jml_potongan NUMERIC NOT NULL DEFAULT 0 CHECK(jml_potongan >= 0),
    nilai_ditagihkan NUMERIC NOT NULL DEFAULT 0 CHECK(nilai_ditagihkan >= 0),
    nilai_diterima NUMERIC NOT NULL DEFAULT 0 CHECK(nilai_diterima >= 0),
    status_potongan TEXT NOT NULL DEFAULT 'Belum Terlaksana'
        CHECK(status_potongan IN ('Terlaksana','Parsial','Belum Terlaksana')),
    status_penerimaan TEXT NOT NULL DEFAULT 'Belum Diterima'
        CHECK(status_penerimaan IN ('Belum Diterima','Parsial','Diterima')),
    tgl_transfer_kas TEXT,
    no_transaksi_penggajian TEXT UNIQUE,
    id_transaksi_kas INTEGER,
    UNIQUE(id_batch, id_anggota),
    FOREIGN KEY (id_batch) REFERENCES batch_potongan_gaji(id_batch),
    FOREIGN KEY (id_anggota) REFERENCES anggota(id_anggota),
    FOREIGN KEY (id_transaksi_kas) REFERENCES transaksi_kas(id_transaksi_kas)
);

CREATE TABLE IF NOT EXISTS transaksi_simpanan (
    id_transaksi INTEGER PRIMARY KEY AUTOINCREMENT,
    no_transaksi TEXT NOT NULL UNIQUE,
    id_anggota INTEGER NOT NULL,
    id_detail_potongan INTEGER,
    tgl_transaksi TEXT NOT NULL,
    jenis_simpanan TEXT NOT NULL CHECK(jenis_simpanan IN ('Pokok','Wajib','Sukarela')),
    jenis_transaksi TEXT NOT NULL CHECK(jenis_transaksi IN ('Setoran','Penarikan')),
    nominal NUMERIC NOT NULL CHECK(nominal > 0),
    cara_bayar TEXT CHECK(cara_bayar IN ('Tunai','Transfer')),
    bank_asal TEXT,
    no_referensi TEXT,
    tgl_transfer TEXT,
    status_verifikasi TEXT NOT NULL DEFAULT 'Menunggu'
        CHECK(status_verifikasi IN ('Menunggu','Terverifikasi','Ditolak')),
    id_transaksi_kas INTEGER,
    idempotency_key TEXT UNIQUE,
    petugas_verifikasi TEXT,
    tgl_verifikasi TEXT,
    FOREIGN KEY (id_anggota) REFERENCES anggota(id_anggota),
    FOREIGN KEY (id_detail_potongan) REFERENCES detail_potongan_gaji(id_detail),
    FOREIGN KEY (id_transaksi_kas) REFERENCES transaksi_kas(id_transaksi_kas)
);

CREATE TABLE IF NOT EXISTS pengajuan_pinjaman (
    id_pengajuan INTEGER PRIMARY KEY AUTOINCREMENT,
    no_pengajuan TEXT NOT NULL UNIQUE,
    id_anggota INTEGER NOT NULL,
    tgl_pengajuan TEXT NOT NULL,
    saldo_simpanan NUMERIC NOT NULL DEFAULT 0 CHECK(saldo_simpanan >= 0),
    saldo_kas NUMERIC NOT NULL DEFAULT 0 CHECK(saldo_kas >= 0),
    plafon NUMERIC NOT NULL DEFAULT 0 CHECK(plafon >= 0),
    gaji_bersih NUMERIC NOT NULL DEFAULT 0 CHECK(gaji_bersih >= 0),
    nominal_diajukan NUMERIC NOT NULL CHECK(nominal_diajukan > 0),
    tenor_bulan INTEGER NOT NULL CHECK(tenor_bulan > 0),
    tujuan TEXT,
    angsuran_estimasi NUMERIC NOT NULL DEFAULT 0 CHECK(angsuran_estimasi >= 0),
    dokumen_pendukung TEXT,
    status_pengajuan TEXT NOT NULL DEFAULT 'Diajukan'
        CHECK(status_pengajuan IN ('Diajukan','Dalam Pemeriksaan','Disetujui','Ditolak','Dibatalkan')),
    petugas_verifikasi TEXT,
    tgl_verifikasi TEXT,
    alasan_penolakan TEXT,
    FOREIGN KEY (id_anggota) REFERENCES anggota(id_anggota)
);

CREATE TABLE IF NOT EXISTS pinjaman (
    id_pinjaman INTEGER PRIMARY KEY AUTOINCREMENT,
    no_pinjaman TEXT NOT NULL UNIQUE,
    id_pengajuan INTEGER NOT NULL UNIQUE,
    no_sk TEXT UNIQUE,
    keputusan TEXT NOT NULL CHECK(keputusan IN ('Disetujui','Ditolak')),
    jumlah_disetujui NUMERIC NOT NULL DEFAULT 0 CHECK(jumlah_disetujui >= 0),
    tenor_bulan INTEGER NOT NULL CHECK(tenor_bulan > 0),
    angsuran_bulanan NUMERIC NOT NULL DEFAULT 0 CHECK(angsuran_bulanan >= 0),
    metode_perhitungan TEXT,
    total_jasa_disetujui NUMERIC NOT NULL DEFAULT 0 CHECK(total_jasa_disetujui >= 0),
    tgl_keputusan TEXT NOT NULL,
    tgl_pencairan TEXT,
    tgl_jatuh_tempo_pertama TEXT,
    status_pencairan TEXT NOT NULL DEFAULT 'Belum Dicairkan'
        CHECK(status_pencairan IN ('Belum Dicairkan','Dicairkan','Dibatalkan')),
    status_pinjaman TEXT NOT NULL DEFAULT 'Belum Lunas'
        CHECK(status_pinjaman IN ('Belum Lunas','Lunas')),
    bukti_pencairan TEXT,
    id_transaksi_kas INTEGER,
    alasan_penolakan TEXT,
    FOREIGN KEY (id_pengajuan) REFERENCES pengajuan_pinjaman(id_pengajuan),
    FOREIGN KEY (id_transaksi_kas) REFERENCES transaksi_kas(id_transaksi_kas)
);

CREATE TABLE IF NOT EXISTS jadwal_angsuran (
    id_jadwal INTEGER PRIMARY KEY AUTOINCREMENT,
    id_pinjaman INTEGER NOT NULL,
    angsuran_ke INTEGER NOT NULL CHECK(angsuran_ke > 0),
    tgl_jatuh_tempo TEXT NOT NULL,
    pokok_tagihan NUMERIC NOT NULL CHECK(pokok_tagihan >= 0),
    jasa_tagihan NUMERIC NOT NULL CHECK(jasa_tagihan >= 0),
    total_tagihan NUMERIC NOT NULL CHECK(total_tagihan >= 0),
    pokok_dibayar NUMERIC NOT NULL DEFAULT 0 CHECK(pokok_dibayar >= 0),
    jasa_dibayar NUMERIC NOT NULL DEFAULT 0 CHECK(jasa_dibayar >= 0),
    sisa_tagihan NUMERIC NOT NULL DEFAULT 0 CHECK(sisa_tagihan >= 0),
    status_realisasi TEXT NOT NULL DEFAULT 'Belum Terlaksana'
        CHECK(status_realisasi IN ('Belum Terlaksana','Parsial','Terlaksana')),
    UNIQUE(id_pinjaman, angsuran_ke),
    FOREIGN KEY (id_pinjaman) REFERENCES pinjaman(id_pinjaman)
);

CREATE TABLE IF NOT EXISTS pembayaran_angsuran (
    id_pembayaran INTEGER PRIMARY KEY AUTOINCREMENT,
    no_bukti TEXT NOT NULL UNIQUE,
    id_pinjaman INTEGER NOT NULL,
    id_anggota INTEGER NOT NULL,
    tgl_bayar TEXT NOT NULL,
    total_dibayar NUMERIC NOT NULL CHECK(total_dibayar > 0),
    cara_bayar TEXT NOT NULL CHECK(cara_bayar IN ('Tunai','Transfer','Pelunasan')),
    no_referensi TEXT,
    bukti_transfer TEXT,
    jenis_pembayaran TEXT NOT NULL DEFAULT 'Angsuran Berjalan'
        CHECK(jenis_pembayaran IN ('Angsuran Berjalan','Kekurangan Parsial','Pelunasan Dipercepat')),
    status_verifikasi TEXT NOT NULL DEFAULT 'Menunggu'
        CHECK(status_verifikasi IN ('Menunggu','Terverifikasi','Ditolak')),
    id_transaksi_kas INTEGER,
    idempotency_key TEXT UNIQUE,
    petugas_verifikasi TEXT,
    tgl_verifikasi TEXT,
    FOREIGN KEY (id_pinjaman) REFERENCES pinjaman(id_pinjaman),
    FOREIGN KEY (id_anggota) REFERENCES anggota(id_anggota),
    FOREIGN KEY (id_transaksi_kas) REFERENCES transaksi_kas(id_transaksi_kas)
);

CREATE TABLE IF NOT EXISTS alokasi_pembayaran (
    id_alokasi INTEGER PRIMARY KEY AUTOINCREMENT,
    id_pembayaran INTEGER NOT NULL,
    id_jadwal INTEGER NOT NULL,
    pokok_dibayar NUMERIC NOT NULL DEFAULT 0 CHECK(pokok_dibayar >= 0),
    jasa_dibayar NUMERIC NOT NULL DEFAULT 0 CHECK(jasa_dibayar >= 0),
    total_dialokasikan NUMERIC NOT NULL CHECK(total_dialokasikan > 0),
    UNIQUE(id_pembayaran, id_jadwal),
    FOREIGN KEY (id_pembayaran) REFERENCES pembayaran_angsuran(id_pembayaran),
    FOREIGN KEY (id_jadwal) REFERENCES jadwal_angsuran(id_jadwal)
);

CREATE TABLE IF NOT EXISTS laporan_operasional (
    id_laporan INTEGER PRIMARY KEY AUTOINCREMENT,
    no_laporan TEXT NOT NULL UNIQUE,
    periode_awal TEXT NOT NULL,
    periode_akhir TEXT NOT NULL,
    jml_anggota_aktif INTEGER NOT NULL DEFAULT 0 CHECK(jml_anggota_aktif >= 0),
    total_simpanan_pokok NUMERIC NOT NULL DEFAULT 0,
    total_simpanan_wajib NUMERIC NOT NULL DEFAULT 0,
    total_simpanan_sukarela NUMERIC NOT NULL DEFAULT 0,
    total_simpanan NUMERIC NOT NULL DEFAULT 0,
    pinjaman_dicairkan_periode NUMERIC NOT NULL DEFAULT 0,
    piutang_akhir NUMERIC NOT NULL DEFAULT 0,
    total_angsuran_masuk NUMERIC NOT NULL DEFAULT 0,
    angsuran_tertunda INTEGER NOT NULL DEFAULT 0,
    angsuran_parsial INTEGER NOT NULL DEFAULT 0,
    nilai_sisa_tagihan NUMERIC NOT NULL DEFAULT 0,
    saldo_kas_awal NUMERIC NOT NULL DEFAULT 0,
    total_penerimaan NUMERIC NOT NULL DEFAULT 0,
    total_pengeluaran NUMERIC NOT NULL DEFAULT 0,
    saldo_kas NUMERIC NOT NULL DEFAULT 0,
    total_penarikan NUMERIC NOT NULL DEFAULT 0,
    status_rekonsiliasi TEXT NOT NULL DEFAULT 'Perlu Pemeriksaan'
        CHECK(status_rekonsiliasi IN ('Seimbang','Perlu Pemeriksaan')),
    status_pengesahan TEXT NOT NULL DEFAULT 'Perlu Perbaikan'
        CHECK(status_pengesahan IN ('Disahkan','Perlu Perbaikan')),
    tgl_pengesahan TEXT,
    disahkan_oleh TEXT,
    dibuat_oleh TEXT NOT NULL,
    tgl_cetak TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK(date(periode_akhir) >= date(periode_awal)),
    CHECK(total_simpanan = total_simpanan_pokok + total_simpanan_wajib + total_simpanan_sukarela),
    CHECK(status_pengesahan <> 'Disahkan' OR status_rekonsiliasi = 'Seimbang')
);

CREATE TABLE IF NOT EXISTS users (
    id_user INTEGER PRIMARY KEY AUTOINCREMENT,
    id_anggota INTEGER,
    nama TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('Pengurus','Manajer','Anggota')),
    status_user TEXT NOT NULL DEFAULT 'Aktif' CHECK(status_user IN ('Aktif','Nonaktif')),
    last_login TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_anggota) REFERENCES anggota(id_anggota)
);

CREATE INDEX IF NOT EXISTS idx_anggota_status ON anggota(status_anggota);
CREATE INDEX IF NOT EXISTS idx_perubahan_anggota ON perubahan_data_anggota(id_anggota, status_verifikasi);
CREATE INDEX IF NOT EXISTS idx_detail_batch ON detail_potongan_gaji(id_batch);
CREATE INDEX IF NOT EXISTS idx_simpanan_anggota_tanggal ON transaksi_simpanan(id_anggota, tgl_transaksi);
CREATE INDEX IF NOT EXISTS idx_simpanan_status ON transaksi_simpanan(status_verifikasi);
CREATE INDEX IF NOT EXISTS idx_pengajuan_anggota ON pengajuan_pinjaman(id_anggota, tgl_pengajuan);
CREATE INDEX IF NOT EXISTS idx_jadwal_jatuh_tempo ON jadwal_angsuran(tgl_jatuh_tempo, status_realisasi);
CREATE INDEX IF NOT EXISTS idx_pembayaran_pinjaman ON pembayaran_angsuran(id_pinjaman, tgl_bayar);
CREATE INDEX IF NOT EXISTS idx_kas_tanggal_status ON transaksi_kas(tgl_transaksi, status_verifikasi);
CREATE INDEX IF NOT EXISTS idx_laporan_periode ON laporan_operasional(periode_awal, periode_akhir);
