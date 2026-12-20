# Rancangan Database Sistem Informasi Koperasi Karyawan PT ABC

**Nama database:** `gaji.db`  
**DBMS:** SQLite 3  
**File database:** `gaji.db`  
**Dokumen acuan:** IO Sistem Informasi Koperasi Karyawan PT ABC (I-1 s.d. I-7 dan O-1 s.d. O-8)

> Penting: ekstensi `.db` pada rancangan ini berarti database SQLite, bukan MySQL. Website dapat menggunakan SQLite melalui driver/backend yang sesuai. Jika tim memutuskan memakai MySQL, skema perlu dikonversi terlebih dahulu.

## 1. Tujuan dan cakupan

Database dirancang untuk mendukung proses:
1. Pendaftaran dan pengelolaan anggota.
2. Pencatatan simpanan pokok, wajib, dan sukarela.
3. Pengajuan, persetujuan, dan pencairan pinjaman.
4. Pembentukan jadwal dan pembayaran angsuran, termasuk pembayaran parsial dan pelunasan dipercepat.
5. Penarikan simpanan.
6. Pencatatan arus kas.
7. Pembuatan laporan operasional koperasi.
8. Autentikasi dan pembagian hak akses pengguna website.

## 2. Daftar tabel

Total terdapat **14 tabel**.

| No. | Tabel | Fungsi | Dokumen IO |
|---:|---|---|---|
| 1 | `anggota` | Data induk anggota koperasi | I-1, O-1 |
| 2 | `pendaftaran_anggota` | Pengajuan dan verifikasi pendaftaran | I-1, O-1 |
| 3 | `perubahan_data_anggota` | Pengajuan perubahan data dan konfirmasi | I-7, O-7 |
| 4 | `batch_potongan_gaji` | Header daftar potongan gaji per periode | I-2, O-2 |
| 5 | `detail_potongan_gaji` | Rincian potongan setiap anggota | I-2, O-2 |
| 6 | `transaksi_simpanan` | Setoran dan penarikan simpanan | I-3, I-6, O-3, O-6 |
| 7 | `pengajuan_pinjaman` | Pengajuan pinjaman anggota | I-4 |
| 8 | `pinjaman` | Keputusan dan pencairan pinjaman | O-4 |
| 9 | `jadwal_angsuran` | Rincian kewajiban per bulan | I-5, O-5, O-8 |
| 10 | `pembayaran_angsuran` | Penerimaan pembayaran angsuran | I-5, O-5 |
| 11 | `alokasi_pembayaran` | Alokasi pembayaran ke jadwal angsuran | I-5, O-5 |
| 12 | `transaksi_kas` | Seluruh penerimaan/pengeluaran kas | O-8 |
| 13 | `laporan_operasional` | Snapshot rekap laporan per periode | O-8 |
| 14 | `users` | Akun login dan role website | Pendukung aplikasi |

