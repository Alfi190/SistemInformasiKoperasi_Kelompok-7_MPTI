# Laporan Audit Menyeluruh Aplikasi — SI Koperasi Karyawan PT ABC

**Tanggal Audit:** 7 Desember 2026  
**Ruang Lingkup:** Audit menyeluruh codebase frontend (`client/`), backend (`server/`), skema & data aktual database (`database/`), integritas berkas unggahan (`server/uploads/`), verifikasi build/typecheck, serta pemeriksaan endpoint server aktif.  
**Sifat Audit:** Non-destruktif (hanya inspeksi dan verifikasi; tidak ada perubahan kode sumber maupun data database).

---

## 1. Ringkasan Eksekutif & Skor Kesiapan

### 1.1 Profil Teknologi Aplikasi
- **Frontend:** React 19, TypeScript 5.7, Vite 6.4.6 (`vite build`), Tailwind CSS v4, Recharts, Lucide React, jsPDF + jspdf-autotable.
- **Backend:** Express 4.21, TypeScript (`tsx`), Node.js v22.15.1 (`node:sqlite` / `DatabaseSync`), JWT (`jsonwebtoken`), `bcryptjs`, `multer`, `exceljs`.
- **Database:** SQLite (`database/koperasi.db`) dengan skema referensi 3NF SQLite (`database/schema_sqlite.sql`) dan MySQL (`database/schema_mysql.sql`), serta konfigurasi kebijakan (`database/kebijakan_koperasi.json`).

### 1.2 Kesimpulan Status Kesiapan
**Status Umum:** **Berjalan dengan baik secara fungsional untuk alur utama (tahap demo/prototipe), namun BELUM LAYAK PRODUKSI (*Not Production-Ready*).**

Alur inti bisnis koperasi (login berbasis peran, pendaftaran anggota `[I1 -> O1]`, potongan gaji simpanan pokok/wajib `[I2 -> O2]`, setoran sukarela `[I3 -> O3]`, laporan saldo real-time `[O4]`, pengajuan & keputusan pinjaman `[I4 -> O5]`, cicilan potong gaji & manual `[I5/I6 -> O6/O7]`, laporan `[O1–O9]` + `AUDIT`, serta manajemen akun/kebijakan) **telah tersedia dan terhubung end-to-end**.

Namun, audit menemukan **28 temuan** (**5 Kritis, 7 Tinggi, 9 Sedang, 7 Rendah**), termasuk kebocoran PII/gaji di endpoint publik, akses publik tanpa autentikasi ke folder `/uploads` yang berisi scan KTP, celah bypass plafon & rasio gaji pinjaman, bug state React di halaman cicilan yang **telah terbukti menyebabkan pembayaran cicilan loncat urutan pada database aktual**, salah hitung status lunas pada dokumen `[O7]`, serta **0 automated test**.

### 1.3 Hasil Verifikasi Teknis & Integritas Data Aktual

| Pemeriksaan | Perintah / Target | Hasil Terverifikasi | Catatan |
| :--- | :--- | :--- | :--- |
| TypeScript Server | `npm --prefix server run typecheck` (`tsc --noEmit`) | **LULUS** (exit code `0`) | Tidak ada error tipe pada `server/src/` |
| TypeScript Client | `npm --prefix client run typecheck` (`tsc -b --noEmit`) | **LULUS** (exit code `0`) | Tidak ada error tipe pada `client/src/` |
| Root Typecheck Script | `npm run typecheck` (`package.json`) | **GAGAL** (exit code `1`) | Error `Missing script: "typecheck;"` karena sintaks `;` di Windows `cmd.exe` |
| Production Build | `npm run build` (`vite build`) | **LULUS** (exit code `0`, 7,46 dtk) | Peringatan: `dist/assets/index-CCfHSNTS.js` sebesar **1.232,04 kB** (> 500 kB) |
| Server Live Check | `http://localhost:3000/api/health`, `http://localhost:5173/` | **AKTIF** (`200 OK`) | Endpoint terproteksi (`GET /api/dashboard` tanpa token) mengembalikan `401` |
| Public Upload Exposure | `GET http://localhost:3000/uploads/lampiran_ktp-...png` | **TERBUKA (`200 OK`)** | Berkas scan KTP dapat diunduh siapa saja tanpa login |
| Integritas SQLite | `PRAGMA integrity_check` & `PRAGMA foreign_key_check` | **OK** (`ok`, `[]`) | 0 pelanggaran integritas struktural & foreign key |
| Automated Tests | Unit / Integration / E2E Test Suite | **TIDAK ADA (0 test)** | Belum ada test runner maupun skrip test |

#### Snapshot Data & Rekonsiliasi Finansial (`database/koperasi.db`)
- **Jumlah Record:** 5 departemen, 35 pegawai (SI Personalia), 8 anggota, 3 petugas, 11 user, 3 jenis simpanan, 20 transaksi simpanan, 2 pinjaman aktif, 15 baris cicilan, 115 log aktivitas.
- **Rekonsiliasi Simpanan:**
  - Simpanan Pokok (`SP`): 8 transaksi = **Rp 800.000**
  - Simpanan Wajib (`SW`): 5 transaksi = **Rp 250.000**
  - Simpanan Sukarela (`SS`): 7 transaksi = **Rp 12.150.000**
  - **Total Simpanan:** **Rp 13.200.000**
