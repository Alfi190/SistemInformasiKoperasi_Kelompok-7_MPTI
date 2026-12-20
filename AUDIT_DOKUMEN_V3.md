# Audit Sinkronisasi Seluruh Dokumen — SI Koperasi Karyawan PT ABC

**Tanggal Audit:** 19 Desember 2026  
**Acuan Sistem Aktif:** `database/gaji.db` (14 tabel, 3 role: `Pengurus`, `Manajer`, `Anggota`, plafon `80% × saldo simpanan`, angsuran `≤ 35% gaji bersih`, `I-1..I-7` & `O-1..O-8`, serta revisi terbaru **Simpanan Pokok Tunai Rp 100.000 saat pendaftaran `[I-1]`**).

---

## 1. Mengapa Dokumen Belum Tersinkron?

Saat revisi besar 19 Desember 2026 dilakukan, perubahan diterapkan ke:
- Kode program (`server/src/`, `client/src/`),
- `database/schema_sqlite.sql`, `database/schema_mysql.sql`, `database/kebijakan_koperasi.json`, dan `database/gaji.db`.

Namun **seluruh dokumen proyek di luar folder `database/`** masih merupakan dokumen versi lama (bertanggal **6–14 Desember 2026**) yang mengacu ke arsitektur lama (`koperasi.db`, 11 tabel, `Petugas`/`Pimpinan`, `I-1..I-6`, `O-1..O-9`, plafon `300%`/`3x`). Selain itu, terdapat pula **ketidakcocokan field** antara `IO_Koperasi_PT_ABC_revisi.docx` dengan kode cetak `DocumentModal.tsx` / `pdfGenerator.ts` / `reportRoutes.ts`, serta aturan baru **Simpanan Pokok Tunai saat `[I-1]`** yang belum masuk ke dokumen `DOCX`/`MD`.

---

## 2. Status Sinkronisasi Seluruh File Dokumen di Repositori