## 3. Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    ANGGOTA ||--o| PENDAFTARAN_ANGGOTA : memiliki
    ANGGOTA ||--o{ PERUBAHAN_DATA_ANGGOTA : mengajukan
    ANGGOTA ||--o{ DETAIL_POTONGAN_GAJI : menerima
    BATCH_POTONGAN_GAJI ||--o{ DETAIL_POTONGAN_GAJI : memiliki
    ANGGOTA ||--o{ TRANSAKSI_SIMPANAN : memiliki
    ANGGOTA ||--o{ PENGAJUAN_PINJAMAN : mengajukan
    PENGAJUAN_PINJAMAN ||--o| PINJAMAN : menghasilkan
    PINJAMAN ||--o{ JADWAL_ANGSURAN : memiliki
    PINJAMAN ||--o{ PEMBAYARAN_ANGSURAN : menerima
    PEMBAYARAN_ANGSURAN ||--o{ ALOKASI_PEMBAYARAN : dialokasikan
    JADWAL_ANGSURAN ||--o{ ALOKASI_PEMBAYARAN : menerima
    TRANSAKSI_KAS ||--o{ TRANSAKSI_SIMPANAN : referensi
    TRANSAKSI_KAS ||--o{ PEMBAYARAN_ANGSURAN : referensi
    TRANSAKSI_KAS ||--o{ DETAIL_POTONGAN_GAJI : referensi
    TRANSAKSI_KAS ||--o{ PINJAMAN : pencairan
    ANGGOTA o|--o{ USERS : akun
```

## 4. Detail struktur tabel

### 4.1 `anggota`

Data induk anggota yang telah resmi terdaftar.

| Field | Tipe SQLite | Aturan |
|---|---|---|
| `id_anggota` | INTEGER | PK, AUTOINCREMENT |
| `no_anggota` | TEXT | NOT NULL, UNIQUE |
| `nip` | TEXT | NOT NULL, UNIQUE |
| `nik` | TEXT | NOT NULL, UNIQUE, tepat 16 digit |
| `nama_lengkap` | TEXT | NOT NULL |
| `tempat_lahir` | TEXT | Nullable |
| `tgl_lahir` | TEXT | Format YYYY-MM-DD |
| `jenis_kelamin` | TEXT | L/P |
| `unit_kerja` | TEXT | Nullable |
| `jabatan` | TEXT | Nullable |
| `alamat` | TEXT | Nullable |
| `no_hp` | TEXT | Nullable |
| `email` | TEXT | Nullable |
| `status_anggota` | TEXT | Aktif/Nonaktif |
| `tgl_daftar` | TEXT | NOT NULL, YYYY-MM-DD |
| `tgl_aktif` | TEXT | Nullable |
| `created_at` | TEXT | Otomatis |
| `updated_at` | TEXT | Nullable |

### 4.2 `pendaftaran_anggota`

Menyimpan formulir I-1 dan riwayat verifikasi calon anggota. `id_anggota` boleh NULL selama pengajuan belum disetujui.

| Field | Tipe SQLite | Aturan |
|---|---|---|
| `id_pendaftaran` | INTEGER | PK, AUTOINCREMENT |
| `no_formulir` | TEXT | UNIQUE, NOT NULL |
| `id_anggota` | INTEGER | FK ke anggota, UNIQUE, nullable |
| `tgl_daftar` | TEXT | NOT NULL |
| `berkas_ktp` | INTEGER | Boolean 0/1 |
| `pas_foto` | INTEGER | Boolean 0/1 |
| `setuju_potong_gaji` | INTEGER | Boolean 0/1 |
| `status_verifikasi` | TEXT | Menunggu/Diverifikasi/Ditolak |
| `tgl_verifikasi` | TEXT | Nullable |
| `petugas_verifikasi` | TEXT | Nullable |
| `catatan_verifikasi` | TEXT | Nullable |

### 4.3 `perubahan_data_anggota`

Pengajuan perubahan data I-7 dan konfirmasi O-7.

| Field | Tipe SQLite | Aturan |
|---|---|---|
| `id_perubahan` | INTEGER | PK, AUTOINCREMENT |
| `no_perubahan` | TEXT | UNIQUE, NOT NULL |
| `id_anggota` | INTEGER | FK anggota, NOT NULL |
| `tgl_perubahan` | TEXT | NOT NULL |
| `data_diubah` | TEXT | NOT NULL |
| `data_lama` | TEXT | Nullable |
| `data_baru` | TEXT | NOT NULL |
| `alasan_perubahan` | TEXT | Nullable |
| `dokumen_pendukung` | TEXT | Path file, nullable |
| `status_verifikasi` | TEXT | Menunggu/Terverifikasi/Ditolak |
| `petugas_verifikasi` | TEXT | Nullable |
| `tgl_verifikasi` | TEXT | Nullable |
| `idempotency_key` | TEXT | UNIQUE, nullable |

### 4.4 `batch_potongan_gaji`

Header daftar potongan dari Divisi Penggajian untuk satu periode. Daftar ini diterima dan diinput/diunggah oleh Pengurus ke dalam sistem.

| Field | Tipe SQLite | Aturan |
|---|---|---|
| `id_batch` | INTEGER | PK, AUTOINCREMENT |
| `no_daftar` | TEXT | UNIQUE, NOT NULL |
| `periode` | TEXT | Format YYYY-MM |
| `tgl_terbit` | TEXT | NOT NULL |
| `sumber` | TEXT | Default Divisi Penggajian |
| `status_batch` | TEXT | Menunggu/Diverifikasi/Ditolak |
| `petugas_verifikasi` | TEXT | Nullable |
| `tgl_verifikasi` | TEXT | Nullable |

### 4.5 `detail_potongan_gaji`

Rincian nilai potongan setiap anggota di dalam batch.

| Field | Tipe SQLite | Aturan |
|---|---|---|
| `id_detail` | INTEGER | PK, AUTOINCREMENT |
| `id_batch` | INTEGER | FK batch_potongan_gaji |
| `id_anggota` | INTEGER | FK anggota |
| `gaji_bersih` | NUMERIC | Default 0 |
| `simpanan_pokok` | NUMERIC | Default 0 |
| `simpanan_wajib` | NUMERIC | Default 0 |
| `jml_potongan` | NUMERIC | Default 0 |
| `nilai_ditagihkan` | NUMERIC | Default 0 |
| `nilai_diterima` | NUMERIC | Default 0 |
| `status_potongan` | TEXT | Terlaksana/Parsial/Belum Terlaksana |
| `status_penerimaan` | TEXT | Belum Diterima/Parsial/Diterima |
| `tgl_transfer_kas` | TEXT | Nullable |
| `no_transaksi_penggajian` | TEXT | UNIQUE, nullable |
| `id_transaksi_kas` | INTEGER | FK transaksi_kas, nullable |

Constraint: kombinasi `id_batch` dan `id_anggota` harus unik.

### 4.6 `transaksi_simpanan`

Mencatat setoran simpanan pokok, wajib, sukarela, dan penarikan simpanan.

| Field | Tipe SQLite | Aturan |
|---|---|---|
| `id_transaksi` | INTEGER | PK, AUTOINCREMENT |
| `no_transaksi` | TEXT | UNIQUE, NOT NULL |
| `id_anggota` | INTEGER | FK anggota |
| `id_detail_potongan` | INTEGER | FK detail_potongan_gaji, nullable |
| `tgl_transaksi` | TEXT | NOT NULL |
| `jenis_simpanan` | TEXT | Pokok/Wajib/Sukarela |
| `jenis_transaksi` | TEXT | Setoran/Penarikan |
| `nominal` | NUMERIC | Wajib lebih dari 0 |
| `cara_bayar` | TEXT | Tunai/Transfer |
| `bank_asal` | TEXT | Nullable |
| `no_referensi` | TEXT | Nullable |
| `tgl_transfer` | TEXT | Nullable |
| `status_verifikasi` | TEXT | Menunggu/Terverifikasi/Ditolak |
| `id_transaksi_kas` | INTEGER | FK transaksi_kas, nullable |
| `idempotency_key` | TEXT | UNIQUE, nullable |
| `petugas_verifikasi` | TEXT | Nullable |
| `tgl_verifikasi` | TEXT | Nullable |

Saldo simpanan dihitung dari transaksi berstatus `Terverifikasi`. Transaksi penarikan mengurangi saldo jenis simpanan terkait.

### 4.7 `pengajuan_pinjaman`

Data formulir pengajuan pinjaman I-4.

| Field | Tipe SQLite | Aturan |
|---|---|---|
| `id_pengajuan` | INTEGER | PK, AUTOINCREMENT |
| `no_pengajuan` | TEXT | UNIQUE, NOT NULL |
| `id_anggota` | INTEGER | FK anggota |
| `tgl_pengajuan` | TEXT | NOT NULL |
| `saldo_simpanan` | NUMERIC | Snapshot saat pengajuan |
| `saldo_kas` | NUMERIC | Snapshot saat pengajuan |
| `plafon` | NUMERIC | Maksimal 80% saldo simpanan |
| `gaji_bersih` | NUMERIC | Gaji bersih terverifikasi |
| `nominal_diajukan` | NUMERIC | Lebih dari 0 |
| `tenor_bulan` | INTEGER | Bilangan bulat positif |
| `tujuan` | TEXT | Nullable |
| `angsuran_estimasi` | NUMERIC | Default 0 |
| `dokumen_pendukung` | TEXT | Path/JSON dokumen |
| `status_pengajuan` | TEXT | Diajukan/Dalam Pemeriksaan/Disetujui/Ditolak/Dibatalkan |
| `petugas_verifikasi` | TEXT | Nullable |
| `tgl_verifikasi` | TEXT | Nullable |
| `alasan_penolakan` | TEXT | Nullable |

### 4.8 `pinjaman`

Keputusan pinjaman dan informasi pencairan yang menjadi dasar O-4.

| Field | Tipe SQLite | Aturan |
|---|---|---|
| `id_pinjaman` | INTEGER | PK, AUTOINCREMENT |
| `no_pinjaman` | TEXT | UNIQUE, NOT NULL |
| `id_pengajuan` | INTEGER | FK pengajuan_pinjaman, UNIQUE |
| `no_sk` | TEXT | UNIQUE, nullable |
| `keputusan` | TEXT | Disetujui/Ditolak |
| `jumlah_disetujui` | NUMERIC | Default 0 |
| `tenor_bulan` | INTEGER | Positif |
| `angsuran_bulanan` | NUMERIC | Default 0 |
| `metode_perhitungan` | TEXT | Metode jasa yang dipakai |
| `total_jasa_disetujui` | NUMERIC | Default 0 |
| `tgl_keputusan` | TEXT | NOT NULL |
| `tgl_pencairan` | TEXT | Nullable |
| `tgl_jatuh_tempo_pertama` | TEXT | Nullable |
| `status_pencairan` | TEXT | Belum Dicairkan/Dicairkan/Dibatalkan |
| `status_pinjaman` | TEXT | Belum Lunas/Lunas |
| `bukti_pencairan` | TEXT | Path bukti, nullable |
| `id_transaksi_kas` | INTEGER | FK transaksi_kas, nullable |
| `alasan_penolakan` | TEXT | Nullable |

Jadwal angsuran dibuat setelah pencairan benar-benar terjadi, bukan hanya setelah pengajuan disetujui.

### 4.9 `jadwal_angsuran`

Jadwal tagihan pokok dan jasa per bulan.

| Field | Tipe SQLite | Aturan |
|---|---|---|
| `id_jadwal` | INTEGER | PK, AUTOINCREMENT |
| `id_pinjaman` | INTEGER | FK pinjaman |
| `angsuran_ke` | INTEGER | Bilangan bulat positif |
| `tgl_jatuh_tempo` | TEXT | NOT NULL |
| `pokok_tagihan` | NUMERIC | Default tidak boleh negatif |
| `jasa_tagihan` | NUMERIC | Default tidak boleh negatif |
| `total_tagihan` | NUMERIC | Pokok + jasa |
| `pokok_dibayar` | NUMERIC | Default 0 |
| `jasa_dibayar` | NUMERIC | Default 0 |
| `sisa_tagihan` | NUMERIC | Default 0 |
| `status_realisasi` | TEXT | Belum Terlaksana/Parsial/Terlaksana |

Constraint: kombinasi `id_pinjaman` dan `angsuran_ke` harus unik.

### 4.10 `pembayaran_angsuran`

Mencatat penerimaan pembayaran I-5.

| Field | Tipe SQLite | Aturan |
|---|---|---|
| `id_pembayaran` | INTEGER | PK, AUTOINCREMENT |
| `no_bukti` | TEXT | UNIQUE, NOT NULL |
| `id_pinjaman` | INTEGER | FK pinjaman |
| `id_anggota` | INTEGER | FK anggota |
| `tgl_bayar` | TEXT | NOT NULL |
| `total_dibayar` | NUMERIC | Lebih dari 0 |
| `cara_bayar` | TEXT | Tunai/Transfer/Pelunasan |
| `no_referensi` | TEXT | Nullable |
| `bukti_transfer` | TEXT | Path file, nullable |
| `jenis_pembayaran` | TEXT | Angsuran Berjalan/Kekurangan Parsial/Pelunasan Dipercepat |
| `status_verifikasi` | TEXT | Menunggu/Terverifikasi/Ditolak |
| `id_transaksi_kas` | INTEGER | FK transaksi_kas, nullable |
| `idempotency_key` | TEXT | UNIQUE, nullable |
| `petugas_verifikasi` | TEXT | Nullable |
| `tgl_verifikasi` | TEXT | Nullable |

### 4.11 `alokasi_pembayaran`

Menghubungkan pembayaran dengan satu atau beberapa jadwal angsuran. Dibutuhkan untuk pembayaran parsial dan pelunasan dipercepat.

| Field | Tipe SQLite | Aturan |
|---|---|---|
| `id_alokasi` | INTEGER | PK, AUTOINCREMENT |
| `id_pembayaran` | INTEGER | FK pembayaran_angsuran |
| `id_jadwal` | INTEGER | FK jadwal_angsuran |
| `pokok_dibayar` | NUMERIC | Default 0 |
| `jasa_dibayar` | NUMERIC | Default 0 |
| `total_dialokasikan` | NUMERIC | Lebih dari 0 |

Constraint: kombinasi `id_pembayaran` dan `id_jadwal` harus unik.

### 4.12 `transaksi_kas`

Buku transaksi kas koperasi. Penerimaan dan pengeluaran dari simpanan, pembayaran angsuran, pencairan pinjaman, serta transaksi operasional dicatat di sini.

| Field | Tipe SQLite | Aturan |
|---|---|---|
| `id_transaksi_kas` | INTEGER | PK, AUTOINCREMENT |
| `no_transaksi` | TEXT | UNIQUE, NOT NULL |
| `tgl_transaksi` | TEXT | NOT NULL |
| `jenis_transaksi` | TEXT | Penerimaan/Pengeluaran |
| `kategori` | TEXT | NOT NULL |
| `nominal` | NUMERIC | Lebih dari 0 |
| `keterangan` | TEXT | Nullable |
| `bukti_transaksi` | TEXT | Path bukti, nullable |
| `status_verifikasi` | TEXT | Menunggu/Terverifikasi/Ditolak |
| `id_transaksi_asal` | INTEGER | FK ke transaksi_kas untuk koreksi/pembalik |
| `idempotency_key` | TEXT | UNIQUE, nullable |
| `petugas` | TEXT | NOT NULL |

### 4.13 `laporan_operasional`

Snapshot hasil rekap laporan O-8. Angka laporan dihitung dari transaksi pada periode yang dipilih.

| Field | Tipe SQLite | Aturan |
|---|---|---|
| `id_laporan` | INTEGER | PK, AUTOINCREMENT |
| `no_laporan` | TEXT | UNIQUE, NOT NULL |
| `periode_awal` | TEXT | NOT NULL |
| `periode_akhir` | TEXT | NOT NULL |
| `jml_anggota_aktif` | INTEGER | Default 0 |
| `total_simpanan_pokok` | NUMERIC | Default 0 |
| `total_simpanan_wajib` | NUMERIC | Default 0 |
| `total_simpanan_sukarela` | NUMERIC | Default 0 |
| `total_simpanan` | NUMERIC | Jumlah tiga jenis simpanan |
| `pinjaman_dicairkan_periode` | NUMERIC | Default 0 |
| `piutang_akhir` | NUMERIC | Sisa pokok pinjaman beredar |
| `total_angsuran_masuk` | NUMERIC | Pokok + jasa yang diterima |
| `angsuran_tertunda` | INTEGER | Jumlah angsuran belum terlaksana |
| `angsuran_parsial` | INTEGER | Jumlah angsuran parsial |
| `nilai_sisa_tagihan` | NUMERIC | Total sisa kewajiban angsuran |
| `saldo_kas_awal` | NUMERIC | Saldo awal periode |
| `total_penerimaan` | NUMERIC | Penerimaan kas terverifikasi |
| `total_pengeluaran` | NUMERIC | Pengeluaran kas sah |
| `saldo_kas` | NUMERIC | Saldo awal + penerimaan - pengeluaran |
| `total_penarikan` | NUMERIC | Penarikan terverifikasi |
| `status_rekonsiliasi` | TEXT | Seimbang/Perlu Pemeriksaan |
| `status_pengesahan` | TEXT | Disahkan/Perlu Perbaikan |
| `tgl_pengesahan` | TEXT | Nullable |
| `disahkan_oleh` | TEXT | Nullable |
| `dibuat_oleh` | TEXT | NOT NULL |
| `tgl_cetak` | TEXT | Otomatis |

### 4.14 `users`

Tabel tambahan untuk autentikasi website dan hak akses. Hanya menggunakan **3 role** sesuai aktor di dalam koperasi pada dokumen IO dan diagram ASI (`Pengurus`, `Manajer`, `Anggota`).

| Field | Tipe SQLite | Aturan |
|---|---|---|
| `id_user` | INTEGER | PK, AUTOINCREMENT |
| `id_anggota` | INTEGER | FK anggota, nullable |
| `nama` | TEXT | NOT NULL |
| `username` | TEXT | UNIQUE, NOT NULL |
| `password_hash` | TEXT | NOT NULL |
| `role` | TEXT | Pengurus/Manajer/Anggota |
| `status_user` | TEXT | Aktif/Nonaktif |
| `last_login` | TEXT | Nullable |
| `created_at` | TEXT | Otomatis |

**Keamanan:** simpan password dalam bentuk hash menggunakan algoritma yang sesuai seperti Argon2id atau bcrypt, bukan password asli.

## 5. Pemetaan dokumen IO ke database

| Dokumen | Proses | Tabel sumber |
|---|---|---|
| I-1 | Pendaftaran anggota | `pendaftaran_anggota`, `anggota` |
| I-2 | Potongan gaji simpanan | `batch_potongan_gaji`, `detail_potongan_gaji` |
| I-3 | Setoran sukarela | `transaksi_simpanan` |
| I-4 | Pengajuan pinjaman | `pengajuan_pinjaman` |
| I-5 | Pembayaran angsuran | `pembayaran_angsuran`, `alokasi_pembayaran`, `jadwal_angsuran` |
| I-6 | Penarikan simpanan | `transaksi_simpanan` |
| I-7 | Perubahan data | `perubahan_data_anggota` |
| O-1 | Kartu anggota | `anggota` |
| O-2 | Bukti potongan | `detail_potongan_gaji`, `batch_potongan_gaji` |
| O-3 | Kuitansi simpanan sukarela | `transaksi_simpanan` |
| O-4 | Surat keputusan pinjaman | `pengajuan_pinjaman`, `pinjaman` |
| O-5 | Kuitansi angsuran | `pembayaran_angsuran`, `alokasi_pembayaran` |
| O-6 | Bukti penarikan | `transaksi_simpanan` |
| O-7 | Konfirmasi perubahan data | `perubahan_data_anggota` |
| O-8 | Laporan operasional | Seluruh tabel transaksi |

## 6. Aturan bisnis wajib

### 6.1 Simpanan

- Simpanan pokok dicatat satu kali sesuai ketentuan pendaftaran (kebijakan operasional terbaru: **Tunai Rp 100.000 saat pendaftaran `[I-1]`** dan otomatis diposting ke `transaksi_kas` + `transaksi_simpanan` saat diverifikasi/didaftarkan `Pengurus`; pada draft batch potongan gaji `[I-2]`, kolom `simpanan_pokok` otomatis bernilai `0` bagi anggota yang sudah membayar).
- Format `periode` pada `batch_potongan_gaji` dan API menggunakan standar ISO **`YYYY-MM`** (mis. `2026-12`), sedangkan status antrean verifikasi diseragamkan sebagai `'Menunggu'`.
- Simpanan wajib dicatat per periode potongan gaji.
- Simpanan sukarela dapat disetor sesuai transaksi anggota.
- Penarikan hanya dapat dilakukan anggota aktif dan tidak boleh melebihi saldo jenis simpanan yang tersedia.
- Saldo simpanan hanya berubah berdasarkan transaksi yang sudah terverifikasi.

Rumus:

`Saldo jenis simpanan = total setoran terverifikasi - total penarikan terverifikasi`

### 6.2 Kas

Kas tidak boleh disamakan dengan saldo simpanan anggota.

`Saldo kas akhir = saldo kas awal + penerimaan terverifikasi - pengeluaran sah`

Setiap transaksi sumber hanya boleh membentuk satu transaksi kas. Gunakan transaksi database (atomic transaction) agar pencatatan sumber dan kas tidak terpisah jika salah satu proses gagal.

### 6.3 Pinjaman

- Plafon pinjaman maksimal 80% dari saldo simpanan anggota.
- Jumlah pinjaman yang disetujui tidak boleh melebihi saldo kas tersedia saat pencairan.
- Angsuran bulanan maksimal 35% dari gaji bersih terverifikasi.
- Tenor harus bilangan bulat positif.
- Pencairan hanya dicatat ketika dana benar-benar diberikan atau ditransfer dan bukti pencairan tersedia.
- Jadwal angsuran dibuat berdasarkan jumlah dan tenor pinjaman yang benar-benar dicairkan.

### 6.4 Pembayaran angsuran

- Pembayaran diakui sebesar nominal yang benar-benar diterima dan terverifikasi.
- Pembayaran parsial tetap melekat pada jadwal angsuran terkait.
- Pembayaran berikutnya dapat melunasi kekurangan jadwal yang sama.
- Pelunasan dipercepat dapat dialokasikan ke beberapa jadwal.
- Status pinjaman menjadi Lunas hanya jika sisa pokok = 0.

### 6.5 Verifikasi dan koreksi

- Transaksi Menunggu atau Ditolak tidak memengaruhi saldo.
- Transaksi yang sudah terverifikasi tidak boleh diproses ulang.
- Gunakan `idempotency_key` atau identitas transaksi sumber yang unik untuk mencegah duplikasi.
- Koreksi transaksi dilakukan dengan transaksi pembalik yang mengacu ke transaksi asal; jangan menghapus jejak transaksi keuangan.
- Perubahan data anggota baru diterapkan setelah pengurus menyetujui perubahan.

## 7. Catatan implementasi untuk developer

1. Gunakan foreign key SQLite dan aktifkan `PRAGMA foreign_keys = ON` pada setiap koneksi database.
2. Gunakan format tanggal ISO `YYYY-MM-DD` dan timestamp ISO untuk konsistensi.
3. Simpan nominal sebagai NUMERIC dan lakukan validasi nominal di backend. Untuk kebutuhan akuntansi yang sangat presisi, pertimbangkan penyimpanan nominal dalam satuan rupiah bulat (INTEGER).
4. Proses verifikasi keuangan, perubahan saldo, alokasi angsuran, dan pencatatan kas harus dilakukan dalam satu transaksi database.
5. Jangan menghitung saldo dari transaksi berstatus Menunggu atau Ditolak.
6. `laporan_operasional` menyimpan snapshot hasil rekap. Sumber kebenaran tetap tabel transaksi.
7. Dokumen dan bukti transfer disimpan sebagai file di storage aplikasi; database cukup menyimpan path atau nama file.
8. Terapkan otorisasi berdasarkan 3 role: `Pengurus`, `Manajer`, dan `Anggota`.
9. Buat backup berkala untuk file `gaji.db`, terutama sebelum migrasi struktur database.
10. Jangan menaruh file database di direktori publik yang dapat diakses langsung dari browser.

## 8. File database

Database SQLite disimpan dengan nama:

`gaji.db`

File ini dibuat dengan struktur tabel, primary key, foreign key, constraint, dan index sesuai rancangan dokumen ini. File database awal masih kosong dan belum berisi data anggota maupun transaksi.

## 9. SQL schema

SQL lengkap untuk membangun database tersedia di bawah ini. SQL yang sama telah digunakan untuk membuat file `gaji.db`.

```sql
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
```