- **Rekonsiliasi Pinjaman & Cicilan:**
  - Total Pinjaman Dicairkan (`PJ-2026-0001`: Rp 2.000.000; `PJ-2026-0002`: Rp 800.000) = **Rp 2.800.000**
  - Total Cicilan Lunas (`PJ-2026-0001` #1: Rp 186.667; `PJ-2026-0002` #2 & #3: Rp 549.334) = **Rp 736.001**
- **Saldo Kas Koperasi Terhitung:** `13.200.000 + 736.001 - 2.800.000` = **Rp 11.136.001** (konsisten 100% dengan formula `getCooperativeSummary()`).

---

## 2. Matriks Audit Fungsional per Modul & Fitur

| No | Modul / Fitur | Referensi Kode Utama | Status | Ringkasan Kondisi & Catatan Kunci |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Autentikasi & Manajemen Sesi** | `server/src/routes/authRoutes.ts`, `server/src/middleware/auth.ts`, `client/src/pages/LoginPage.tsx`, `client/src/lib/api.ts` | **Berjalan dengan Catatan** | Login bcrypt + JWT (24 jam), validasi `status_akun === 'Aktif'`, dan auto-logout saat `401` bekerja. Catatan: `JWT_SECRET` fallback hardcoded, demo password terekspos di UI login, belum ada fitur ubah password oleh pengguna. |
| 2 | **Pendaftaran Anggota Baru `[I1 -> O1]`** | `server/src/routes/anggotaRoutes.ts`, `client/src/pages/AnggotaPage.tsx`, `client/src/pages/LoginPage.tsx` | **Berjalan dengan Catatan** | Verifikasi NIP SI Personalia, penolakan pegawai Non-Aktif (RB-01), pembuatan akun otomatis, setoran awal SP, dan penerbitan KTA `[O1]` berjalan. Catatan kritis: kebocoran PII/gaji pada endpoint publik, pendaftaran publik langsung `Aktif` & SP `Lunas` tanpa verifikasi Petugas, serta potensi race condition penomoran. |
| 3 | **Direktori & Edit Anggota** | `server/src/routes/anggotaRoutes.ts`, `client/src/pages/AnggotaPage.tsx` | **Berjalan dengan Catatan** | Pencarian anggota, pembatasan data finansial bagi `Admin`, dan edit kontak/status oleh `Petugas` berjalan. Catatan: menonaktifkan `status_anggota` tidak ikut menonaktifkan `user.status_akun`; berkas scan KTP tidak bisa dilihat dari tabel. |
| 4 | **Simpanan Pokok & Wajib Potong Gaji `[I2 -> O2]`** | `server/src/routes/simpananRoutes.ts`, `client/src/pages/SimpananPage.tsx` | **Berjalan Baik (Catatan Minor)** | Preview batch potong gaji, pencegahan dobel potong SP/SW pada periode yang sama, dan cetak `[O2]` berjalan dengan baik. Catatan: periode default UI (`12/2026`) dan tahun kode transaksi (`2026`) masih hardcoded. |
| 5 | **Simpanan Sukarela `[I3 -> O3]`** | `server/src/routes/simpananRoutes.ts`, `client/src/pages/SimpananPage.tsx` | **Berjalan dengan Catatan** | Setoran Tunai/Transfer, terbilang, pembaruan saldo real-time, dan kuitansi `[O3]` berjalan. Catatan: setoran mandiri `Anggota` langsung menambah saldo tanpa approval Petugas, `id_petugas` tercatat sebagai `1` (`Admin`), riwayat dipotong `slice(0, 30)` tanpa pagination, dan dropdown Petugas memuat anggota Non-Aktif. |
| 6 | **Laporan Saldo Anggota & Koperasi `[O4]`** | `server/src/routes/saldoRoutes.ts`, `server/src/services/balanceService.ts`, `client/src/pages/SaldoKoperasiPage.tsx` | **Berjalan Baik (Catatan)** | Perhitungan saldo dinamis per anggota, pemisahan saldo kas koperasi, filter departemen, cetak PDF `[O4]`, dan ekspor Excel bekerja akurat. Catatan: ekspor Excel mengirim JWT via query string `?token=`, label `(80%)` hardcoded, `handleOpenO4` tanpa `try/catch`. |
| 7 | **Pengajuan Pinjaman `[I4]`** | `server/src/routes/pinjamanRoutes.ts`, `client/src/pages/PinjamanPage.tsx` | **Bermasalah** | Prefill slip gaji & saldo berjalan, namun validasi **tidak memperhitungkan `sisa_pinjaman_aktif` / pinjaman `Diajukan`** (bisa melewati batas plafon 80% & rasio gaji 35% lewat multi-pinjaman). Unggah dokumen tidak divalidasi di backend (memakai fallback nama file fiktif) dan setiap prefill menulis log audit (31 dari 115 log di DB). |
| 8 | **Keputusan Pinjaman Pimpinan `[O5]`** | `server/src/routes/pinjamanRoutes.ts`, `client/src/pages/PinjamanPage.tsx` | **Bermasalah** | Persetujuan/penolakan oleh `Pengurus` dan pembentukan jadwal cicilan otomatis berjalan. Namun `NaN` lolos validasi `jumlah_disetujui`, tidak cek ulang `status_anggota === 'Aktif'` maupun pinjaman aktif lainnya, tombol `Batal` tidak mereset form, dan dokumen `[O5]` menampilkan `[v] Lolos` meski status `Ditolak`. |
| 9 | **Cicilan Potong Gaji `[I5 -> O6/O7]` & Manual `[I6 -> O7]`** | `server/src/routes/cicilanRoutes.ts`, `client/src/pages/CicilanPage.tsx` | **Bermasalah (Bug Tinggi)** | **Bug `useEffect` di `CicilanPage.tsx:101`** menyebabkan pilihan `cicilan_ke` tidak bergeser setelah bayar; terbukti di DB `PJ-2026-0002` memiliki cicilan #2 & #3 `Lunas` sementara #1 `Belum Bayar`. Dokumen `[O7]` salah menghitung sisa cicilan (`tenor - ke`), validasi nominal manual bisa negatif/overpayment, dan `Anggota` dapat melunasi sendiri tanpa verifikasi Petugas. |
| 10 | **Dashboard Berbasis Peran** | `server/src/routes/dashboardRoutes.ts`, `client/src/pages/DashboardPage.tsx` | **Berjalan dengan Catatan** | Pemisahan 4 peran (`Admin`, `Petugas`, `Pengurus`, `Anggota`) berfungsi. Catatan: grafik 6 bulan hardcoded ke `2026-07` s.d. `2026-12`, kartu Anggota men-hardcode label `Aktif` & `80%`, dan `Admin` tetap melihat kategori `RIWAYAT_SALDO` beserta nominal Rp di keterangan log. |
| 11 | **Pelaporan `[O1–O9]` & `AUDIT` (PDF/Excel)** | `server/src/routes/reportRoutes.ts`, `client/src/pages/LaporanPage.tsx`, `client/src/components/DocumentModal.tsx`, `client/src/lib/pdfGenerator.ts` | **Bermasalah** | Filter `periode` & `kode_dept` diabaikan pada sebagian besar output (`O5–O9`); `O9` hanya memakai `periode` sebagai label teks. PDF `O1/O5/O8` hanya mencetak 1 data (`items[0]`), pratinjau/PDF memotong baris (`slice`), tanda tangan PDF berpotensi menimpa tabel panjang, dan Excel `O8` kehilangan jadwal cicilan. |
| 12 | **Hak Akses, Kebijakan, SI Personalia & Log** | `server/src/routes/adminRoutes.ts`, `server/src/services/policyService.ts`, `client/src/pages/HakAksesLogPage.tsx` | **Berjalan dengan Catatan** | Kelola user, tambah/simulasi pegawai SI Personalia, pengaturan kebijakan, dan filter log berjalan. Catatan: `Admin` dapat menonaktifkan akun sendiri, `PUT /api/policy` tanpa validasi angka, `useEffect` duplikat, `policyForm` tidak sync, dan beberapa fitur PATCH backend belum punya UI. |

---

## 3. Daftar Temuan Lengkap Berdasarkan Tingkat Keparahan

### A. Temuan KRITIS (5 Temuan)

#### `[SEC-01]` Kebocoran PII & Data Gaji Pegawai pada Endpoint Publik Tanpa Autentikasi
- **Lokasi:** `server/src/routes/anggotaRoutes.ts:82-158, 396-414`
- **Deskripsi:**
  - `GET /api/public/personalia/check-nip/:nip` memanggil `handleCheckNip()` yang menjalankan `SELECT p.*, d.nama_dept FROM pegawai p ...` dan mengembalikan seluruh objek `pegawai` secara terbuka tanpa autentikasi, termasuk `gaji_bersih`, `potongan_berjalan`, `alamat`, `tgl_lahir`, `tempat_lahir`, `no_telp`, dan `email`.
  - `GET /api/public/personalia/list` mengekspose daftar seluruh pegawai PT ABC (`nip`, `nama`, `jabatan`, `status_pegawai`, `nama_dept`, `already_member`) ke publik tanpa login.
- **Dampak:** Siapa pun yang dapat mengakses server dapat melakukan enumerasi seluruh karyawan PT ABC beserta gaji bersih dan data pribadi sensitif.
- **Rekomendasi:** Hapus data finansial (`gaji_bersih`, `potongan_berjalan`) dan PII sensitif dari respons publik; batasi endpoint direktori pegawai penuh hanya untuk user terautentikasi, dan gunakan verifikasi tambahan (mis. kombinasi NIP + tanggal lahir / kode verifikasi HR) untuk pendaftaran mandiri.

#### `[SEC-02]` Akses Publik Tanpa Autentikasi ke `/uploads` (KTP & Bukti Transaksi) + Potensi Stored XSS
- **Lokasi:** `server/src/index.ts:27`, `server/src/middleware/upload.ts:5-19`
- **Deskripsi:**
  - Folder `server/uploads` disajikan terbuka via `app.use('/uploads', express.static(UPLOADS_DIR))` tanpa middleware `requireAuth`. Terverifikasi pada server aktif: `GET http://localhost:3000/uploads/lampiran_ktp-1796576591491-818295.png` mengembalikan `200 OK` (`image/png`).
  - `multer` tidak memiliki `fileFilter` untuk membatasi MIME type atau ekstensi file; nama file memakai ekstensi asli (`path.extname(file.originalname)`). File `.html` atau `.svg` berisi JavaScript dapat diunggah (bahkan melalui endpoint publik `POST /api/public/anggota/register`) dan dieksekusi di origin aplikasi.
- **Dampak:** Kebocoran dokumen identitas (scan KTP) & bukti pembayaran, serta kerentanan Stored Cross-Site Scripting (XSS) yang dapat mencuri token JWT dari `localStorage`.
- **Rekomendasi:** Terapkan `fileFilter` ketat di `upload.ts` (hanya `.jpg`, `.jpeg`, `.png`, `.pdf` dengan verifikasi magic bytes), pindahkan penyajian file ke route terautentikasi dengan validasi kepemilikan/peran serta header `Content-Disposition: attachment` atau `X-Content-Type-Options: nosniff`.

#### `[SEC-03]` Transaksi Finansial Mandiri & Pendaftaran Publik Langsung Disetujui/Lunas Tanpa Verifikasi Petugas
- **Lokasi:** `server/src/routes/anggotaRoutes.ts:195, 229, 285, 416`, `server/src/routes/simpananRoutes.ts:236`, `server/src/routes/cicilanRoutes.ts:242`
- **Deskripsi:**
  - `POST /api/public/anggota/register` (tanpa login) langsung mengaktifkan keanggotaan (`Aktif`), membuat akun login dengan password statis `'password123'`, mencatat setoran Simpanan Pokok sebagai **Lunas**, dan menerima fallback string `req.body.lampiran_ktp_nama` / `req.body.bukti_simpanan_pokok_nama` tanpa file nyata.
  - `POST /api/simpanan/sukarela` dan `POST /api/cicilan/manual` mengizinkan role `Anggota` langsung mengeksekusi penambahan saldo simpanan dan pelunasan cicilan/pinjaman (bahkan tanpa mengunggah file bukti bayar karena `cicilanRoutes.ts:262` memakai fallback `'bukti-bayar-manual.pdf'`) tanpa persetujuan/verifikasi `Petugas`.
- **Dampak:** Pelaku dapat mendaftarkan karyawan aktif manapun secara daring, langsung masuk dengan password default `'password123'`, dan memanipulasi status lunas cicilan atau saldo simpanan tanpa bukti transfer sah.
- **Rekomendasi:** Pisahkan status pengajuan anggota/pembayaran mandiri menjadi `'Menunggu Verifikasi'` hingga dikonfirmasi `Petugas`, wajibkan upload bukti asli pada metode Transfer/Tunai (hapus fallback string nama file fiktif), dan terapkan pemilihan password oleh calon anggota atau mekanisme aktivasi aman.

#### `[BIZ-01]` Bypass Plafon Pinjaman 80% & Rasio Gaji 35% pada Skenario Multi-Pinjaman
- **Lokasi:** `server/src/routes/pinjamanRoutes.ts:53, 189-212, 360-386`
- **Deskripsi:**
  - `POST /api/pinjaman` hanya memeriksa `jumlahDiajukan > prefill.plafon_maksimal` dan `estCicilan > prefill.kapasitas_angsuran_maks` untuk pengajuan tunggal saat ini.
  - Sistem **tidak mengurangi `prefill.sisa_pinjaman_aktif`** maupun total pinjaman yang masih berstatus `'Diajukan'`, dan **tidak menghitung `potongan_berjalan` serta cicilan pinjaman aktif lain** saat memeriksa batas rasio gaji 35%. Hal yang sama terjadi pada `POST /api/pinjaman/:no_pinjaman/keputusan`.
- **Dampak:** Seorang anggota dengan plafon Rp 2.000.000 dapat mengajukan berkali-kali pinjaman masing-masing Rp 2.000.000 sehingga total pinjaman aktif melebihi 80% simpanannya, dan total cicilan bulanan melebihi 35% gaji bersih.
- **Rekomendasi:** Hitung `sisa_plafon = plafon_maksimal - sisa_pinjaman_aktif - total_diajukan_pending` serta jumlahkan `total_angsuran_aktif + estCicilan <= kapasitas_angsuran_maks` (atau kurangkan `potongan_berjalan` sesuai kebijakan perusahaan), baik saat pengajuan `[I4]` maupun saat persetujuan `[O5]`.

#### `[BIZ-02]` Validasi Input Numerik Lemah pada Pembayaran Cicilan Manual, Keputusan Pinjaman, & Kebijakan
- **Lokasi:** `server/src/routes/cicilanRoutes.ts:256-268`, `server/src/routes/pinjamanRoutes.ts:355-386`, `server/src/services/policyService.ts:59-73`
- **Deskripsi:**
  - Pada `POST /api/cicilan/manual`, sistem hanya mengecek `totalBayar <= 0`. Nilai `pokok_dibayar` bisa sangat besar melampaui `sisa_pokok_pinjaman` atau salah satu dari `pokok_dibayar`/`jasa_dibayar` bisa bernilai negatif (selama `pokok + jasa > 0`), atau bernilai `NaN` jika input bukan angka.
  - Pada `POST /api/pinjaman/:no_pinjaman/keputusan`, jika `jumlah_disetujui` atau `bunga_persen` menghasilkan `NaN`, perbandingan `NaN <= 0` atau `NaN > plafon` bernilai `false`, sehingga lolos hingga proses `UPDATE` SQLite.
  - Pada `PUT /api/policy`, `updatePolicy()` menerima angka negatif, `0`, persentase `> 100`, atau `NaN` (yang diserialisasi menjadi `null` di `kebijakan_koperasi.json`).
- **Dampak:** Korupnya data pembukuan pokok/jasa pinjaman, potensi `NaN`/`NULL` di database atau file konfigurasi kebijakan, dan kegagalan kalkulasi plafon di seluruh aplikasi.
- **Rekomendasi:** Gunakan validasi ketat (`Number.isFinite(...)`, batas bawah `>= 0` / `> 0`, batas wajar persentase `0..100`, dan cegah `pokok_dibayar > sisa_pokok_pinjaman`) sebelum transaksi database atau penulisan file JSON.

---

### B. Temuan TINGGI (7 Temuan)

#### `[BUG-01]` Bug React `useEffect` Stale State di Halaman Cicilan Mengakibatkan Pembayaran Loncat Urutan
- **Lokasi:** `client/src/pages/CicilanPage.tsx:86-101`
- **Deskripsi:** `useEffect` yang memilih angsuran belum bayar pertama (`unpaidInstallments[0]`) dan menghitung `pokokBayar`/`jasaBayar` memakai dependency `[selectedLoanNo, installments.length]`. Saat satu cicilan dibayar, jumlah baris `installments` **tidak berubah** (hanya `status_cicilan` berubah dari `'Belum Bayar'` menjadi `'Lunas'`). Akibatnya `selectedKe` tetap menunjuk cicilan yang sudah lunas hingga user me-refresh halaman atau mengubah pilihan secara manual.
- **Bukti di Database Aktual:** Pada `PJ-2026-0002`, `cicilan_ke = 1` masih berstatus `Belum Bayar` (`Menunggu`), sedangkan `cicilan_ke = 2` dan `3` sudah berstatus `Lunas` (`Manual`).
- **Dampak:** Mengganggu alur pembayaran beruntun (memicu error *"Cicilan ke-X sudah Lunas"* atau mendorong user membayar cicilan ke-2/3 sebelum ke-1). Juga memengaruhi `Pelunasan Dipercepat`: `previewSisaCicilan` pada `CicilanPage.tsx:178` selalu menampilkan `sisa - 1` alih-alih `0`, dan memilih kembali mode Transfer tidak mereset `pokokBayar` yang terisi penuh.
- **Rekomendasi:** Ganti dependency `useEffect` agar memantau `installments` (atau `unpaidInstallments.map(c => c.cicilan_ke).join(',')`), perbaiki preview `Pelunasan Dipercepat`, dan bila perlu tegakkan urutan pembayaran cicilan di backend.

#### `[BUG-02]` Salah Hitung Sisa Cicilan & Status Lunas pada Dokumen Output `[O7]`
- **Lokasi:** `server/src/routes/reportRoutes.ts:342-352`, `client/src/components/DocumentModal.tsx:388`
- **Deskripsi:** Endpoint `[O7]` menghitung `sisa_jumlah_cicilan: Math.max(0, tenor - ke)` berdasarkan nomor urut `cicilan_ke`, bukan sisa cicilan yang benar-benar belum lunas (`rem.sisa_jumlah_cicilan`). Selain itu, `DocumentModal.tsx:388` menentukan label `LUNAS` / `BELUM LUNAS` hanya dari `Number(items[0].sisa_jumlah_cicilan) === 0`.
- **Bukti di Database Aktual:** Untuk `PJ-2026-0002` (tenor 3, cicilan #1 masih `Belum Bayar`, sisa pokok Rp 266.666), kuitansi `[O7]` pada cicilan #3 menampilkan `Sisa Cicilan: 0 kali` dan status **LUNAS**, padahal pinjaman masih `Aktif/Dicairkan` dan masih punya tunggakan cicilan #1.
- **Dampak:** Kuitansi resmi `[O7]` memberikan informasi yang salah secara hukum/akuntansi kepada anggota.
- **Rekomendasi:** Gunakan `rem.sisa_jumlah_cicilan` dari `getLoanRemaining()` dan `r.status_pinjaman === 'Lunas'` (atau cek keduanya `sisa_jumlah_cicilan === 0 && sisa_pokok_pinjaman <= 0`).

#### `[BUG-03]` Pencatatan `id_petugas = 1` (`Admin Sistem PT ABC`) pada Transaksi Mandiri Anggota
- **Lokasi:** `server/src/middleware/auth.ts:86-92`
- **Deskripsi:** `resolveOperatorPetugasId(user)` mengembalikan `fallback` baris pertama tabel `petugas` (`id_petugas = 1`, yaitu `'Admin Sistem PT ABC'`) ketika `user.id_petugas` bernilai `null` (yaitu untuk seluruh transaksi yang dilakukan oleh akun `Anggota`).
- **Bukti di Database Aktual:** Transaksi `SS-2026-0006`, `SS-2026-0007`, serta cicilan `PJ-2026-0001#1` dan `PJ-2026-0002#2,#3` tercatat ditangani oleh `id_petugas = 1` (`Admin Sistem PT ABC`), padahal `Admin` seharusnya tidak memiliki kewenangan transaksi finansial.
- **Dampak:** Jejak audit penanggung jawab transaksi menjadi tidak akurat pada buku simpanan, cicilan, dan kuitansi `[O3]`/`[O7]`.
- **Rekomendasi:** Buat entri khusus di tabel `petugas` (misalnya `'Mandiri / Sistem Daring'`) atau ubah aturan bisnis sehingga transaksi anggota masuk antrean verifikasi oleh `Petugas` (`id_petugas = 2`).

#### `[DATA-01]` 18 Referensi Lampiran di Database Hilang (404) & 16 File Yatim (*Orphaned*) di Disk
- **Lokasi:** `server/src/db/seed.ts:125,235,263`, `server/src/routes/pinjamanRoutes.ts:168`, `server/src/routes/cicilanRoutes.ts:262`, `server/src/middleware/upload.ts`
- **Deskripsi:**
  - Pemeriksaan silang antara `database/koperasi.db` dan `server/uploads/` menemukan **18 referensi file tidak ada di disk**: 5 file KTP (`ktp_*.pdf`), 10 file bukti simpanan (`bukti_sp-*.pdf`, `bukti_ss-*.pdf`) dari data seed, dan 3 baris cicilan yang memakai nilai fallback hardcoded `'bukti-bayar-manual.pdf'` (terverifikasi `GET /uploads/ktp_19980412001.pdf` -> `404`).
  - Sebaliknya, terdapat **16 file yatim** di `server/uploads/` yang tidak direferensikan oleh baris database mana pun, antara lain karena `multer` langsung menulis file ke disk sebelum validasi route berjalan (jika validasi gagal, file tidak dihapus).
- **Dampak:** Tautan bukti historis tidak dapat diakses, serta potensi penumpukan file sampah di disk.
- **Rekomendasi:** Hapus fallback nama file fiktif (`'bukti-bayar-manual.pdf'`, `'slip-gaji-dan-kta.pdf'`), bersihkan file yang baru diunggah pada blok error/validasi gagal dengan `fs.unlink`, dan sediakan file sampel/indikator yang jelas untuk data seed.

#### `[SEC-04]` Token JWT Dikirim via URL Query String saat Ekspor Excel & Secret Hardcoded
- **Lokasi:** `client/src/pages/SaldoKoperasiPage.tsx:48`, `client/src/pages/LaporanPage.tsx:98`, `server/src/middleware/auth.ts:22, 47`
- **Deskripsi:** Ekspor Excel memanggil `window.open('/api/reports/export/excel?...&token=...')`, sehingga JWT tersimpan di browser history, referrer log, dan access log server. Selain itu `JWT_SECRET` memiliki fallback literal `'koperasi-pt-abc-secret-key-2026'`.
- **Dampak:** Risiko kebocoran token sesi pengguna dan pemalsuan token jika `process.env.JWT_SECRET` tidak disetel di produksi.
- **Rekomendasi:** Unduh file Excel menggunakan `fetch` dengan header `Authorization: Bearer ...` lalu konversi ke `Blob` (`URL.createObjectURL`), serta wajibkan environment variable `JWT_SECRET` saat startup produksi.

#### `[BUG-04]` Filter Laporan Tidak Konsisten di `[O5–O9]` & Ekspor Excel `[O8]` Kehilangan Jadwal Cicilan
- **Lokasi:** `server/src/routes/reportRoutes.ts:231-497, 609-619`
- **Deskripsi:**
  - Parameter filter `periode` yang dikirim oleh `LaporanPage.tsx` **hanya memfilter data pada `O2`, `O3`, dan `O2-O3`**. Untuk `O1`, `O4`, `O5`, `O6`, `O7`, `O8`, `O9`, dan `AUDIT`, filter `periode` diabaikan. Bahkan pada `O9`, `periode` hanya dipakai untuk teks judul `no_laporan` dan `periode_laporan`, sedangkan angka ringkasan tetap bersifat kumulatif sepanjang waktu — dan `lastApproval` (baris 435-441) mengambil pengesahan terakhir tanpa memfilter `referensi_id` periode.
  - Filter `kode_dept` diabaikan pada `O7`, `O8`, `O9`, dan `AUDIT`.
  - Ekspor Excel untuk kode selain `O4` dan `O9` (`reportRoutes.ts:611`) menyaring kolom dengan `typeof items[0][k] !== 'object'`, sehingga pada **`O8`** properti `schedule` (jadwal cicilan) dan `remaining` dibuang total dari file `.xlsx`.
- **Dampak:** Pengguna yang memilih periode atau departemen tertentu di halaman Laporan menerima data yang tidak terfilter, dan Excel `[O8]` tidak memuat jadwal cicilan.
- **Rekomendasi:** Terapkan filter `periode` dan `kode_dept` secara konsisten pada seluruh query laporan terkait (termasuk pengesahan `[O9]` per periode), dan buat layout worksheet Excel khusus untuk `O8` agar merender jadwal cicilan.

#### `[BUG-05]` PDF & Pratinjau Dokumen Terpotong, Tidak Lengkap, dan Menyesatkan pada Kasus Penolakan `[O5]`
- **Lokasi:** `client/src/lib/pdfGenerator.ts:53, 74, 208, 312`, `client/src/components/DocumentModal.tsx:107, 230, 304, 315-318, 406, 426, 517`
- **Deskripsi:**
  - Pada `pdfGenerator.ts`, template `O1` (baris 74), `O5` (baris 208), dan `O8` (baris 312) **selalu mengambil `items[0]`**, sehingga mencetak `[O1]`/`[O5]`/`[O8]` untuk "Semua Anggota" dari `LaporanPage` hanya menghasilkan 1 anggota/pinjaman pertama saja.
  - `DocumentModal.tsx` dan `pdfGenerator.ts` memotong data tanpa indikator (`slice(0, 1)`, `slice(0, 2)`, `slice(0, 30)`, `slice(0, 35)`, `slice(0, 40)`, `slice(0, 50)`).
  - Pada `O5` (`DocumentModal.tsx:315-318`), bagian *"Hasil Evaluasi Sistem"* tetap mencetak `[v] Lolos` dan `[v] Terverifikasi` secara statis meskipun status pinjaman adalah **`Ditolak`**.
  - Fungsi `drawSignatures` (`pdfGenerator.ts:53`) membatasi koordinat Y dengan `Math.min(..., pageHeight - 36)` tanpa memanggil `doc.addPage()`, sehingga jika tabel hampir memenuhi halaman, blok tanda tangan akan menimpa baris bawah tabel.
- **Dampak:** Dokumen resmi PDF tidak akurat untuk cetak massal maupun surat penolakan pinjaman, dan layout tanda tangan berisiko bertumpuk.
- **Rekomendasi:** Tangani kondisi `items.length > 1` di `pdfGenerator.ts` & `DocumentModal.tsx` (tabel rekap atau multi-halaman), kondisikan blok evaluasi `[O5]` terhadap status `Ditolak`, tampilkan seluruh baris tanpa silent truncation, dan tambah halaman baru jika `finalY > pageHeight - 50`.

---

### C. Temuan SEDANG (9 Temuan)

#### `[BUILD-01]` Kegagalan Script `npm run typecheck` di Windows & Ketergantungan Sirkular di `package.json`
- **Lokasi:** `package.json:10`, `server/package.json:17,23`, `client/package.json:14`
- **Deskripsi:**
  - `npm run typecheck` memakai `;` (`npm --prefix server run typecheck; npm --prefix client run typecheck`), yang di Windows `cmd.exe` (shell default `npm`) dianggap bagian dari nama skrip (`Missing script: "typecheck;"`) dan gagal dengan exit code 1.
  - `server/package.json` dan `client/package.json` keduanya memiliki dependency sirkular `"koperasi-pt-abc": "file:.."`.
  - `server/package.json` menggunakan `express: ^4.21.2` dengan `@types/express: ^5.0.0` (mismatch versi mayor).
- **Rekomendasi:** Ganti pemisah di root `package.json` menjadi `&&` (atau `concurrently`), hapus self-reference `"koperasi-pt-abc": "file:.."`, dan selaraskan `@types/express` ke `^4.17.21`.

#### `[BIZ-03]` Tahun `'2026'`, Periode `'12/2026'`, dan Grafik 6 Bulan Hardcoded
- **Lokasi:** `server/src/services/balanceService.ts:293-300`, `anggotaRoutes.ts:21,46,57`, `simpananRoutes.ts:15`, `pinjamanRoutes.ts:15`, `cicilanRoutes.ts:14`, `reportRoutes.ts:455-456,543-545`, `SimpananPage.tsx:57`, `LaporanPage.tsx:39`
- **Deskripsi:** Grafik dashboard 6 bulan selalu memetakan bulan statis `2026-07` s.d. `2026-12`. Penomoran `AGT-2026-`, `FORM-2026-`, `SP/SW/SS-2026-`, `PJ-2026-`, `KWT-2026-`, serta default periode `'12/2026'` juga hardcoded.
- **Dampak:** Ketika memasuki tahun 2027, seluruh transaksi baru tetap bernomor `-2026-` dan grafik dashboard tidak lagi menampilkan bulan berjalan.
- **Rekomendasi:** Hitung seri 6 bulan terakhir secara dinamis dari tanggal berjalan (`new Date()`), dan gunakan tahun & periode `MM/YYYY` dinamis.

#### `[BIZ-04]` Race Condition Penomoran Transaksi & Sisa Pembulatan Pokok Rp 1 pada Cicilan
- **Lokasi:** `anggotaRoutes.ts:17-62`, `simpananRoutes.ts:11-20`, `pinjamanRoutes.ts:11-20`, `cicilanRoutes.ts:10-19, 170-173`
- **Deskripsi:**
  - Nomor urut (`nextAnggotaNumber`, `nextPinjamanNumber`, `nextSimpananTxNumber`, `nextKuitansiNumber`) dibaca *sebelum* `runInTransaction()` dibuka dan diurutkan secara leksikografis (`ORDER BY ... DESC LIMIT 1`). Jika dua request berjalan bersamaan, salah satunya akan gagal dengan `SQLITE_CONSTRAINT_PRIMARYKEY`.
  - Pada `PJ-2026-0001` (Rp 2.000.000 / 12 bulan), `pokok = Math.round(2000000 / 12) = 166.667`. Setelah 11 kali cicilan (`11 × 166.667 = 1.833.337`), cicilan ke-12 menyesuaikan sisa pokok (`166.663`), namun jika nilai dibulatkan ke bawah (mis. Rp 1.000.000 / 3 = `333.333 × 3 = 999.999`), cicilan ke-3 akan menyisakan **Rp 1** karena `pokok = Math.min(remBefore.sisa_pokok_pinjaman, Math.max(0, tagihan - jasa))` tidak memaksa pelunasan sisa pembulatan pada angsuran terakhir.
- **Rekomendasi:** Pindahkan generator nomor ke dalam transaksi `BEGIN IMMEDIATE`, dan pada cicilan terakhir (`remBefore.sisa_jumlah_cicilan === 1`) set `pokok = remBefore.sisa_pokok_pinjaman` agar sisa pokok selalu tepat Rp 0.

#### `[SEC-05]` Kebocoran Data Finansial pada Hak Akses Non-Finansial `Admin`
- **Lokasi:** `server/src/routes/dashboardRoutes.ts:44-63`, `server/src/routes/adminRoutes.ts:234-250`, `server/src/routes/reportRoutes.ts:78-97, 471-497`
- **Deskripsi:** Meskipun UI `Admin` dilabeli *"Non-Finansial / tanpa akses data finansial transaksi"*, `Admin` masih menerima kategori `RIWAYAT_SALDO` beserta kolom `nominal_perubahan` dan teks `keterangan` berisi nilai nominal Rp (simpanan/pinjaman/cicilan) di Dashboard, Audit Trail, dan Laporan `AUDIT`. Pada `[O1]`, `Admin` juga menerima nominal `Simpanan Pokok` anggota.
- **Rekomendasi:** Masking atau kecualikan kategori/nominal finansial bagi role `Admin` apabila pemisahan peran non-finansial menjadi syarat kepatuhan sistem.

#### `[BUG-06]` Admin Bisa Menonaktifkan Akun Sendiri & Status Anggota Non-Aktif Tidak Memblokir Akun Login
- **Lokasi:** `server/src/routes/adminRoutes.ts:198-231`, `server/src/routes/anggotaRoutes.ts:531-564`
- **Deskripsi:**
  - `PATCH /api/users/:id_user` tidak melarang `Admin` menonaktifkan `id_user` miliknya sendiri (dapat menyebabkan tidak ada akun Admin aktif).
  - `PATCH /api/anggota/:no_anggota` saat mengubah `status_anggota` menjadi `'Non-Aktif'` tidak menonaktifkan `user.status_akun` milik anggota tersebut, sehingga anggota Non-Aktif masih bisa login dan memanggil `GET /api/dashboard` atau `GET /api/reports/data/...`.
- **Rekomendasi:** Cegah `Admin` menonaktifkan akun sendiri (atau Admin aktif terakhir), dan sinkronkan `status_akun` pada tabel `user` saat `status_anggota` diubah (atau validasi `status_anggota === 'Aktif'` pada middleware/rute anggota).

#### `[BUG-07]` Polusi Log Audit oleh Prefill Otomatis `PinjamanPage`
- **Lokasi:** `client/src/pages/PinjamanPage.tsx:116-121`, `server/src/routes/pinjamanRoutes.ts:134-142`
- **Deskripsi:** Setiap kali `PinjamanPage` dibuka atau dropdown anggota dipilih, `useEffect` memanggil `GET /api/pinjaman/prefill/:no_anggota` yang langsung mencatat log `Cek Slip Gaji & Saldo Pra-Pinjaman [I4]`. Di database aktual, **31 dari 115 log (27%)** berasal dari panggilan pasif ini.
- **Rekomendasi:** Catat log hanya ketika tombol cek khusus ditekan atau saat pengajuan pinjaman benar-benar dikirim, agar log audit tidak penuh oleh event render halaman.

#### `[UI-01]` Nilai Kebijakan Hardcoded di Tampilan & Pesan Error
- **Lokasi:** `client/src/pages/DashboardPage.tsx:248, 261`, `client/src/pages/SaldoKoperasiPage.tsx:152`, `client/src/pages/PinjamanPage.tsx:327, 362-363`, `server/src/routes/pinjamanRoutes.ts:383`
- **Deskripsi:** Persentase plafon `80%`, batas angsuran `35%`, dan teks status `Aktif` di Dashboard Anggota ditulis statis, sehingga jika kebijakan diubah lewat menu Pengaturan Kebijakan, label UI dan pesan error di `pinjamanRoutes.ts:383` (`melebihi 35% gaji bersih`) tidak ikut berubah.
- **Rekomendasi:** Gunakan properti `policy.plafon_persen`, `policy.rasio_gaji_maks_persen`, dan `member_balance.status_anggota` secara dinamis.

#### `[UI-02]` Berkas Unggahan (KTP, Bukti Transfer, Dokumen Pinjaman, Bukti Cicilan) Tidak Dapat Diakses dari UI
- **Lokasi:** `client/src/pages/AnggotaPage.tsx`, `SimpananPage.tsx`, `PinjamanPage.tsx`, `CicilanPage.tsx`
- **Deskripsi:** Aplikasi menyimpan nama file lampiran di kolom `lampiran_ktp`, `bukti_lampiran`, `dokumen_pendukung`, dan `bukti_bayar`, tetapi tidak ada satupun kolom/tombol di tabel antarmuka untuk melihat atau mengunduh berkas lampiran tersebut guna verifikasi oleh Petugas/Pengurus.
- **Rekomendasi:** Tambahkan tautan/tombol pratinjau lampiran terautentikasi pada baris tabel atau modal detail di masing-masing halaman.

#### `[BUG-08]` Potensi Error HTTP 500 dari Validasi Constraint SQLite & Handler UI Tanpa `try/catch`
- **Lokasi:** `server/src/routes/anggotaRoutes.ts:547`, `adminRoutes.ts:73,122,184,215`, `client/src/pages/SaldoKoperasiPage.tsx:41`, `PinjamanPage.tsx:219`, `CicilanPage.tsx:172`
- **Deskripsi:**
  - Endpoint `PATCH /api/anggota/:no_anggota`, `POST/PATCH /api/pegawai`, dan `POST/PATCH /api/users` tidak memvalidasi nilai enum (`status_anggota`, `status_pegawai`, `role`, `status_akun`) atau keberadaan FK `kode_dept` sebelum menjalankan SQLite `INSERT`/`UPDATE`, sehingga input tidak valid melempar `SQLITE_CONSTRAINT` dan mengembalikan `500 Internal Server Error`.
  - Di frontend, fungsi `handleOpenO4` (`SaldoKoperasiPage.tsx:41`), `openDoc` (`PinjamanPage.tsx:219`, `CicilanPage.tsx:172`) tidak membungkus `await apiFetch(...)` dalam `try/catch`.
- **Rekomendasi:** Validasi enum dan foreign key secara eksplisit dengan respons `400 Bad Request`, serta tangani error async di seluruh handler UI.

---

### D. Temuan RENDAH / Peningkatan (7 Temuan)

1. **`[PERF-01]` Ukuran Bundle JS Klien 1.232 kB (> 500 kB):** `vite build` menghasilkan satu bundle utama `dist/assets/index-CCfHSNTS.js` sebesar 1.232,04 kB tanpa lazy loading (`React.lazy` / dynamic `import()`) untuk halaman, `recharts`, maupun `jspdf`/`html2canvas`.
2. **`[PERF-02]` Request Redundan pada Mount Komponen:**
   - `HakAksesLogPage.tsx:88-103` memiliki dua `useEffect([], ...)` yang memanggil `loadUsers()` dan `loadPegawai()` dua kali saat mount.
   - `AnggotaPage.tsx:88-92` memanggil `/api/public/personalia/list` meskipun user login bukan `Petugas` (misalnya `Anggota` atau `Admin`).
   - `SimpananPage.tsx:90-92` selalu me-refetch `/api/anggota` setiap kali tab filter jenis simpanan diganti.
3. **`[UI-03]` Inkonsistensi UX Minor:**
   - `AnggotaPage.tsx:576` menampilkan karakter backtick literal `` (`SP`) `` di teks UI.
   - `HakAksesLogPage.tsx:50` menginisialisasi `policyForm` dari `policy` tanpa `useEffect` sinkronisasi jika prop `policy` diperbarui setelah fetch awal di `App.tsx`.
   - `LoginPage.tsx` modal daftar tidak mereset field `regNip`, `regCheck`, `regNik`, `regKtp` setelah berhasil daftar/tutup.
   - `PinjamanPage.tsx:665` tombol `Batal` di Form Keputusan hanya mengosongkan `selectedLoanNo` tanpa membersihkan field input (`jumlahDisetujui`, `tenorKeputusan`, `nilaiCicilan`, `alasanTolak`).
   - `CicilanPage.tsx:63` hanya memuat pinjaman berstatus `Aktif/Dicairkan` sehingga jadwal/kuitansi pinjaman yang sudah `Lunas` tidak dapat dilihat di halaman ini (harus lewat halaman Pinjaman/Laporan).
   - `AppLayout.tsx:158-170` indikator status integrasi *"SI Personalia: Terhubung"* & *"SI Penggajian: Terhubung"* bersifat statis/hardcoded.
4. **`[DB-01]` Catatan Skema & Runtime Database:** `node:sqlite` memunculkan `ExperimentalWarning` di Node.js v22; belum ada index sekunder pada kolom filter/FK yang sering di-query (`simpanan(no_anggota, kode_jenis)`, `pinjaman(no_anggota, status_pinjaman)`, `cicilan(status_cicilan, status_potong_gaji)`, `log_aktivitas(kategori, waktu_aktivitas)`); serta terdapat perbedaan minor constraint `CHECK` antara `schema_sqlite.sql` dan `schema_mysql.sql` (mis. validasi panjang `nik_ktp` dan `jumlah_setoran > 0` ada di SQLite tetapi tidak eksplisit di MySQL).
5. **`[QA-01]` Ketiadaan Pengujian Otomatis:** Tidak ada test unit (mis. `balanceService`, `policyService`), test integrasi API, maupun test E2E untuk alur kritikal finansial.
6. **`[OPS-01]` Pengamanan Operasional & Manajemen Akun:** Belum ada rate limiter pada `/api/auth/login` dan endpoint publik, CORS terbuka penuh (`app.use(cors())`), tidak ada HTTP security headers (`helmet`), dan tidak ada fitur ganti password oleh user/anggota sendiri.
7. **`[UI-04]` Fitur Backend Tanpa Antarmuka UI:** Endpoint `PATCH /api/users/:id_user` mendukung ubah `role` dan reset `password`, tetapi UI `HakAksesLogPage` hanya menyediakan toggle aktif/non-aktif; `PATCH /api/pegawai/:nip` mendukung ubah `gaji_bersih` dan `potongan_berjalan`, tetapi UI hanya menyediakan toggle status pegawai; serta `LaporanPage` menggabungkan `O2-O3` tanpa opsi filter terpisah `O2` vs `O3`.

---

## 4. Rencana Perbaikan Prioritas (*Action Plan*)

### Fase 1 — Prioritas Kritis (Keamanan & Integritas Finansial)
1. **Amankan Endpoint Publik & Berkas Unggahan (`[SEC-01]`, `[SEC-02]`, `[SEC-04]`):**
   - Hilangkan field gaji dan PII sensitif dari `/api/public/personalia/*`.
   - Tambahkan `fileFilter` ketat pada `multer` + lindungi akses berkas `/uploads` melalui route terautentikasi sesuai hak akses.
   - Hapus pengiriman JWT via `?token=...` pada ekspor Excel (ganti ke `fetch` + Bearer header + `Blob`), dan wajibkan `process.env.JWT_SECRET` di lingkungan produksi.
2. **Perketat Alur Persetujuan & Validasi Logika Bisnis (`[SEC-03]`, `[BIZ-01]`, `[BIZ-02]`):**
   - Terapkan verifikasi Petugas untuk pendaftaran publik, setoran sukarela mandiri, dan pembayaran cicilan manual (atau hapus fallback nama file fiktif dan wajibkan bukti asli).
   - Hitung sisa plafon neto (`plafon_maksimal - sisa_pinjaman_aktif - pending_diajukan`) serta total beban angsuran berjalan pada validasi pinjaman `[I4]` dan `[O5]`.
   - Tambahkan validasi numerik ketat (`Number.isFinite`, batas min/max) di cicilan manual, keputusan pinjaman, dan konfigurasi kebijakan.

### Fase 2 — Prioritas Tinggi (Perbaikan Bug Fungsional & Pelaporan)
1. **Perbaiki Modul Cicilan & Kuitansi `[O7]` (`[BUG-01]`, `[BUG-02]`, `[BUG-03]`):**
   - Perbaiki dependency `useEffect` di `CicilanPage.tsx` agar `selectedKe` otomatis pindah ke angsuran belum bayar berikutnya dan `Pelunasan Dipercepat` menghitung sisa dengan benar.
   - Perbaiki perhitungan `sisa_jumlah_cicilan` dan status `LUNAS` pada `[O7]` di `reportRoutes.ts` & `DocumentModal.tsx` menggunakan `getLoanRemaining()`.
   - Perbaiki pencatatan `id_petugas` pada transaksi mandiri anggota dan tangani sisa pembulatan pokok Rp 1 pada angsuran terakhir (`[BIZ-04]`).
2. **Perbaiki Modul Pelaporan, PDF, Excel, & Kebersihan File (`[BUG-04]`, `[BUG-05]`, `[DATA-01]`):**
   - Aktifkan filter `periode` dan `kode_dept` di seluruh endpoint laporan (termasuk pengesahan `[O9]` per periode), perbaiki ekspor Excel `[O8]` agar menyertakan jadwal cicilan, perbaiki `pdfGenerator.ts` agar mendukung multi-record & pagination tanda tangan, serta kondisikan evaluasi `[O5]` untuk status `Ditolak`.
   - Bersihkan file gagal unggah di server dan sediakan akses lihat lampiran di UI (`[UI-02]`).

### Fase 3 — Prioritas Menengah/Rendah (Kualitas Kode, Performa, & Pengujian)
1. **Perbaikan Build, Dinamika Tanggal, & Sinkronisasi Status (`[BUILD-01]`, `[BIZ-03]`, `[BUG-06]`, `[BUG-07]`, `[UI-01]`):**
   - Perbaiki skrip `typecheck` di root `package.json`, bersihkan dependency sirkular, ubah grafik 6 bulan & penomoran tahun menjadi dinamis, cegah self-disable Admin, sinkronkan penonaktifan anggota ke akun user, pindahkan log prefill agar tidak membanjiri audit trail, dan gunakan nilai `policy` dinamis di UI.
2. **Optimasi Performa & Automated Testing (`[PERF-01]`, `[PERF-02]`, `[QA-01]`, `[DB-01]`):**
   - Terapkan code-splitting (`React.lazy`) di frontend untuk memangkas ukuran bundle awal < 500 kB, rapikan `useEffect` duplikat, tambahkan indeks SQLite, serta bangun test suite otomatis (API integration tests untuk alur `[I1–I6]` dan `[O1–O9]`).


---

## 5. Status Perbaikan & Hasil Verifikasi Pasca-Audit

Seluruh temuan dari Fase 1 (Kritis), Fase 2 (Tinggi), dan Fase 3 (Sedang & Rendah) telah ditindaklanjuti pada **7 Desember 2026**.

### 5.1 Ringkasan Implementasi Perbaikan

| Kategori Temuan | ID Temuan | Perubahan Utama yang Diterapkan |
| :--- | :--- | :--- |
| **Keamanan & Akses** | `[SEC-01]`, `[SEC-02]`, `[SEC-04]`, `[SEC-05]`, `[OPS-01]` | Menghilangkan data gaji & PII dari endpoint `/api/public/personalia/*`; mengganti `express.static('/uploads')` dengan endpoint terautentikasi `/api/uploads/:filename` + validasi kepemilikan/peran; menambah `fileFilter` JPG/PNG/PDF pada `multer` + cleanup file gagal; memindahkan otorisasi ekspor Excel ke `Authorization: Bearer` + `Blob` (tanpa `?token=`); menambah `rateLimit.ts`, security headers, CORS terbatas, `POST /api/auth/change-password`, serta mengisolasi log `RIWAYAT_SALDO` & nominal SP dari peran `Admin`. |
| **Logika Bisnis & Finansial** | `[SEC-03]`, `[BIZ-01]`, `[BIZ-02]`, `[BIZ-03]`, `[BIZ-04]`, `[BUG-03]` | Menambahkan kolom `status_verifikasi` (`Menunggu Verifikasi` / `Terverifikasi` / `Ditolak`) pada `simpanan` dan `cicilan`; pendaftaran publik, setoran sukarela mandiri, dan cicilan manual anggota kini wajib verifikasi `Petugas` dan wajib unggah bukti asli; memperhitungkan `sisa_plafon_tersedia` & `kapasitas_angsuran_tersisa` pada multi-pinjaman; menolak `NaN`/negatif/overpayment; memindahkan penomoran dinamis ke dalam transaksi `BEGIN IMMEDIATE`; membulatkan sisa pokok angsuran terakhir hingga tepat Rp 0; serta memakai `Sistem Layanan Mandiri` (`peran = 'Sistem'`) untuk transaksi mandiri. |
| **Bug Fungsional & Pelaporan** | `[BUG-01]`, `[BUG-02]`, `[BUG-04]`, `[BUG-05]`, `[BUG-06]`, `[BUG-07]`, `[BUG-08]`, `[DATA-01]` | Memperbaiki `useEffect` di `CicilanPage.tsx` (`unpaidKey`), urutan cicilan di backend, & preview `Pelunasan Dipercepat`; memperbaiki perhitungan sisa cicilan & status `LUNAS` pada `[O7]`; mengaktifkan filter `periode` & `kode_dept` di laporan serta metrik periode pada `[O9]`; memperbaiki ekspor Excel `[O8]` agar menyertakan jadwal cicilan; memperbaiki multi-record & pagination tanda tangan di `pdfGenerator.ts` dan status penolakan `[O5]`; mencegah self-disable `Admin`; menyinkronkan status anggota ke akun user; dan memindahkan log prefill agar hanya tercatat saat `audit=1`. |
| **UI, Build, DB, & QA** | `[BUILD-01]`, `[DB-01]`, `[PERF-01]`, `[PERF-02]`, `[UI-01]`–`[UI-04]`, `[QA-01]` | Memperbaiki skrip `npm run typecheck` di root `package.json`, menghapus circular dependency di `server/` & `client/`, menambah indeks SQLite & migrasi idempoten di `database.ts`, membagi bundle Vite dengan `React.lazy` & `manualChunks` (seluruh chunk < 401 kB), menambah tombol akses lampiran terautentikasi, menambah modal edit user/pegawai & pilihan terpisah `O2`/`O3`, serta menambahkan suite test integrasi `server/tests/api.test.ts`. |

### 5.2 Hasil Verifikasi Akhir (Setelah Seluruh Perbaikan)

| Pemeriksaan | Perintah / Target | Hasil Terverifikasi | Catatan |
| :--- | :--- | :--- | :--- |
| TypeScript Server & Client | `npm run typecheck` | **LULUS** (exit code `0`) | Baik `server` maupun `client` lulus `tsc` tanpa error |
| Production Build | `npm run build` (`vite build`) | **LULUS** (exit code `0`, 5,33 dtk) | Chunk terbesar `vendor-recharts` = **400,03 kB** (0 peringatan ukuran chunk) |
| Automated Integration Tests | `npm test` (`tsx --test tests/api.test.ts`) | **LULUS 5/5** (exit code `0`) | Menguji keamanan publik, `/api/uploads`, `fileFilter`, aktivasi & verifikasi Petugas, multi-pinjaman, urutan & pembulatan cicilan, `[O7]`, Excel `[O8]`, isolasi `Admin`, dan validasi kebijakan |
| Server Live Security Check | `http://localhost:3000` | **TERVERIFIKASI** | `/uploads/...` mengembalikan `404`; `/api/uploads/...` tanpa token mengembalikan `401`; `/api/public/personalia/list` & `check-nip` tidak mengekspose PII sensitif/gaji |
| Integritas Database Aktual | `database/koperasi.db` | **OK** (`integrity_check: ok`, `FK: []`) | Migrasi kolom `status_verifikasi`, indeks, & operator `Sistem Layanan Mandiri` berhasil tanpa mengubah rekonsiliasi saldo kas (**Rp 11.136.001**) |