| Dokumen | Tanggal Terakhir | Status | Ringkasan Ketidaksesuaian |
|---|---|---|---|
| `database/schema_sqlite.sql` | 19/12/2026 | **Sinkron (dengan catatan SP)** | 14 tabel, identik dengan SQL di `rancangan_database...md`. Belum memiliki kolom khusus SP Tunai di `pendaftaran_anggota` (saat ini ditangani via `transaksi_simpanan` + `transaksi_kas` + `.meta.json`). |
| `database/schema_mysql.sql` | 19/12/2026 | **Sinkron (daftar tabel sama)** | 14 tabel persis sama dengan `schema_sqlite.sql`. |
| `database/kebijakan_koperasi.json` | 19/12/2026 | **Sinkron** | `plafon_persen: 80`, `rasio_gaji_maks_persen: 35`, `simpanan_pokok: 100000`, `simpanan_wajib: 50000`, Kop Surat Padang. |
| `database/rancangan_database_sistem_informasi_koperasi_karyawan_pt_abc.md` | 19/12/2026 | **Perlu penyesuaian kecil** | Masih mencantumkan Simpanan Pokok di `I-2` (potong gaji) saja; belum mencatat aturan SP Tunai saat `[I-1]` dan format `periode` `YYYY-MM` vs `MM/YYYY` di DOCX. |
| `database/IO_Koperasi_PT_ABC_revisi.docx` | 19/12/2026 | **Acuan revisi (ada kontradiksi internal)** | Kontradiksi SP di `I-1` (teks: *"dipotong satu kali saat pendaftaran"*) vs `I-2` (kolom `simpanan_pokok` dari Penggajian). Format `periode` `MM/YYYY`, sedangkan DB/API memakai `YYYY-MM`. |
| `README.md` | 14/12/2026 | **TIDAK SINKRON** | Masih menyebut `koperasi.db` (11 tabel), `Petugas`/`Pimpinan`/`Admin`, `I1..I6`/`O1..O9`, plafon `200%–500%` (default `300%`), `SI Personalia` (45 pegawai), dan `log_aktivitas`. |
| `DAFTAR_PEGAWAI_PERSONALIA.md` | 14/12/2026 | **TIDAK SINKRON** | Mengacu `koperasi.db` (tabel `pegawai`, `departemen`, `petugas`, `user`) dengan 45 pegawai dan role `Petugas`/`Pimpinan`/`Admin` (`Manajer` campur). Data aktif `gaji.db` hanya berisi **5 anggota awal** + `pengurus01` + `manajer01` (tanpa tabel `pegawai`/`departemen`). Terdapat pula 1 baris NIP kosong (`Ilham Maulana`). |
| `DESIGN.md` | 08/12/2026 | **Perlu pembaruan istilah** | Masih menyebut role `Petugas` dan kode dokumen `[I1]..[I6]`, `[O1]..[O9]`. |
| `Kumpulan Template Dokumen ASI Koperasi Karyawan PT. ABC (7).pdf` (+ `Copy`) | 14/12/2026 | **TIDAK SINKRON** | Masih versi lama 16 halaman (`I1..I6`, `O1..O9`, role `Petugas`/`Pimpinan`, plafon `300%`, **tidak ada** Penarikan Simpanan `I-6/O-6` dan Perubahan Data `I-7/O-7`, serta memakai wajib potong gaji cicilan `I5/O6`). |
| `ASI_Baru_Program_Koperasi_PT_ABC.drawio` & `.svg` | 14/12/2026 | **TIDAK SINKRON** | Masih memakai `Petugas`, `Pimpinan`, `200%`/`300%`, `SI Personalia`. |
| `ASI_Baru_Ringkas_v8.drawio` | 06/12/2026 | **TIDAK SINKRON** | Masih memakai `Pimpinan` (11x), `SI Personalia`. |
| `ERD_KOPERASI_PT_ABC.svg` | 07/12/2026 | **TIDAK SINKRON** | Masih menggambarkan `koperasi.db` (11 tabel lama, `Petugas`, `Admin`, `SI Personalia`). |
| `AUDIT_APLIKASI.md` & `AUDIT_APLIKASI_V2.md` | 07/12/2026 | **Arsip versi lama** | Mengaudit versi `koperasi.db` (V1/V2). |
| `AUDIT_APLIKASI_V3.md` | 19/12/2026 | **Perlu catatan status selesai** | Daftar bug sudah diperbaiki di kode, namun status di dalam file masih tertulis *"BELUM bebas bug"*. |

---

## 3. Audit Field-by-Field: `IO_Koperasi_PT_ABC_revisi.docx` vs Kode & Output Aplikasi

### A. Perbedaan Global
1. **Kontradiksi Simpanan Pokok:**
   - **DOCX `I-1`** (teks pernyataan): *"dipotong satu kali saat pendaftaran"*; **DOCX `I-2`**: ada kolom `simpanan_pokok` dari Divisi Penggajian.
   - **MD/SQL:** hanya ada di `detail_potongan_gaji` (`I-2`), belum ada di `pendaftaran_anggota` (`I-1`).
   - **Live Code (revisi terbaru):** **WAJIB Tunai saat `[I-1]`** (langsung memposting `transaksi_simpanan` + `transaksi_kas` saat diverifikasi/didaftarkan); draft `[I-2]` otomatis set `simpanan_pokok = 0` untuk anggota yang sudah setor SP.
2. **Format `periode`:** DOCX memakai **`MM/YYYY`**, sedangkan `schema_sqlite.sql`, `rancangan_database...md`, dan regex `simpananRoutes.ts` memakai **`YYYY-MM`**.
3. **Enum `status_verifikasi`:** DOCX memakai `'Menunggu Verifikasi'` di `I-3`/`I-6`/`I-7`, sedangkan DB & API menyeragamkan menjadi `'Menunggu'`.
4. **Nomor Bukti Terpisah:** DOCX menyebut `no_bukti`, `no_kuitansi`, `no_konfirmasi` terpisah; `reportRoutes.ts` memakai langsung `no_anggota`/`no_daftar`/`no_transaksi`/`no_perubahan`.

### B. Input `[I-1]` s.d. `[I-7]` (Field yang Hilang / Berbeda di DB & MD)
- **`[I-1]` Pendaftaran Anggota:** `status_pegawai` tidak ada di tabel `anggota`/`pendaftaran_anggota`; `alamat_pegawai` bernama `alamat`; field SP Tunai disimpan di `.meta.json` dan diposting ke `transaksi_simpanan` + `transaksi_kas`.
- **`[I-2]` Potongan Gaji:** `tgl_konfirmasi` tidak ada di `batch_potongan_gaji`/`detail_potongan_gaji`; format `periode` berbeda (`MM/YYYY` vs `YYYY-MM`).
- **`[I-3]` Setoran Sukarela:** `terbilang` dihitung runtime (tidak disimpan); `no_setoran` → `no_transaksi`, `tgl_setoran` → `tgl_transaksi`; kolom boolean `bukti_transfer` disimpan di `.meta.json`.
- **`[I-4]` Pengajuan Pinjaman:** `id_snapshot_saldo` tidak ada sebagai kolom terpisah (nilai snapshot disimpan langsung di `pengajuan_pinjaman`); `tujuan` di DOCX wajib tapi di SQL nullable.
- **`[I-5]` Pembayaran Angsuran:** `angsuran_ke`, `pokok_dibayar`, `jasa_dibayar` dipindah ke tabel normalisasi `alokasi_pembayaran` (bukan di `pembayaran_angsuran`); `alokasi_pembayaran` ENUM → `jenis_pembayaran`.
- **`[I-6]` Penarikan Simpanan:** `terbilang` tidak disimpan; `cara_terima` → `cara_bayar`, `bank_tujuan` → `bank_asal`, `no_rekening_tujuan` → `no_referensi`; `dokumen_keanggotaan` tidak ada di DB; `keperluan` disimpan di `.meta.json`.
- **`[I-7]` Perubahan Data:** `nip` diambil lewat JOIN `anggota`; `status_verifikasi` `'Menunggu'`.

### C. Output `[O-1]` s.d. `[O-8]` (`reportRoutes.ts` vs `DocumentModal.tsx` vs `pdfGenerator.ts`)

| Dokumen | Field yang Kurang di `reportRoutes.ts` | Field yang Kurang di `DocumentModal.tsx` | Field yang Kurang di `pdfGenerator.ts` |
|---|---|---|---|
| **`[O-1]` Kartu Anggota** | `no_bukti`, `tgl_terbit` | Mode kartu: `no_bukti`, `tgl_terbit`, `tempat_lahir`, `tgl_lahir`, `jenis_kelamin`, `email`. Mode tabel: + `alamat`, `no_hp`, `tgl_aktif`. | Selalu mode tabel (belum ada layout kartu); kurang field yang sama dengan mode tabel modal. |
| **`[O-2]` Bukti Potongan SP/SW** | `no_bukti`, `tgl_catat`, `status_verifikasi` `'Dikoreksi'`, `no_kas` (belum di-JOIN) | `no_bukti`, `tgl_catat`, `akum_pokok`, `akum_wajib`, `status_verifikasi`, `no_kas` | Sama + **`saldo_simpanan` hilang** (padahal ada di Modal). |
| **`[O-3]` Kuitansi Sukarela** | `no_kuitansi` → `no_transaksi`, `tgl_kuitansi` → `tgl_transaksi` | `tgl_transfer`, `akum_sukarela`, `status_verifikasi` | `bank_asal`, `no_referensi`, `tgl_transfer`, `akum_sukarela`, `saldo_total`, `status_verifikasi`. |
| **`[O-4]` SK Pinjaman** | `id_jadwal_pinjaman` | `tgl_keputusan`, `no_pengajuan`, `nominal_diajukan`, `id_jadwal_pinjaman` | **Sangat ringkas (7 kolom)**: kurang `no_pengajuan`, `angsuran_bulanan`, `metode_perhitungan`, `total_jasa_disetujui`, `tgl_keputusan`, `tgl_pencairan`, `tgl_jatuh_tempo_pertama`, `bukti_pencairan`, `no_kas`, `alasan_penolakan`. |
| **`[O-5]` Kuitansi Angsuran** | `no_kuitansi` → `no_bukti`, `jumlah_dibayar` → `total_dibayar`, `id_transaksi_sumber` | `no_anggota`, `tgl_bayar`, `cara_bayar`, `sisa_jasa`, `jatuh_tempo_berikutnya`, `no_kas`, `status_realisasi` per baris alokasi | Kurang seluruh rincian **`alokasi`**, `no_anggota`, `tgl_bayar`, `cara_bayar`, `sisa_jasa`, `jatuh_tempo_berikutnya`, `status_realisasi`, `no_kas`. |
| **`[O-6]` Bukti Penarikan** | `saldo_simpanan` (saldo **jenis yang ditarik**, saat ini hanya `saldo_total`), alias `cara_terima`/`bank_tujuan` | `saldo_simpanan` per jenis, `status_verifikasi`, label masih *"Cara / Bank / Ref."* | `saldo_simpanan`, `saldo_total`, `bank_tujuan`, `no_referensi`, `keperluan`, `status_verifikasi`. |
| **`[O-7]` Konfirmasi Perubahan** | `no_konfirmasi`, `tgl_konfirmasi` | `no_konfirmasi`, `tgl_konfirmasi`, `petugas_verifikasi`, `tgl_verifikasi` | Sama dengan modal. |
| **`[O-8]` Laporan Operasional** | `label_periode` | Header `no_laporan` (mode preview), `periode_awal`, `periode_akhir`, `label_periode`, `tgl_cetak`, `tgl_pengesahan` | `no_laporan`, `periode_awal`, `periode_akhir`, `label_periode`, `tgl_cetak`, **`nilai_sisa_tagihan`**, **`saldo_kas_awal`**, **`total_penerimaan`**, **`total_pengeluaran`**, **`status_pengesahan`**, `tgl_pengesahan`, **`disahkan_oleh`**. |

---

## 4. Rencana Sinkronisasi yang Direkomendasikan

1. **Sinkronkan Cetakan Output `[O-1..O-8]` di Aplikasi (`reportRoutes.ts`, `DocumentModal.tsx`, `pdfGenerator.ts`):**
   - Lengkapi seluruh field yang hilang di atas agar **tampilan Modal == unduhan PDF == spesifikasi `IO_Koperasi_PT_ABC_revisi.docx`**.
2. **Perbarui Dokumen Teks & Config Proyek:**
   - `README.md` → `gaji.db` (14 tabel), `Pengurus`/`Manajer`/`Anggota`, `I-1..I-7`/`O-1..O-8`, plafon `80%`, SP Tunai Rp 100.000 saat `[I-1]`, hasil test `14/14`.
   - `DESIGN.md` → ganti istilah `Petugas`/`[I1..I6]`/`[O1..O9]` menjadi `Pengurus`/`Manajer`/`[I-1..I-7]`/`[O-1..O-8]`.
   - `database/rancangan_database_sistem_informasi_koperasi_karyawan_pt_abc.md` → tambahkan aturan SP Tunai saat `[I-1]` dan catatan format `periode` `YYYY-MM`.
   - `AUDIT_APLIKASI_V3.md` → perbarui status perbaikan yang sudah selesai.
   - `DAFTAR_PEGAWAI_PERSONALIA.md` → sesuaikan dengan isi `gaji.db` aktif (5 anggota awal + 2 pengelola) atau beri catatan jelas bahwa file tersebut adalah referensi daftar karyawan eksternal PT ABC (dan rapikan NIP kosong `Ilham Maulana`).
3. **Bangun Ulang Dokumen Tugas Besar (Diagram & PDF Template):**
   - Rebuild `Kumpulan Template Dokumen ASI Koperasi Karyawan PT. ABC (7).pdf` mengikuti `I-1..I-7` & `O-1..O-8` (revisi baru + SP Tunai).
   - Rebuild diagram `ASI_Baru_Program_Koperasi_PT_ABC.drawio`/`.svg` dan `ERD_KOPERASI_PT_ABC.svg` (14 tabel `gaji.db`, 3 role `Pengurus`/`Manajer`/`Anggota`).
